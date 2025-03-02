const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  buyerName: {
    type: String,
    required: true
  },
  email: {
    type: String,
    required: true
  },
  userEmail: {
    type: String,
    required: true
  },
  foodName: {
    type: String,
    required: true
  },
  foodPrice: {
    type: String,
    required: true
  },
  totalPrice: {
    type: String,
    required: true
  },
  itemsSubtotal: {
    type: String,
    required: true
  },
  quantity: {
    type: Number,
    required: true
  },
  foodImage: String,
  foodId: {
    type: String,
    required: true
  },
  date: {
    type: String,
    required: true
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  deliveryLocation: {
    type: String,
    enum: ['emaudo', 'town', 'village'],
    required: true
  },
  fullAddress: {
    type: String,
    required: true
  },
  deliveryFee: {
    type: Number,
    required: true
  },
  paymentStatus: {
    type: String,
    enum: ['paid', 'unpaid'],
    default: 'unpaid'
  },
  status: {
    type: String,
    enum: ['pending', 'preparing', 'ready', 'delivered', 'cancelled'],
    default: 'pending'
  },
  paymentMethod: {
    type: String,
    enum: ['online', 'whatsapp', 'cash'],
    default: 'online'
  },
  transactionRef: String,
  orderGroupId: String,
  paymentUpdatedAt: Date,
  customerNote: String
});

module.exports = orderSchema;
