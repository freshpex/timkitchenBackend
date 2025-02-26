const admin = require('../config/firebase-admin');
const logger = require('../utils/logger');

const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      logger.warn('No token provided or invalid format');
      return res.status(401).json({ message: 'Unauthorized: No token provided' });
    }

    const token = authHeader.split(' ')[1];
    logger.info('Verifying token');

    try {
      // Check if admin object has the auth method
      if (!admin || !admin.auth || typeof admin.auth !== 'function') {
        logger.error('Firebase Admin SDK not properly initialized');
        return res.status(500).json({ message: 'Authentication service unavailable' });
      }

      const decodedToken = await admin.auth().verifyIdToken(token);
      
      req.user = {
        uid: decodedToken.uid || 'unknown',
        email: decodedToken.email || 'unknown@example.com',
        name: decodedToken.name || 'Unknown User'
      };
      
      logger.info(`Authenticated user: ${req.user.email}`);
      next();
    } catch (error) {
      logger.error(`Token verification failed: ${error.message}`);
      return res.status(401).json({ message: 'Invalid or expired token' });
    }
  } catch (error) {
    logger.error(`Error in verifyToken middleware: ${error.message}`);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = verifyToken;
