const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');
const logger = require('../utils/logger');
const { ObjectId } = require('mongodb');
const { upload, uploadToSupabase } = require('../middleware/upload');
const { generateOrderReference } = require('../utils/orderUtils');

router.post('/addFood', verifyToken, upload.single('foodImage'), uploadToSupabase, async (req, res) => {
    try {
        if (!req.file) {
            logger.warn('Food image upload attempted but no file was provided');
            return res.status(400).json({
                success: false,
                error: 'No image file provided'
            });
        }
        
        // Check if user is staff
        const user = await collections.users.findOne({ email: req.user.email });
        const isStaff = ['admin', 'manager', 'chef', 'cashier'].includes(user?.role);
        
        if (!isStaff) {
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: Only staff can add food items'
            });
        }
        
        const foodImageUrl = req.file.url;

        const foodItem = {
            ...req.body,
            foodImage: foodImageUrl,
            createdAt: new Date(),
            updatedAt: new Date(),
            createdBy: req.user.email,
            createdByRole: user.role,
            orderCount: 0,
            _id: new ObjectId()
        };

        const requiredFields = ['foodName', 'foodPrice', 'foodQuantity'];
        const missingFields = requiredFields.filter(field => !foodItem[field]);
        
        if (missingFields.length > 0) {
            logger.warn(`Missing required fields in food item: ${missingFields.join(', ')}`);
            return res.status(400).json({
                success: false,
                error: `Missing required fields: ${missingFields.join(', ')}`
            });
        }

        // Validate user email matches token
        if (req.user.email !== foodItem.email) {
            logger.warn(`Email mismatch: ${req.user.email} vs ${foodItem.email}`);
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: Email mismatch'
            });
        }

        const result = await collections.foods.insertOne(foodItem);
        
        if (result.insertedId) {
            if (isStaff) {
                const { logStaffActivity } = require('../middleware/checkRole');
                await logStaffActivity(req, user, 'food_added', {
                    foodId: result.insertedId.toString(),
                    foodName: foodItem.foodName,
                    foodPrice: foodItem.foodPrice,
                    foodQuantity: foodItem.foodQuantity,
                    foodCategory: foodItem.foodCategory
                });
            }
            
            logger.info(`New food item created with ID: ${result.insertedId} by ${req.user.email} (${user.role})`);
            res.status(201).json({
                success: true,
                insertedId: result.insertedId,
                message: 'Food item added successfully'
            });
        } else {
            throw new Error('Insert operation failed');
        }
    } catch (error) {
        logger.error('Error adding food:', error);
        res.status(500).json({
            success: false,
            error: 'Internal server error while adding food'
        });
    }
});

// Get routes
router.get('/foodCount', foodController.getFoodCount);

router.get('/foods/user/:email', verifyToken, async (req, res) => {
    try {
        const { email } = req.params;
        
        if (req.user.email !== email) {
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: You can only view your own foods'
            });
        }

        const foods = await collections.foods.find({ email }).toArray();
        res.json(foods);
    } catch (error) {
        logger.error('Error fetching user foods:', error);
        res.status(500).json({
            success: false,
            error: "Error fetching user foods"
        });
    }
});

router.get('/foods', foodController.getFoods);
router.get('/orders/user/:email', verifyToken, foodController.getUserOrders);
router.get('/purchaseFood', verifyToken, foodController.getPurchaseOrders);
router.get('/', foodController.getFoods);

// Public routes that don't need token verification
router.get('/topSellingFoods', async (req, res) => {
  try {
    logger.request(req);
    await foodController.getTopSellingFoods(req, res);
  } catch (error) {
    logger.error('Route error in topSellingFoods:', error);
    res.status(500).json({ 
      success: false, 
      error: "Internal server error",
      details: error.message 
    });
  }
});

// Public food detail routes
router.get('/foods/:id', foodController.getFoodById);
router.get('/topFood/:id', foodController.getTopFoodById);

