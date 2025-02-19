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

router.post('/jwt', (req, res) => {
  const user = req.body;
  const token = jwt.sign(user, process.env.DB_ACCESS_SECRET_TOKEN, { expiresIn: '1h' });
  
  res.cookie('token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 60 * 60 * 1000 // 1 hour
  }).json({ success: true });
});

router.post('/logout', (req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict'
  }).json({ success: true });
});

module.exports = router;
