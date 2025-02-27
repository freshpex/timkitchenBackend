const { collections } = require('../config/database');
const logger = require('../utils/logger');

const loadUserRole = async (req, res, next) => {
  try {
    if (!req.user || !req.user.email) {
      return res.status(401).json({
        success: false,
        message: 'Unauthorized: User not authenticated'
      });
    }

    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user) {
      logger.warn(`User not found in database: ${req.user.email}`);
      return res.status(404).json({
        success: false,
        message: 'User not found in database'
      });
    }
    

    req.user.role = user.role || 'member';
    next();
  } catch (error) {
    logger.error(`Error loading user role: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

// Check if user is admin
const checkAdmin = async (req, res, next) => {
  try {

    if (!req.user || !req.user.role) {
      const user = await collections.users.findOne({ email: req.user.email });
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }
      req.user.role = user.role || 'member';
    }

    if (req.user.role !== 'admin') {
      logger.warn(`Unauthorized admin access attempt by: ${req.user.email}`);
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Admin access required'
      });
    }
    
    next();
  } catch (error) {
    logger.error(`Error checking admin role: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

module.exports = {
  loadUserRole,
  checkAdmin
};
