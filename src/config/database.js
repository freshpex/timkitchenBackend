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
    serverSelectionTimeoutMS: 10000,  // Increased from 5000ms
    socketTimeoutMS: 45000,
    retryWrites: true,
    retryReads: true,
    w: 'majority',
    useUnifiedTopology: true,
    useNewUrlParser: true  // For compatibility
};

// connection function to handle serverless environment
async function connectToDatabase() {
    try {
        // Use the complete MONGODB_URI from environment variables if available
        const uri = process.env.MONGODB_URI || `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.uamkr.mongodb.net/?retryWrites=true&w=majority`;
        
        if (!uri) {
            throw new Error('Database connection string not configured');
        }

        logger.info(`Attempting to connect to MongoDB... (timeout: ${options.serverSelectionTimeoutMS}ms)`);
        
        if (!client) {
            // Add SSL and improved timeout settings
            const enhancedOptions = {
                ...options,
                ssl: true,
                tls: true,
                tlsAllowInvalidCertificates: false,
                serverSelectionTimeoutMS: 10000, // Increase timeout to 10 seconds
                connectTimeoutMS: 30000 // 30 seconds connection timeout
            };
            
            client = new MongoClient(uri, enhancedOptions);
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
