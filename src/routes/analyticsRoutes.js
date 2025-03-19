const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkAdmin } = require('../middleware/checkRole');
const logger = require('../utils/logger');

// Get daily sales data with optional date filtering
router.get('/daily-sales', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const endDateObj = endDate ? new Date(endDate) : new Date();
    endDateObj.setHours(23, 59, 59, 999);

    let startDateObj;
    if (startDate) {
      startDateObj = new Date(startDate);
      startDateObj.setHours(0, 0, 0, 0);
    } else {
      startDateObj = new Date();
      startDateObj.setDate(endDateObj.getDate() - 7);
      startDateObj.setHours(0, 0, 0, 0);
    }
    
    logger.info(`Fetching daily sales from ${startDateObj.toISOString()} to ${endDateObj.toISOString()}`);
    
    const orders = await collections.orders.find({
      createdAt: { 
        $gte: startDateObj,
        $lte: endDateObj
      },
      
      paymentStatus: 'paid'
    }).toArray();
    
    const salesByDate = {};
    
    orders.forEach(order => {
      const orderDate = new Date(order.createdAt);
      const dateKey = orderDate.toISOString().split('T')[0];
      
      if (!salesByDate[dateKey]) {
        salesByDate[dateKey] = {
          date: dateKey,
          itemCount: 0,
          orderCount: 0,
          revenue: 0
        };
      }
      
      salesByDate[dateKey].itemCount += parseInt(order.quantity) || 1;
      salesByDate[dateKey].orderCount += 1;
      salesByDate[dateKey].revenue += parseFloat(order.totalPrice) || 0;
    });
    
    const dailySales = Object.values(salesByDate).sort((a, b) => 
      new Date(a.date) - new Date(b.date)
    );
    
    const allDates = [];
    const currentDate = new Date(startDateObj);
    while (currentDate <= endDateObj) {
      const dateKey = currentDate.toISOString().split('T')[0];
      allDates.push(dateKey);
      currentDate.setDate(currentDate.getDate() + 1);
    }
    
    const completeData = allDates.map(date => {
      return salesByDate[date] || {
        date,
        itemCount: 0,
        orderCount: 0,
        revenue: 0
      };
    });
    
    res.json({
      success: true,
      dailySales: completeData,
      summary: {
        totalItems: completeData.reduce((sum, day) => sum + day.itemCount, 0),
        totalOrders: completeData.reduce((sum, day) => sum + day.orderCount, 0),
        totalRevenue: completeData.reduce((sum, day) => sum + day.revenue, 0).toFixed(2)
      }
    });
  } catch (error) {
    logger.error(`Error fetching daily sales data: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching daily sales data',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

router.get('/inventory', verifyToken, checkAdmin, async (req, res) => {
  try {
    const foods = await collections.foods.find().toArray();
    const drinks = await collections.drinks.find().toArray();
    
    const foodInventory = foods.map(food => ({
      _id: food._id,
      itemName: food.foodName,
      itemCategory: food.foodCategory || 'Uncategorized',
      quantity: food.foodQuantity || '0',
      price: parseFloat(food.foodPrice) || 0,
      orderCount: food.orderCount || 0,
      stockStatus: parseInt(food.foodQuantity) <= 5 ? 'low' : 'normal',
      lastUpdated: food.updatedAt || food.createdAt,
      type: 'food'
    }));
    
    const drinkInventory = drinks.map(drink => ({
      _id: drink._id,
      itemName: drink.drinkName,
      itemCategory: drink.drinkCategory || 'Beverages',
      quantity: drink.drinkQuantity || '0',
      price: parseFloat(drink.drinkPrice) || 0,
      orderCount: drink.orderCount || 0,
      stockStatus: parseInt(drink.drinkQuantity) <= 5 ? 'low' : 'normal',
      lastUpdated: drink.updatedAt || drink.createdAt,
      type: 'drink'
    }));
    
    const combinedInventory = [...foodInventory, ...drinkInventory];
    
    res.json({
      success: true,
      foods: foodInventory,
      drinks: drinkInventory,
      inventory: combinedInventory,
      summary: {
        totalItems: combinedInventory.length,
        foodItems: foodInventory.length,
        drinkItems: drinkInventory.length,
        lowStockItems: combinedInventory.filter(item => parseInt(item.quantity) <= 5).length,
        outOfStockItems: combinedInventory.filter(item => parseInt(item.quantity) <= 0).length
      }
    });
  } catch (error) {
    logger.error(`Error fetching inventory data: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching inventory data',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Get sales breakdown by payment method and other dimensions
router.get('/sales-breakdown', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const endDateObj = endDate ? new Date(endDate) : new Date();
    endDateObj.setHours(23, 59, 59, 999);
    
    let startDateObj;
    if (startDate) {
      startDateObj = new Date(startDate);
      startDateObj.setHours(0, 0, 0, 0);
    } else {
      startDateObj = new Date();
      startDateObj.setDate(endDateObj.getDate() - 30);
      startDateObj.setHours(0, 0, 0, 0);
    }
    
    const orders = await collections.orders.find({
      createdAt: { 
        $gte: startDateObj,
        $lte: endDateObj
      }
    }).toArray();
    
    const paymentMethodSummary = [];
    const methodCounts = {
      online: { count: 0, amount: 0 },
      whatsapp: { count: 0, amount: 0 },
      cash: { count: 0, amount: 0 }
    };
    
    orders.forEach(order => {
      const method = order.paymentMethod || 'online';
      if (!methodCounts[method]) methodCounts[method] = { count: 0, amount: 0 };
      
      methodCounts[method].count += 1;
      methodCounts[method].amount += parseFloat(order.totalPrice) || 0;
    });
    
    Object.entries(methodCounts).forEach(([method, data]) => {
      paymentMethodSummary.push({
        paymentMethod: method,
        orderCount: data.count,
        amount: data.amount.toFixed(2)
      });
    });
    
    res.json({
      success: true,
      sales: {
        byPaymentMethod: paymentMethodSummary,
        total: orders.reduce((sum, order) => sum + (parseFloat(order.totalPrice) || 0), 0).toFixed(2)
      }
    });
  } catch (error) {
    logger.error(`Error fetching sales breakdown data: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching sales breakdown data',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Get top customers
router.get('/top-customers', verifyToken, checkAdmin, async (req, res) => {
  try {
    const orders = await collections.orders.find().toArray();
    
    const customerData = {};
    
    orders.forEach(order => {
      const email = order.userEmail || order.email;
      if (!email) return;
      
      if (!customerData[email]) {
        customerData[email] = {
          email,
          name: order.buyerName || 'Unknown',
          totalSpent: 0,
          orderCount: 0,
          firstOrderDate: order.createdAt,
          lastOrderDate: order.createdAt
        };
      }
      
      customerData[email].totalSpent += parseFloat(order.totalPrice) || 0;
      customerData[email].orderCount += 1;
      
      // Track first and last order dates
      if (new Date(order.createdAt) < new Date(customerData[email].firstOrderDate)) {
        customerData[email].firstOrderDate = order.createdAt;
      }
      
      if (new Date(order.createdAt) > new Date(customerData[email].lastOrderDate)) {
        customerData[email].lastOrderDate = order.createdAt;
      }
    });
    
    // Convert to array and sort by total spent
    const customers = Object.values(customerData)
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .map(customer => ({
        ...customer,
        totalSpent: customer.totalSpent.toFixed(2),
        averageOrderValue: (customer.totalSpent / customer.orderCount).toFixed(2)
      }));
    
    res.json({
      success: true,
      customers: customers.slice(0, 20),
      totalCustomers: customers.length
    });
  } catch (error) {
    logger.error(`Error fetching top customers data: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching top customers data',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Enhanced monthly revenue endpoint
router.get('/monthly-revenue', verifyToken, checkAdmin, async (req, res) => {
  try {
    const orders = await collections.orders.find({
      // Only include paid orders
      paymentStatus: 'paid'
    }).toArray();
    
    // Calculate revenue by month
    const monthlyRevenue = {};
    const monthlyOrders = {};
    
    orders.forEach(order => {
      if (!order.createdAt || !order.totalPrice) return;
      
      const date = new Date(order.createdAt);
      const year = date.getFullYear();
      const month = date.getMonth() + 1;
      const key = `${year}-${String(month).padStart(2, '0')}`;
      
      if (!monthlyRevenue[key]) {
        monthlyRevenue[key] = 0;
        monthlyOrders[key] = 0;
      }
      
      monthlyRevenue[key] += parseFloat(order.totalPrice) || 0;
      monthlyOrders[key] += 1;
    });
    
    // Get current month and previous month for comparisons
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    
    const prevMonth = new Date(now);
    prevMonth.setMonth(prevMonth.getMonth() - 1);
    const prevMonthKey = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}`;
    
    const currentMonthRevenue = monthlyRevenue[currentMonthKey] || 0;
    const prevMonthRevenue = monthlyRevenue[prevMonthKey] || 0;
    
    let growthRate = 0;
    if (prevMonthRevenue > 0) {
      growthRate = ((currentMonthRevenue - prevMonthRevenue) / prevMonthRevenue) * 100;
    }
    
    res.json({
      success: true,
      monthlyRevenue,
      monthlyOrders,
      summary: {
        currentMonth: {
          revenue: currentMonthRevenue.toFixed(2),
          orders: monthlyOrders[currentMonthKey] || 0
        },
        previousMonth: {
          revenue: prevMonthRevenue.toFixed(2),
          orders: monthlyOrders[prevMonthKey] || 0
        },
        growthRate: growthRate.toFixed(2)
      }
    });
  } catch (error) {
    logger.error(`Error calculating monthly revenue: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error calculating monthly revenue',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Get admin dashboard statistics
router.get('/stats', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    // Base stats (unfiltered)
    const foodCount = await collections.foods.countDocuments();
    const orderCount = await collections.orders.countDocuments();
    const userCount = await collections.users.countDocuments();
    
    const recentOrders = await collections.orders
      .find()
      .sort({ createdAt: -1 })
      .limit(10)
      .toArray();
    
    const allOrders = await collections.orders.find().toArray();
    const totalRevenue = allOrders.reduce((sum, order) => {
      return sum + (Number(order.totalPrice) || 0);
    }, 0);
    
    const responseData = {
      success: true,
      stats: {
        foodCount,
        orderCount,
        userCount,
        totalRevenue,
        recentOrders
      }
    };
    
    if (startDate || endDate) {
      const endDateObj = endDate ? new Date(endDate) : new Date();
      endDateObj.setHours(23, 59, 59, 999);
      
      let startDateObj;
      if (startDate) {
        startDateObj = new Date(startDate);
        startDateObj.setHours(0, 0, 0, 0);
      } else {
        startDateObj = new Date(0);
      }
      
      const dateFilter = {
        createdAt: { 
          $gte: startDateObj, 
          $lte: endDateObj 
        }
      };
      
      const filteredOrders = await collections.orders
        .find(dateFilter)
        .sort({ createdAt: -1 })
        .toArray();
      
      const filteredOrderCount = filteredOrders.length;
      
      const filteredRevenue = filteredOrders.reduce((sum, order) => {
        return sum + (Number(order.totalPrice) || 0);
      }, 0);
      
      const filteredFoodCount = await collections.foods.countDocuments(dateFilter);
      const filteredUserCount = await collections.users.countDocuments(dateFilter);
      
      responseData.stats.filteredOrderCount = filteredOrderCount;
      responseData.stats.filteredRevenue = filteredRevenue;
      responseData.stats.filteredFoodCount = filteredFoodCount;
      responseData.stats.filteredUserCount = filteredUserCount;
      responseData.stats.filteredRecentOrders = filteredOrders.slice(0, 10);
      responseData.stats.dateRange = {
        start: startDateObj.toISOString(),
        end: endDateObj.toISOString()
      };
    }
    
    res.json(responseData);
  } catch (error) {
    logger.error(`Error getting system stats: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error getting system statistics',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Add a new endpoint for detailed sales
router.get('/detailed-sales', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const endDateObj = endDate ? new Date(endDate) : new Date();
    endDateObj.setHours(23, 59, 59, 999);

    let startDateObj;
    if (startDate) {
      startDateObj = new Date(startDate);
      startDateObj.setHours(0, 0, 0, 0);
    } else {
      startDateObj = new Date();
      startDateObj.setDate(endDateObj.getDate() - 7);
      startDateObj.setHours(0, 0, 0, 0);
    }
    
    logger.info(`Fetching detailed sales from ${startDateObj.toISOString()} to ${endDateObj.toISOString()}`);
    
    const orders = await collections.orders.find({
      createdAt: { 
        $gte: startDateObj,
        $lte: endDateObj
      },
      paymentStatus: 'paid'
    }).toArray();
    
    const detailedSales = orders.map(order => ({
      _id: order._id,
      orderReference: order.orderReference,
      foodId: order.foodId,
      foodName: order.foodName,
      foodImage: order.foodImage,
      foodPrice: order.foodPrice,
      quantity: order.quantity,
      totalPrice: order.totalPrice,
      buyerName: order.buyerName,
      email: order.email,
      createdAt: order.createdAt,
      deliveryLocation: order.deliveryLocation,
      status: order.status
    }));
    
    const salesByDay = {};
    
    orders.forEach(order => {
      const orderDate = new Date(order.createdAt);
      const dateKey = orderDate.toISOString().split('T')[0];
      
      if (!salesByDay[dateKey]) {
        salesByDay[dateKey] = {
          date: dateKey,
          count: 0,
          total: 0
        };
      }
      
      salesByDay[dateKey].count += 1;
      salesByDay[dateKey].total += parseFloat(order.totalPrice) || 0;
    });
    
    const dailySummary = Object.values(salesByDay).sort((a, b) => new Date(a.date) - new Date(b.date));
    
    res.json({
      success: true,
      detailedSales,
      dailySummary,
      summary: {
        totalItems: orders.length,
        totalAmount: orders.reduce((sum, order) => sum + parseFloat(order.totalPrice || 0), 0).toFixed(2),
        dateRange: `${startDate} to ${endDate}`
      }
    });
  } catch (error) {
    logger.error(`Error fetching detailed sales data: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching detailed sales data',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

router.get('/item-sales', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const endDateObj = endDate ? new Date(endDate) : new Date();
    endDateObj.setHours(23, 59, 59, 999);
    
    let startDateObj;
    if (startDate) {
      startDateObj = new Date(startDate);
      startDateObj.setHours(0, 0, 0, 0);
    } else {
      startDateObj = new Date(endDateObj);
      startDateObj.setHours(0, 0, 0, 0);
    }
    
    logger.info(`Fetching item sales from ${startDateObj.toISOString()} to ${endDateObj.toISOString()}`);
    
    const orders = await collections.orders.find({
      createdAt: { 
        $gte: startDateObj,
        $lte: endDateObj
      },
      paymentStatus: 'paid'
    }).toArray();
    
    const itemSales = {};
    
    orders.forEach(order => {
      // Process food orders
      if (order.foodId) {
        const foodId = order.foodId;
        const foodName = order.foodName || 'Unknown Food';
        
        const key = `food:${foodId}:${foodName}`;
        
        if (!itemSales[key]) {
          itemSales[key] = {
            itemId: foodId,
            itemName: foodName,
            itemType: 'food',
            totalQuantity: 0,
            totalRevenue: 0,
            unitPrice: parseFloat(order.foodPrice) || 0,
            orderCount: 0
          };
        }
        
        itemSales[key].totalQuantity += parseInt(order.quantity) || 0;
        itemSales[key].totalRevenue += parseFloat(order.totalPrice) || 0;
        itemSales[key].orderCount += 1;
      }
      
      if (order.drinkId) {
        const drinkId = order.drinkId;
        const drinkName = order.drinkName || 'Unknown Drink';
        
        const key = `drink:${drinkId}:${drinkName}`;
        
        if (!itemSales[key]) {
          itemSales[key] = {
            itemId: drinkId,
            itemName: drinkName,
            itemType: 'drink',
            totalQuantity: 0,
            totalRevenue: 0,
            unitPrice: parseFloat(order.drinkPrice) || 0,
            orderCount: 0
          };
        }
        
        itemSales[key].totalQuantity += parseInt(order.quantity) || 0;
        itemSales[key].totalRevenue += parseFloat(order.totalPrice) || 0;
        itemSales[key].orderCount += 1;
      }
    });
    
    // Convert to array and sort by revenue (highest first)
    const itemSalesArray = Object.values(itemSales)
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .map(item => ({
        ...item,
        totalRevenue: parseFloat(item.totalRevenue).toFixed(2),
        unitPrice: parseFloat(item.unitPrice).toFixed(2)
      }));
    
    const totalRevenue = orders.reduce((sum, order) => 
      sum + (parseFloat(order.totalPrice) || 0), 0
    );
    
    const totalItems = orders.reduce((sum, order) => 
      sum + (parseInt(order.quantity) || 0), 0
    );
    
    res.json({
      success: true,
      itemSales: itemSalesArray,
      summary: {
        totalRevenue: parseFloat(totalRevenue).toFixed(2),
        totalItems,
        orderCount: orders.length,
        foodItems: itemSalesArray.filter(item => item.itemType === 'food').length,
        drinkItems: itemSalesArray.filter(item => item.itemType === 'drink').length
      }
    });
  } catch (error) {
    logger.error(`Error fetching item sales data: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching item sales data',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Add this new endpoint to analyticsRoutes.js
router.get('/sales-summary', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const endDateObj = endDate ? new Date(endDate) : new Date();
    endDateObj.setHours(23, 59, 59, 999);
    
    let startDateObj;
    if (startDate) {
      startDateObj = new Date(startDate);
      startDateObj.setHours(0, 0, 0, 0);
    } else {
      startDateObj = new Date();
      startDateObj.setHours(0, 0, 0, 0);
    }
    
    logger.info(`Fetching sales summary from ${startDateObj.toISOString()} to ${endDateObj.toISOString()}`);
    
    const orders = await collections.orders.find({
      createdAt: { 
        $gte: startDateObj,
        $lte: endDateObj
      },
      paymentStatus: 'paid'
    }).toArray();
    
    const itemSummary = [];
    let totalAmount = 0;
    
    orders.forEach(order => {
      const date = new Date(order.createdAt);
      const quantity = parseInt(order.quantity) || 1;
      
      if (order.foodId) {
        const unitPrice = parseFloat(order.foodPrice) || 0;
        const totalPrice = parseFloat(order.totalPrice) || 0;
        
        itemSummary.push({
          itemId: order.foodId,
          itemName: order.foodName,
          itemType: 'food',
          date: date.toISOString().split('T')[0],
          quantity,
          unitPrice,
          totalPrice,
          customerName: order.buyerName || 'Anonymous',
          orderReference: order.orderReference
        });
        
        totalAmount += totalPrice;
      }
      
      if (order.drinkId) {
        const unitPrice = parseFloat(order.drinkPrice) || 0;
        const totalPrice = parseFloat(order.totalPrice) || 0;
        
        itemSummary.push({
          itemId: order.drinkId,
          itemName: order.drinkName,
          itemType: 'drink',
          date: date.toISOString().split('T')[0],
          quantity,
          unitPrice,
          totalPrice,
          customerName: order.buyerName || 'Anonymous',
          orderReference: order.orderReference
        });
        
        totalAmount += totalPrice;
      }
    });
    
    itemSummary.sort((a, b) => new Date(b.date) - new Date(a.date));
    
    res.json({
      success: true,
      items: itemSummary,
      totalAmount,
      dateRange: {
        start: startDateObj.toISOString(),
        end: endDateObj.toISOString()
      },
      summary: {
        foodItems: itemSummary.filter(item => item.itemType === 'food').length,
        drinkItems: itemSummary.filter(item => item.itemType === 'drink').length,
        totalItems: itemSummary.length
      }
    });
  } catch (error) {
    logger.error(`Error fetching sales summary: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching sales summary',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Get all staff activities (admin only)
router.get('/staff-activities', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { startDate, endDate, type, search } = req.query;
    
    const end = endDate ? new Date(endDate) : new Date();
    end.setHours(23, 59, 59, 999);
    
    let start;
    if (startDate) {
      start = new Date(startDate);
      start.setHours(0, 0, 0, 0);
    } else {
      start = new Date();
      start.setDate(start.getDate() - 7);
      start.setHours(0, 0, 0, 0);
    }
    
    const query = {
      timestamp: { $gte: start, $lte: end }
    };
    
    if (type) {
      query.activityType = type;
    }
    
    logger.info(`Fetching staff activities from ${start.toISOString()} to ${end.toISOString()}`);
    
    if (!collections.staffActivity) {
      return res.json({
        success: true,
        activities: []
      });
    }
    
    const activities = await collections.staffActivity
      .find(query)
      .sort({ timestamp: -1 })
      .toArray();
    
    const staffEmails = [...new Set(activities.map(activity => activity.email))];
    let staffNames = {};
    
    if (staffEmails.length > 0) {
      const users = await collections.users
        .find({ email: { $in: staffEmails } })
        .project({ email: 1, name: 1, displayName: 1 })
        .toArray();
      
      users.forEach(user => {
        staffNames[user.email] = user.name || user.displayName || 'Unknown';
      });
    }
    
    const enrichedActivities = activities.map(activity => ({
      ...activity,
      staffName: staffNames[activity.email] || 'Unknown'
    }));

    let filteredActivities = enrichedActivities;
    if (search) {
      const searchLower = search.toLowerCase();
      filteredActivities = enrichedActivities.filter(activity => 
        activity.staffName.toLowerCase().includes(searchLower) ||
        activity.email.toLowerCase().includes(searchLower)
      );
    }
    
    res.json({
      success: true,
      dateRange: {
        start: start.toISOString(),
        end: end.toISOString()
      },
      count: filteredActivities.length,
      activities: filteredActivities
    });
  } catch (error) {
    logger.error(`Error fetching staff activities: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching staff activities',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Delete a specific staff activity (admin only)
router.delete('/staff-activities/:id', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid activity ID format'
      });
    }
    
    const activity = await collections.staffActivity.findOne({ _id: new ObjectId(id) });
    
    if (!activity) {
      return res.status(404).json({
        success: false,
        message: 'Activity not found'
      });
    }
    
    if (activity.isDeletionRecord) {
      return res.status(403).json({
        success: false,
        message: 'Cannot delete deletion records'
      });
    }
    
    const result = await collections.staffActivity.deleteOne({ _id: new ObjectId(id) });
    
    if (result.deletedCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'Failed to delete activity'
      });
    }
    
    const deletionRecord = {
      email: req.user.email,
      role: req.user.role || 'admin',
      activityType: 'activity_deleted',
      timestamp: new Date(),
      details: {
        deletedActivityId: id,
        deletedActivityType: activity.activityType,
        deletedActivityEmail: activity.email,
        deletedActivityTimestamp: activity.timestamp
      },
      isDeletionRecord: true
    };
    
    await collections.staffActivity.insertOne(deletionRecord);
    
    logger.warn(`Admin ${req.user.email} deleted staff activity ${id}`);
    
    res.json({
      success: true,
      message: 'Activity deleted successfully and deletion record created'
    });
  } catch (error) {
    logger.error(`Error deleting staff activity: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting staff activity',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Delete all staff activities (admin only)
router.delete('/staff-activities', verifyToken, checkAdmin, async (req, res) => {
  try {
    const totalActivities = await collections.staffActivity.countDocuments({ isDeletionRecord: { $ne: true } });
    
    if (totalActivities === 0) {
      return res.status(404).json({
        success: false,
        message: 'No activities found to delete'
      });
    }
    
    const result = await collections.staffActivity.deleteMany({ isDeletionRecord: { $ne: true } });
    
    const deletionRecord = {
      email: req.user.email,
      role: req.user.role,
      activityType: 'all_activities_deleted',
      timestamp: new Date(),
      details: {
        totalDeleted: result.deletedCount,
        deletionTimestamp: new Date()
      },
      isDeletionRecord: true
    };
    
    await collections.staffActivity.insertOne(deletionRecord);
    
    logger.warn(`Admin ${req.user.email} deleted ALL staff activities (${result.deletedCount} records)`);
    
    res.json({
      success: true,
      message: `All activities deleted successfully (${result.deletedCount} records)`,
      deletedCount: result.deletedCount
    });
  } catch (error) {
    logger.error(`Error deleting all staff activities: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting staff activities',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

module.exports = router;
