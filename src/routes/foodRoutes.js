const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');
const logger = require('../utils/logger');
const { ObjectId } = require('mongodb');
const { upload, uploadToSupabase } = require('../middleware/upload');


router.post('/addFood', verifyToken, upload.single('foodImage'), uploadToSupabase, async (req, res) => {
    try {
        if (!req.file) {
            logger.warn('Profile image upload attempted but no file was provided');
            return res.status(400).json({
                success: false,
                error: 'No image file provided'
            });
        }
        
        const foodImageUrl = req.file.url;

        const foodItem = {
            ...req.body,
            foodImage: foodImageUrl,
            createdAt: new Date(),
            updatedAt: new Date(),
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
            logger.info(`New food item created with ID: ${result.insertedId}`);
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
router.post('/purchaseFood', verifyToken, foodController.createPurchaseOrder);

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

router.patch('/orders/:id/payment', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus, transactionRef } = req.body;
    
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
        error: "Unauthorized: You can only update your own orders"
      });
    }

    const result = await collections.orders.updateOne(
      { _id: new ObjectId(id) },
      { 
        $set: { 
          paymentStatus, 
          transactionRef,
          paymentUpdatedAt: new Date() 
        }
      }
    );

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }

    logger.info(`Payment status updated for order ID: ${id}`);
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
    
    // Validate phone number is provided
    if (!phone) {
      return res.status(400).json({
        success: false,
        error: "Phone number is required for delivery coordination"
      });
    }
    
    const phoneRegex = /^\+?[0-9\s\-()]{7,15}$/;
    if (!phoneRegex.test(phone)) {
      return res.status(400).json({
        success: false,
        error: "Invalid phone number format"
      });
    }
    
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        success: false,
        error: "No items provided for order"
      });
    }
    
    if (!deliveryLocation || !fullAddress) {
      return res.status(400).json({
        success: false,
        error: "Delivery information is required"
      });
    }
    
    const orderGroupId = new ObjectId();
    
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
        orderReference: `TK-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 1000)}`, // Readable reference
        orderGroupId: orderGroupId.toString(),
        createdAt: new Date(),
        status: paymentMethod === 'online' && !paymentStatus ? 'processing' : 'pending',
        paymentStatus: paymentStatus || 'unpaid',
      };
      
      return collections.orders.insertOne(orderData);
    });
    
    await Promise.all(orderPromises);
    
    logger.info(`Bulk order created with ${items.length} items. Group ID: ${orderGroupId}`);
    res.status(201).json({
      success: true,
      orderId: orderGroupId,
      orderReference: `TK-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 1000)}`, // Readable reference for user
      message: `Successfully placed ${items.length} orders`,
    });
    
  } catch (error) {
    logger.error('Error creating bulk order:', error);
    res.status(500).json({
      success: false,
      error: "Failed to create bulk order"
    });
  }
});

router.get('/order/track', async (req, res) => {
  try {
    const { reference } = req.query;
    
    if (!reference) {
      return res.status(400).json({
        success: false,
        error: 'Order reference is required'
      });
    }
    
    if (reference.startsWith('temp-')) {
      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
      
      const recentOrders = await collections.orders
        .find({ 
          createdAt: { $gte: tenMinutesAgo },
        })
        .sort({ createdAt: -1 })
        .limit(1)
        .toArray();
      
      if (recentOrders.length > 0) {
        const latestOrder = recentOrders[0];
        
        if (latestOrder.orderGroupId) {
          const orderItems = await collections.orders
            .find({ orderGroupId: latestOrder.orderGroupId })
            .toArray();
          
          if (orderItems.length > 1) {
            return res.json({
              success: true,
              order: {
                ...latestOrder,
                items: orderItems.map(item => ({
                  foodId: item.foodId,
                  foodName: item.foodName,
                  quantity: item.quantity,
                  price: item.foodPrice,
                  totalPrice: item.totalPrice,
                  foodImage: item.foodImage
                })),
                subtotal: orderItems.reduce((sum, item) => 
                  sum + parseFloat(item.totalPrice || 0), 0).toFixed(2),
                note: "This order was found using your temporary reference ID."
              }
            });
          }
        }
        
        return res.json({
          success: true,
          order: {
            ...latestOrder,
            note: "This order was found using your temporary reference ID. Remove the temp-  and search again with only the reference number"
          }
        });
      }
      
      return res.status(404).json({
        success: false,
        error: "Your order is still being processed. Please check again in a moment."
      });
    }
    
    let order = null;
    
    if (ObjectId.isValid(reference)) {
      order = await collections.orders.findOne({ 
        _id: new ObjectId(reference)
      });
      
      if (!order) {
        order = await collections.orders.findOne({
          orderGroupId: reference
        });
        
        if (order) {
          const orderItems = await collections.orders
            .find({ orderGroupId: reference })
            .toArray();
          
          if (orderItems.length > 1) {
            order = {
              ...order,
              items: orderItems.map(item => ({
                foodId: item.foodId,
                foodName: item.foodName,
                quantity: item.quantity,
                price: item.foodPrice,
                totalPrice: item.totalPrice,
                foodImage: item.foodImage
              })),
              subtotal: orderItems.reduce((sum, item) => 
                sum + parseFloat(item.totalPrice || 0), 0).toFixed(2)
            };
          }
        }
      }
    }
    
    if (!order) {
      order = await collections.orders.findOne({
        transactionRef: reference
      });
      
      if (order && order.orderGroupId) {
        const orderItems = await collections.orders
          .find({ orderGroupId: order.orderGroupId })
          .toArray();
        
        if (orderItems.length > 1) {
          order = {
            ...order,
            items: orderItems.map(item => ({
              foodId: item.foodId,
              foodName: item.foodName,
              quantity: item.quantity,
              price: item.foodPrice,
              totalPrice: item.totalPrice,
              foodImage: item.foodImage
            })),
            subtotal: orderItems.reduce((sum, item) => 
              sum + parseFloat(item.totalPrice || 0), 0).toFixed(2)
          };
        }
      }
    }
    
    if (!order) {
      return res.status(404).json({
        success: false,
        error: 'Order not found'
      });
    }
    
    res.json({
      success: true,
      order
    });
    
  } catch (error) {
    logger.error('Error tracking order:', error);
    res.status(500).json({
      success: false,
      error: 'Error tracking order'
    });
  }
});

module.exports = router;
