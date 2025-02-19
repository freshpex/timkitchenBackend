const express = require('express');
const router = express.Router();
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');

router.get('/', foodController.getFoods);
router.get('/:id', foodController.getFoodById);
router.post('/', verifyToken, foodController.addFood);
router.put('/:id', verifyToken, foodController.updateFood);

module.exports = router;
