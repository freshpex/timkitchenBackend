const express = require('express');
const router = express.Router();
const { ObjectId } = require('mongodb');
const { collections } = require('../config/database');
const verifyToken = require('../middleware/verifyToken');
const { checkStaff, logStaffActivity } = require('../middleware/checkRole');
const logger = require('../utils/logger');

// Get all raw materials
router.get('/raw-materials', verifyToken, checkStaff, async (req, res) => {
  try {
    if (!collections.rawMaterials) {
      logger.error('Raw materials collection is not initialized');
      return res.status(500).json({
        success: false,
        message: 'Raw materials functionality is not available'
      });
    }

    try {
      await logStaffActivity(req, req.user, 'raw_materials_viewed');
    } catch (logError) {
      logger.warn(`Failed to log raw materials access: ${logError.message}`);
    }

    const { search, sort, status, lowStock, startDate, endDate } = req.query;
    
    // Build query
    let query = {};
    
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { supplier: { $regex: search, $options: 'i' } },
      ];
    }
    
    if (status && ['active', 'depleted', 'discontinued'].includes(status)) {
      query.status = status;
    }
    
    if (lowStock === 'true') {
      query.$expr = { $lte: ["$quantity", "$minStockLevel"] };
    }

    if (startDate || endDate) {
      query.createdAt = {};
      
      if (startDate) {
        const startDateObj = new Date(startDate);
        startDateObj.setHours(0, 0, 0, 0);
        query.createdAt.$gte = startDateObj;
      }
      
      if (endDate) {
        const endDateObj = new Date(endDate);
        endDateObj.setHours(23, 59, 59, 999);
        query.createdAt.$lte = endDateObj;
      }
    }

    // Execute query
    let materialsQuery = collections.rawMaterials.find(query);
    
    // Apply sorting
    if (sort) {
      const [field, direction] = sort.split(':');
      const sortDirection = direction === 'desc' ? -1 : 1;
      
      if (['name', 'quantity', 'supplier', 'createdAt', 'updatedAt', 'cost'].includes(field)) {
        materialsQuery = materialsQuery.sort({ [field]: sortDirection });
      }
    } else {
      // Default sort by name
      materialsQuery = materialsQuery.sort({ name: 1 });
    }

    const materials = await materialsQuery.toArray();
    
    const lowStockCount = materials.filter(
      item => item.minStockLevel && item.quantity <= item.minStockLevel
    ).length;

    res.json({
      success: true,
      count: materials.length,
      lowStockCount,
      materials,
      filters: {
        date: startDate || endDate ? {
          startDate: startDate || null,
          endDate: endDate || null
        } : null
      }
    });
  } catch (error) {
    logger.error(`Error fetching raw materials: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching raw materials',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Get a single raw material by ID
router.get('/raw-materials/:id', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid material ID format'
      });
    }
    
    const material = await collections.rawMaterials.findOne({ _id: new ObjectId(id) });
    
    if (!material) {
      return res.status(404).json({
        success: false,
        message: 'Material not found'
      });
    }
    
    res.json({
      success: true,
      material
    });
  } catch (error) {
    logger.error(`Error fetching raw material: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error fetching material details'
    });
  }
});

