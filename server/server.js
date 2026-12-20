require('dotenv').config();

const { checkJwtSecret } = require('./config/checkEnv');

const err = checkJwtSecret(process.env);
if (err) {
  console.error(err);
  process.exit(1);
}

const app = require('./app');
const { warmUp } = require('./services/pythonBridge');

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`CampusPulse server is running on http://localhost:${PORT}`);

  warmUp('predict.py');
  warmUp('cv_classify.py');
});