const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const logger = require('../utils/logger');

const getFoods = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 0;
    const size = parseInt(req.query.size) || 9;
    
    const foods = await collections.foods
      .find()
      .skip(page * size)
      .limit(size)
      .toArray();
      
    logger.info(`Found ${foods.length} foods`);
    res.json(foods);
  } catch (error) {
    logger.error('Error fetching foods:', error);
    res.status(500).json([]);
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
      return res.status(400).json({ error: "Missing required fields" });
    }

    const result = await collections.foods.insertOne(foodItem);
    
    if (result.insertedId) {
      logger.info(`Added new food item: ${foodItem.foodName}`);
      res.status(201).json({
        success: true,
        insertedId: result.insertedId,
        message: "Food added successfully"
      });
    } else {
      res.status(400).json({ error: "Failed to add food" });
    }
  } catch (error) {
    logger.error('Error in addFood:', error);
    res.status(500).json({ error: "Internal server error while adding food" });
  }
};

const updateFood = async (req, res) => {
  try {
    const result = await collections.foods.updateOne(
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

    if (!topFoods?.length) {
      logger.warn('No top selling foods found');
      return res.json([]);
    }

    logger.info(`Found ${topFoods.length} top selling foods`);
    res.json(topFoods);
  } catch (error) {
    logger.error('Error fetching top selling foods:', error);
    res.status(500).json({ 
      error: 'Failed to fetch top selling foods',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const getFoodCount = async (req, res) => {
  try {
    const count = await collections.foods.countDocuments();
    res.json({ count });
  } catch (error) {
    logger.error('Error getting food count:', error);
    res.status(500).json({ count: 0, error: error.message });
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

const getUserFoods = async (req, res) => {
  try {
    const { email } = req.params;
    if (req.user.email !== email) {
      return res.status(403).json({ error: "Unauthorized access" });
    }
    
    const foods = await collections.foods
      .find({ email: email })
      .toArray();
      
    logger.info(`Found ${foods.length} foods for user ${email}`);
    res.json(foods);
  } catch (error) {
    logger.error('Error fetching user foods:', error);
    res.status(500).json({ error: "Error fetching user foods" });
  }
};

const getUserOrders = async (req, res) => {
  try {
    const { email } = req.params;
    if (req.user.email !== email) {
      return res.status(403).json({ error: "Unauthorized access" });
    }
    
    const orders = await collections.orders
      .find({ userEmail: email })
      .toArray();
      
    logger.info(`Found ${orders.length} orders for user ${email}`);
    res.json(orders);
  } catch (error) {
    logger.error('Error fetching user orders:', error);
    res.status(500).json({ error: "Error fetching orders" });
  }
};

const getPurchaseOrders = async (req, res) => {
  try {
    const orders = await collections.orders
      .find()
      .toArray();
      
    logger.info(`Found ${orders.length} purchase orders`);
    res.json(orders);
  } catch (error) {
    logger.error('Error fetching purchase orders:', error);
    res.status(500).json({ error: "Error fetching purchase orders" });
  }
};

module.exports = {
  getFoods,
  getFoodById,
  addFood,
  updateFood,
  getTopSellingFoods,
  getFoodCount,
  createPurchaseOrder,
  getUserFoods,
  getUserOrders,
  getPurchaseOrders
};
