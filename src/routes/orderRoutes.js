const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const logger = require('../utils/logger');
const { ObjectId } = require('mongodb');
const { generateOrderReference } = require('../utils/orderUtils');

/**
 * Updates inventory for a food item after payment
 */
async function updateFoodInventory(item) {
  try {
    if (!item.foodId || !item.quantity) {
      logger.warn(`Cannot update food inventory: missing foodId or quantity`);
      return;
    }

    const food = await collections.foods.findOne({ _id: new ObjectId(item.foodId) });
    
    if (!food) {
      logger.warn(`Food item ${item.foodId} not found when updating inventory`);
      return;
    }
    
    const currentQuantity = parseInt(food.foodQuantity) || 0;
    const orderQuantity = parseInt(item.quantity) || 0;
    const newQuantity = Math.max(0, currentQuantity - orderQuantity);
    
    await collections.foods.updateOne(
      { _id: new ObjectId(item.foodId) },
      { $set: {
        foodQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        orderCount: (parseInt(food.orderCount) || 0) + 1
      }}
    );
    
    logger.info(`Updated food inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity}`);
    
    if (newQuantity <= 5) {
      logger.warn(`Low stock alert: ${food.foodName} has only ${newQuantity} items remaining`);
    }
    
  } catch (error) {
    logger.error(`Error updating food inventory: ${error.message}`);
    throw error;
  }
}

/**
 * Updates inventory for a drink item after payment
 */
async function updateDrinkInventory(item) {
  try {
    if (!item.drinkId || !item.quantity) {
      logger.warn(`Cannot update drink inventory: missing drinkId or quantity`);
      return;
    }

    const drink = await collections.drinks.findOne({ _id: new ObjectId(item.drinkId) });
    
    if (!drink) {
      logger.warn(`Drink item ${item.drinkId} not found when updating inventory`);
      return;
    }
    
    const currentQuantity = parseInt(drink.drinkQuantity) || 0;
    const orderQuantity = parseInt(item.quantity) || 0;
    const newQuantity = Math.max(0, currentQuantity - orderQuantity);
    
    await collections.drinks.updateOne(
      { _id: new ObjectId(item.drinkId) },
      { $set: {
        drinkQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        orderCount: (parseInt(drink.orderCount) || 0) + 1
      }}
    );
    
    logger.info(`Updated drink inventory for ${drink.drinkName}: ${currentQuantity} → ${newQuantity}`);
    
    // Alert for low stock
    if (newQuantity <= 5) {
      logger.warn(`Low stock alert: ${drink.drinkName} has only ${newQuantity} items remaining`);
    }
    
  } catch (error) {
    logger.error(`Error updating drink inventory: ${error.message}`);
    throw error;
  }
}

/**
 * Detects if an item is a food or drink and updates inventory accordingly
 */
async function updateInventory(item) {
  if (item.foodId) {
    await updateFoodInventory(item);
  } else if (item.drinkId) {
    await updateDrinkInventory(item);
  } else {
    logger.warn(`Cannot determine item type for inventory update: ${JSON.stringify(item)}`);
  }
}

/**
 * Unified purchase endpoint that handles both food and drink items
 */
router.post('/purchase', verifyToken, async (req, res) => {
  try {
    const itemType = req.body.foodId ? 'food' : req.body.drinkId ? 'drink' : 'item';
    const orderReference = generateOrderReference(itemType);
    
    const isPaid = req.body.paymentStatus === 'paid';
    
    const order = {
      ...req.body,
      orderReference,
      createdAt: new Date(),
      status: isPaid ? 'preparing' : 'pending',
      paymentStatus: req.body.paymentStatus || 'unpaid'
    };
    
    const result = await collections.orders.insertOne(order);
    
    // Update inventory if order is paid
    if (isPaid) {
      try {
        await updateInventory(order);
      } catch (inventoryError) {
        logger.error(`Error updating inventory: ${inventoryError.message}`);
      }
    }
    
    logger.info(`Single order created with reference: ${orderReference}`);
    res.status(201).json({
      success: true,
      orderId: result.insertedId,
      orderReference: orderReference
    });
  } catch (error) {
    logger.error('Error creating purchase order:', error);
    res.status(500).json({ 
      success: false,
      error: "Error creating purchase order" 
    });
  }
});

