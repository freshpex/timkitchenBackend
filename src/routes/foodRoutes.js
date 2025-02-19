const express = require('express');
const router = express.Router();
const { collections, withDatabase } = require('../config/database');
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');
const { ObjectId } = require('mongodb');
const logger = require('../utils/logger');

// GET routes
router.get('/foodCount', async (req, res) => {
    try {
        const count = await withDatabase(async () => {
            return await collections.foods.countDocuments();
        });
        res.json({ count });
    } catch (error) {
        console.error('Error getting food count:', error);
        res.status(500).json({ count: 0, error: 'Failed to get food count' });
    }
});

router.get('/foods', async (req, res) => {
    try {
        const foods = await withDatabase(async () => {
            const page = parseInt(req.query.page) || 0;
            const size = parseInt(req.query.size) || 9;
            return await collections.foods
                .find()
                .skip(page * size)
                .limit(size)
                .toArray();
        });
        res.json(foods);
    } catch (error) {
        console.error('Error fetching foods:', error);
        res.status(500).json([]);
    }
});

router.get('/foods/user/:email', verifyToken, async (req, res) => {
    try {
        const { email } = req.params;
        if (req.user.email !== email) {
            return res.status(403).json({ error: "Unauthorized access" });
        }
        
        const foods = await withDatabase(async () => {
            return await collections.foods
                .find({ email: email })
                .toArray();
        });
        res.json(foods);
    } catch (error) {
        res.status(500).json({ error: "Error fetching user foods" });
    }
});

router.get('/purchaseFood', async (req, res) => {
    try {
        const orders = await collections.orders.find().toArray();
        logger.info(`Found ${orders.length} orders`);
        res.json(orders);
    } catch (error) {
        logger.error('Error fetching purchase orders:', error);
        res.status(500).json({ error: 'Failed to fetch purchase orders', details: error.message });
    }
});

router.get('/orders/user/:email', verifyToken, async (req, res) => {
    try {
        const { email } = req.params;
        if (!email) {
            return res.status(400).json({ error: "Email is required" });
        }

        if (req.user.email !== email) {
            return res.status(403).json({ error: "Unauthorized access" });
        }
        
        const orders = await collections.orders.find({ 
            userEmail: email 
        }).toArray();

        logger.info(`Found ${orders.length} orders for user ${email}`);
        res.json(orders);
    } catch (error) {
        logger.error(`Error fetching orders for ${req.params.email}:`, error);
        res.status(500).json({ error: "Error fetching orders" });
    }
});

router.get('/topSellingFoods', async (req, res) => {
    try {
        const topFoods = await withDatabase(async () => {
            return await collections.foods
                .find()
                .sort({ orderCount: -1 })
                .limit(6)
                .toArray();
        });

        logger.info(`Found ${topFoods.length} top selling foods`);
        res.json(topFoods);
    } catch (error) {
        logger.error('Error fetching top selling foods:', error);
        res.status(500).json({ error: 'Error fetching top selling foods' });
    }
});

router.get('/:id', foodController.getFoodById);
router.get('/', foodController.getFoods);

// POST routes
router.post('/addFood', verifyToken, foodController.addFood);

router.post('/foods', verifyToken, async (req, res) => {
    try {
        const foodItem = {
            ...req.body,
            createdAt: new Date(),
            updatedAt: new Date(),
            orderCount: 0
        };

        // Validate required fields
        const requiredFields = ['foodName', 'foodPrice', 'foodCategory', 'foodOrigin', 'foodImage'];
        const missingFields = requiredFields.filter(field => !foodItem[field]);
        
        if (missingFields.length > 0) {
            return res.status(400).json({
                success: false,
                error: `Missing required fields: ${missingFields.join(', ')}`
            });
        }

        // Validate user email matches token
        if (req.user.email !== foodItem.email) {
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: Email mismatch'
            });
        }

        const result = await withDatabase(async () => {
            return await collections.foods.insertOne(foodItem);
        });
        
        if (result.insertedId) {
            res.status(201).json({
                success: true,
                insertedId: result.insertedId,
                message: 'Food item added successfully'
            });
        } else {
            res.status(400).json({
                success: false,
                error: 'Failed to add food item'
            });
        }
    } catch (error) {
        console.error('Error adding food:', error);
        res.status(500).json({
            success: false,
            error: 'Internal server error while adding food'
        });
    }
});

// PUT routes
router.put('/update/:id', verifyToken, foodController.updateFood);

// DELETE routes
router.delete('/orders/:id', verifyToken, async (req, res) => {
    try {
        if (!ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ error: 'Invalid order ID' });
        }

        const result = await withDatabase(async () => {
            return await collections.orders.deleteOne({
                _id: new ObjectId(req.params.id)
            });
        });

        if (result.deletedCount === 0) {
            return res.status(404).json({ error: 'Order not found' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Error deleting order:', error);
        res.status(500).json({ error: 'Failed to delete order' });
    }
});

module.exports = router;
