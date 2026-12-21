const fs = require('fs');
const path = require('path');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB per image
const MAX_FILES = 5;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${extension}`);
  },
});

function fileFilter(req, file, cb) {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    return cb(null, true);
  }
  cb(new Error('Only JPEG and PNG images are allowed'));
}

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
});

function uploadImages(req, res, next) {
  upload.array('images', MAX_FILES)(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Each image must be 5 MB or smaller' });
    }
    if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ message: `You can upload up to ${MAX_FILES} images` });
    }
    return res.status(400).json({ message: error.message });
  });
}

// Cloudinary config — only used when all three env vars are set
const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || '';
const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY || '';
const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET || '';
const useCloudinary = !!(CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET);

if (useCloudinary) {
  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
  });
}

// Upload files from disk to Cloudinary, store URLs on req.cloudinaryUrls
async function persistImages(req) {
  if (!useCloudinary || !req.files || req.files.length === 0) {
    return;
  }

  const urls = [];
  for (const file of req.files) {
    try {
      const result = await cloudinary.uploader.upload(file.path, {
        folder: 'campuspulse',
      });
      urls.push({ id: file.filename, url: result.secure_url });
    } catch (err) {
      console.error('Cloudinary upload failed for', file.filename, err.message);
      for (const uploaded of urls) {
        try {
          await cloudinary.uploader.destroy(`campuspulse/${uploaded.id}`);
        } catch (_) {}
      }
      throw err;
    }
  }
  req.cloudinaryUrls = urls;
}

// Remove Cloudinary files — called when the transaction rolls back
async function destroyCloudinaryFiles(req) {
  if (!useCloudinary || !req.cloudinaryUrls || req.cloudinaryUrls.length === 0) {
    return;
  }
  await Promise.all(
    req.cloudinaryUrls.map((item) =>
      cloudinary.uploader.destroy(`campuspulse/${item.id}`).catch(() => {})
    )
  );
}

// Called after a successful transaction commit — local copies of cloud files are
// no longer needed (the Python classifier already read them by path)
async function finalizeUploads(req) {
  if (useCloudinary && req.files && req.files.length > 0) {
    await deleteUploadedFiles(req.files);
  }
}

async function deleteUploadedFiles(files) {
  if (!files || files.length === 0) {
    return;
  }
  await Promise.all(files.map((file) => fs.promises.unlink(file.path).catch(() => {})));
}

module.exports = { uploadImages, persistImages, finalizeUploads, destroyCloudinaryFiles, deleteUploadedFiles, UPLOAD_DIR };
