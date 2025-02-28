const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkAdmin, loadUserRole } = require('../middleware/checkRole');
const logger = require('../utils/logger');
const { upload, uploadToSupabase } = require('../middleware/upload');

// Get current user profile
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
        role: user.role || 'member',
        profileImage: user.profileImage,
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

// Create or update user profile
router.post('/register', verifyToken, async (req, res) => {
  try {
    const { email, name } = req.body;
    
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

// Upload profile image
router.post('/profile-image', verifyToken, upload.single('profileImage'), uploadToSupabase, async (req, res) => {
  try {
    if (!req.file || !req.file.url) {
      return res.status(400).json({
        success: false,
        message: 'No image uploaded'
      });
    }
    
    await collections.users.updateOne(
      { email: req.user.email },
      { $set: { profileImage: req.file.url, updatedAt: new Date() }}
    );
    
    res.json({
      success: true,
      message: 'Profile image uploaded',
      imageUrl: req.file.url
    });
  } catch (error) {
    logger.error(`Error uploading profile image: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error uploading profile image'
    });
  }
});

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
    
    if (!role || !['admin', 'member'].includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Must be either "admin" or "member"'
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
    
    logger.info(`User role updated: ${email} -> ${role}`);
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

// Sync Firebase user with MongoDB database
router.post('/user/sync', verifyToken, async (req, res) => {
  try {
    const { uid, email, displayName } = req.body;
    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email is required for user synchronization'
      });
    }
    
    if (req.user.email !== email) {
      return res.status(403).json({
        success: false,
        message: 'You can only sync your own account'
      });
    }
    
    let user = await collections.users.findOne({ 
      $or: [{ email }, { uid }]
    });
    
    if (user) {
      const result = await collections.users.updateOne(
        { email },
        { 
          $set: { 
            uid: uid || user.uid,
            displayName: displayName || user.displayName,
            lastLogin: new Date(),
            updatedAt: new Date()
          }
        }
      );
      
      user = await collections.users.findOne({ email });
      
      logger.info(`User synced/updated: ${email}`);
    } else {
      const newUser = {
        email,
        uid,
        displayName,
        role: 'member',
        createdAt: new Date(),
        updatedAt: new Date(),
        lastLogin: new Date()
      };
      
      await collections.users.insertOne(newUser);
      user = newUser;
      
      logger.info(`New user created during sync: ${email}`);
    }
    
    res.json({
      success: true,
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        role: user.role || 'member',
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    logger.error(`Error syncing user: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error syncing user data'
    });
  }
});

module.exports = router;
