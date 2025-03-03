const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkAdmin, loadUserRole } = require('../middleware/checkRole');
const logger = require('../utils/logger');
const { upload, uploadToSupabase } = require('../middleware/upload');

router.get('/user/profile', verifyToken, loadUserRole, async (req, res) => {
  try {
    const user = await collections.users.findOne({ email: req.user.email });
    
    if (!user) {
      return res.status(404).json({ 
        success: false, 
        message: 'User not found' 
      });
    }
    
    res.json({ 
      success: true, 
      user: {
        email: user.email,
        name: user.name,
        displayName: user.displayName,
        role: user.role || 'member',
        profileImage: user.profileImage,
        photoURL: user.photoURL,
        phone: user.phone,
        createdAt: user.createdAt
      } 
    });
  } catch (error) {
    logger.error(`Error fetching user profile: ${error.message}`);
    res.status(500).json({ 
      success: false, 
      message: 'Error fetching user profile' 
    });
  }
});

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
    
    logger.info('Profile image uploaded successfully');
    res.status(200).json({
      success: true,
      imageUrl: req.file.url
    });
  } catch (error) {
    logger.error('Error uploading profile image:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to upload profile image'
    });
  }
});

// Sync user data with backend database
router.post('/user/sync', verifyToken, async (req, res) => {
  try {
    const { email, uid, displayName, photoURL, phone } = req.body;
    
    if (!email) {
      return res.status(400).json({
        success: false,
        error: 'Email is required'
      });
    }
    
    const existingUser = await collections.users.findOne({ email });
    
    if (existingUser) {
      await collections.users.updateOne(
        { email },
        { 
          $set: { 
            displayName: displayName || existingUser.displayName,
            photoURL: photoURL || existingUser.photoURL,
            phone: phone || existingUser.phone,
            updatedAt: new Date()
          } 
        }
      );
      
      logger.info(`User data synced for existing user: ${email}`);
      return res.status(200).json({
        success: true,
        message: 'User data synced successfully'
      });
    }
    
    // Create new user if not exists
    const newUser = {
      email,
      uid,
      displayName: displayName || '',
      photoURL: photoURL || null,
      phone: phone || null,
      role: 'member',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    await collections.users.insertOne(newUser);
    
    logger.info(`New user created during sync: ${email} with name: ${displayName}`);
    res.status(201).json({
      success: true,
      message: 'User created and synced successfully'
    });
  } catch (error) {
    logger.error('Error syncing user data:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to sync user data'
    });
  }
});

// Check if user is admin
router.get('/user/check-admin', verifyToken, loadUserRole, async (req, res) => {
  try {
    const user = await collections.users.findOne({ email: req.user.email });
    
    res.json({
      success: true,
      email: req.user.email,
      isAdmin: user?.role === 'admin',
      role: user?.role || 'member',
      userInDb: !!user
    });
  } catch (error) {
    logger.error(`Error checking admin status: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error checking admin status'
    });
  }
});

// Register route (separate from sync)
router.post('/register', verifyToken, async (req, res) => {
  try {
    const { email, name, phone } = req.body;
    
    if (!email || !name) {
      return res.status(400).json({ 
        success: false, 
        message: 'Email and name are required' 
      });
    }
    
    if (email !== req.user.email) {
      return res.status(403).json({ 
        success: false, 
        message: 'You can only register your own account' 
      });
    }
    
    // Check if user already exists
    const existingUser = await collections.users.findOne({ email });
    
    if (existingUser) {
      await collections.users.updateOne(
        { email },
        { $set: { 
          name,
          phone: phone || existingUser.phone,
          updatedAt: new Date()
        }}
      );
      
      logger.info(`User updated: ${email}`);
      return res.json({ 
        success: true, 
        message: 'User profile updated'
      });
    }
    
    // Create new user
    const newUser = {
      email,
      name,
      phone,
      role: 'member',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    
    await collections.users.insertOne(newUser);
    
    logger.info(`New user registered: ${email}`);
    res.status(201).json({ 
      success: true, 
      message: 'User registered successfully'
    });
  } catch (error) {
    logger.error(`Error registering user: ${error.message}`);
    res.status(500).json({ 
      success: false, 
      message: 'Error registering user'
    });
  }
});

// ADMIN ROUTES

// Get all users (admin only)
router.get('/admin/users', verifyToken, checkAdmin, async (req, res) => {
  try {
    const users = await collections.users
      .find()
      .project({ password: 0 })
      .toArray();
    
    res.json({ 
      success: true, 
      count: users.length,
      users 
    });
  } catch (error) {
    logger.error(`Error fetching users: ${error.message}`);
    res.status(500).json({ 
      success: false, 
      message: 'Error fetching users' 
    });
  }
});

// Update user role (admin only)
router.patch('/admin/users/:email/role', verifyToken, checkAdmin, async (req, res) => {
  try {
    const { email } = req.params;
    const { role } = req.body;
    
    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email is required'
      });
    }
    
    // Updated to include all valid roles
    const validRoles = ['admin', 'manager', 'chef', 'cashier', 'member'];
    if (!role || !validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: `Invalid role. Must be one of: ${validRoles.join(', ')}`
      });
    }
    
    const result = await collections.users.updateOne(
      { email },
      { $set: { role, updatedAt: new Date() }}
    );
    
    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    const isStaffRole = ['admin', 'manager', 'chef', 'cashier'].includes(role);
    if (isStaffRole) {
      logger.info(`User promoted to staff role: ${email} -> ${role}`);
    } else {
      logger.info(`User demoted to regular member: ${email}`);
    }
    
    res.json({
      success: true,
      message: `User role updated to ${role}`
    });
  } catch (error) {
    logger.error(`Error updating user role: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating user role'
    });
  }
});

module.exports = router;
