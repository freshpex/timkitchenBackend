const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const logger = require('../utils/logger');

const getDrinks = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 0;
    const size = parseInt(req.query.size) || 10;
    
    if (!collections.drinks) {
      throw new Error('Drinks collection is not initialized');
    }

    const drinks = await collections.drinks
      .find()
      .skip(page * size)
      .limit(size)
      .toArray();
      
    res.json(drinks);
  } catch (error) {
    logger.error('Error fetching drinks:', error);
    res.status(500).json({ error: "Error fetching drinks" });
  }
};

const getDrinkById = async (req, res) => {
  try {
    logger.db(`Fetching drink with ID: ${req.params.id}`);
    
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: "Invalid drink ID format" });
    }

    const drink = await collections.drinks.findOne({
      _id: new ObjectId(req.params.id)
    });

    if (!drink) {
      logger.warn(`Drink not found with ID: ${req.params.id}`);
      return res.status(404).json({ error: "Drink not found" });
    }

    logger.success(`Drink found: ${drink.drinkName}`);
    res.json(drink);
  } catch (error) {
    logger.error('Error fetching drink by ID:', error);
    res.status(500).json({ error: "Error fetching drink details" });
  }
};

const addDrink = async (req, res) => {
  try {
    const drinkItem = req.body;
    
    // Add validation if needed
    if (!drinkItem.drinkName || !drinkItem.drinkPrice) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const result = await collections.drinks.insertOne(drinkItem);
    
    if (result.insertedId) {
      res.status(201).json({
        success: true,
        insertedId: result.insertedId,
        message: "Drink added successfully"
      });
    } else {
      res.status(400).json({ error: "Failed to add drink" });
    }
  } catch (error) {
    console.error('Error in addDrink:', error);
    res.status(500).json({ error: "Internal server error while adding drink" });
  }
};

const updateDrink = async (req, res) => {
  try {
    const result = await collections.drinks.updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: req.body },
      { upsert: true }
    );
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: "Error updating drink" });
  }
};

const getTopSellingDrinks = async (req, res) => {
  try {
    logger.db('Fetching top selling drinks');
    
    if (!collections.drinks) {
      throw new Error('Drinks collection is not initialized');
    }

    const topDrinks = await collections.drinks
      .find()
      .sort({ orderCount: -1 })
      .limit(6)
      .toArray();

    logger.success(`Found ${topDrinks.length} top selling drinks`);
    res.json(topDrinks);
  } catch (error) {
    logger.error('Error fetching top selling drinks:', error);
    res.status(500).json({ 
      success: false,
      error: "Error fetching top selling drinks",
      details: error.message 
    });
  }
};

const getDrinkCount = async (req, res) => {
  try {
    const count = await collections.drinks.countDocuments();
    res.json({ count });
  } catch (error) {
    res.status(500).json({ error: "Error getting drink count" });
  }
};

const getUserDrinks = async (req, res) => {
  try {
    const { email } = req.params;
    const drinks = await collections.drinks.find({ email }).toArray();
    res.json(drinks);
  } catch (error) {
    res.status(500).json({ error: "Error fetching user drinks" });
  }
};

const getDrinkForUpdate = async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ error: "Invalid drink ID format" });
    }

    const drink = await collections.drinks.findOne({ _id: new ObjectId(id) });
    
    if (!drink) {
      return res.status(404).json({ error: "Drink not found" });
    }

    if (drink.email !== req.user.email && req.user.role !== 'admin') {
      return res.status(403).json({ error: "Unauthorized: You can only update your own drinks unless you're an admin" });
    }

    res.json(drink);
  } catch (error) {
    logger.error('Error fetching drink for update:', error);
    res.status(500).json({ error: "Error fetching drink details" });
  }
};

const getTopDrinkById = async (req, res) => {
  try {
    const { id } = req.params;
    logger.db(`Fetching top drink with ID: ${id}`);
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ error: "Invalid drink ID format" });
    }

    const drink = await collections.drinks.findOne({
      _id: new ObjectId(id)
    });

    if (!drink) {
      logger.warn(`Top drink not found with ID: ${id}`);
      return res.status(404).json({ error: "Drink not found" });
    }

    logger.success(`Top drink found: ${drink.drinkName}`);
    res.json(drink);
  } catch (error) {
    logger.error('Error fetching top drink:', error);
    res.status(500).json({ error: "Error fetching drink details" });
  }
};

const getUserOrders = async (req, res) => {
  try {
    const { email } = req.params;
    const orders = await collections.orders.find({ 
      userEmail: email,
      drinkId: { $exists: true }  // Only get drink orders
    }).toArray();
    res.json(orders);
  } catch (error) {
    logger.error('Error fetching user drink orders:', error);
    res.status(500).json({ error: "Error fetching user orders" });
  }
};

const getPurchaseOrders = async (req, res) => {
  try {
    const orders = await collections.orders.find({
      drinkId: { $exists: true }  // Only drink orders
    }).toArray();
    res.json(orders);
  } catch (error) {
    logger.error('Error fetching drink purchase orders:', error);
    res.status(500).json({ error: "Error fetching purchase orders" });
  }
};

module.exports = {
  getDrinks,
  getDrinkById,
  addDrink,
  updateDrink,
  getTopSellingDrinks,
  getDrinkCount,
  getUserDrinks,
  getDrinkForUpdate,
  getTopDrinkById,
  getUserOrders,
  getPurchaseOrders
};
