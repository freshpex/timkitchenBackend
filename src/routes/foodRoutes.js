const express = require('express');
const router = express.Router();
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');

// Order matters! Put specific routes before parameterized routes
router.get('/foodCount', foodController.getFoodCount);
router.get('/foods/user/:email', verifyToken, foodController.getUserFoods);
router.get('/foods/:id', foodController.getFoodById);
router.get('/foods', foodController.getFoods);
router.get('/orders/user/:email', verifyToken, foodController.getUserOrders);
router.get('/purchaseFood', verifyToken, foodController.getPurchaseOrders);
router.post('/purchaseFood', verifyToken, foodController.createPurchaseOrder);

// Put generic routes last
router.get('/:id', foodController.getFoodById);
router.get('/', foodController.getFoods);

// POST routes
router.post('/addFood', verifyToken, foodController.addFood);

// PUT routes
router.put('/update/:id', verifyToken, foodController.updateFood);

module.exports = router;
