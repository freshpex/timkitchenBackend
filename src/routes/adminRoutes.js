const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkAdmin, checkStaff, logStaffActivity } = require('../middleware/checkRole');
const logger = require('../utils/logger');

// Helper function to generate order reference
const generateOrderReference = () => {
  const timestamp = new Date().getTime().toString().slice(-6);
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `TK${timestamp}${random}`;
};

// Get all orders (all staff)
router.get('/orders', verifyToken, checkStaff, async (req, res) => {
  try {
    // Log the activity
    await logStaffActivity(req, req.user, 'orders_viewed');
    
    const orders = await collections.orders.find().toArray();
    
    res.json({
      success: true,
      count: orders.length,
      orders
    });
  } catch (error) {
    logger.error(`Error fetching all orders: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching orders'
    });
  }
});

// Update order status (all staff)
router.patch('/orders/:id/status', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format'
      });
    }
    
    if (!status || !['pending', 'preparing', 'ready', 'delivered', 'cancelled'].includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid status value'
      });
    }
    
    // Get original order to track changes
    const originalOrder = await collections.orders.findOne({ _id: new ObjectId(id) });
    
    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: { 
        status,
        updatedAt: new Date(),
        updatedBy: req.user.email
      }}
    );
    
    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }
    
    // Log the activity
    await logStaffActivity(req, req.user, 'order_status_updated', {
      orderId: id,
      oldStatus: originalOrder?.status,
      newStatus: status,
      orderDetails: {
        customer: originalOrder?.buyerName,
        item: originalOrder?.foodName,
        totalPrice: originalOrder?.totalPrice
      }
    });
    
    logger.info(`Order status updated: ${id} -> ${status} by ${req.user.email}`);
    res.json({
      success: true,
      message: 'Order status updated successfully'
    });
  } catch (error) {
    logger.error(`Error updating order status: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating order status'
    });
  }
});

router.patch('/orders/:id/payment-status', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus } = req.body;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: "Invalid order ID format"
      });
    }

    const order = await collections.orders.findOne({ _id: new ObjectId(id) });

    if (!order) {
      return res.status(404).json({
        success: false,
        error: "Order not found"
      });
    }

    const becomingPaid = order.paymentStatus !== 'paid' && paymentStatus === 'paid';

    const updateData = { 
      paymentStatus, 
      paymentUpdatedAt: new Date(),
      paymentUpdatedBy: req.user.email
    };
    
    // Automatically update status to preparing if payment status changes to paid
    if (becomingPaid && order.status === 'pending') {
      updateData.status = 'preparing';
      logger.info(`Order ${id} status automatically updated to "preparing" after payment marked as paid`);
    }

    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );

    // Log the activity
    await logStaffActivity(req, req.user, 'order_payment_updated', {
      orderId: id,
      oldPaymentStatus: order?.paymentStatus,
      newPaymentStatus: paymentStatus,
      orderDetails: {
        customer: order?.buyerName,
        item: order?.foodName,
        totalPrice: order?.totalPrice
      }
    });

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }

    logger.info(`Payment status updated for order ID: ${id} by ${req.user.email}`);
    res.json({
      success: true,
      message: "Payment status updated successfully",
      statusUpdated: becomingPaid && order.status === 'pending'
    });
  } catch (error) {
    logger.error('Error updating payment status:', error);
    res.status(500).json({
      success: false,
      error: "Error updating payment status"
    });
  }
});

// Delete any food item (admin only)
router.delete('/foods/:id', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid food ID format'
      });
    }
    
    const result = await collections.foods.deleteOne({
      _id: new ObjectId(id)
    });
    
    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Food item not found'
      });
    }
    
    logger.info(`Food item deleted by admin: ${id}`);
    res.json({
      success: true,
      message: 'Food item deleted successfully'
    });
  } catch (error) {
    logger.error(`Error deleting food item: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting food item'
    });
  }
});

// Get all foods (all staff)
router.get('/foods', verifyToken, checkStaff, async (req, res) => {
  try {
    const foods = await collections.foods.find().toArray();
    
    res.json({
      success: true,
      count: foods.length,
      foods
    });
  } catch (error) {
    logger.error(`Error fetching all foods: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching foods'
    });
  }
});

