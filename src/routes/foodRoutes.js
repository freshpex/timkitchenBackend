const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');
const logger = require('../utils/logger');
const { ObjectId } = require('mongodb');

// POST routes
router.post('/addFood', verifyToken, async (req, res) => {
    try {
        const foodItem = {
            ...req.body,
            createdAt: new Date(),
            updatedAt: new Date(),
            orderCount: 0,
            _id: new ObjectId()
        };

        // Validate required fields
        const requiredFields = ['foodName', 'foodPrice', 'foodCategory', 'foodOrigin', 'foodImage'];
        const missingFields = requiredFields.filter(field => !foodItem[field]);
        
        if (missingFields.length > 0) {
            logger.warn(`Missing fields in food item: ${missingFields.join(', ')}`);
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
router.get('/topSellingFoods', foodController.getTopSellingFoods);
router.get('/foods/user/:email', verifyToken, foodController.getUserFoods);
router.get('/foods/:id', foodController.getFoodById);
router.get('/foods', foodController.getFoods);
router.get('/orders/user/:email', verifyToken, foodController.getUserOrders);
router.get('/purchaseFood', verifyToken, foodController.getPurchaseOrders);
router.post('/purchaseFood', verifyToken, foodController.createPurchaseOrder);

router.get('/update/:id', verifyToken, async (req, res) => {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({ error: "Invalid food ID format" });
        }

        const food = await collections.foods.findOne({
            _id: new ObjectId(id)
        });

        if (!food) {
            return res.status(404).json({ error: "Food not found" });
        }

        res.json(food);
    } catch (error) {
        logger.error('Error fetching food for update:', error);
        res.status(500).json({ error: "Error fetching food details" });
    }
});

// Put generic routes last
router.get('/:id', foodController.getFoodById);
router.get('/', foodController.getFoods);

// PUT routes
router.put('/update/:id', verifyToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({ error: "Invalid food ID format" });
        }

        // Check if the food exists and belongs to the user
        const existingFood = await collections.foods.findOne({
            _id: new ObjectId(id)
        });

        if (!existingFood) {
            return res.status(404).json({ error: "Food not found" });
        }

        if (existingFood.email !== req.user.email) {
            return res.status(403).json({ error: "Unauthorized: You can only update your own foods" });
        }

        const result = await collections.foods.updateOne(
            { _id: new ObjectId(id) },
            { $set: { ...req.body, updatedAt: new Date() } }
        );

        if (result.modifiedCount === 0) {
            return res.status(400).json({ error: "No changes made" });
        }

        logger.info(`Food updated successfully: ${id}`);
        res.json({ success: true, message: "Food updated successfully" });
    } catch (error) {
        logger.error('Error updating food:', error);
        res.status(500).json({ error: "Error updating food" });
    }
});

module.exports = router;
