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
        const user = await collections.users.findOne({ email: req.user.email });
        const isStaff = ['admin', 'manager', 'chef', 'cashier'].includes(user?.role);
        
        if (!isStaff) {
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: Only staff can add food items'
            });
        }
        const foodImageUrl = req.file ? req.file.url : req.body.drinkImage;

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

// Updating food quantity and role check
router.patch('/foods/:id', verifyToken, async (req, res) => {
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
    const newQuantity = Math.max(0, parseInt(food.foodQuantity || 0) + quantityChange);
    
    const result = await collections.foods.updateOne(
      { _id: new ObjectId(id) },
      { $set: { 
        foodQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        updatedBy: req.user.email,
        ...(quantityChange < 0 ? { orderCount: (food.orderCount || 0) + 1 } : {})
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
      await logStaffActivity(req, user, 'food_quantity_updated', {
        foodId: id,
        foodName: food.foodName,
        previousQuantity: food.foodQuantity,
        newQuantity: newQuantity.toString(),
        change: quantityChange
      });
    }

    logger.info(`Food quantity updated for ID: ${id} by ${req.user.email} (${user?.role || 'user'}). Change: ${quantityChange}`);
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

module.exports = router;
