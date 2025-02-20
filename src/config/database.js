const { MongoClient } = require('mongodb');
const logger = require('../utils/logger');

let client = null;
let db = null;
const collections = {
    foods: null,
    orders: null
};

async function connectToDatabase() {
    try {
        if (!process.env.DB_USER || !process.env.DB_PASS) {
            throw new Error('Database credentials not configured');
        }

        const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.uamkr.mongodb.net/?retryWrites=true&w=majority`;
        
        logger.info('Connecting to MongoDB...');
        client = new MongoClient(uri, {
            serverApi: {
                version: '1',
                strict: true,
                deprecationErrors: true,
            }
        });

        await client.connect();
        logger.success('Connected to MongoDB!');

        db = client.db('timskitchen');
        collections.foods = db.collection('foods');
        collections.orders = db.collection('orders');

        // Test the connection
        await db.command({ ping: 1 });
        logger.info('Database connection verified');

        return client;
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
        logger.info('Database connection closed');
    }
}

module.exports = {
    connectToDatabase,
    closeDatabase,
    collections
};