// Get system statistics (admin only)
router.get('/stats', verifyToken, checkAdmin, async (req, res) => {
  try {
    const foodCount = await collections.foods.countDocuments();
    const orderCount = await collections.orders.countDocuments();
    const userCount = await collections.users.countDocuments();
    
    const recentOrders = await collections.orders
      .find()
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray();
    
    const allOrders = await collections.orders.find().toArray();
    const totalRevenue = allOrders.reduce((sum, order) => {
      return sum + (Number(order.totalPrice) || 0);
    }, 0);
    
    res.json({
      success: true,
      stats: {
        foodCount,
        orderCount,
        userCount,
        totalRevenue,
        recentOrders
      }
    });
  } catch (error) {
    logger.error(`Error getting system stats: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error getting system statistics'
    });
  }
});

// Promote/demote user to different role (admin only)
router.patch('/users/:email/role', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { email } = req.params;
    const { role } = req.body;
    
    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email is required'
      });
    }
    
    const validRoles = ['admin', 'manager', 'chef', 'cashier', 'member'];
    if (!role || !validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: `Invalid role. Must be one of: ${validRoles.join(', ')}`
      });
    }
    
    const result = await collections.users.updateOne(
      { email },
      { $set: { role, updatedAt: new Date() }}
    );
    
    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    const isStaffRole = ['admin', 'manager', 'chef', 'cashier'].includes(role);
    if (isStaffRole) {
      logger.info(`User promoted to staff role: ${email} -> ${role} by ${req.user.email}`);
    } else {
      logger.info(`User demoted to regular member: ${email} by ${req.user.email}`);
    }
    
    res.json({
      success: true,
      message: `User role updated to ${role}`
    });
  } catch (error) {
    logger.error(`Error updating user role: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating user role'
    });
  }
});

// Get all users (admin only)
router.get('/users', verifyToken, checkAdmin, async (req, res) => {
  try {
    const users = await collections.users
      .find()
      .project({ password: 0 })
      .toArray();
    
    res.json({
      success: true,
      users
    });
  } catch (error) {
    logger.error(`Error fetching users list: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching users'
    });
  }
});

// Special route for making a user admin via curl (no auth required - only for initial setup)
// This route should be disabled in production or protected by a secret key
router.post('/setup-admin', async (req, res) => {
  try {
    const { email, secretKey } = req.body;
    
    // Verify the secret key (should match your env variable)
    const validSecretKey = process.env.ADMIN_SETUP_SECRET || 'tim-kitchen-super-secret-key';
    
    if (secretKey !== validSecretKey) {
      return res.status(403).json({
        success: false,
        message: 'Invalid secret key'
      });
    }
    
    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email is required'
      });
    }
    
    console.log(`Setting up admin for email: ${email}`);
    
    // Check if the user exists
    const user = await collections.users.findOne({ email });
    
    if (!user) {
      await collections.users.insertOne({
        email,
        role: 'admin',
        createdAt: new Date(),
        updatedAt: new Date()
      });
      
      logger.warn(`Created new admin user: ${email} via special setup route`);
      return res.json({
        success: true,
        message: 'New admin user created'
      });
    }
    
    // Update existing user to admin
    await collections.users.updateOne(
      { email },
      { $set: { role: 'admin', updatedAt: new Date() }}
    );
    
    logger.warn(`User promoted to admin: ${email} via special setup route`);
    res.json({
      success: true,
      message: 'User has been made an admin'
    });
  } catch (error) {
    logger.error(`Error in setup-admin route: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Failed to set up admin user',
      error: error.message
    });
  }
});

