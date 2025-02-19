const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const foodRoutes = require('./routes/foodRoutes');
const authRoutes = require('./routes/authRoutes');

const app = express();

// Middleware
app.use(express.json());
app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true
}));
app.use(cookieParser());

// Routes
app.use('/api/foods', foodRoutes);
app.use('/api', authRoutes);

// Base route
app.get('/', (req, res) => {
  res.send('Restaurant website is running');
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ message: 'Something went wrong!' });
});

module.exports = app;
