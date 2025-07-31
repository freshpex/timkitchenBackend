const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const requestLogger = require('./middleware/requestLogger');
const { errorHandler } = require('./middleware/errorHandler');
const foodRoutes = require('./routes/foodRoutes');
const drinkRoutes = require('./routes/drinkRoutes');
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const adminRoutes = require('./routes/adminRoutes');
const staffRoutes = require('./routes/staffRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const rawMaterialsRoutes = require('./routes/rawMaterialsRoutes');
const orderRoutes = require('./routes/orderRoutes');

const app = express();

// Security middleware
app.use(express.json({ limit: '10kb' }));
// Enhanced CORS configuration
app.use(cors({
    origin: function(origin, callback) {
        const allowedOrigins = [
            'http://localhost:5173', 
            'http://localhost:3000',
            'https://timskitchenb.vercel.app',
            'https://timskitchen.vercel.app', 
            'https://timskitchen4u.vercel.app',
            'https://www.timskitchen.vercel.app',
            'https://www.timskitchen4u.vercel.app'
        ];
        
        // Allow requests with no origin (like mobile apps, curl requests, etc.)
        if (!origin) return callback(null, true);
        
        if (allowedOrigins.indexOf(origin) !== -1 || origin.endsWith('timskitchen.vercel.app') || origin.endsWith('timskitchen4u.vercel.app')) {
            callback(null, true);
        } else {
            console.log(`Origin ${origin} not allowed by CORS`);
            callback(null, true); // Temporarily allowing all origins for debugging
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
    exposedHeaders: ['Access-Control-Allow-Origin'],
    maxAge: 86400 // Cache preflight requests for 24 hours
}));
app.use(cookieParser());

// Request logging
app.use(requestLogger);

// Routes
app.use('/api', foodRoutes);
app.use('/api', drinkRoutes);
app.use('/api', authRoutes);
app.use('/api', userRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/admin', analyticsRoutes);
app.use('/api/staff', rawMaterialsRoutes);
app.use('/api', orderRoutes);

// Base route
app.get('/', (req, res) => {
    res.send('Restaurant website is running');
});

// Health check route
app.get('/health', (req, res) => {
    const { collections } = require('./config/database');
    const status = {
        server: 'running',
        timestamp: new Date().toISOString(),
        database: collections.users ? 'connected' : 'disconnected',
        env: process.env.NODE_ENV
    };
    res.json(status);
});

// Error handling
app.use(errorHandler);

// 404 handler
app.use('*', (req, res) => {
    res.status(404).json({
        status: 'fail',
        message: `Can't find ${req.originalUrl} on this server!`
    });
});

module.exports = app;
