const { MongoClient } = require('mongodb');
const logger = require('../utils/logger');

let client = null;
let db = null;
const collections = {
    foods: null,
    orders: null
};

let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_INTERVAL = 5000;

async function initializeCollections(database) {
    collections.foods = database.collection('foods');
    collections.orders = database.collection('orders');
    await database.command({ collStats: 'foods' });
    await database.command({ collStats: 'orders' });
}

async function attemptReconnection() {
    if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        logger.error('Max reconnection attempts reached. Please check your database connection.');
        throw new Error('Failed to reconnect to database after multiple attempts');
    }

    try {
        reconnectAttempts++;
        logger.info(`Attempting to reconnect... (Attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
        await connectToDatabase();
        reconnectAttempts = 0;
        logger.success('Successfully reconnected to database');
    } catch (error) {
        logger.error(`Reconnection attempt ${reconnectAttempts} failed:`, error.message);
        setTimeout(attemptReconnection, RECONNECT_INTERVAL);
    }
}

async function connectToDatabase() {
    try {
        if (!process.env.MONGODB_URI) {
            throw new Error('MONGODB_URI is not defined in environment variables');
        }

        logger.info('Connecting to database...');
        client = await MongoClient.connect(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 30000,
            connectTimeoutMS: 30000,
            socketTimeoutMS: 45000,
            maxPoolSize: 50,
            minPoolSize: 10,
            retryWrites: true,
            // Remove ssl option if connecting to local MongoDB
            // ssl: true,
        });

        // Test the connection
        await client.db().command({ ping: 1 });

        db = client.db('timskitchen');
        await initializeCollections(db);
        logger.success('Successfully connected to MongoDB');
    } catch (error) {
        logger.error('MongoDB connection error:', error);
        throw error;
    }
}

async function closeDatabase() {
    if (client) {
        await client.close();
        client = null;
        db = null;
        collections.foods = null;
        collections.orders = null;
    }
}

function isConnected() {
    try {
        // Modern way to check MongoDB connection
        return client !== null && 
               client.topology && 
               client.topology.isConnected() && 
               db !== null && 
               collections.foods !== null && 
               collections.orders !== null;
    } catch (error) {
        logger.error('Error checking connection status:', error);
        return false;
    }
}

// Wrapper function for database operations
async function withDatabase(operation) {
    try {
        if (!client || !db) {
            await connectToDatabase();
        }
        return await operation();
    } catch (error) {
        if (error.name === 'MongoNetworkError' || 
            error.message.includes('topology') || 
            error.message.includes('connection') || 
            error.message.includes('timeout')) {
            logger.warn('Database connection issue detected, attempting reconnection...');
            await reconnectAttempts();
            return await operation();
        }
        throw error;
    }
}

module.exports = {
    collections,
    connectToDatabase,
    closeDatabase,
    isConnected,
    withDatabase
};
