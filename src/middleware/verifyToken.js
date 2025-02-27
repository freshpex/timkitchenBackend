const admin = require('../config/firebase-admin');
const logger = require('../utils/logger');
const { collections } = require('../config/database');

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
      
      if (collections.users) {
        try {
          const user = await collections.users.findOne({ email: req.user.email });
          if (user) {
            req.user.role = user.role || 'member';
            logger.info(`User role found: ${req.user.email} (${req.user.role})`);
          } else {
            req.user.role = 'member'; // Default role
            logger.info(`No user record found for: ${req.user.email}, using default role: member`);
          }
        } catch (dbError) {
          // If can't get role info, don't block the request but log the error
          logger.error(`Couldn't get role for user ${req.user.email}: ${dbError.message}`);
        }
      }
      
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
