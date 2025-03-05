const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const drinkController = require('../controllers/drinkController');
const verifyToken = require('../middleware/verifyToken');
const logger = require('../utils/logger');
const { ObjectId } = require('mongodb');
const { upload, uploadToSupabase } = require('../middleware/upload');
const { generateOrderReference } = require('../utils/orderUtils');

router.post('/addDrink', verifyToken, upload.single('drinkImage'), uploadToSupabase, async (req, res) => {
    try {
        if (!req.file) {
            logger.warn('Drink image upload attempted but no file was provided');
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
                error: 'Unauthorized: Only staff can add drink items'
            });
        }
        
        const drinkImageUrl = req.file.url;

        const drinkItem = {
            ...req.body,
            drinkImage: drinkImageUrl,
            createdAt: new Date(),
            updatedAt: new Date(),
            createdBy: req.user.email,
            createdByRole: user.role,
            orderCount: 0,
            _id: new ObjectId()
        };

        const requiredFields = ['drinkName', 'drinkPrice', 'drinkQuantity'];
        const missingFields = requiredFields.filter(field => !drinkItem[field]);
        
        if (missingFields.length > 0) {
            logger.warn(`Missing required fields in drink item: ${missingFields.join(', ')}`);
            return res.status(400).json({
                success: false,
                error: `Missing required fields: ${missingFields.join(', ')}`
            });
        }

        // Validate user email matches token
        if (req.user.email !== drinkItem.email) {
            logger.warn(`Email mismatch: ${req.user.email} vs ${drinkItem.email}`);
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: Email mismatch'
            });
        }

        const result = await collections.drinks.insertOne(drinkItem);
        
        if (result.insertedId) {
            if (isStaff) {
                const { logStaffActivity } = require('../middleware/checkRole');
                await logStaffActivity(req, user, 'drink_added', {
                    drinkId: result.insertedId.toString(),
                    drinkName: drinkItem.drinkName,
                    drinkPrice: drinkItem.drinkPrice,
                    drinkQuantity: drinkItem.drinkQuantity,
                    drinkCategory: drinkItem.drinkCategory
                });
            }
            
            logger.info(`New drink item created with ID: ${result.insertedId} by ${req.user.email} (${user.role})`);
            res.status(201).json({
                success: true,
                insertedId: result.insertedId,
                message: 'Drink item added successfully'
            });
        } else {
            throw new Error('Insert operation failed');
        }
    } catch (error) {
        logger.error('Error adding drink:', error);
        res.status(500).json({
            success: false,
            error: 'Internal server error while adding drink'
        });
    }
});

// Get routes
router.get('/drinkCount', drinkController.getDrinkCount);

router.get('/drinks/user/:email', verifyToken, async (req, res) => {
    try {
        const { email } = req.params;
        
        if (req.user.email !== email) {
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: You can only view your own drinks'
            });
        }

        const drinks = await collections.drinks.find({ email }).toArray();
        res.json(drinks);
    } catch (error) {
        logger.error('Error fetching user drinks:', error);
        res.status(500).json({
            success: false,
            error: "Error fetching user drinks"
        });
    }
});

router.get('/drinks', drinkController.getDrinks);
router.get('/purchaseDrink', verifyToken, drinkController.getPurchaseOrders);

// Public routes that don't need token verification
router.get('/topSellingDrinks', async (req, res) => {
  try {
    logger.request(req);
    await drinkController.getTopSellingDrinks(req, res);
  } catch (error) {
    logger.error('Route error in topSellingDrinks:', error);
    res.status(500).json({ 
      success: false, 
      error: "Internal server error",
      details: error.message 
    });
  }
});

// Public drink detail routes
router.get('/drinks/:id', drinkController.getDrinkById);
router.get('/topDrink/:id', drinkController.getTopDrinkById);

// Purchase routes
router.post('/purchaseDrink', verifyToken, async (req, res) => {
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
    if (isPaid && order.drinkId && order.quantity) {
      try {
        const drink = await collections.drinks.findOne({ _id: new ObjectId(order.drinkId) });
        
        if (drink) {
          // Calculate new quantity
          const currentQuantity = parseInt(drink.drinkQuantity) || 0;
          const orderQuantity = parseInt(order.quantity) || 0;
          const newQuantity = Math.max(0, currentQuantity - orderQuantity);
          
          // Update drink quantity in database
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


// Get top drink by ID
router.get('/topDrink/:id', verifyToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({ 
                success: false, 
                error: "Invalid drink ID format" 
            });
        }

        const drink = await collections.drinks.findOne({
            _id: new ObjectId(id)
        });

        if (!drink) {
            return res.status(404).json({ 
                success: false, 
                error: "Drink not found" 
            });
        }

        res.json({
            success: true,
            drink
        });
    } catch (error) {
        logger.error('Error fetching top drink:', error);
        res.status(500).json({ 
            success: false, 
            error: "Error fetching drink details" 
        });
    }
});

// Add this new PATCH route for updating drink quantity
router.patch('/drinks/:id', async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ 
        success: false, 
        error: "Invalid drink ID format" 
      });
    }

    const drink = await collections.drinks.findOne({
      _id: new ObjectId(id)
    });

    if (!drink) {
      return res.status(404).json({ 
        success: false, 
        error: "Drink not found" 
      });
    }

    // Update the quantity
    const newQuantity = Math.max(0, parseInt(drink.drinkQuantity || 0) + parseInt(req.body.quantity));
    
    const result = await collections.drinks.updateOne(
      { _id: new ObjectId(id) },
      { $set: { 
        drinkQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        ...(req.body.quantity < 0 ? { orderCount: (drink.orderCount || 0) + 1 } : {})
      }}
    );

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }

    logger.info(`Drink quantity updated for ID: ${id}`);
    res.json({
      success: true,
      newQuantity
    });
  } catch (error) {
    logger.error('Error updating drink quantity:', error);
    res.status(500).json({
      success: false,
      error: "Error updating drink quantity"
    });
  }
});

async function updateInventoryForPaidOrder(order) {
  if (!order.drinkId || !order.quantity) {
    logger.warn(`Cannot update inventory for order ${order._id}: missing drinkId or quantity`);
    return;
  }

  try {
    const drink = await collections.drinks.findOne({ _id: new ObjectId(order.drinkId) });
    
    if (!drink) {
      logger.warn(`Drink item ${order.drinkId} not found when updating inventory for order ${order._id}`);
      return;
    }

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

    logger.info(`Updated inventory for ${drink.drinkName}: ${currentQuantity} → ${newQuantity} after order ${order._id}`);
  } catch (error) {
    logger.error(`Failed to update inventory for order ${order._id}: ${error.message}`);
    throw error;
  }
}


module.exports = router;
