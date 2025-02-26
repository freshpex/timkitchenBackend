const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger');

// Function to initialize Firebase Admin SDK
const initializeFirebaseAdmin = () => {
  try {
    // Check if already initialized
    if (admin.apps.length) {
      logger.info('Firebase Admin SDK already initialized');
      return admin;
    }

    // Try to find a service account file
    const serviceAccountPath = path.join(__dirname, '..', 'serviceAccountKey.json');
    
    if (fs.existsSync(serviceAccountPath)) {
      logger.info(`Found service account file at: ${serviceAccountPath}`);
      const serviceAccount = require(serviceAccountPath);
      
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
      logger.info('Firebase Admin SDK initialized with service account file');
    } else {
      // For development testing, create a mock admin API
      logger.warn('No service account file found. Creating mock verification.');
      
      // Mock admin for development purposes
      const mockAdmin = {
        auth: () => ({
          verifyIdToken: async (token) => {
            // Extract data from token for testing
            // WARNING: This is NOT secure and should ONLY be used for development
            try {
              const base64Url = token.split('.')[1];
              const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
              const jsonPayload = decodeURIComponent(atob(base64).split('').map(c => {
                return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
              }).join(''));
              
              const payload = JSON.parse(jsonPayload);
              logger.info(`Mock verification successful for: ${payload.email}`);
              
              return {
                uid: payload.sub || payload.user_id || 'test-uid',
                email: payload.email || 'test@example.com',
                name: payload.name || 'Test User'
              };
            } catch (error) {
              logger.error('Mock token verification failed:', error);
              throw new Error('Invalid token format');
            }
          }
        })
      };
      
      return mockAdmin;
    }
    
    return admin;
  } catch (error) {
    logger.error('Firebase Admin initialization error:', error);
    throw new Error(`Firebase Admin initialization failed: ${error.message}`);
  }
};

// Global polyfill for atob if needed
if (typeof atob === 'undefined') {
  global.atob = (b64) => Buffer.from(b64, 'base64').toString('binary');
}

// Expose the initialized Firebase Admin SDK
module.exports = initializeFirebaseAdmin();
