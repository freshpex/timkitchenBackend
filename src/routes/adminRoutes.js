const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkAdmin } = require('../middleware/checkRole');
const logger = require('../utils/logger');
const { generateOrderReference } = require('../utils/orderUtils');

// Get all orders (admin only) with filtering and sorting
router.get('/orders', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { 
      sort = 'desc',
      itemType,
      status,
      payment,
      dateStart,
      dateEnd
    } = req.query;
    
    // Build the query
    const query = {};
    
    // Filter by item type if specified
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
    
    if (dateStart || dateEnd) {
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
    
    logger.info(`Admin ${req.user.email} fetched ${orders.length} orders (${foodCount} food, ${drinkCount} drink, ${mixedCount} mixed)`);
    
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
    logger.error(`Error fetching all orders: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching orders',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Update order status (admin only)
router.patch('/orders/:id/status', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    
    if (!ObjectId.isValid(id)) {
      const orderByRef = await collections.orders.findOne({ orderReference: id });
      if (orderByRef) {
        logger.info(`Found order by reference instead of ID: ${id}`);
        return updateOrderStatus(orderByRef._id.toString(), status, req, res);
      }
      
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format and no matching order reference found'
      });
    }
    
    return updateOrderStatus(id, status, req, res);
    
  } catch (error) {
    logger.error(`Error updating order status: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating order status',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Helper function for updating order status
async function updateOrderStatus(id, status, req, res) {
  if (!status || !['pending', 'preparing', 'ready', 'delivered', 'cancelled'].includes(status)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid status value'
    });
  }
  
  try {
    let order = null;
    let lookupMethods = [];
    
    if (ObjectId.isValid(id)) {
      lookupMethods.push('objectId');
      order = await collections.orders.findOne({ _id: new ObjectId(id) });
      if (order) {
        logger.info(`Found order using direct ObjectId: ${id}`);
      }
    }
    
    if (!order) {
      lookupMethods.push('reference');
      order = await collections.orders.findOne({ orderReference: id });
      if (order) {
        logger.info(`Found order using reference: ${id}`);
        id = order._id.toString();
      }
    }
    
    if (!order && ObjectId.isValid(id)) {
      lookupMethods.push('stringId');
      order = await collections.orders.findOne({ _id: id });
      if (order) {
        logger.info(`Found order using string ID: ${id}`);
        id = order._id.toString();
      }
    }
    
    if (!order) {
      logger.warn(`Order not found with ID: ${id}. Lookup methods tried: ${lookupMethods.join(', ')}`);
      return res.status(404).json({
        success: false,
        message: `Order not found with ID: ${id}. Tried: ${lookupMethods.join(', ')}`
      });
    }
    
    const updateId = typeof order._id === 'string' ? new ObjectId(order._id) : order._id;
    
    const result = await collections.orders.updateOne(
      { _id: updateId },
      { $set: { 
        status,
        updatedAt: new Date(),
        updatedBy: req.user.email
      }}
    );
    
    if (result.matchedCount === 0) {
      logger.error(`Update failed: No order matched ID ${id} during update operation`);
      return res.status(404).json({
        success: false,
        message: 'Order not found during update operation'
      });
    }
    
    if (result.modifiedCount === 0) {
      logger.info(`No changes made to order ${id} - status was already ${status}`);
    }
    
    if (status === 'cancelled' && order && order.paymentStatus === 'paid' && order.status !== 'cancelled') {
      if (order.foodId) {
        try {
          const food = await collections.foods.findOne({ _id: new ObjectId(order.foodId) });
          if (food) {
            const currentQuantity = parseInt(food.foodQuantity) || 0;
            const orderQuantity = parseInt(order.quantity) || 0;
            const newQuantity = currentQuantity + orderQuantity;
            
            await collections.foods.updateOne(
              { _id: new ObjectId(order.foodId) },
              { $set: {
                foodQuantity: newQuantity.toString(),
                updatedAt: new Date()
              }}
            );
            
            logger.info(`Restored food inventory for cancelled order: ${food.foodName} (${currentQuantity} → ${newQuantity})`);
          }
        } catch (inventoryError) {
          logger.error(`Error restoring food inventory: ${inventoryError.message}`);
        }
      }
      
      if (order.drinkId) {
        try {
          const drink = await collections.drinks.findOne({ _id: new ObjectId(order.drinkId) });
          if (drink) {
            const currentQuantity = parseInt(drink.drinkQuantity) || 0;
            const orderQuantity = parseInt(order.quantity) || 0;
            const newQuantity = currentQuantity + orderQuantity;
            
            await collections.drinks.updateOne(
              { _id: new ObjectId(order.drinkId) },
              { $set: {
                drinkQuantity: newQuantity.toString(),
                updatedAt: new Date()
              }}
            );
            
            logger.info(`Restored drink inventory for cancelled order: ${drink.drinkName} (${currentQuantity} → ${newQuantity})`);
          }
        } catch (inventoryError) {
          logger.error(`Error restoring drink inventory: ${inventoryError.message}`);
        }
      }
    }
    
    logger.info(`Order status updated: ${id} -> ${status} by ${req.user.email} (Matched: ${result.matchedCount}, Modified: ${result.modifiedCount})`);
    res.json({
      success: true,
      message: 'Order status updated successfully'
    });
  } catch (error) {
    logger.error(`Error in updateOrderStatus: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Server error updating order status',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
}

// Update payment status
router.patch('/orders/:id/payment-status', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus } = req.body;
    
    if (!ObjectId.isValid(id)) {
      const orderByRef = await collections.orders.findOne({ orderReference: id });
      if (orderByRef) {
        logger.info(`Found order by reference instead of ID: ${id}`);
        return updatePaymentStatus(orderByRef._id.toString(), paymentStatus, req, res);
      }
      
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format and no matching order reference found'
      });
    }
    
    return updatePaymentStatus(id, paymentStatus, req, res);
    
  } catch (error) {
    logger.error('Error updating payment status:', error);
    res.status(500).json({
      success: false,
      error: "Error updating payment status"
    });
  }
});

// Helper function for updating payment status
async function updatePaymentStatus(id, paymentStatus, req, res) {
  try {
    let order = null;
    let lookupMethods = [];
    
    if (ObjectId.isValid(id)) {
      lookupMethods.push('objectId');
      order = await collections.orders.findOne({ _id: new ObjectId(id) });
      if (order) {
        logger.info(`Found order using direct ObjectId: ${id}`);
      }
    }
    
    if (!order) {
      lookupMethods.push('reference');
      order = await collections.orders.findOne({ orderReference: id });
      if (order) {
        logger.info(`Found order using reference: ${id}`);
        id = order._id.toString();
      }
    }
    
    if (!order && ObjectId.isValid(id)) {
      lookupMethods.push('stringId');
      order = await collections.orders.findOne({ _id: id });
      if (order) {
        logger.info(`Found order using string ID: ${id}`);
        id = order._id.toString();
      }
    }

    if (!order) {
      logger.warn(`Order not found with ID: ${id}. Lookup methods tried: ${lookupMethods.join(', ')}`);
      return res.status(404).json({
        success: false,
        error: `Order not found with ID: ${id}. Tried: ${lookupMethods.join(', ')}`
      });
    }

    const becomingPaid = order.paymentStatus !== 'paid' && paymentStatus === 'paid';

    const updateData = { 
      paymentStatus, 
      paymentUpdatedAt: new Date(),
      updatedBy: req.user.email,
      updatedAt: new Date()
    };
    
    if (becomingPaid && order.status === 'pending') {
      updateData.status = 'preparing';
      logger.info(`Order ${id} status automatically updated to "preparing" after payment marked as paid`);
    }

    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }
    
    if (becomingPaid) {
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
      
      // Update drink inventory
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

    logger.info(`Payment status updated by admin for order ID: ${id}`);
    res.json({
      success: true,
      message: "Payment status updated successfully",
      statusUpdated: becomingPaid && order.status === 'pending'
    });
  } catch (error) {
    logger.error(`Error in updatePaymentStatus: ${error.message}`);
    res.status(500).json({
      success: false,
      error: "Error updating payment status",
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
}

// Delete order (admin only)
router.delete('/orders/:id', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    logger.info(`Admin ${req.user.email} attempting to delete order with ID: ${id}`);
    
    if (ObjectId.isValid(id)) {
      const order = await collections.orders.findOne({ _id: new ObjectId(id) });
      
      if (order) {
        const result = await collections.orders.deleteOne({ _id: new ObjectId(id) });
        
        if (result.deletedCount === 0) {
          logger.error(`Failed to delete order: ${id} (found but not deleted)`);
          return res.status(500).json({
            success: false,
            message: 'Failed to delete order'
          });
        }
        
        if (order.orderGroupId) {
          const groupResult = await collections.orders.deleteMany({ 
            orderGroupId: order.orderGroupId,
            _id: { $ne: new ObjectId(id) }
          });
          logger.info(`Deleted order group ${order.orderGroupId} - ${groupResult.deletedCount} additional items by admin ${req.user.email}`);
        }
        
        logger.info(`Order ${id} deleted by admin ${req.user.email}`);
        return res.json({
          success: true,
          message: 'Order deleted successfully'
        });
      }
    }
    
    const orderByRef = await collections.orders.findOne({ orderReference: id });
    if (orderByRef) {
      const result = await collections.orders.deleteOne({ _id: orderByRef._id });
      
      if (result.deletedCount === 0) {
        logger.error(`Failed to delete order by reference: ${id} (found but not deleted)`);
        return res.status(500).json({
          success: false,
          message: 'Failed to delete order'
        });
      }
      
      logger.info(`Order deleted by reference number ${id} by admin ${req.user.email}`);
      return res.json({
        success: true,
        message: 'Order deleted successfully'
      });
    }
    
    // Try by orderGroupId
    const groupOrders = await collections.orders.find({ orderGroupId: id }).toArray();
    if (groupOrders.length > 0) {
      const result = await collections.orders.deleteMany({ orderGroupId: id });
      
      if (result.deletedCount === 0) {
        logger.error(`Failed to delete order group: ${id} (found ${groupOrders.length} orders but none deleted)`);
        return res.status(500).json({
          success: false,
          message: 'Failed to delete order group'
        });
      }
      
      logger.info(`Deleted ${result.deletedCount} orders from group ${id} by admin ${req.user.email}`);
      return res.json({
        success: true,
        message: `Order group deleted successfully (${result.deletedCount} orders)`
      });
    }
    
    // If we got here, the order wasn't found by any method
    logger.warn(`Order not found for deletion: ${id} by admin ${req.user.email}`);
    return res.status(404).json({
      success: false,
      message: 'Order not found'
    });
    
  } catch (error) {
    logger.error(`Error deleting order ${req.params.id}: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting order',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Helper function for deleting orders
async function deleteOrder(id, req, res) {
  const order = await collections.orders.findOne({ _id: new ObjectId(id) });
  
  if (!order) {
    return res.status(404).json({
      success: false,
      message: `Order not found with ID: ${id}`
    });
  }
  
  const result = await collections.orders.deleteOne({ _id: new ObjectId(id) });
  
  if (result.deletedCount === 0) {
    return res.status(400).json({
      success: false,
      message: 'Failed to delete order'
    });
  }
  
  // If it was a group order, delete all items in the group
  if (order.orderGroupId) {
    await collections.orders.deleteMany({ orderGroupId: order.orderGroupId });
    logger.info(`Deleted order group ${order.orderGroupId} by admin ${req.user.email}`);
  }
  
  logger.info(`Order ${id} deleted by admin ${req.user.email}`);
  
  res.json({
    success: true,
    message: 'Order deleted successfully'
  });
}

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
    
    if (becomingPaid && order.status === 'pending') {
      updateData.status = 'preparing';
      logger.info(`Order ${id} status automatically updated to "preparing" after payment marked as paid`);
    }

    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }
    
    if (becomingPaid) {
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
      
      // Update drink inventory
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

    logger.info(`Payment status updated by admin for order ID: ${id}`);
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

router.delete('/orders', verifyToken, checkAdmin, async (req, res) => {
  try {
    const totalOrders = await collections.orders.countDocuments();
    
    if (totalOrders === 0) {
      return res.status(404).json({
        success: false,
        message: 'No orders found to delete'
      });
    }
    
    const result = await collections.orders.deleteMany({});
    
    logger.warn(`Admin ${req.user.email} deleted ALL orders (${result.deletedCount} records)`);
    
    res.json({
      success: true,
      message: `All orders deleted successfully (${result.deletedCount} records)`,
      deletedCount: result.deletedCount
    });
  } catch (error) {
    logger.error(`Error deleting all orders: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting orders',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Delete order (admin only)
router.delete('/orders/:id', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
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
    
    const result = await collections.orders.deleteOne({ _id: new ObjectId(id) });
    
    if (result.deletedCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'Failed to delete order'
      });
    }
    
    // If it was a group order, delete all items in the group
    if (order.orderGroupId) {
      await collections.orders.deleteMany({ orderGroupId: order.orderGroupId });
      logger.info(`Deleted order group ${order.orderGroupId} by admin ${req.user.email}`);
    }
    
    logger.info(`Order ${id} deleted by admin ${req.user.email}`);
    
    res.json({
      success: true,
      message: 'Order deleted successfully'
    });
  } catch (error) {
    logger.error(`Error deleting order: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting order',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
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

// Delete any drink item (admin only)
router.delete('/drinks/:id', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid drink ID format'
      });
    }
    
    const result = await collections.drinks.deleteOne({
      _id: new ObjectId(id)
    });
    
    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Drink item not found'
      });
    }
    
    logger.info(`Drink item deleted by admin: ${id}`);
    res.json({
      success: true,
      message: 'Drink item deleted successfully'
    });
  } catch (error) {
    logger.error(`Error deleting drink item: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting drink item'
    });
  }
});

// Get all drinks (admin only)
router.get('/drinks', verifyToken, checkAdmin, async (req, res) => {
  try {
    const drinks = await collections.drinks.find().toArray();
    
    res.json({
      success: true,
      count: drinks.length,
      drinks
    });
  } catch (error) {
    logger.error(`Error fetching all drinks: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching drinks'
    });
  }
});

