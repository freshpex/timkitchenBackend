/**
 * Generates a unique order reference number
 * @param {string} type - The type of order ('food', 'drink', or any other type)
 * @returns {string} A unique order reference number
 */
const generateOrderReference = (type = 'food') => {
  const timestamp = new Date().getTime().toString().slice(-6);
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
  
  // Use different prefixes based on order type
  let prefix = 'TK';
  if (type === 'drink') {
    prefix = 'TD';
  } else if (type === 'bulk') {
    prefix = 'TB';
  }
  
  return `${prefix}${timestamp}${random}`;
};

/**
 * Updates food inventory when an order is paid
 * @param {Object} order
 * @param {Object} collections
 * @param {Object} logger
 */
const updateFoodInventoryForOrder = async (order, collections, logger) => {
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
 * Updates drink inventory when an order is paid
 * @param {Object} order
 * @param {Object} collections
 * @param {Object} logger
 */
const updateDrinkInventoryForOrder = async (order, collections, logger) => {
  if (!order.drinkId || !order.quantity) {
    logger.warn(`Cannot update inventory: missing drinkId or quantity for order ${order._id}`);
    return;
  }

  try {
    const { ObjectId } = require('mongodb');
    const drink = await collections.drinks.findOne({ _id: new ObjectId(order.drinkId) });
    
    if (!drink) {
      logger.warn(`Drink item ${order.drinkId} not found when updating inventory`);
      return;
    }

    // Calculate new quantity
    const currentQuantity = parseInt(drink.drinkQuantity) || 0;
    const orderQuantity = parseInt(order.quantity) || 0;
    const newQuantity = Math.max(0, currentQuantity - orderQuantity);

    // Update drink quantity in database
    await collections.drinks.updateOne(
      { _id: new ObjectId(order.drinkId) },
      { $set: {
        drinkQuantity: newQuantity.toString(),
        updatedAt: new Date(),
        orderCount: (parseInt(drink.orderCount) || 0) + 1
      }}
    );

    logger.info(`Updated inventory for ${drink.drinkName}: ${currentQuantity} → ${newQuantity}`);
    
    if (newQuantity <= 5) {
      logger.warn(`Low stock alert: ${drink.drinkName} has only ${newQuantity} items remaining`);
    }
    
  } catch (error) {
    logger.error(`Failed to update drink inventory: ${error.message}`);
    throw error;
  }
};

/**
 * Updates inventory based on order type
 * @param {Object} order
 * @param {Object} collections
 * @param {Object} logger
 */
const updateInventoryForOrder = async (order, collections, logger) => {
  if (order.foodId) {
    await updateFoodInventoryForOrder(order, collections, logger);
  } else if (order.drinkId) {
    await updateDrinkInventoryForOrder(order, collections, logger);
  } else {
    logger.warn(`Cannot determine order type for order ${order._id}: missing both foodId and drinkId`);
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
  updateFoodInventoryForOrder, 
  updateDrinkInventoryForOrder,
  calculateOrderTotal
};
