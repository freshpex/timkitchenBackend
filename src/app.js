const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const foodRoutes = require('./routes/foodRoutes');
const authRoutes = require('./routes/authRoutes');
const requestLogger = require('./middleware/requestLogger');
const logger = require('./utils/logger');

const app = express();

// Middleware
app.use(requestLogger);
app.use(express.json());
app.use(cors({
  origin: ['http://localhost:5173', '*'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']
}));
app.use(cookieParser());

// Routes
app.use('/api/foods', foodRoutes);
app.use('/api', authRoutes);
app.use('/api', foodRoutes);

// Base route
app.get('/', (req, res) => {
  res.send('Restaurant website is running');
});

// Error handling middleware
app.use((err, req, res, next) => {
  logger.error('Server Error:', err);
  res.status(500).json({ 
    success: false, 
    message: err.message || 'Something went wrong!' 
  });
});

// 404 handler
app.use((req, res) => {
  logger.warn(`Route not found: ${req.originalUrl}`);
  res.status(404).json({
    success: false,
    message: 'Route not found'
  });
});

module.exports = app;
