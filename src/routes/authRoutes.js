const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');

router.post('/test-token', (req, res) => {
  try {
    const token = jwt.sign(
      { test: 'data' },
      process.env.DB_ACCESS_SECRET_TOKEN,
      { expiresIn: '1h' }
    );
    res.json({ success: true, token });
  } catch (error) {
    res.status(500).json({ error: 'Token generation failed' });
  }
});

module.exports = router;
