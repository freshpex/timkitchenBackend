const express = require('express');
const router = express.Router();
const { upload, uploadToSupabase } = require('../middleware/upload');
const logger = require('../utils/logger');

// Upload profile image
router.post('/upload-profile-image', upload.single('profileImage'), uploadToSupabase, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                error: 'No image file provided'
            });
        }

        // Return the public URL for the uploaded image
        const imageUrl = `${process.env.SUPABASE_S3_ENDPOINT}/object/public/${process.env.SUPABASE_S3_BUCKET_NAME}/profiles/${req.file.filename}`;
        
        logger.info(`Profile image uploaded successfully: ${imageUrl}`);
        
        res.status(201).json({
            success: true,
            imageUrl,
            message: 'Profile image uploaded successfully'
        });
    } catch (error) {
        logger.error('Error uploading profile image:', error);
        res.status(500).json({
            success: false,
            error: 'Failed to upload profile image'
        });
    }
});

module.exports = router;
