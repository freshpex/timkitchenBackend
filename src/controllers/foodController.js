const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');

const getFoods = async (req, res) => {
  try {
    const page = parseInt(req.query.page);
    const size = parseInt(req.query.size);
    const foods = await collections.foods()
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
    const food = await collections.foods().findOne({
      _id: new ObjectId(req.params.id)
    });
    if (!food) {
      return res.status(404).json({ message: "Food not found" });
    }
    res.json(food);
  } catch (error) {
    res.status(500).json({ error: "Error fetching food" });
  }
};

const addFood = async (req, res) => {
  try {
    const result = await collections.foods().insertOne(req.body);
    res.status(201).json(result);
  } catch (error) {
    res.status(500).json({ error: "Error adding food" });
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

module.exports = {
  getFoods,
  getFoodById,
  addFood,
  updateFood
};
