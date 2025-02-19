const express = require('express');
const router = express.Router();
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');

// GET routes
router.get('/foodCount', foodController.getFoodCount);
router.get('/topSellingFoods', foodController.getTopSellingFoods);
router.get('/:id', foodController.getFoodById);
router.get('/', foodController.getFoods);

// POST routes
router.post('/addFood', verifyToken, foodController.addFood);

// PUT routes
router.put('/update/:id', verifyToken, foodController.updateFood);

module.exports = router;