// Purchase routes
router.post('/purchaseFood', verifyToken, async (req, res) => {
  try {
    const orderReference = generateOrderReference();
    
    // Determine if order is being paid immediately
    const isPaid = req.body.paymentStatus === 'paid';
    
    const order = {
      ...req.body,
      orderReference,
      createdAt: new Date(),
      status: isPaid ? 'preparing' : 'pending', // Set to preparing if paid
      paymentStatus: req.body.paymentStatus || 'unpaid'
    };
    
    const result = await collections.orders.insertOne(order);
    
    // If order is being paid immediately, update inventory
    if (isPaid && order.foodId && order.quantity) {
      try {
        const food = await collections.foods.findOne({ _id: new ObjectId(order.foodId) });
        
        if (food) {
          // Calculate new quantity
          const currentQuantity = parseInt(food.foodQuantity) || 0;
          const orderQuantity = parseInt(order.quantity) || 0;
          const newQuantity = Math.max(0, currentQuantity - orderQuantity);
          
          // Update food quantity in database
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
        logger.error(`Error updating inventory: ${inventoryError.message}`);
        // Don't fail the order if inventory update has issues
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
    res.status(500).json({ error: "Error creating purchase order" });
  }
});

// Update routes
router.get('/update/:id', verifyToken, foodController.getFoodForUpdate);

router.put('/update/:id', verifyToken, upload.single('foodImage'), uploadToSupabase, async (req, res) => {
    try {
        const { id } = req.params;
        
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({ error: "Invalid food ID format" });
        }

        const existingFood = await collections.foods.findOne({
            _id: new ObjectId(id)
        });

        if (!existingFood) {
            return res.status(404).json({ error: "Food not found" });
        }

        if (existingFood.email !== req.user.email && req.user.role !== 'admin') {
            return res.status(403).json({ 
                error: "Unauthorized: You can only update your own foods unless you're an admin" 
            });
        }

        const updateData = { ...req.body };
        
        if (req.file && req.file.url) {
            updateData.foodImage = req.file.url;
        }
        
        updateData.updatedAt = new Date();

        const result = await collections.foods.updateOne(
            { _id: new ObjectId(id) },
            { $set: updateData }
        );

        if (result.modifiedCount === 0) {
            return res.status(400).json({ error: "No changes made" });
        }

        logger.info(`Food updated successfully: ${id} by ${req.user.email} (${req.user.role || 'user'})`);
        res.json({ 
            success: true, 
            message: "Food updated successfully",
            imageUrl: req.file?.url
        });
    } catch (error) {
        logger.error('Error updating food:', error);
        res.status(500).json({ error: "Error updating food" });
    }
});

// Get top food by ID
router.get('/topFood/:id', verifyToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({ 
                success: false, 
                error: "Invalid food ID format" 
            });
        }

        const food = await collections.foods.findOne({
            _id: new ObjectId(id)
        });

        if (!food) {
            return res.status(404).json({ 
                success: false, 
                error: "Food not found" 
            });
        }

        res.json({
            success: true,
            food
        });
    } catch (error) {
        logger.error('Error fetching top food:', error);
        res.status(500).json({ 
            success: false, 
            error: "Error fetching food details" 
        });
    }
});

// Add this new PATCH route for updating food quantity
router.patch('/foods/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ 
        success: false, 
        error: "Invalid food ID format" 
      });
    }

    const food = await collections.foods.findOne({
      _id: new ObjectId(id)
    });

    if (!food) {
      return res.status(404).json({ 
        success: false, 
        error: "Food not found" 
      });
    }

    // Update the quantity
    const newQuantity = Math.max(0, parseInt(food.foodQuantity || 0) + parseInt(req.body.quantity));
    
    const result = await collections.foods.updateOne(
      { _id: new ObjectId(id) },
      { $set: { 
        foodQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        ...(req.body.quantity < 0 ? { orderCount: (food.orderCount || 0) + 1 } : {})
      }}
    );

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }

    logger.info(`Food quantity updated for ID: ${id}`);
    res.json({
      success: true,
      newQuantity
    });
  } catch (error) {
    logger.error('Error updating food quantity:', error);
    res.status(500).json({
      success: false,
      error: "Error updating food quantity"
    });
  }
});

