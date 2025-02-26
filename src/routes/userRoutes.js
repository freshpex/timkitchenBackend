const express = require('express');
const router = express.Router();
const { upload, uploadToSupabase } = require('../middleware/upload');
const logger = require('../utils/logger');

// Upload profile image
router.post('/upload-profile-image', upload.single('profileImage'), uploadToSupabase, async (req, res) => {
    try {
        if (!req.file) {
            logger.warn('Profile image upload attempted but no file was provided');
            return res.status(400).json({
                success: false,
                error: 'No image file provided'
            });
        }
        
        const imageUrl = req.file.url;

        if (!imageUrl) {
            logger.error('Missing image URL after Supabase upload');
            return res.status(500).json({
                success: false,
                error: 'Failed to generate image URL'
            });
        }
        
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
