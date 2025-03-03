/**
 * Generates a unique order reference number
 * @returns {string} A unique order reference number
 */
const generateOrderReference = () => {
  const timestamp = new Date().getTime().toString().slice(-6);
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  return `TK${timestamp}${random}`;
};

/**
 * Updates inventory when an order is paid
 * @param {Object} order
 * @param {Object} collections
 * @param {Object} logger
 */
const updateInventoryForOrder = async (order, collections, logger) => {
  if (!order.foodId || !order.quantity) {
    logger.warn(`Cannot update inventory: missing foodId or quantity for order ${order._id}`);
    return;
  }

  try {
    const { ObjectId } = require('mongodb');
    const food = await collections.foods.findOne({ _id: new ObjectId(order.foodId) });
    
    if (!food) {
      logger.warn(`Food item ${order.foodId} not found when updating inventory`);
      return;
    }

    // Calculate new quantity
    const currentQuantity = parseInt(food.foodQuantity) || 0;
    const orderQuantity = parseInt(order.quantity) || 0;
    const newQuantity = Math.max(0, currentQuantity - orderQuantity);

    // Update food quantity in database
    await collections.foods.updateOne(
      { _id: new ObjectId(order.foodId) },
      { $set: {
        foodQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        orderCount: (parseInt(food.orderCount) || 0) + 1
      }}
    );

    logger.info(`Updated inventory for ${food.foodName}: ${currentQuantity} → ${newQuantity}`);
    
    if (newQuantity <= 5) {
      logger.warn(`Low stock alert: ${food.foodName} has only ${newQuantity} items remaining`);
    }
    
  } catch (error) {
    logger.error(`Failed to update inventory: ${error.message}`);
    throw error;
  }
};

/**
 * Calculates the total price of an order
 * @param {number} quantity
 * @param {number} price
 * @param {number} deliveryFee
 * @returns {number}
 */
const calculateOrderTotal = (quantity, price, deliveryFee = 0) => {
  return (quantity * price) + deliveryFee;
};

module.exports = {
  generateOrderReference,
  updateInventoryForOrder,
  calculateOrderTotal
};
