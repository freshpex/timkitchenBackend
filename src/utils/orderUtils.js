/**
 * Generates a human-readable order reference number
 * Format: TK-YYMMDD-XXXX where X is a random digit
 */
const generateOrderReference = () => {
  const now = new Date();
  const year = now.getFullYear().toString().substring(2);
  const month = (now.getMonth() + 1).toString().padStart(2, '0');
  const day = now.getDate().toString().padStart(2, '0');
  const datePart = `${year}${month}${day}`;
  const randomPart = Math.floor(1000 + Math.random() * 9000);
  
  return `TK-${datePart}-${randomPart}`;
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

module.exports = {
  generateOrderReference,
  updateInventoryForOrder
};
