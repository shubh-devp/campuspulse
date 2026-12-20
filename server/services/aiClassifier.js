const { runWarmScript } = require('./pythonBridge');

const CATEGORIES = ['Infrastructure', 'IT & Network', 'Sanitation', 'Electrical', 'General'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

function cleanEntities(entities) {
  const cleanList = (value) =>
    (Array.isArray(value) ? value : [])
      .filter((item) => typeof item === 'string' && item.trim())
      .map((item) => item.trim())
      .slice(0, 4);

  return {
    locations: cleanList(entities?.locations),
    facilities: cleanList(entities?.facilities),
  };
}

async function predictComplaint({ title, description }) {
  const result = await runWarmScript('predict.py', { title, description });

  if (!result) {
    return null;
  }

  if (!CATEGORIES.includes(result.category) || !PRIORITIES.includes(result.priority)) {
    console.warn('AI prediction ignored: unexpected category or priority');
    return null;
  }

  return {
    category: result.category,
    priority: result.priority,
    confidence: typeof result.confidence === 'number' ? result.confidence : null,
    priorityConfidence:
      typeof result.priority_confidence === 'number' ? result.priority_confidence : null,
    modelType: result.model_type || 'unknown',
    entities: cleanEntities(result.entities),
  };
}

module.exports = { predictComplaint };