/**
 * For backward compatibility - redirects to unified purchase endpoint
 */
router.post('/purchaseFood', verifyToken, (req, res) => {
  router.handle(req, res, '/purchase');
});

/**
 * For backward compatibility - redirects to unified purchase endpoint
 */
router.post('/purchaseDrink', verifyToken, (req, res) => {
  router.handle(req, res, '/purchase');
});

/**
 * Update payment status for an order
 */
router.patch('/orders/:id/payment', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus, transactionRef } = req.body;
    
    logger.info(`Updating payment status for order ${id}: ${paymentStatus}, transaction ref: ${transactionRef}`);
    
    if (!ObjectId.isValid(id)) {
      logger.error(`Invalid order ID format: ${id}`);
      return res.status(400).json({
        success: false,
        error: "Invalid order ID format"
      });
    }

    const order = await collections.orders.findOne({ _id: new ObjectId(id) });

    if (!order) {
      logger.error(`Order not found: ${id}`);
      return res.status(404).json({
        success: false,
        error: "Order not found"
      });
    }

    if (order.userEmail !== req.user.email && req.user.role !== 'admin') {
      logger.warn(`Unauthorized payment update attempt for ${id} by ${req.user.email}`);
      return res.status(403).json({
        success: false,
        error: "Unauthorized: You can only update your own orders"
      });
    }

    const becomingPaid = order.paymentStatus !== 'paid' && paymentStatus === 'paid';
    
    const updateData = { 
      paymentStatus, 
      transactionRef,
      paymentUpdatedAt: new Date() 
    };

    if (becomingPaid) {
      updateData.status = 'preparing';
      logger.info(`Order ${id} status updated to "preparing" after successful payment`);
    }

    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );

    // If this is part of a group order, update all items in the group
    if (becomingPaid && order.orderGroupId) {
      logger.info(`Updating all orders in group ${order.orderGroupId} to paid status`);
      
      await collections.orders.updateMany(
        { orderGroupId: order.orderGroupId },
        { $set: { 
          paymentStatus: 'paid', 
          status: 'preparing',
          paymentUpdatedAt: new Date(),
          transactionRef: transactionRef
        }}
      );
      
      logger.info(`Updated all orders in group ${order.orderGroupId} to paid and preparing status`);
    }

    if (becomingPaid) {
      try {
        if (order.orderGroupId) {
          const groupOrders = await collections.orders.find({ orderGroupId: order.orderGroupId }).toArray();
          
          logger.info(`Updating inventory for ${groupOrders.length} items in order group ${order.orderGroupId}`);
          
          for (const groupOrder of groupOrders) {
            await updateInventory(groupOrder);
          }
        } else {
          logger.info(`Updating inventory for single order ${id}`);
          await updateInventory(order);
        }
        
        logger.info(`Inventory updates completed successfully for order ${id}`);
      } catch (inventoryError) {
        logger.error(`Error updating inventory after payment: ${inventoryError.message}`);
      }
    }

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }

    logger.info(`Payment status successfully updated for order ID: ${id} to ${paymentStatus}`);
    res.json({
      success: true,
      message: "Payment status and order details updated successfully"
    });
  } catch (error) {
    logger.error(`Error updating payment status for order: ${error.message}`);
    res.status(500).json({
      success: false,
      error: "Error updating payment status"
    });
  }
});

/**
 * Delete an order
 */
router.delete('/orders/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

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

    if (order.userEmail !== req.user.email && req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        error: "Unauthorized: You can only delete your own orders"
      });
    }

    const result = await collections.orders.deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "Failed to delete order"
      });
    }

    logger.info(`Order deleted successfully: ${id}`);
    res.json({
      success: true,
      message: "Order deleted successfully"
    });
  } catch (error) {
    logger.error('Error deleting order:', error);
    res.status(500).json({
      success: false,
      error: "Error deleting order"
    });
  }
});

/**
 * Process a bulk order with mixed food and drink items
 */
