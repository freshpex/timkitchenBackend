const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const drinkController = require('../controllers/drinkController');
const verifyToken = require('../middleware/verifyToken');
const logger = require('../utils/logger');
const { ObjectId } = require('mongodb');
const { upload, uploadToSupabase } = require('../middleware/upload');

router.post('/addDrink', verifyToken, upload.single('drinkImage'), uploadToSupabase, async (req, res) => {
  try {
    const drinkImageUrl = req.file ? req.file.url : req.body.drinkImage;
    
    // Check if user is staff
    const user = await collections.users.findOne({ email: req.user.email });
    const isStaff = ['admin', 'manager', 'chef', 'cashier'].includes(user?.role);
    
    if (!isStaff) {
      return res.status(403).json({
        success: false,
        error: 'Unauthorized: Only staff can add drink items'
      });
    }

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

// updating food quantity and role check
router.patch('/drinks/:id', verifyToken, async (req, res) => {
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

    // Get user role
    const user = await collections.users.findOne({ email: req.user.email });
    const isAdmin = user?.role === 'admin';
    const quantityChange = parseInt(req.body.quantity);
    
    // Only admins can decrease quantity
    if (quantityChange < 0 && !isAdmin) {
      return res.status(403).json({
        success: false,
        error: "Only admin users can decrease inventory quantities"
      });
    }

    // Update the quantity
    const newQuantity = Math.max(0, parseInt(drink.drinkQuantity || 0) + quantityChange);
    
    const result = await collections.drinks.updateOne(
      { _id: new ObjectId(id) },
      { $set: { 
        drinkQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        updatedBy: req.user.email,
        ...(quantityChange < 0 ? { orderCount: (drink.orderCount || 0) + 1 } : {})
      }}
    );

    if (result.modifiedCount === 0) {
      return res.status(400).json({
        success: false,
        error: "No changes made"
      });
    }

    if (user) {
      const { logStaffActivity } = require('../middleware/checkRole');
      await logStaffActivity(req, user, 'drink_quantity_updated', {
        drinkId: id,
        drinkName: drink.drinkName,
        previousQuantity: drink.drinkQuantity,
        newQuantity: newQuantity.toString(),
        change: quantityChange
      });
    }

    logger.info(`Drink quantity updated for ID: ${id} by ${req.user.email} (${user?.role || 'user'}). Change: ${quantityChange}`);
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

// Update routes
router.get('/drink/update/:id', verifyToken, drinkController.getDrinkForUpdate);

router.put('/drink/update/:id', verifyToken, upload.single('drinkImage'), uploadToSupabase, async (req, res) => {
    try {
        const { id } = req.params;
        
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({ error: "Invalid drink ID format" });
        }

        const existingDrink = await collections.drinks.findOne({
            _id: new ObjectId(id)
        });

        if (!existingDrink) {
            return res.status(404).json({ error: "Drink not found" });
        }

        if (existingDrink.email !== req.user.email && req.user.role !== 'admin') {
            return res.status(403).json({ 
                error: "Unauthorized: You can only update your own drinks unless you're an admin" 
            });
        }

        const updateData = { ...req.body };
        
        if (req.file && req.file.url) {
            updateData.drinkImage = req.file.url;
        }
        
        updateData.updatedAt = new Date();

        const result = await collections.drinks.updateOne(
            { _id: new ObjectId(id) },
            { $set: updateData }
        );

        if (result.modifiedCount === 0) {
            return res.status(400).json({ error: "No changes made" });
        }

        logger.info(`Drink updated successfully: ${id} by ${req.user.email} (${req.user.role || 'user'})`);
        res.json({ 
            success: true, 
            message: "Drink updated successfully",
            imageUrl: req.file?.url
        });
    } catch (error) {
        logger.error('Error updating Drink:', error);
        res.status(500).json({ error: "Error updating Drink" });
    }
});


module.exports = router;
