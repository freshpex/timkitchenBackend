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
    
    const user = await collections.users.findOne({ email: userEmail });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    // Determine if user is admin or manager - they get access to more data
    const isAdminOrManager = user.role === 'admin' || user.role === 'manager';
    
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
      
      // For regular staff, filter activities to only their own
      const emailFilter = isAdminOrManager ? {} : { email: userEmail };
      
      // Fetch sign-ins
      try {
        responseData.activity.signIns = await collections.staffActivity
          .find({ 
            ...emailFilter,
            activityType: 'auth_signin',
            timestamp: { $gte: thirtyDaysAgo }
          })
          .sort({ timestamp: -1 })
          .toArray();
      } catch (err) {
        logger.error(`Error fetching sign-in activity: ${err.message}`);
        responseData.activity.signIns = [];
      }
      
      // Fetch food activities
      try {
        responseData.activity.food = await collections.staffActivity
          .find({ 
            ...emailFilter,
            activityType: 'food_added',
            timestamp: { $gte: thirtyDaysAgo }
          })
          .sort({ timestamp: -1 })
          .toArray();
      } catch (err) {
        logger.error(`Error fetching food activity: ${err.message}`);
        responseData.activity.food = [];
      }
      
      // Fetch order activities
      try {
        responseData.activity.orders = await collections.staffActivity
          .find({ 
            ...emailFilter,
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
      
      // Recent activities
      try {
        responseData.activity.recent = await collections.staffActivity
          .find({ ...emailFilter })
          .sort({ timestamp: -1 })
          .limit(10)
          .toArray();
      } catch (err) {
        logger.error(`Error fetching recent activity: ${err.message}`);
        responseData.activity.recent = [];
      }
      
      // Calculate stats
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

// Get all foods (staff access)
router.get('/foods', verifyToken, checkStaff, async (req, res) => {
  try {
    await logStaffActivity(req, req.user, 'foods_viewed');
    
    const foods = await collections.foods.find().toArray();
    
    res.json({
      success: true,
      count: foods.length,
      foods
    });
  } catch (error) {
    logger.error(`Error fetching foods for staff: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching foods',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Get all orders (staff access) - updated to handle food and drink items
router.get('/orders', verifyToken, checkStaff, async (req, res) => {
  try {
    await logStaffActivity(req, req.user, 'orders_viewed');
    
    const { 
      sort = 'desc',
      itemType,
      status,
      payment,
      date,
      dateStart,
      dateEnd
    } = req.query;
    
    const query = {};
    
    if (itemType === 'food') {
      query.foodId = { $exists: true };
      query.drinkId = { $exists: false };
    } else if (itemType === 'drink') {
      query.drinkId = { $exists: true };
      query.foodId = { $exists: false };
    }
    
    if (status) {
      query.status = status;
    }
    
    if (payment) {
      query.paymentStatus = payment;
    }
    
    if (date) {
      const startDate = new Date(date);
      const endDate = new Date(date);
      endDate.setHours(23, 59, 59, 999);
      
      query.createdAt = { $gte: startDate, $lte: endDate };
    } else if (dateStart || dateEnd) {
      query.createdAt = {};
      
      if (dateStart) {
        const startDate = new Date(dateStart);
        query.createdAt.$gte = startDate;
      }
      
      if (dateEnd) {
        const endDate = new Date(dateEnd);
        endDate.setHours(23, 59, 59, 999);
        query.createdAt.$lte = endDate;
      }
    }
    
    const sortDirection = sort.toLowerCase() === 'asc' ? 1 : -1;
    
    const orders = await collections.orders
      .find(query)
      .sort({ createdAt: sortDirection })
      .toArray();
    
    const foodCount = orders.filter(order => order.foodId && !order.drinkId).length;
    const drinkCount = orders.filter(order => order.drinkId && !order.foodId).length;
    const mixedCount = orders.filter(order => order.foodId && order.drinkId).length;
    
    logger.info(`Staff ${req.user.email} fetched ${orders.length} orders (${foodCount} food, ${drinkCount} drink, ${mixedCount} mixed)`);
    
    res.json({
      success: true,
      count: orders.length,
      stats: {
        foodCount,
        drinkCount,
        mixedCount
      },
      orders
    });
  } catch (error) {
    logger.error(`Error fetching orders for staff: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching orders',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Update order status (staff access)
router.patch('/orders/:id/status', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, paymentStatus } = req.body;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format'
      });
    }
    
    const order = await collections.orders.findOne({ _id: new ObjectId(id) });
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }
    
    const updateFields = {
      updatedAt: new Date(),
      updatedBy: req.user.email
    };
    
    const orderStatusSequence = ['pending', 'preparing', 'ready', 'delivered'];
    const paymentStatusSequence = ['unpaid', 'processing', 'paid'];
    
    if (paymentStatus) {
      if (!['pending', 'paid', 'refunded', 'failed', 'processing'].includes(paymentStatus)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid payment status value'
        });
      }
      
      const oldPaymentStatus = order.paymentStatus || 'unpaid';
      
      const oldIndex = paymentStatusSequence.indexOf(oldPaymentStatus);
      const newIndex = paymentStatusSequence.indexOf(paymentStatus);
      
      if (oldIndex > newIndex) {
        return res.status(400).json({
          success: false,
          message: `Cannot change payment status backward from '${oldPaymentStatus}' to '${paymentStatus}'`
        });
      }
      
      updateFields.paymentStatus = paymentStatus;
      
      if (paymentStatus === 'paid' && oldPaymentStatus !== 'paid') {
        updateFields.status = order.status === 'pending' ? 'preparing' : order.status;
      }
      
      await logStaffActivity(req, req.user, 'order_payment_updated', {
        orderId: id,
        oldPaymentStatus,
        newPaymentStatus: paymentStatus,
        orderDetails: {
          reference: order.orderReference,
          customer: order.buyerName,
          items: order.foodName,
          total: order.totalPrice
        }
      });
    }
    
    if (status || updateFields.status) {
      const newStatus = status || updateFields.status;
      
      if (status && !['pending', 'preparing', 'ready', 'delivered', 'cancelled'].includes(status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid status value'
        });
      }
      
      const oldStatus = order.status || 'pending';
      
      if (oldStatus === 'cancelled') {
        return res.status(400).json({
          success: false,
          message: 'Cannot change status once an order has been cancelled'
        });
      }
      
      if (status !== 'cancelled' && 
          orderStatusSequence.includes(oldStatus) && 
          orderStatusSequence.includes(status)) {
        
        const oldIndex = orderStatusSequence.indexOf(oldStatus);
        const newIndex = orderStatusSequence.indexOf(status);
        
        if (newIndex < oldIndex) {
          return res.status(400).json({
            success: false,
            message: `Cannot change order status backward from '${oldStatus}' to '${status}'`
          });
        }
      }
      
      if (status) updateFields.status = status;
      
      if (oldStatus !== updateFields.status) {
        await logStaffActivity(req, req.user, 'order_status_updated', {
          orderId: id,
          oldStatus,
          newStatus: updateFields.status,
          orderDetails: {
            reference: order.orderReference,
            customer: order.buyerName,
            items: order.foodName,
            total: order.totalPrice
          }
        });
      }
    }
    
    if (Object.keys(updateFields).length <= 2) {
      return res.status(400).json({
        success: false,
        message: 'No valid status or payment status provided'
      });
    }
    
    // Handle inventory updates for both food and drink
    if (paymentStatus === 'paid' && oldPaymentStatus !== 'paid') {
      if (order.foodId) {
        try {
          const food = await collections.foods.findOne({ _id: new ObjectId(order.foodId) });
          
          if (food) {
            const currentQuantity = parseInt(food.foodQuantity) || 0;
            const orderQuantity = parseInt(order.quantity) || 0;
            const newQuantity = Math.max(0, currentQuantity - orderQuantity);
            
            await collections.foods.updateOne(
              { _id: new ObjectId(order.foodId) },
              { $set: {
                foodQuantity: newQuantity.toString(),
                updatedAt: new Date(),
                orderCount: (parseInt(food.orderCount) || 0) + 1
              }}
            );
            
            logger.info(`Updated food inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity}`);
          }
        } catch (inventoryError) {
          logger.error(`Error updating food inventory: ${inventoryError.message}`);
        }
      }
      
      if (order.drinkId) {
        try {
          const drink = await collections.drinks.findOne({ _id: new ObjectId(order.drinkId) });
          
          if (drink) {
            const currentQuantity = parseInt(drink.drinkQuantity) || 0;
            const orderQuantity = parseInt(order.quantity) || 0;
            const newQuantity = Math.max(0, currentQuantity - orderQuantity);
            
            await collections.drinks.updateOne(
              { _id: new ObjectId(order.drinkId) },
              { $set: {
                drinkQuantity: newQuantity.toString(),
                updatedAt: new Date(),
                orderCount: (parseInt(drink.orderCount) || 0) + 1
              }}
            );
            
            logger.info(`Updated drink inventory for ${drink.drinkName}: ${currentQuantity} → ${newQuantity}`);
          }
        } catch (inventoryError) {
          logger.error(`Error updating drink inventory: ${inventoryError.message}`);
        }
      }
    }
    
    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateFields }
    );
    
    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }
    
    logger.info(`Order updated by staff: ${id} by ${req.user.email} (${req.user.role})`);
    res.json({
      success: true,
      message: 'Order updated successfully',
      updates: updateFields
    });
  } catch (error) {
    logger.error(`Error updating order by staff: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating order',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Update order payment status (staff access)
router.patch('/orders/:id/payment-status', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus } = req.body;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format'
      });
    }
    
    const order = await collections.orders.findOne({ _id: new ObjectId(id) });
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }
    
    const updateFields = {
      updatedAt: new Date(),
      updatedBy: req.user.email
    };
    
    const paymentStatusSequence = ['unpaid', 'processing', 'paid'];
    
    if (!['pending', 'paid', 'refunded', 'failed', 'processing'].includes(paymentStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment status value'
      });
    }
    
    const oldPaymentStatus = order.paymentStatus || 'unpaid';
    
    const oldIndex = paymentStatusSequence.indexOf(oldPaymentStatus);
    const newIndex = paymentStatusSequence.indexOf(paymentStatus);
    
    if (oldIndex > newIndex && oldPaymentStatus !== 'processing') {
      return res.status(400).json({
        success: false,
        message: `Cannot change payment status backward from '${oldPaymentStatus}' to '${paymentStatus}'`
      });
    }
    
    updateFields.paymentStatus = paymentStatus;
    
    if (paymentStatus === 'paid' && oldPaymentStatus !== 'paid') {
      updateFields.status = order.status === 'pending' ? 'preparing' : order.status;
    }
    
    await logStaffActivity(req, req.user, 'order_payment_updated', {
      orderId: id,
      oldPaymentStatus,
      newPaymentStatus: paymentStatus,
      orderDetails: {
        reference: order.orderReference,
        customer: order.buyerName,
        items: order.foodName || order.drinkName,
        total: order.totalPrice
      }
    });
    
    // Handle inventory updates for both food and drink
    if (paymentStatus === 'paid' && oldPaymentStatus !== 'paid') {
      if (order.foodId) {
        try {
          const food = await collections.foods.findOne({ _id: new ObjectId(order.foodId) });
          
          if (food) {
            const currentQuantity = parseInt(food.foodQuantity) || 0;
            const orderQuantity = parseInt(order.quantity) || 0;
            const newQuantity = Math.max(0, currentQuantity - orderQuantity);
            
            await collections.foods.updateOne(
              { _id: new ObjectId(order.foodId) },
              { $set: {
                foodQuantity: newQuantity.toString(),
                updatedAt: new Date(),
                orderCount: (parseInt(food.orderCount) || 0) + 1
              }}
            );
            
            logger.info(`Updated food inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity}`);
          }
        } catch (inventoryError) {
          logger.error(`Error updating food inventory: ${inventoryError.message}`);
        }
      }
      
      if (order.drinkId) {
        try {
          const drink = await collections.drinks.findOne({ _id: new ObjectId(order.drinkId) });
          
          if (drink) {
            const currentQuantity = parseInt(drink.drinkQuantity) || 0;
            const orderQuantity = parseInt(order.quantity) || 0;
            const newQuantity = Math.max(0, currentQuantity - orderQuantity);
            
            await collections.drinks.updateOne(
              { _id: new ObjectId(order.drinkId) },
              { $set: {
                drinkQuantity: newQuantity.toString(),
                updatedAt: new Date(),
                orderCount: (parseInt(drink.orderCount) || 0) + 1
              }}
            );
            
            logger.info(`Updated drink inventory for ${drink.drinkName}: ${currentQuantity} → ${newQuantity}`);
          }
        } catch (inventoryError) {
          logger.error(`Error updating drink inventory: ${inventoryError.message}`);
        }
      }
    }
    
    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateFields }
    );
    
    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }
    
    logger.info(`Payment status updated by staff: ${id} -> ${paymentStatus} by ${req.user.email} (${req.user.role})`);
    res.json({
      success: true,
      message: 'Payment status updated successfully',
      updates: updateFields
    });
  } catch (error) {
    logger.error(`Error updating payment status: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating payment status',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Create order (staff access)
router.post('/create-order', verifyToken, checkStaff, async (req, res) => {
  try {
    const { generateOrderReference } = require('../utils/orderUtils');
    
    const orderData = {
      ...req.body,
      createdAt: new Date(),
      createdBy: req.user.email,
      orderReference: generateOrderReference(),
      updatedAt: new Date()
    };
    
    const isFood = !!orderData.foodId;
    const isDrink = !!orderData.drinkId;
    
    let requiredFields = ['buyerName', 'quantity', 'deliveryLocation', 'paymentStatus'];
    
    if (isFood) {
      requiredFields = [...requiredFields, 'foodId', 'foodName', 'foodPrice'];
    }
    
    if (isDrink) {
      requiredFields = [...requiredFields, 'drinkId', 'drinkName', 'drinkPrice'];
    }
    
    if (!isFood && !isDrink) {
      return res.status(400).json({
        success: false,
        message: 'Order must include either food or drink items'
      });
    }
    
    const missingFields = requiredFields.filter(field => !orderData[field]);
    
    if (missingFields.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Missing required fields: ${missingFields.join(', ')}`
      });
    }
    
    if (!orderData.email) {
      orderData.email = 'walk-in@timskitchen.com';
      orderData.userEmail = 'walk-in@timskitchen.com';
    }

    if (!orderData.fullAddress && orderData.deliveryLocation === 'restaurant') {
      orderData.fullAddress = 'Dining at restaurant';
    } else if (!orderData.fullAddress) {
      orderData.fullAddress = 'Address not provided';
    }
    
    if (orderData.paymentStatus === 'paid') {
      if (isFood) {
        await updateFoodInventory(orderData);
      }
      
      if (isDrink) {
        await updateDrinkInventory(orderData);
      }
    }
    
    const result = await collections.orders.insertOne(orderData);
    
    if (!result.insertedId) {
      throw new Error('Failed to create order');
    }
    
    await logStaffActivity(req, req.user, 'order_created', {
      orderId: result.insertedId.toString(),
      orderReference: orderData.orderReference,
      customerName: orderData.buyerName,
      totalAmount: orderData.totalPrice
    });
    
    const order = await collections.orders.findOne({ _id: result.insertedId });
    
    logger.info(`Order created by staff (${req.user.email}) for ${orderData.buyerName}`);
    res.status(201).json({
      success: true,
      message: 'Order created successfully',
      order
    });
    
  } catch (error) {
    logger.error(`Error creating order by staff: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error creating order',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Helper functions for inventory management
async function updateFoodInventory(order) {
  try {
    const food = await collections.foods.findOne({ _id: new ObjectId(order.foodId) });
    
    if (food) {
      const currentQuantity = parseInt(food.foodQuantity) || 0;
      const orderQuantity = parseInt(order.quantity) || 0;
      const newQuantity = Math.max(0, currentQuantity - orderQuantity);
      
      await collections.foods.updateOne(
        { _id: new ObjectId(order.foodId) },
        { $set: {
          foodQuantity: newQuantity.toString(),
          updatedAt: new Date(),
          orderCount: (parseInt(food.orderCount) || 0) + 1
        }}
      );
      
      logger.info(`Updated inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity}`);
    }
  } catch (inventoryError) {
    logger.error(`Error updating food inventory: ${inventoryError.message}`);
    throw inventoryError;
  }
}

async function updateDrinkInventory(order) {
  try {
    const drink = await collections.drinks.findOne({ _id: new ObjectId(order.drinkId) });
    
    if (drink) {
      const currentQuantity = parseInt(drink.drinkQuantity) || 0;
      const orderQuantity = parseInt(order.quantity) || 0;
      const newQuantity = Math.max(0, currentQuantity - orderQuantity);
      
      await collections.drinks.updateOne(
        { _id: new ObjectId(order.drinkId) },
        { $set: {
          drinkQuantity: newQuantity.toString(),
          updatedAt: new Date(),
          orderCount: (parseInt(drink.orderCount) || 0) + 1
        }}
      );
      
      logger.info(`Updated inventory for ${drink.drinkName}: ${currentQuantity} → ${newQuantity}`);
    }
  } catch (inventoryError) {
    logger.error(`Error updating drink inventory: ${inventoryError.message}`);
    throw inventoryError;
  }
}

// Add new routes for admin/manager to access team data
router.get('/team', verifyToken, async (req, res) => {
  try {
    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Admin or manager role required'
      });
    }
    
    const staffUsers = await collections.users
      .find({ role: { $in: ['admin', 'manager', 'chef', 'cashier'] } })
      .project({ password: 0 })
      .toArray();
    
    const staffWithActivity = await Promise.all(staffUsers.map(async (staff) => {
      const lastActivity = await collections.staffActivity
        .find({ email: staff.email })
        .sort({ timestamp: -1 })
        .limit(1)
        .toArray();
      
      return {
        ...staff,
        lastActive: lastActivity.length > 0 ? lastActivity[0].timestamp : null
      };
    }));
    
    res.json({
      success: true,
      staff: staffWithActivity
    });
  } catch (error) {
    logger.error(`Error fetching team data: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching team data'
    });
  }
});

// Get staff members (for managers - similar to admin route but for staff only)
router.get('/members', verifyToken, async (req, res) => {
  try {
    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Only admins and managers can view staff members'
      });
    }
    
    const staffUsers = await collections.users
      .find({ role: { $in: ['admin', 'manager', 'chef', 'cashier'] } })
      .project({ password: 0 })
      .toArray();
    
    // For each staff member, get their last activity
    const staffWithActivity = await Promise.all(staffUsers.map(async (staff) => {
      const lastActivity = await collections.staffActivity
        .find({ email: staff.email })
        .sort({ timestamp: -1 })
        .limit(1)
        .toArray();
      
      return {
        ...staff,
        lastActive: lastActivity.length > 0 ? lastActivity[0].timestamp : null
      };
    }));
    
    res.json({
      success: true,
      users: staffWithActivity
    });
  } catch (error) {
    logger.error(`Error fetching staff members: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching staff members'
    });
  }
});

// Get activity summary for managers
router.get('/activities/summary', verifyToken, async (req, res) => {
  try {
    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user || (user.role !== 'admin' && user.role !== 'manager')) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: Only admins and managers can view activity summaries'
      });
    }
    
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    const ordersCreated = await collections.staffActivity.countDocuments({
      activityType: 'order_created',
      timestamp: { $gte: thirtyDaysAgo }
    });
    
    const foodAdded = await collections.staffActivity.countDocuments({
      activityType: 'food_added',
      timestamp: { $gte: thirtyDaysAgo }
    });
    
    const statusUpdates = await collections.staffActivity.countDocuments({
      $or: [
        { activityType: 'order_status_updated' },
        { activityType: 'order_payment_updated' }
      ],
      timestamp: { $gte: thirtyDaysAgo }
    });
    
    const uniqueUsersPipeline = [
      { 
        $match: { 
          timestamp: { $gte: thirtyDaysAgo } 
        }
      },
      {
        $group: {
          _id: "$email"
        }
      },
      {
        $count: "activeUserCount"
      }
    ];
    
    const uniqueUsersResult = await collections.staffActivity.aggregate(uniqueUsersPipeline).toArray();
    const activeUsersCount = uniqueUsersResult.length > 0 ? uniqueUsersResult[0].activeUserCount : 0;
    
    res.json({
      success: true,
      ordersCreated,
      foodAdded,
      statusUpdates,
      activeUsers: activeUsersCount
    });
  } catch (error) {
    logger.error(`Error fetching activity summary: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching activity summary'
    });
  }
});

module.exports = router;
