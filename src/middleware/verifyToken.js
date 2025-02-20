const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

const verifyToken = (req, res, next) => {
    try {
        // Log headers for debugging
        logger.info('Auth headers:', req.headers.authorization);
        
        const authHeader = req.headers.authorization;
        const token = req.cookies?.token || (authHeader && authHeader.split(' ')[1]);
        
        if (!token) {
            logger.warn('No token found in request');
            return res.status(401).json({ 
                error: 'Authentication required', 
                message: 'Please log in again'
            });
        }

        jwt.verify(token, process.env.DB_ACCESS_SECRET_TOKEN, (err, decoded) => {
            if (err) {
                if (err.name === 'TokenExpiredError') {
                    return res.status(401).json({ 
                        error: 'Token expired', 
                        message: 'Please log in again'
                    });
                }
                return res.status(401).json({ 
                    error: 'Invalid token', 
                    message: 'Please log in again'
                });
            }

            req.user = decoded;
            next();
        });
    } catch (error) {
        logger.error('Auth error:', error);
        res.status(500).json({ 
            error: 'Authentication failed', 
            message: 'Please try logging in again'
        });
    }
};

module.exports = verifyToken;
