const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { PutObjectCommand } = require('@aws-sdk/client-s3');
const s3Client = require('../config/supabaseS3');
const logger = require('../utils/logger');

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.match(/^image\/(jpg|jpeg|png|gif|webp)$/)) {
      return cb(new Error('Only image files are allowed!'), false);
    }
    cb(null, true);
  }
});

/**
 * Middleware to upload files to Supabase storage
 */
const uploadToSupabase = async (req, res, next) => {
  try {
    if (!req.file) {
      logger.info('No file uploaded, skipping Supabase upload');
      return next();
    }

    const file = req.file;
    logger.info(`Processing file upload: ${file.originalname}`);

    // Create a unique filename
    const filename = `${uuidv4()}-${file.originalname.replace(/\s+/g, '_')}`;
    
    // Determine folder based on file field name or route
    let folder = 'timskitchen'; // default folder

    // If uploading a profile image
    if (file.fieldname === 'profileImage' || req.path.includes('profile-image')) {
      folder = 'profiles';
      logger.info('Detected profile image upload');
    } else if (file.fieldname === 'foodImage') {
      folder = 'timskitchen';
      logger.info('Detected food image upload');
    }else if (file.fieldname === 'drinkImage') {
      folder = 'timskitchen';
      logger.info('Detected food drink upload');
    }
    
    const filePath = `${folder}/${filename}`;
    logger.info(`Uploading to path: ${filePath}`);

    // Upload to Supabase S3
    const command = new PutObjectCommand({
      Bucket: process.env.SUPABASE_S3_BUCKET_NAME,
      Key: filePath,
      Body: file.buffer,
      ContentType: file.mimetype,
      ACL: 'public-read'
    });

    await s3Client.send(command);
    
    req.file.filename = filename;
    
    // Construct the public URL
    const fileUrl = `${process.env.SUPABASE_S3_PUBLIC_IMAGE_ENDPOINT}/${filePath}`;
    logger.info(`File uploaded to Supabase: ${fileUrl}`);
    
    // Attach the URL to the request
    req.file.url = fileUrl;
    
    next();
  } catch (error) {
    logger.error('Upload to Supabase failed:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to upload image'
    });
  }
};

module.exports = { upload, uploadToSupabase };