async function updateInventoryForPaidOrder(order) {
  if (!order.foodId || !order.quantity) {
    logger.warn(`Cannot update inventory for order ${order._id}: missing foodId or quantity`);
    return;
  }

  try {
    const food = await collections.foods.findOne({ _id: new ObjectId(order.foodId) });
    
    if (!food) {
      logger.warn(`Food item ${order.foodId} not found when updating inventory for order ${order._id}`);
      return;
    }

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

    logger.info(`Updated inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity} after order ${order._id}`);
  } catch (error) {
    logger.error(`Failed to update inventory for order ${order._id}: ${error.message}`);
    throw error;
  }
}

router.patch('/orders/:id/payment', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus, transactionRef } = req.body;
    
    // Add detailed logging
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
            await updateInventoryForPaidOrder(groupOrder);
          }
        } else {
          logger.info(`Updating inventory for single order ${id}`);
          await updateInventoryForPaidOrder(order);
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

// Delete order route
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

        if (order.userEmail !== req.user.email) {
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

router.post('/bulk-order', verifyToken, async (req, res) => {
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

    const invalidItems = items.filter(item => 
      !item.foodId || !item.foodName || !item.quantity || !item.price || !item.totalPrice
    );
    
    if (invalidItems.length > 0) {
      logger.warn(`Bulk order rejected: Invalid items: ${JSON.stringify(invalidItems)}`);
      return res.status(400).json({
        success: false,
        error: "One or more items are missing required fields"
      });
    }
    
    const orderGroupId = new ObjectId();
    const orderReference = generateOrderReference();
    
    const isPaid = paymentStatus === 'paid';
    const initialStatus = isPaid ? 'preparing' : 'pending';
    
    const orderPromises = items.map(item => {
      const orderData = {
        foodId: item.foodId,
        foodName: item.foodName,
        foodPrice: item.price,
        foodImage: item.foodImage,
        quantity: item.quantity,
        totalPrice: item.totalPrice,
        deliveryLocation,
        deliveryFee: item.quantity === 1 ? deliveryFee : 0,
        fullAddress,
        buyerName,
        email,
        userEmail,
        phone,
        date,
        orderReference: orderReference,
        orderGroupId: orderGroupId.toString(),
        createdAt: new Date(),
        status: initialStatus,
        paymentStatus: paymentStatus || 'unpaid',
        paymentMethod: paymentMethod || 'online',
        transactionRef: transactionRef || null,
      };
      
      return collections.orders.insertOne(orderData);
    });
    
    await Promise.all(orderPromises);
    
    if (isPaid) {
      logger.info(`Paid order. Updating inventory for ${items.length} items`);
      
      for (const item of items) {
        try {
          const food = await collections.foods.findOne({ _id: new ObjectId(item.foodId) });
          
          if (!food) {
            logger.warn(`Food item ${item.foodId} not found when updating inventory`);
            continue;
          }
          
          // Calculate new quantity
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
          
          logger.info(`Updated inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity}`);
        } catch (inventoryError) {
          logger.error(`Error updating inventory for item ${item.foodId}: ${inventoryError.message}`);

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
        // Try by orderGroupId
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
      
      order = {
        ...order,
        items: orderItems.map(item => ({
          foodId: item.foodId,
          foodName: item.foodName,
          quantity: item.quantity,
          price: item.foodPrice,
          totalPrice: item.totalPrice,
          foodImage: item.foodImage,
          status: item.status
        })),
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

module.exports = router;