// Create a new raw material
router.post('/raw-materials', verifyToken, checkStaff, async (req, res) => {
  try {
    const materialData = {
      ...req.body,
      createdAt: new Date(),
      updatedAt: new Date(),
      createdBy: req.user.email,
      status: 'active'
    };
    
    // Validate required fields
    const requiredFields = ['name', 'quantity', 'unit'];
    const missingFields = requiredFields.filter(field => !materialData[field]);
    
    if (missingFields.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Missing required fields: ${missingFields.join(', ')}`
      });
    }
    
    if (materialData.quantity) materialData.quantity = Number(materialData.quantity);
    if (materialData.cost) materialData.cost = Number(materialData.cost);
    if (materialData.minStockLevel) materialData.minStockLevel = Number(materialData.minStockLevel);
    
    const result = await collections.rawMaterials.insertOne(materialData);
    
    const insertedMaterial = await collections.rawMaterials.findOne({ _id: result.insertedId });
    
    // Log activity
    await logStaffActivity(req, req.user, 'raw_material_added', {
      materialId: result.insertedId.toString(),
      materialName: materialData.name,
      quantity: materialData.quantity,
      unit: materialData.unit
    });
    
    logger.info(`Raw material added: ${materialData.name} by ${req.user.email}`);
    
    res.status(201).json({
      success: true,
      message: 'Material added successfully',
      materialId: result.insertedId,
      material: insertedMaterial
    });
  } catch (error) {
    logger.error(`Error adding raw material: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error adding material',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Update a raw material
router.put('/raw-materials/:id', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid material ID format'
      });
    }
    
    const updateData = {
      ...req.body,
      updatedAt: new Date(),
      updatedBy: req.user.email
    };
    
    delete updateData._id;
    delete updateData.createdAt;
    delete updateData.createdBy;
    
    if (updateData.quantity !== undefined) updateData.quantity = Number(updateData.quantity);
    if (updateData.cost !== undefined) updateData.cost = Number(updateData.cost);
    if (updateData.minStockLevel !== undefined) updateData.minStockLevel = Number(updateData.minStockLevel);
    
    const originalMaterial = await collections.rawMaterials.findOne({ _id: new ObjectId(id) });
    
    if (!originalMaterial) {
      return res.status(404).json({
        success: false,
        message: 'Material not found'
      });
    }
    
    if (updateData.quantity !== undefined && updateData.quantity !== originalMaterial.quantity) {
      updateData.lastStockUpdate = new Date();
    }
    
    // Update the material
    const result = await collections.rawMaterials.updateOne(
      { _id: new ObjectId(id) },
      { $set: updateData }
    );
    
    if (result.matchedCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'Material not found'
      });
    }
    
    // Log activity
    await logStaffActivity(req, req.user, 'raw_material_updated', {
      materialId: id,
      materialName: originalMaterial.name,
      changes: getChanges(originalMaterial, updateData)
    });
    
    logger.info(`Raw material updated: ${id} by ${req.user.email}`);
    
    res.json({
      success: true,
      message: 'Material updated successfully'
    });
  } catch (error) {
    logger.error(`Error updating raw material: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating material',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Update quantity only (for quick stock updates)
router.patch('/raw-materials/:id/quantity', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    const { adjustment, newQuantity, reason } = req.body;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid material ID format'
      });
    }
    
    const originalMaterial = await collections.rawMaterials.findOne({ _id: new ObjectId(id) });
    
    if (!originalMaterial) {
      return res.status(404).json({
        success: false,
        message: 'Material not found'
      });
    }
    
    let updatedQuantity;
    let changeDescription;
    
    if (newQuantity !== undefined) {
      updatedQuantity = Number(newQuantity);
      changeDescription = `Set from ${originalMaterial.quantity} to ${updatedQuantity}`;
    } else if (adjustment !== undefined) {
      updatedQuantity = Math.max(0, originalMaterial.quantity + Number(adjustment));
      changeDescription = `Adjusted by ${adjustment} from ${originalMaterial.quantity} to ${updatedQuantity}`;
    } else {
      return res.status(400).json({
        success: false,
        message: 'Either newQuantity or adjustment must be provided'
      });
    }
    
    let statusUpdate = {};
    if (updatedQuantity === 0 && originalMaterial.status !== 'discontinued') {
      statusUpdate = { status: 'depleted' };
    } else if (updatedQuantity > 0 && originalMaterial.status === 'depleted') {
      statusUpdate = { status: 'active' };
    }
    
    // Update the material
    const result = await collections.rawMaterials.updateOne(
      { _id: new ObjectId(id) },
      { 
        $set: { 
          quantity: updatedQuantity, 
          lastStockUpdate: new Date(),
          updatedAt: new Date(),
          updatedBy: req.user.email,
          ...statusUpdate
        } 
      }
    );
    
    await logStaffActivity(req, req.user, 'raw_material_quantity_updated', {
      materialId: id,
      materialName: originalMaterial.name,
      change: changeDescription,
      reason: reason || 'No reason provided'
    });
    
    logger.info(`Raw material quantity updated: ${originalMaterial.name} ${changeDescription} by ${req.user.email}`);
    
    res.json({
      success: true,
      message: 'Quantity updated successfully',
      newQuantity: updatedQuantity,
      newStatus: statusUpdate.status || originalMaterial.status
    });
  } catch (error) {
    logger.error(`Error updating material quantity: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error updating quantity',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Delete a raw material
router.delete('/raw-materials/:id', verifyToken, checkStaff, async (req, res) => {
  try {
    const { id } = req.params;
    
    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid material ID format'
      });
    }
    
    // Admin-only check (for permanent deletion)
    if (req.user.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Only admins can delete materials'
      });
    }
    
    const material = await collections.rawMaterials.findOne({ _id: new ObjectId(id) });
    
    if (!material) {
      return res.status(404).json({
        success: false,
        message: 'Material not found'
      });
    }
    
    // Delete the material
    const result = await collections.rawMaterials.deleteOne({ _id: new ObjectId(id) });
    
    if (result.deletedCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'Failed to delete material'
      });
    }
    
    // Log activity
    await logStaffActivity(req, req.user, 'raw_material_deleted', {
      materialId: id,
      materialName: material.name,
      materialDetails: material
    });
    
    logger.warn(`Raw material deleted: ${material.name} by ${req.user.email}`);
    
    res.json({
      success: true,
      message: 'Material deleted successfully'
    });
  } catch (error) {
    logger.error(`Error deleting raw material: ${error.message}`);
    res.status(500).json({
      success: false,
      message: 'Error deleting material',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// Helper function to identify changes between original and updated material
function getChanges(original, updates) {
  const changes = {};
  
  for (const [key, value] of Object.entries(updates)) {
    if (original[key] !== value && key !== 'updatedAt' && key !== 'updatedBy') {
      changes[key] = {
        from: original[key],
        to: value
      };
    }
  }
  
  return changes;
}

module.exports = router;
