const { MongoClient } = require('mongodb');
const logger = require('../utils/logger');

let client = null;
let db = null;
const collections = {
    drinks: null,
    foods: null,
    orders: null,
    users: null,
    staffActivity: null,
    rawMaterials: null,
    payments: null
};

const options = {
    serverApi: {
        version: '1',
        strict: true,
        deprecationErrors: true,
    },
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
};

// connection function to handle serverless environment
async function connectToDatabase() {
    try {
        if (!process.env.DB_USER || !process.env.DB_PASS) {
            throw new Error('Database credentials not configured');
        }

        const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.uamkr.mongodb.net/?retryWrites=true&w=majority`;
        
        if (!client) {
            client = new MongoClient(uri, options);
            await client.connect();
            db = client.db('timskitchen');
            collections.drinks = db.collection('drinks');
            collections.foods = db.collection('foods');
            collections.orders = db.collection('orders');
            collections.users = db.collection('users');
            collections.staffActivity = db.collection('staffActivity'); 
            collections.rawMaterials = db.collection('rawMaterials');
            collections.payments = db.collection('payments');
            logger.success('Connected to MongoDB!');
        }

        return client;
    } catch (error) {
        logger.error('MongoDB connection error:', error);
        throw error;
    }
}

async function closeDatabase() {
    if (client) {
        try {
            await client.close();
            client = null;
            db = null;
            collections.drinks = null;
            collections.foods = null;
            collections.orders = null;
            collections.users = null;
            collections.staffActivity = null;
            collections.rawMaterials = null;
            collections.payments = null;
            logger.info('Database connection closed');
        } catch (error) {
            logger.error('Error closing database connection:', error);
            throw error;
        }
    }
}

module.exports = {
    connectToDatabase,
    closeDatabase,
    collections
};
