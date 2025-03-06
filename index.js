require('dotenv').config();
const app = require('./src/app');
const { connectToDatabase, closeDatabase } = require('./src/config/database');
const logger = require('./src/utils/logger');

const port = process.env.PORT || 5000;

async function startServer() {
    try {
        await connectToDatabase();
        
        app.listen(port, () => {
            logger.success(`Server is running at http://localhost:${port}`);
        });

        // Handle graceful shutdown
        process.on('SIGTERM', async () => {
            logger.info('SIGTERM received. Shutting down gracefully');
            await closeDatabase();
            process.exit(0);
        });

    } catch (error) {
        logger.error('Failed to start server:', error);
        process.exit(1);
    }
}

startServer();

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
    logger.error('Unhandled Promise rejection:', err);
    process.exit(1);
});