router.post('/bulk-order', async (req, res) => {
  try {
    const { 
      items, 
      deliveryLocation, 
      deliveryFee, 
      fullAddress, 
      subtotal,
      total,
      paymentMethod,
      paymentStatus,
      transactionRef,
      buyerName,
      email,
      userEmail,
      phone,
      date
    } = req.body;
    
    logger.info(`Received bulk order: ${JSON.stringify({
      itemCount: items?.length,
      deliveryLocation,
      paymentMethod,
      paymentStatus
    }, null, 2)}`);
    
    // Validate input
    if (!phone) {
      logger.warn('Bulk order rejected: Missing phone number');
      return res.status(400).json({
        success: false,
        error: "Phone number is required for delivery coordination"
      });
    }
    
    const phoneRegex = /^\+?[0-9\s\-()]{7,15}$/;
    if (!phoneRegex.test(phone)) {
      logger.warn(`Bulk order rejected: Invalid phone number format: ${phone}`);
      return res.status(400).json({
        success: false,
        error: "Invalid phone number format"
      });
    }
    
    if (!items || !Array.isArray(items) || items.length === 0) {
      logger.warn('Bulk order rejected: No items provided');
      return res.status(400).json({
        success: false,
        error: "No items provided for order"
      });
    }
    
    if (!deliveryLocation || !fullAddress) {
      logger.warn('Bulk order rejected: Missing delivery information');
      return res.status(400).json({
        success: false,
        error: "Delivery information is required"
      });
    }

    const invalidItems = items.filter(item => {
      const isFood = item.foodId || item.itemType === 'food';
      const isDrink = item.drinkId || item.itemType === 'drink';
      
      if (!item.quantity || !item.price || !item.totalPrice) {
        return true;
      }
      
      if (isFood && (!item.foodId || !item.foodName)) {
        return true;
      }
      
      if (isDrink && (!item.drinkId || !item.drinkName)) {
        return true;
      }
      
      return !isFood && !isDrink;
    });
    
    if (invalidItems.length > 0) {
      logger.warn(`Bulk order rejected: Invalid items: ${JSON.stringify(invalidItems)}`);
      return res.status(400).json({
        success: false,
        error: "One or more items are missing required fields",
        invalidItems
      });
    }
    
    const orderGroupId = new ObjectId();
    const orderReference = generateOrderReference('bulk');
    
    const isPaid = paymentStatus === 'paid';
    const initialStatus = isPaid ? 'preparing' : 'pending';
    
    const orderPromises = items.map(item => {
      const orderData = {
        quantity: item.quantity,
        totalPrice: item.totalPrice,
        deliveryLocation,
        deliveryFee: parseFloat(deliveryFee) / items.length,
        fullAddress,
        buyerName,
        email,
        userEmail,
        phone,
        date,
        orderReference,
        orderGroupId: orderGroupId.toString(),
        createdAt: new Date(),
        status: initialStatus,
        paymentStatus: paymentStatus || 'unpaid',
        paymentMethod: paymentMethod || 'online',
        transactionRef: transactionRef || null,
      };
      
      if (item.foodId || item.itemType === 'food') {
        orderData.foodId = item.foodId;
        orderData.foodName = item.foodName;
        orderData.foodPrice = item.price;
        orderData.foodImage = item.foodImage;
      } else if (item.drinkId || item.itemType === 'drink') {
        orderData.drinkId = item.drinkId;
        orderData.drinkName = item.drinkName;
        orderData.drinkPrice = item.price;
        orderData.drinkImage = item.drinkImage;
      }
      
      return collections.orders.insertOne(orderData);
    });
    
    await Promise.all(orderPromises);
    
    if (isPaid) {
      logger.info(`Paid order. Updating inventory for ${items.length} items`);
      
      for (const item of items) {
        try {
          await updateInventory(item);
        } catch (inventoryError) {
          logger.error(`Error updating inventory: ${inventoryError.message}`);
        }
      }
    }
    
    logger.info(`Bulk order created with ${items.length} items. Group ID: ${orderGroupId}, Reference: ${orderReference}`);
    res.status(201).json({
      success: true,
      orderId: orderGroupId,
      orderReference: orderReference,
      message: `Successfully placed ${items.length} orders`,
    });
    
  } catch (error) {
    logger.error('Error creating bulk order:', error);
    res.status(500).json({
      success: false,
      error: "Failed to create bulk order",
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * Track an order by reference, transaction ID, or order ID
 */
router.get('/order/track', async (req, res) => {
  try {
    const { reference } = req.query;
    logger.info(`Tracking order with reference: ${reference}`);
    
    if (!reference) {
      return res.status(400).json({
        success: false,
        error: 'Order reference is required'
      });
    }
    
    let order = null;
    let orderItems = [];
    
    order = await collections.orders.findOne({
      orderReference: reference
    });
    
    if (order) {
      logger.info(`Order found by orderReference: ${reference}`);
      if (order.orderGroupId) {
        orderItems = await collections.orders.find({
          orderGroupId: order.orderGroupId
        }).toArray();
      }
    }
    
    if (!order) {
      order = await collections.orders.findOne({
        transactionRef: reference
      });
      
      if (order) {
        logger.info(`Order found by transactionRef: ${reference}`);
        if (order.orderGroupId) {
          orderItems = await collections.orders.find({
            orderGroupId: order.orderGroupId
          }).toArray();
        }
      }
    }
    
    // Try to find by ID or order group ID
    if (!order && ObjectId.isValid(reference)) {
      order = await collections.orders.findOne({ 
        _id: new ObjectId(reference)
      });
      
      if (order) {
        logger.info(`Order found by _id: ${reference}`);
        if (order.orderGroupId) {
          orderItems = await collections.orders.find({
            orderGroupId: order.orderGroupId
          }).toArray();
        }
      } else {
        orderItems = await collections.orders.find({
          orderGroupId: reference
        }).toArray();
        
        if (orderItems.length > 0) {
          order = orderItems[0];
          logger.info(`Order found by orderGroupId: ${reference}`);
        }
      }
    }
    
    if (!order) {
      logger.warn(`No order found with reference: ${reference}`);
      return res.status(404).json({
        success: false,
        error: 'Order not found. Please check your tracking reference and try again.'
      });
    }
    
    // Handle bulk orders (more than one item)
    if (orderItems.length > 1) {
      const subtotal = orderItems.reduce((sum, item) => 
        sum + parseFloat(item.totalPrice || 0), 0);
      
      const deliveryFeeTotal = orderItems.reduce((sum, item) => 
        sum + parseFloat(item.deliveryFee || 0), 0);
      
      const mappedItems = orderItems.map(item => {
        if (item.foodId) {
          return {
            itemId: item.foodId,
            itemName: item.foodName,
            quantity: item.quantity,
            price: item.foodPrice,
            totalPrice: item.totalPrice,
            image: item.foodImage,
            status: item.status,
            type: 'food'
          };
        } else if (item.drinkId) {
          return {
            itemId: item.drinkId,
            itemName: item.drinkName,
            quantity: item.quantity,
            price: item.drinkPrice,
            totalPrice: item.totalPrice,
            image: item.drinkImage,
            status: item.status,
            type: 'drink'
          };
        } else {
          return {
            itemId: item._id,
            itemName: 'Unknown Item',
            quantity: item.quantity,
            price: item.totalPrice / item.quantity,
            totalPrice: item.totalPrice,
            status: item.status,
            type: 'unknown'
          };
        }
      });
      
      order = {
        ...order,
        items: mappedItems,
        subtotal: subtotal.toFixed(2),
        total: (subtotal + deliveryFeeTotal).toFixed(2),
        deliveryFee: deliveryFeeTotal.toFixed(2),
        isGroupOrder: true,
        orderCount: orderItems.length
      };
    }
    
    logger.info(`Order tracking successful: ${order._id}, status: ${order.status}, reference: ${order.orderReference}`);
    res.json({
      success: true,
      order
    });
    
  } catch (error) {
    logger.error('Error tracking order:', error);
    res.status(500).json({
      success: false,
      error: 'Error tracking order. Please try again later.',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Public route to check payment status (needed for payment verification in CustomPaymentModal)
router.get('/orders/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: "Invalid order ID format"
      });
    }

    let order = await collections.orders.findOne({ _id: new ObjectId(id) });
    
    if (!order) {
      const orders = await collections.orders.find({ orderGroupId: id }).toArray();
      if (orders.length > 0) {
        order = orders[0];
      }
    }

    if (!order) {
      return res.status(404).json({
        success: false,
        error: "Order not found"
      });
    }

    res.json({
      success: true,
      orderId: order._id,
      orderReference: order.orderReference,
      paymentStatus: order.paymentStatus,
      orderStatus: order.status,
      lastUpdated: order.updatedAt || order.createdAt
    });
  } catch (error) {
    logger.error('Error checking order status:', error);
    res.status(500).json({
      success: false,
      error: "Error checking order status"
    });
  }
});

module.exports = router;
