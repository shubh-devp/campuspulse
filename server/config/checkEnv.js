// Checks required environment variables at startup.
// Returns an error string or null.

function checkJwtSecret(env) {
  if (!env.JWT_SECRET) {
    return 'JWT_SECRET is missing. Set it in .env or the environment.';
  }
  if (env.JWT_SECRET.length < 16) {
    return `JWT_SECRET is too short (${env.JWT_SECRET.length} chars). Use at least 16 characters.`;
  }
  return null;
}

module.exports = { checkJwtSecret };