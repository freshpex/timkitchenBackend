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
            ssl: true,
        });

        // Set up connection monitoring
        client.on('close', () => {
            logger.warn('Database connection closed unexpectedly');
            attemptReconnection();
        });

        client.on('timeout', () => {
            logger.warn('Database connection timed out');
            attemptReconnection();
        });

        client.on('error', (error) => {
            logger.error('Database connection error:', error);
            attemptReconnection();
        });

        db = client.db('timskitchen');
        await initializeCollections(db);
        logger.success('Successfully connected to MongoDB');
    } catch (error) {
        if (error.name === 'MongoServerSelectionError') {
            logger.error('Could not connect to MongoDB Atlas. Please check:');
            logger.error('1. Your internet connection');
            logger.error('2. Your IP address is whitelisted in MongoDB Atlas');
            logger.error('3. Your connection string is correct');
            logger.error('4. Your username and password are correct');
        }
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
    return client !== null && client.isConnected() && 
           db !== null && collections.foods !== null && collections.orders !== null;
}

// Wrapper function for database operations
async function withDatabase(operation) {
    try {
        if (!isConnected()) {
            await connectToDatabase();
        }
        return await operation();
    } catch (error) {
        if (error.name === 'MongoNetworkError' || 
            error.message.includes('connection') || 
            error.message.includes('timeout')) {
            await attemptReconnection();
            try {
                return await operation();
            } catch (retryError) {
                logger.error('Operation failed after reconnection:', retryError);
                throw retryError;
            }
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
