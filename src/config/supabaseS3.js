const { S3Client } = require('@aws-sdk/client-s3');
const logger = require('../utils/logger');

// Initialize S3 client with Supabase credentials
const s3Client = new S3Client({
  region: process.env.SUPABASE_S3_REGION || 'us-west-1',
  endpoint: process.env.SUPABASE_S3_ENDPOINT,
  credentials: {
    accessKeyId: process.env.SUPABASE_S3_KEY_ID,
    secretAccessKey: process.env.SUPABASE_S3_SECRET_KEY
  },
  forcePathStyle: true
});

logger.info('Supabase S3 client initialized');

module.exports = s3Client;