// Get system statistics (admin only)
router.get('/stats', verifyToken, checkAdmin, async (req, res) => {
  try {
    const foodCount = await collections.foods.countDocuments();
    const drinkCount = await collections.drinks.countDocuments();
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
    
    const foodSales = allOrders
      .filter(order => order.foodId)
      .reduce((sum, order) => sum + (Number(order.totalPrice) || 0), 0);
      
    const drinkSales = allOrders
      .filter(order => order.drinkId)
      .reduce((sum, order) => sum + (Number(order.totalPrice) || 0), 0);
    
    res.json({
      success: true,
      stats: {
        foodCount,
        drinkCount,
        orderCount,
        userCount,
        totalRevenue,
        foodSales, 
        drinkSales,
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
    
    const validSecretKey = process.env.ADMIN_SETUP_SECRET;
    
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

// Add manual order (admin only)
router.post('/create-order', verifyToken, checkAdmin, async (req, res) => {
  try {
    const orderData = {
      ...req.body,
      createdAt: new Date(),
      createdBy: req.user.email,
      orderReference: generateOrderReference(),
      updatedAt: new Date()
    };
    
    const isFood = !!orderData.foodId || !!orderData.foodName;
    const isDrink = !!orderData.drinkId || !!orderData.drinkName;
    
    let requiredFields = ['buyerName', 'quantity', 'deliveryLocation', 'paymentStatus', 'paymentMethod', 'status'];
    
    if (isFood) {
      requiredFields = [...requiredFields, 'foodName', 'foodPrice'];
    } else if (isDrink) {
      requiredFields = [...requiredFields, 'drinkName', 'drinkPrice'];
    } else {
      return res.status(400).json({
        success: false,
        message: 'Order must include either food or drink details'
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
      orderData.email = 'guest@timskitchen.com';
      orderData.userEmail = 'guest@timskitchen.com';
    }
    
    if (!orderData.fullAddress && orderData.deliveryLocation === 'restaurant') {
      orderData.fullAddress = 'Dining at restaurant';
    } else if (!orderData.fullAddress) {
      orderData.fullAddress = 'Address not provided';
    }
    

    if (!orderData.totalPrice) {
      const itemPrice = isFood ? parseFloat(orderData.foodPrice) : parseFloat(orderData.drinkPrice);
      const quantity = parseInt(orderData.quantity);
      orderData.totalPrice = (itemPrice * quantity).toString();
    }
    
    // Update inventory if order is paid
    if (orderData.paymentStatus === 'paid') {
      if (isFood && orderData.foodId) {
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
      } else if (isDrink && orderData.drinkId) {
        try {
          const drink = await collections.drinks.findOne({ _id: new ObjectId(orderData.drinkId) });
          
          if (drink) {
            const currentQuantity = parseInt(drink.drinkQuantity) || 0;
            const orderQuantity = parseInt(orderData.quantity) || 0;
            const newQuantity = Math.max(0, currentQuantity - orderQuantity);
            
            await collections.drinks.updateOne(
              { _id: new ObjectId(orderData.drinkId) },
              { $set: {
                drinkQuantity: newQuantity.toString(),
                updatedAt: new Date(),
                orderCount: (parseInt(drink.orderCount) || 0) + 1
              }}
            );
            
            logger.info(`Updated inventory for ${drink.drinkName}: ${currentQuantity} → ${newQuantity} after manual order`);
          }
        } catch (inventoryError) {
          logger.error(`Error updating inventory during manual order creation: ${inventoryError.message}`);
        }
      }
    }
    
    const result = await collections.orders.insertOne(orderData);
    
    if (!result.insertedId) {
      throw new Error('Failed to create order');
    }
    
    // Get the complete order with generated ID
    const order = await collections.orders.findOne({ _id: result.insertedId });
    
    logger.info(`Manual order created by admin (${req.user.email}) for ${orderData.buyerName}`);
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

// Route for activity summaries
router.get('/activities/summary', verifyToken, checkAdmin, async (req, res) => {
  try {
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

// Get all activity for specific staff member (for managers/admins)
router.get('/staff/:email/activity', verifyToken, async (req, res) => {
  try {
    const { email } = req.params;
    
    const user = await collections.users.findOne({ email: req.user.email });
    if (user.role !== 'admin' && user.role !== 'manager' && req.user.email !== email) {
      return res.status(403).json({
        success: false,
        message: 'Access denied'
      });
    }
    
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    const activity = await collections.staffActivity
      .find({ 
        email,
        timestamp: { $gte: thirtyDaysAgo }
      })
      .sort({ timestamp: -1 })
      .toArray();
    
    res.json({
      success: true,
      email,
      count: activity.length,
      activity
    });
  } catch (error) {
    logger.error(`Error fetching staff activity: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching activity data'
    });
  }
});

// Confirm bank transfer payment
router.post('/confirm-bank-transfer/:orderId', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { orderId } = req.params;
    
    if (!ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid order ID format'
      });
    }
    
    // Record the payment confirmation
    await collections.payments.insertOne({
      orderId,
      confirmedBy: req.user.email,
      method: 'bank_transfer',
      status: 'confirmed',
      amount: req.body.amount,
      bankReference: req.body.bankReference,
      notes: req.body.notes,
      confirmedAt: new Date()
    });
    
    // Update the order status
    let orderFilter = { _id: new ObjectId(orderId) };
    let order = await collections.orders.findOne(orderFilter);
    
    // If order not found by ID, try to find by group ID
    if (!order) {
      orderFilter = { orderGroupId: orderId };
      const groupOrders = await collections.orders.find(orderFilter).toArray();
      if (groupOrders.length > 0) {
        order = groupOrders[0];
      }
    }
    
    if (!order) {
      return res.status(404).json({
        success: false,
        message: 'Order not found'
      });
    }
    
    // Update all orders in the group if it's a group order
    if (order.orderGroupId) {
      await collections.orders.updateMany(
        { orderGroupId: order.orderGroupId },
        { 
          $set: { 
            paymentStatus: 'paid',
            status: order.status === 'pending' ? 'preparing' : order.status,
            paymentUpdatedAt: new Date(),
            updatedAt: new Date(),
            updatedBy: req.user.email
          }
        }
      );
      
      logger.info(`Bank transfer payment confirmed for order group ${order.orderGroupId} by admin ${req.user.email}`);
    } else {
      await collections.orders.updateOne(
        { _id: new ObjectId(orderId) },
        { 
          $set: { 
            paymentStatus: 'paid',
            status: order.status === 'pending' ? 'preparing' : order.status,
            paymentUpdatedAt: new Date(),
            updatedAt: new Date(),
            updatedBy: req.user.email
          }
        }
      );
      
      logger.info(`Bank transfer payment confirmed for order ${orderId} by admin ${req.user.email}`);
    }
    
    res.json({
      success: true,
      message: 'Bank transfer payment confirmed successfully'
    });
  } catch (error) {
    logger.error(`Error confirming bank transfer: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error confirming bank transfer payment'
    });
  }
});

module.exports = router;
