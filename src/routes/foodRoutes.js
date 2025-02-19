const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');

// GET routes
router.get('/foodCount', async (req, res) => {
    try {
        if (!collections.foods) {
            return res.status(500).json({ count: 0, error: 'Database not initialized' });
        }
        const count = await collections.foods().countDocuments();
        res.json({ count });
    } catch (error) {
        console.error('Error getting food count:', error);
        res.status(500).json({ count: 0, error: 'Failed to get food count' });
    }
});

router.get('/foods', async (req, res) => {
    try {
        if (!collections.foods) {
            return res.status(500).json([]);
        }
        const page = parseInt(req.query.page) || 0;
        const size = parseInt(req.query.size) || 9;
        const foods = await collections.foods()
            .find()
            .skip(page * size)
            .limit(size)
            .toArray();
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
        
        const foods = await collections.foods()
            .find({ email: email })
            .toArray();
        res.json(foods);
    } catch (error) {
        res.status(500).json({ error: "Error fetching user foods" });
    }
});

router.get('/orders/user/:email', verifyToken, async (req, res) => {
    try {
        const { email } = req.params;
        if (req.user.email !== email) {
            return res.status(403).json({ error: "Unauthorized access" });
        }
        
        const orders = await collections.orders()
            .find({ userEmail: email })
            .toArray();
        res.json(orders);
    } catch (error) {
        res.status(500).json({ error: "Error fetching orders" });
    }
});

router.get('/topSellingFoods', foodController.getTopSellingFoods);
router.get('/:id', foodController.getFoodById);
router.get('/', foodController.getFoods);

// POST routes
router.post('/addFood', verifyToken, foodController.addFood);

router.post('/foods', verifyToken, async (req, res) => {
    // ...existing addFood logic...
});

// PUT routes
router.put('/update/:id', verifyToken, foodController.updateFood);

// DELETE routes
router.delete('/orders/:id', verifyToken, async (req, res) => {
    try {
        const result = await collections.orders()
            .deleteOne({ _id: new ObjectId(req.params.id) });
        
        if (result.deletedCount === 0) {
            return res.status(404).json({ error: "Order not found" });
        }
        
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: "Error deleting order" });
    }
});

module.exports = router;
