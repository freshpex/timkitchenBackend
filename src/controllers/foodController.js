const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const logger = require('../utils/logger');

const getFoods = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 0;
    const size = parseInt(req.query.size) || 10;
    
    if (!collections.foods) {
      throw new Error('Foods collection is not initialized');
    }

    const foods = await collections.foods
      .find()
      .skip(page * size)
      .limit(size)
      .toArray();
      
    res.json(foods);
  } catch (error) {
    logger.error('Error fetching foods:', error);
    res.status(500).json({ error: "Error fetching foods" });
  }
};

const getFoodById = async (req, res) => {
  try {
    logger.db(`Fetching food with ID: ${req.params.id}`);
    
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: "Invalid food ID format" });
    }

    const food = await collections.foods.findOne({
      _id: new ObjectId(req.params.id)
    });

    if (!food) {
      logger.warn(`Food not found with ID: ${req.params.id}`);
      return res.status(404).json({ error: "Food not found" });
    }

    logger.success(`Food found: ${food.foodName}`);
    res.json(food);
  } catch (error) {
    logger.error('Error fetching food by ID:', error);
    res.status(500).json({ error: "Error fetching food details" });
  }
};

const addFood = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ 
        error: "Unauthorized: Only admins can add food items"
      });
    }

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
    logger.db('Fetching top selling foods');
    
    if (!collections.foods) {
      throw new Error('Foods collection is not initialized');
    }

    const topFoods = await collections.foods
      .find()
      .sort({ orderCount: -1 })
      .limit(6)
      .toArray();

    logger.success(`Found ${topFoods.length} top selling foods`);
    res.json(topFoods);
  } catch (error) {
    logger.error('Error fetching top selling foods:', error);
    res.status(500).json({ 
      success: false,
      error: "Error fetching top selling foods",
      details: error.message 
    });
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

const getUserFoods = async (req, res) => {
  try {
    const { email } = req.params;
    const foods = await collections.foods.find({ email }).toArray();
    res.json(foods);
  } catch (error) {
    res.status(500).json({ error: "Error fetching user foods" });
  }
};

const getUserOrders = async (req, res) => {
  try {
    const { email } = req.params;
    const orders = await collections.orders.find({ userEmail: email }).toArray();
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: "Error fetching user orders" });
  }
};

const getPurchaseOrders = async (req, res) => {
  try {
    const orders = await collections.orders.find().toArray();
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: "Error fetching purchase orders" });
  }
};

const createPurchaseOrder = async (req, res) => {
  try {
    const order = {
      ...req.body,
      createdAt: new Date(),
      status: 'pending'
    };
    const result = await collections.orders.insertOne(order);
    res.status(201).json({
      success: true,
      orderId: result.insertedId
    });
  } catch (error) {
    res.status(500).json({ error: "Error creating purchase order" });
  }
};

const getFoodForUpdate = async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ error: "Invalid food ID format" });
    }

    const food = await collections.foods.findOne({ _id: new ObjectId(id) });
    
    if (!food) {
      return res.status(404).json({ error: "Food not found" });
    }

    if (food.email !== req.user.email && req.user.role !== 'admin') {
      return res.status(403).json({ 
        error: "Unauthorized: You can only update your own foods unless you're an admin" 
      });
    }

    res.json(food);
  } catch (error) {
    logger.error('Error fetching food for update:', error);
    res.status(500).json({ error: "Error fetching food details" });
  }
};

const getTopFoodById = async (req, res) => {
  try {
    const { id } = req.params;
    logger.db(`Fetching top food with ID: ${id}`);
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ error: "Invalid food ID format" });
    }

    const food = await collections.foods.findOne({
      _id: new ObjectId(id)
    });

    if (!food) {
      logger.warn(`Top food not found with ID: ${id}`);
      return res.status(404).json({ error: "Food not found" });
    }

    logger.success(`Top food found: ${food.foodName}`);
    res.json(food);
  } catch (error) {
    logger.error('Error fetching top food:', error);
    res.status(500).json({ error: "Error fetching food details" });
  }
};

module.exports = {
  getFoods,
  getFoodById,
  addFood,
  updateFood,
  getTopSellingFoods,
  getFoodCount,
  getUserFoods,
  getUserOrders,
  getPurchaseOrders,
  createPurchaseOrder,
  getFoodForUpdate,
  getTopFoodById
};
