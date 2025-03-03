const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkStaff, logStaffActivity } = require('../middleware/checkRole');
const logger = require('../utils/logger');

// Get staff dashboard data
router.get('/dashboard', verifyToken, checkStaff, async (req, res) => {
  try {
    const userEmail = req.user.email;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    try {
      await logStaffActivity(req, req.user, 'dashboard_access');
    } catch (logError) {
      logger.warn(`Failed to log dashboard access: ${logError.message}`);
    }
    
    // Check for user
    const user = await collections.users.findOne({ email: userEmail });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    const responseData = {
      success: true,
      user: {
        name: user.name || user.displayName,
        email: user.email,
        role: user.role,
        since: user.createdAt
      },
      today: {
        signIns: 0,
        foodAdded: 0,
        ordersCreated: 0,
        ordersUpdated: 0
      },
      totals: {
        signIns: 0,
        foodAdded: 0,
        ordersCreated: 0,
        ordersUpdated: 0
      },
      activity: {
        recent: [],
        signIns: [],
        food: [],
        orders: []
      }
    };
    
    if (collections.staffActivity) {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      
      try {
        responseData.activity.signIns = await collections.staffActivity
          .find({ 
            email: userEmail, 
            activityType: 'auth_signin',
            timestamp: { $gte: thirtyDaysAgo }
          })
          .sort({ timestamp: -1 })
          .toArray();
      } catch (err) {
        logger.error(`Error fetching sign-in activity: ${err.message}`);
        responseData.activity.signIns = [];
      }
      
      try {
        responseData.activity.food = await collections.staffActivity
          .find({ 
            email: userEmail, 
            activityType: 'food_added',
            timestamp: { $gte: thirtyDaysAgo }
          })
          .sort({ timestamp: -1 })
          .toArray();
      } catch (err) {
        logger.error(`Error fetching food activity: ${err.message}`);
        responseData.activity.food = [];
      }
      
      try {
        responseData.activity.orders = await collections.staffActivity
          .find({ 
            email: userEmail, 
            $or: [
              { activityType: 'order_created' },
              { activityType: 'order_status_updated' },
              { activityType: 'order_payment_updated' }
            ],
            timestamp: { $gte: thirtyDaysAgo }
          })
          .sort({ timestamp: -1 })
          .toArray();
      } catch (err) {
        logger.error(`Error fetching order activity: ${err.message}`);
        responseData.activity.orders = [];
      }
      
      try {
        responseData.activity.recent = await collections.staffActivity
          .find({ email: userEmail })
          .sort({ timestamp: -1 })
          .limit(10)
          .toArray();
      } catch (err) {
        logger.error(`Error fetching recent activity: ${err.message}`);
        responseData.activity.recent = [];
      }
      
      // Calculate count metrics
      responseData.today.signIns = responseData.activity.signIns.filter(
        a => new Date(a.timestamp) >= today
      ).length;
      
      responseData.today.foodAdded = responseData.activity.food.filter(
        a => new Date(a.timestamp) >= today
      ).length;
      
      responseData.today.ordersCreated = responseData.activity.orders.filter(
        a => a.activityType === 'order_created' && new Date(a.timestamp) >= today
      ).length;
      
      responseData.today.ordersUpdated = responseData.activity.orders.filter(
        a => (a.activityType === 'order_status_updated' || a.activityType === 'order_payment_updated') 
              && new Date(a.timestamp) >= today
      ).length;
      
      responseData.totals.signIns = responseData.activity.signIns.length;
      responseData.totals.foodAdded = responseData.activity.food.length;
      responseData.totals.ordersCreated = responseData.activity.orders.filter(a => a.activityType === 'order_created').length;
      responseData.totals.ordersUpdated = responseData.activity.orders.filter(a => a.activityType === 'order_status_updated' || a.activityType === 'order_payment_updated').length;
    }
    
    res.json(responseData);
  } catch (error) {
    logger.error(`Error fetching staff dashboard: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching dashboard data',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Record staff sign-in
router.post('/signin-record', verifyToken, async (req, res) => {
  try {
    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    // Only record for staff members
    if (['admin', 'manager', 'chef', 'cashier'].includes(user.role)) {
      await logStaffActivity(req, user, 'auth_signin');
      
      await collections.users.updateOne(
        { email: req.user.email },
        { $set: { lastSignIn: new Date() } }
      );
    }
    
    res.json({
      success: true,
      message: 'Sign-in recorded'
    });
  } catch (error) {
    logger.error(`Error recording staff sign-in: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error recording sign-in'
    });
  }
});

// Record staff sign-out
router.post('/signout-record', verifyToken, async (req, res) => {
  try {
    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    if (['admin', 'manager', 'chef', 'cashier'].includes(user.role)) {
      await logStaffActivity(req, user, 'auth_signout');
      
      await collections.users.updateOne(
        { email: req.user.email },
        { $set: { lastSignOut: new Date() } }
      );
    }
    
    res.json({
      success: true,
      message: 'Sign-out recorded'
    });
  } catch (error) {
    logger.error(`Error recording staff sign-out: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error recording sign-out'
    });
  }
});

// Get all staff activity by date range
router.get('/activity', verifyToken, checkStaff, async (req, res) => {
  try {
    const { startDate, endDate, type } = req.query;
    const userEmail = req.user.email;
    
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);
    
    const start = startDate ? new Date(startDate) : new Date(end);
    start.setDate(start.getDate() - 7);
    start.setHours(0, 0, 0, 0);
    
    const query = { 
      email: userEmail,
      timestamp: { $gte: start, $lte: end }
    };
    
    if (type) {
      query.activityType = type;
    }
    
    const activities = await collections.staffActivity
      .find(query)
      .sort({ timestamp: -1 })
      .toArray();
    
    res.json({
      success: true,
      dateRange: {
        start: start.toISOString(),
        end: end.toISOString()
      },
      count: activities.length,
      activities
    });
    
  } catch (error) {
    logger.error(`Error fetching staff activity: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching activity data'
    });
  }
});

module.exports = router;
