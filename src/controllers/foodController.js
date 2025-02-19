const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');

const getFoods = async (req, res) => {
  try {
    const page = parseInt(req.query.page);
    const size = parseInt(req.query.size);
    const foods = await collections.foods
      .find()
      .skip(page * size)
      .limit(size)
      .toArray();
    res.json(foods);
  } catch (error) {
    res.status(500).json({ error: "Error fetching foods" });
  }
};

const getFoodById = async (req, res) => {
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
};

const addFood = async (req, res) => {
  try {
    const foodItem = req.body;
    
    // Add validation if needed
    if (!foodItem.foodName || !foodItem.foodPrice) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const result = await collections.foods().insertOne(foodItem);
    
    if (result.insertedId) {
      res.status(201).json({
        success: true,
        insertedId: result.insertedId,
        message: "Food added successfully"
      });
    } else {
      res.status(400).json({ error: "Failed to add food" });
    }
  } catch (error) {
    console.error('Error in addFood:', error);
    res.status(500).json({ error: "Internal server error while adding food" });
  }
};

const updateFood = async (req, res) => {
  try {
    const result = await collections.foods().updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: req.body },
      { upsert: true }
    );
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: "Error updating food" });
  }
};

const getTopSellingFoods = async (req, res) => {
  try {
    const topFoods = await collections.foods
      .find()
      .sort({ orderCount: -1 })
      .limit(6)
      .toArray();

    if (!topFoods) {
      return res.status(404).json({ error: "No foods found" });
    }

    logger.info(`Found ${topFoods.length} top selling foods`);
    res.json(topFoods);
  } catch (error) {
    logger.error("Error fetching top selling foods:", error);
    res.status(500).json({ error: "Error fetching top selling foods" });
  }
};

const getFoodCount = async (req, res) => {
  try {
    const count = await collections.foods().countDocuments();
    res.json({ count });
  } catch (error) {
    res.status(500).json({ error: "Error getting food count" });
  }
};

const createPurchaseOrder = async (req, res) => {
  try {
    const orderData = {
      ...req.body,
      orderDate: new Date(),
      status: 'pending',
      _id: new ObjectId(),
    };

    const result = await collections.orders.insertOne(orderData);
    
    if (result.insertedId) {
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
};

module.exports = {
  getFoods,
  getFoodById,
  addFood,
  updateFood,
  getTopSellingFoods,
  getFoodCount,
  createPurchaseOrder
};
