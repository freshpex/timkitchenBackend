const express = require('express');
const router = express.Router();
const { collections } = require('../config/database');
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');

// GET routes
router.get('/foodCount', async (req, res) => {
    try {
        const count = await collections.foods().countDocuments();
        res.json({ count });
    } catch (error) {
        console.error('Error getting food count:', error);
        res.status(500).json({ count: 0, error: 'Failed to get food count' });
    }
});
router.get('/topSellingFoods', foodController.getTopSellingFoods);
router.get('/:id', foodController.getFoodById);
router.get('/', foodController.getFoods);

// POST routes
router.post('/addFood', verifyToken, foodController.addFood);

// PUT routes
router.put('/update/:id', verifyToken, foodController.updateFood);

module.exports = router;