// Get monthly revenue (admin only)
router.get('/monthly-revenue', verifyToken, checkAdmin, async (req, res) => {
  try {
    const orders = await collections.orders.find().toArray();
    
    // Calculate revenue by month
    const monthlyRevenue = {};
    
    orders.forEach(order => {
      if (!order.createdAt || !order.totalPrice) return;
      
      const date = new Date(order.createdAt);
      const year = date.getFullYear();
      const month = date.getMonth() + 1;
      const key = `${year}-${String(month).padStart(2, '0')}`;
      
      if (!monthlyRevenue[key]) {
        monthlyRevenue[key] = 0;
      }
      
      monthlyRevenue[key] += parseFloat(order.totalPrice) || 0;
    });
    
    res.json({
      success: true,
      monthlyRevenue
    });
  } catch (error) {
    logger.error(`Error calculating monthly revenue: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error calculating monthly revenue'
    });
  }
});

// Add manual order (all staff)
router.post('/create-order', verifyToken, checkStaff, async (req, res) => {
  try {
    const orderData = {
      ...req.body,
      createdAt: new Date(),
      createdBy: req.user.email,
      orderReference: generateOrderReference(),
      updatedAt: new Date()
    };
    
    // Modify required fields validation
    const requiredFields = ['buyerName', 'foodId', 'foodName', 'foodPrice', 'quantity', 'phone', 'deliveryLocation', 'paymentStatus', 'paymentMethod', 'status'];
    const missingFields = requiredFields.filter(field => !orderData[field]);
    
    if (missingFields.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Missing required fields: ${missingFields.join(', ')}`
      });
    }
    
    // If email is not provided, use a placeholder
    if (!orderData.email) {
      orderData.email = 'guest@timskitchen.com';
      orderData.userEmail = 'guest@timskitchen.com';
    }
    
    // If address is not provided and location is restaurant, use a default
    if (!orderData.fullAddress && orderData.deliveryLocation === 'restaurant') {
      orderData.fullAddress = 'Dining at restaurant';
    } else if (!orderData.fullAddress) {
      orderData.fullAddress = 'Address not provided';
    }
    
    if (orderData.foodId && orderData.quantity && orderData.paymentStatus === 'paid') {
      try {
        const food = await collections.foods.findOne({ _id: new ObjectId(orderData.foodId) });
        
        if (food) {
          const currentQuantity = parseInt(food.foodQuantity) || 0;
          const orderQuantity = parseInt(orderData.quantity) || 0;
          const newQuantity = Math.max(0, currentQuantity - orderQuantity);
          
          await collections.foods.updateOne(
            { _id: new ObjectId(orderData.foodId) },
            { $set: {
              foodQuantity: newQuantity.toString(),
              updatedAt: new Date(),
              orderCount: (parseInt(food.orderCount) || 0) + 1
            }}
          );
          
          logger.info(`Updated inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity} after manual order`);
        }
      } catch (inventoryError) {
        logger.error(`Error updating inventory during manual order creation: ${inventoryError.message}`);
      }
    }
    
    const result = await collections.orders.insertOne(orderData);
    
    if (!result.insertedId) {
      throw new Error('Failed to create order');
    }
    
    // Get the complete order with generated ID
    const order = await collections.orders.findOne({ _id: result.insertedId });
    
    // Log the activity
    await logStaffActivity(req, req.user, 'order_created', {
      orderId: order._id.toString(),
      customer: orderData.buyerName,
      item: orderData.foodName,
      quantity: orderData.quantity,
      totalPrice: orderData.totalPrice
    });
    
    logger.info(`Manual order created by ${req.user.email} (${req.userRole}) for ${orderData.buyerName}`);
    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      order
    });
    
  } catch (error) {
    logger.error(`Error creating manual order: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error creating order',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Delete user (admin only)
router.delete('/users/:email', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { email } = req.params;
    
    if (email === req.user.email) {
      return res.status(403).json({
        success: false,
        message: 'You cannot delete your own account'
      });
    }
    
    const userExists = await collections.users.findOne({ email });
    
    if (!userExists) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    const result = await collections.users.deleteOne({ email });
    
    if (result.deletedCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'Failed to delete user'
      });
    }
    
    try {
      if (collections.orders) {
        await collections.orders.deleteMany({ userEmail: email });
        logger.info(`Deleted all orders for user: ${email}`);
      }
    } catch (cleanupError) {
      logger.error(`Error cleaning up orders for deleted user: ${cleanupError.message}`);
      // Continue execution - don't fail the whole operation
    }
    
    try {
      if (collections.staffActivity) {
        await collections.staffActivity.deleteMany({ email });
        logger.info(`Deleted all activity logs for user: ${email}`);
      }
    } catch (cleanupError) {
      logger.error(`Error cleaning up activity logs for deleted user: ${cleanupError.message}`);
    }
    
    logger.info(`User deleted: ${email} by admin: ${req.user.email}`);
    
    res.json({
      success: true,
      message: 'User deleted successfully'
    });
  } catch (error) {
    logger.error(`Error deleting user: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting user'
    });
  }
});

module.exports = router;
