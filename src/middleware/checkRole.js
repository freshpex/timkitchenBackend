const logger = require('../utils/logger');
const { collections } = require('../config/database');

const isStaff = (role) => {
  const staffRoles = ['admin', 'manager', 'chef', 'cashier'];
  return staffRoles.includes(role);
};

const checkAdmin = async (req, res, next) => {
  try {
    if (!req.user || !req.user.email) {
      logger.warn('No user in request for admin check');
      return res.status(401).json({
        success: false,
        message: 'Unauthorized'
      });
    }

    const user = await collections.users.findOne({ email: req.user.email });
    if (!user) {
      logger.warn(`User not found in DB for admin check: ${req.user.email}`);
      return res.status(403).json({
        success: false,
        message: 'User not found'
      });
    }

    req.userRole = user.role || 'member';
    
    if (user.role === 'admin') {
      next();
    } else {
      logger.warn(`Non-admin access attempt: ${req.user.email}, role: ${user.role}`);
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Requires admin role'
      });
    }
  } catch (error) {
    logger.error(`Error in checkAdmin middleware: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: 'Server error while checking admin role'
    });
  }
};

const checkStaff = async (req, res, next) => {
  try {
    const staffRoles = ['admin', 'manager', 'chef', 'cashier'];
    
    if (!req.user || !req.user.email) {
      logger.warn('Staff route accessed without user information');
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user) {
      logger.warn(`User not found in database: ${req.user.email}`);
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    if (!staffRoles.includes(user.role)) {
      logger.warn(`Non-staff access attempt: ${user.email}, role: ${user.role}`);
      return res.status(403).json({
        success: false,
        message: 'Access denied. Staff permissions required.'
      });
    }

    // Make user role available to the next middleware
    req.user.role = user.role;
    logger.info(`Staff access granted: ${user.email} (${user.role})`);
    
    next();
  } catch (error) {
    logger.error(`Staff authorization error: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Server error during authorization'
    });
  }
};

const loadUserRole = async (req, res, next) => {
  try {
    if (!req.user || !req.user.email) {
      logger.warn('No user in request for role loading');
      return res.status(401).json({
        success: false,
        message: 'Unauthorized'
      });
    }

    const user = await collections.users.findOne({ email: req.user.email });
    if (user) {
      req.userRole = user.role || 'member';
      req.user.role = user.role || 'member';
    } else {
      req.userRole = 'member';
      req.user.role = 'member';
    }
    
    next();
  } catch (error) {
    logger.error(`Error in loadUserRole middleware: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: 'Server error while loading user role'
    });
  }
};

// Helper function to log staff activities
const logStaffActivity = async (req, user, activityType, details = null) => {
  try {
    if (!collections.staffActivity) return;
    
    const activityData = {
      email: user.email,
      role: user.role || 'unknown',
      activityType,
      timestamp: new Date(),
      ipAddress: req.ip || 'unknown',
      userAgent: req.headers['user-agent'] || 'unknown',
      isDeletionRecord: activityType.includes('_deleted')
    };
    
    if (details) {
      activityData.details = details;
    }
    
    await collections.staffActivity.insertOne(activityData);
  } catch (error) {
    console.error(`Error logging staff activity: ${error.message}`);
  }
};

module.exports = {
  checkAdmin,
  checkStaff,
  loadUserRole,
  logStaffActivity,
  isStaff
};
