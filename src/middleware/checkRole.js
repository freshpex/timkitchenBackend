const logger = require('../utils/logger');
const { collections } = require('../config/database');

// Load user role from database
const loadUserRole = async (req, res, next) => {
  try {
    if (!req.user || !req.user.email) {
      logger.warn('No user info in request');
      return res.status(401).json({ message: 'Authentication required' });
    }

    const user = await collections.users.findOne({ email: req.user.email });
    
    if (user) {
      req.user.role = user.role || 'member';
      logger.info(`User role loaded: ${req.user.email} (${req.user.role})`);
    } else {
      req.user.role = 'member';
      logger.info(`No role found for user: ${req.user.email}, using default: member`);
    }
    
    next();
  } catch (error) {
    logger.error(`Error loading user role: ${error.message}`);
    next();
  }
};

// Check if user is admin
const checkAdmin = async (req, res, next) => {
  try {

    if (req.user && req.user.role) {
      if (req.user.role === 'admin') {
        return next();
      }
      return res.status(403).json({ message: 'Admin access required' });
    }
    
    if (!req.user || !req.user.email) {
      logger.warn('No user info in request');
      return res.status(401).json({ message: 'Authentication required' });
    }

    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user || user.role !== 'admin') {
      logger.warn(`Non-admin access attempt: ${req.user.email}`);
      return res.status(403).json({ message: 'Admin access required' });
    }

    logger.info(`Admin access granted: ${req.user.email}`);
    next();
  } catch (error) {
    logger.error(`Error checking admin role: ${error.message}`);
    res.status(500).json({ message: 'Error checking permissions' });
  }
};

module.exports = {
  loadUserRole,
  checkAdmin
};
