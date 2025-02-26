const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

const verifyToken = (req, res, next) => {
    try {
        const token = req.cookies.token || 
                     (req.headers.authorization && req.headers.authorization.split(' ')[1]);

        if (!token) {
            logger.warn('No token provided');
            return res.status(401).json({ message: "No authentication token found" });
        }

        jwt.verify(token, process.env.DB_ACCESS_SECRET_TOKEN, 
            { 
                algorithms: ['HS256']
            }, 
            (err, decoded) => {
            if (err) {
                logger.error('Token verification failed:', err);
                return res.status(401).json({ message: "Invalid or expired token" });
            }
            req.user = decoded;
            next();
        });
    } catch (error) {
        logger.error('Token verification error:', error);
        return res.status(401).json({ message: "Token verification failed" });
    }
};

module.exports = verifyToken;
