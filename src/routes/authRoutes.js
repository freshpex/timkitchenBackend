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
    try {
        const user = req.body;
        if (!user.email) {
            return res.status(400).json({ 
                success: false, 
                error: 'Email is required' 
            });
        }

        const token = jwt.sign(
            { email: user.email }, 
            process.env.DB_ACCESS_SECRET_TOKEN,
            { 
                expiresIn: '1h',
                algorithm: 'HS256'
            }
        );

        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'strict',
            maxAge: 60 * 60 * 1000
        }).json({
            success: true,
            token
        });
    } catch (error) {
        console.error('JWT creation error:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

router.post('/logout', (req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict'
  }).json({ success: true });
});

module.exports = router;
