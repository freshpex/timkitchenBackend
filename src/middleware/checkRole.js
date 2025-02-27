const { collections } = require('../config/database');
const logger = require('../utils/logger');

/**
 * Middleware to check if a user has admin role
 * Must be used after verifyToken middleware
 */
const checkAdmin = async (req, res, next) => {
  try {
    if (!req.user || !req.user.email) {
      logger.warn('User not authenticated in checkAdmin middleware');
      return res.status(401).json({ 
        success: false, 
        message: 'Authentication required' 
      });
    }

    // Find the user in the database
    const user = await collections.users.findOne({ email: req.user.email });
    
    // Check if user exists and has admin role
    if (!user) {
      logger.warn(`User not found in database: ${req.user.email}`);
      return res.status(403).json({ 
        success: false, 
        message: 'User not registered in the system' 
      });
    }
    
    if (user.role !== 'admin') {
      logger.warn(`Access denied for user: ${req.user.email}, role: ${user.role || 'undefined'}`);
      return res.status(403).json({ 
        success: false, 
        message: 'Access denied: Admin privileges required' 
      });
    }
    
    // Add role to user object
    req.user.role = user.role;
    logger.info(`Admin access granted for: ${req.user.email}`);
    next();
  } catch (error) {
    logger.error(`Error in checkAdmin middleware: ${error.message}`);
    res.status(500).json({ 
      success: false, 
      message: 'Internal server error during role verification' 
    });
  }
};

/**
 * Middleware to load user role if available
 * Does not block non-admin users, just adds role info
 */
const loadUserRole = async (req, res, next) => {
  try {
    if (!req.user || !req.user.email) {
      return next();
    }

    const user = await collections.users.findOne({ email: req.user.email });
    
    if (user) {
      req.user.role = user.role || 'member';
    }
    
    next();
  } catch (error) {
    logger.error(`Error loading user role: ${error.message}`);
    next();
  }
};

module.exports = {
  checkAdmin,
  loadUserRole
};
