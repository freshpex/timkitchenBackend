const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkAdmin } = require('../middleware/checkRole');
const logger = require('../utils/logger');

// Get all orders (admin only)
router.get('/orders', verifyToken, checkAdmin, async (req, res) => {
  try {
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

// Update order status (admin only)
router.patch('/orders/:id/status', verifyToken, checkAdmin, async (req, res) => {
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

router.patch('/orders/:id/payment-status', verifyToken, async (req, res) => {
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
      paymentUpdatedAt: new Date() 
    };
    
    if (becomingPaid) {
      updateData.status = 'preparing';
      logger.info(`Order ${id} status updated to "preparing" after admin marked payment as paid`);
    }

    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );

    if (becomingPaid && order.orderGroupId) {
      await collections.orders.updateMany(
        { orderGroupId: order.orderGroupId },
        { $set: { 
          paymentStatus: 'paid', 
          status: 'preparing',
          paymentUpdatedAt: new Date() 
        }}
      );
      logger.info(`Admin updated all orders in group ${order.orderGroupId} to paid and preparing status`);
    }

    if (becomingPaid) {
      try {
        if (order.orderGroupId) {
          const groupOrders = await collections.orders.find({ orderGroupId: order.orderGroupId }).toArray();
          
          for (const groupOrder of groupOrders) {
            await updateInventoryForPaidOrder(groupOrder);
          }
        } else {
          await updateInventoryForPaidOrder(order);
        }
      } catch (inventoryError) {
        logger.error(`Error updating inventory after admin payment update: ${inventoryError.message}`);
      }
    }

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }

    logger.info(`Payment status updated by admin for order ID: ${id}`);
    res.json({
      success: true,
      message: "Payment status updated successfully"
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

// Get all foods (admin only)
router.get('/foods', verifyToken, checkAdmin, async (req, res) => {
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
    
    if (!role || !['admin', 'member'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Must be either "admin" or "member"'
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
    
    logger.info(`User role updated: ${email} -> ${role} by ${req.user.email}`);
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

module.exports = router;
