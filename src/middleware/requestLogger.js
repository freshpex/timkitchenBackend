const logger = require('../utils/logger');

const requestLogger = (req, res, next) => {
    const start = Date.now();
    
    logger.request(req);
    
    // Log request body if it exists and isn't a file upload
    if (req.body && Object.keys(req.body).length > 0 && !req.is('multipart/form-data')) {
        logger.info(`Request Body: ${JSON.stringify(req.body)}`);
    }

    // Capture response
    const originalSend = res.send;
    res.send = function(data) {
        const duration = Date.now() - start;
        
        // Log response status and time
        const statusColor = res.statusCode >= 400 ? 'error' : 'success';
        logger[statusColor](`Response ${res.statusCode} sent in ${duration}ms`);
        
        originalSend.apply(res, arguments);
    };

    next();
};

module.exports = requestLogger;
