const express = require('express');

const router = express.Router();

//to confirm the backend is on
router.get('/', (req, res) => {
  res.json({
    status: 'ok',
    message: 'CampusPulse backend is running',
    timestamp: new Date().toISOString(),
  });
});

module.exports = router;
