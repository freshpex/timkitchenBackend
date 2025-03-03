const mongoose = require('mongoose');

const rawMaterialSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  quantity: {
    type: Number,
    required: true,
    min: 0
  },
  unit: {
    type: String,
    required: true,
    enum: ['kg', 'g', 'l', 'ml', 'pcs', 'bag', 'box', 'bottle', 'pack']
  },
  supplier: {
    type: String,
    trim: true
  },
  cost: {
    type: Number,
    min: 0
  },
  minStockLevel: {
    type: Number,
    min: 0
  },
  description: String,
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  },
  createdBy: {
    type: String,
    required: true
  },
  updatedBy: String,
  status: {
    type: String,
    enum: ['active', 'depleted', 'discontinued'],
    default: 'active'
  },
  lastStockUpdate: Date
});

module.exports = rawMaterialSchema;
