import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MODEL_TYPE_MOBILENET = "mobilenet_v2_transfer"
MODEL_TYPE_HEURISTIC = "color_edge_heuristic"

DEFAULT_CATEGORY = "General"

# Rank of the last label 
TOP_LABELS = 5


LABEL_GROUPS = {
    # Electrical equipment, lighting 
    "Electrical": [
        "electric fan", "television", "entertainment center", "screen", "monitor",
        "laptop", "desktop computer", "hand-held computer", "printer", "photocopier",
        "modem", "oscilloscope", "space heater", "radiator", "table lamp", "lampshade",
        "torch", "spotlight", "traffic light", "solar dish", "iron", "toaster",
        "microwave", "refrigerator", "washer", "dishwasher", "vacuum",
        "sewing machine", "power drill", "chain saw", "lawn mower",
        "computer keyboard", "typewriter keyboard", "mouse", "remote control",
        "cellular telephone", "dial telephone", "radio", "loudspeaker",
        "cassette player", "CD player", "iPod", "projector",
    ],
    # Water
    "Plumbing": [
        "geyser", "fountain", "water tower", "washbasin", "bathtub", "toilet seat",
        "shower curtain", "rain barrel", "water jug", "water bottle",
    ],
    # Building fabric and civil structures
    "Structural": [
        "stone wall", "tile roof", "chainlink fence", "picket fence", "vault",
        "megalith", "dome", "barn", "castle", "palace", "monastery", "church",
        "bell cote", "boathouse", "greenhouse", "pier", "breakwater", "dam",
        "viaduct", "steel arch bridge", "suspension bridge", "cliff dwelling", "patio",
    ],
}


SAMPLE_SIZE = (160, 160)


BASELINE = 0.55
MIN_SCORE = 0.35


def ramp(value, low, high):
    return float(min(1.0, max(0.0, (value - low) / (high - low))))


def measure(image):
    #Turning the photo into the numbers
    small = image.convert("RGB").resize(SAMPLE_SIZE)
    pixels = np.asarray(small, dtype=np.float32) / 255.0

    red, green, blue = pixels[..., 0], pixels[..., 1], pixels[..., 2]
    brightest = pixels.max(axis=2)
    darkest = pixels.min(axis=2)
    saturation = (brightest - darkest) / np.maximum(brightest, 1e-6)
    grey = pixels.mean(axis=2)

    coloured = saturation > 0.15

    return {
        "brightness": float(grey.mean()),
        "contrast": float(grey.std()),
        # Water
        "blue": float(np.mean((blue > red + 0.08) & (blue > green + 0.03) & coloured)),
        # Fire
        "warm": float(np.mean((red > blue + 0.10) & (red >= green) & (saturation > 0.25))),
        # Vegetation 
        "green": float(np.mean((green > red + 0.05) & (green > blue + 0.05))),
        # Concrete, plaster, metal
        "grey": float(np.mean(saturation < 0.12)),
        # Cracks, rubble, cables 
        "edges": (float(np.abs(np.diff(grey, axis=0)).mean())
                  + float(np.abs(np.diff(grey, axis=1)).mean())) / 2 * 8,
    }


def score(measured):
    brightness = ramp(measured["brightness"], 0.25, 0.65)
    contrast = ramp(measured["contrast"], 0.12, 0.30)
    blue = ramp(measured["blue"], 0.02, 0.30)
    warm = ramp(measured["warm"], 0.02, 0.25)
    grey = ramp(measured["grey"], 0.35, 0.80)
    edges = ramp(measured["edges"], 0.20, 0.60)
    green = ramp(measured["green"], 0.10, 0.45)

    return {
        
        "Electrical": max(0.0, 0.45 * warm + 0.30 * contrast + 0.25 * edges - 0.20 * green),
        
        "Plumbing": max(0.0, 0.55 * blue + 0.25 * (1.0 - edges) + 0.20 * brightness - 0.20 * green),
        
        "Structural": max(0.0, 0.40 * grey + 0.40 * edges + 0.20 * (1.0 - brightness)),
    }


def heuristic_classify(image):
    #colour and edge measurements 
    measured = measure(image)

    scores = score(measured)
    best_category = max(scores, key=scores.get)

    if scores[best_category] < MIN_SCORE:
        return DEFAULT_CATEGORY, 0.30


    confidence = (scores[best_category] + BASELINE / 2) / (sum(scores.values()) + BASELINE)

    return best_category, round(confidence, 4)



_model = None
_model_failed = False


def load_model():
    global _model, _model_failed

    if _model is not None or _model_failed:
        return _model

    try:
        import torch
        from torchvision.models import MobileNet_V2_Weights, mobilenet_v2

        weights = MobileNet_V2_Weights.IMAGENET1K_V1
        network = mobilenet_v2(weights=weights).eval()


        names = weights.meta["categories"]
        index_of = {name: index for index, name in enumerate(names)}
        groups = {}
        for category, labels in LABEL_GROUPS.items():
            indexes = [index_of[label] for label in labels if label in index_of]
            if indexes:
                groups[category] = indexes

        _model = (torch, network, weights.transforms(), names, groups)
    except Exception as error:
        print(f"mobilenet unavailable, using the heuristic: {error}", file=sys.stderr)
        _model_failed = True

    return _model


def mobilenet_classify(image, bundle):
    torch, network, preprocess, names, groups = bundle

    batch = preprocess(image.convert("RGB")).unsqueeze(0)

    with torch.no_grad():
        probabilities = network(batch).softmax(dim=1)[0]

    top = torch.topk(probabilities, TOP_LABELS)

    for index in top.indices:
        for category, indexes in groups.items():
            if int(index) in indexes:
                same_group = sum(
                    float(score)
                    for score, other in zip(top.values, top.indices)
                    if int(other) in indexes
                )
                return category, round(same_group, 4)

    return DEFAULT_CATEGORY, round(float(top.values[0]), 4)


def classify(image_path):
    with Image.open(image_path) as image:
        bundle = load_model()

        if bundle is None:
            category, confidence = heuristic_classify(image)
            return {
                "image_category": category,
                "confidence": confidence,
                "model_type": MODEL_TYPE_HEURISTIC,
            }

        category, confidence = mobilenet_classify(image, bundle)

    return {
        "image_category": category,
        "confidence": confidence,
        "model_type": MODEL_TYPE_MOBILENET,
    }


def serve():
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)

    load_model()
    print("READY", flush=True)

    for line in sys.stdin:
        if not line.strip():
            continue

        try:
            payload = json.loads(line)
            result = classify((payload.get("image_path") or "").strip())
        except Exception as error: 
            print(f"could not classify {line.strip()}: {error}", file=sys.stderr)
            result = {
                "image_category": DEFAULT_CATEGORY,
                "confidence": 0.0,
                "model_type": MODEL_TYPE_HEURISTIC,
            }

        print(json.dumps(result), flush=True)

    return 0


def main():
    if "--serve" in sys.argv:
        return serve()

    
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")

    try:
        payload = json.loads(sys.stdin.read())
    except json.JSONDecodeError as error:
        print(f"invalid input json: {error}", file=sys.stderr)
        return 1

    image_path = (payload.get("image_path") or "").strip()

    if not image_path or not Path(image_path).exists():
        print(f"image not found: {image_path}", file=sys.stderr)
        return 1

    try:
        result = classify(image_path)
    except OSError as error:
        print(f"could not read image: {error}", file=sys.stderr)
        return 1

    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
