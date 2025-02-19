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

router.post('/purchaseFood', verifyToken, async (req, res) => {
    try {
        const orderData = {
            ...req.body,
            orderDate: new Date(),
            status: 'pending',
            _id: new ObjectId(),
        };

        // Validate required fields
        const requiredFields = ['buyerName', 'email', 'foodPrice', 'foodName', 'date'];
        const missingFields = requiredFields.filter(field => !orderData[field]);
        
        if (missingFields.length > 0) {
            return res.status(400).json({
                success: false,
                error: `Missing required fields: ${missingFields.join(', ')}`
            });
        }

        // Verify user is authorized
        if (req.user.email !== orderData.email) {
            return res.status(403).json({
                success: false,
                error: 'Unauthorized: Email mismatch'
            });
        }

        const result = await collections.orders.insertOne(orderData);
        
        if (result.insertedId) {
            // Update the food item's order count
            await collections.foods.updateOne(
                { foodName: orderData.foodName },
                { $inc: { orderCount: 1 } }
            );

            logger.info(`New order created with ID: ${result.insertedId}`);
            res.status(201).json({
                success: true,
                orderId: result.insertedId,
                message: 'Order placed successfully'
            });
        } else {
            res.status(400).json({
                success: false,
                error: 'Failed to place order'
            });
        }
    } catch (error) {
        logger.error('Error creating order:', error);
        res.status(500).json({
            success: false,
            error: 'Internal server error while creating order'
        });
    }
});

// PUT routes
router.put('/update/:id', verifyToken, foodController.updateFood);

module.exports = router;
