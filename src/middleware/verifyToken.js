const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

const verifyToken = (req, res, next) => {
    try {
        const token = req.cookies?.token || req.headers?.authorization?.split(' ')[1];
        
        if (!token) {
            logger.warn('No token provided');
            return res.status(401).json({ error: 'Unauthorized: No token provided' });
        }

        jwt.verify(token, process.env.DB_ACCESS_SECRET_TOKEN, (err, decoded) => {
            if (err) {
                logger.error('Token verification failed:', err);
                return res.status(401).json({ error: 'Unauthorized: Invalid token' });
            }

            req.user = decoded;
            logger.info(`Authenticated user: ${decoded.email}`);
            next();
        });
    } catch (error) {
        logger.error('Token verification error:', error);
        res.status(401).json({ error: 'Unauthorized: Token verification failed' });
    }
};

module.exports = verifyToken;
