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
    if (!req.user || !req.user.email) {
      logger.warn('No user in request for staff check');
      return res.status(401).json({
        success: false,
        message: 'Unauthorized'
      });
    }

    const user = await collections.users.findOne({ email: req.user.email });
    if (!user) {
      logger.warn(`User not found in DB for staff check: ${req.user.email}`);
      return res.status(403).json({
        success: false,
        message: 'User not found'
      });
    }

    req.userRole = user.role || 'member';
    
    if (isStaff(user.role)) {
      await logStaffActivity(req, user, 'page_access');
      next();
    } else {
      logger.warn(`Non-staff access attempt: ${req.user.email}, role: ${user.role}`);
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Requires staff privileges'
      });
    }
  } catch (error) {
    logger.error(`Error in checkStaff middleware: ${error.message}`);
    return res.status(500).json({
      success: false,
      message: 'Server error while checking staff role'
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
const logStaffActivity = async (req, user, activityType, details = {}) => {
  try {

    if (!isStaff(user.role)) return;
    
    if (!collections.staffActivity) {
      logger.error('staffActivity collection is not initialized');
      return;
    }
    
    const activity = {
      userId: user._id,
      email: user.email,
      role: user.role,
      staffName: user.name || user.displayName || 'Unknown',
      activityType,
      details: {
        ...details,
        endpoint: req.originalUrl,
        method: req.method,
      },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
      timestamp: new Date()
    };
    
    await collections.staffActivity.insertOne(activity);
    logger.info(`Staff activity logged: ${activityType} by ${user.name || user.email} (${user.role})`);
    
  } catch (error) {
    logger.error(`Error logging staff activity: ${error.message}`);
  }
};

module.exports = {
  checkAdmin,
  checkStaff,
  loadUserRole,
  logStaffActivity,
  isStaff
};
