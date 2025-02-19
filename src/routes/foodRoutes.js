const express = require('express');
const router = express.Router();
const foodController = require('../controllers/foodController');
const verifyToken = require('../middleware/verifyToken');

// GET routes
router.get('/foodCount', foodController.getFoodCount);
router.get('/topSellingFoods', foodController.getTopSellingFoods);

router.get('/foods/:id', async (req, res) => {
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

        logger.info(`Found food with ID: ${id}`);
        res.json(food);
    } catch (error) {
        logger.error('Error fetching food by ID:', error);
        res.status(500).json({ error: "Error fetching food details" });
    }
});

router.get('/:id', foodController.getFoodById);
router.get('/', foodController.getFoods);

// POST routes
router.post('/addFood', verifyToken, foodController.addFood);

// PUT routes
router.put('/update/:id', verifyToken, foodController.updateFood);

module.exports = router;
