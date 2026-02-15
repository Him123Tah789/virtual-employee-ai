/**
 * V1 Brands API Routes
 * Brand management endpoints
 */

const express = require('express');
const router = express.Router();
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const db = require('../../db/pool');
const { authenticate, authorize } = require('../../middleware/auth');

// Validation schemas
const createBrandSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z.string().min(1).max(255).regex(/^[a-z0-9-]+$/),
  settings: z.record(z.any()).optional(),
  logoUrl: z.string().url().optional(),
  colors: z.object({
    primary: z.string().default('#000000'),
    secondary: z.string().default('#ffffff'),
    accent: z.string().optional()
  }).optional(),
  fonts: z.object({
    heading: z.string().default('Inter'),
    body: z.string().default('Inter')
  }).optional(),
  tone: z.enum(['professional', 'casual', 'friendly', 'luxurious', 'playful']).default('professional')
});

const updateBrandSchema = createBrandSchema.partial();

/**
 * GET /v1/brands
 * List available brands endpoints (when no auth)
 */
router.get('/info', (req, res) => {
  res.json({
    success: true,
    endpoints: {
      'POST /': 'Create a new brand (auth required)',
      'GET /': 'List all brands (auth required)',
      'GET /:brandId': 'Get brand details (auth required)',
      'PUT /:brandId': 'Update a brand (auth required)',
      'DELETE /:brandId': 'Delete a brand (admin only)'
    }
  });
});

/**
 * POST /v1/brands
 * Create a new brand
 */
router.post('/', authenticate, async (req, res) => {
  try {
    const data = createBrandSchema.parse(req.body);
    
    // Check slug uniqueness
    const existing = await db.query(
      'SELECT id FROM brands WHERE slug = $1',
      [data.slug]
    );
    
    if (existing.rows.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Brand slug already exists'
      });
    }
    
    const brandId = uuidv4();
    
    await db.query(
      `INSERT INTO brands (id, name, slug, settings_json, logo_url, colors, fonts, tone, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        brandId,
        data.name,
        data.slug,
        JSON.stringify(data.settings || {}),
        data.logoUrl,
        JSON.stringify(data.colors || { primary: '#000000', secondary: '#ffffff' }),
        JSON.stringify(data.fonts || { heading: 'Inter', body: 'Inter' }),
        data.tone,
        req.user.id
      ]
    );
    
    res.status(201).json({
      success: true,
      brandId,
      message: 'Brand created'
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Create brand error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/brands
 * List brands
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM brands ORDER BY created_at DESC'
    );
    
    res.json({
      success: true,
      brands: result.rows
    });
  } catch (error) {
    console.error('List brands error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/brands/:id
 * Get brand details
 */
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM brands WHERE id = $1 OR slug = $1',
      [req.params.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Brand not found'
      });
    }
    
    res.json({
      success: true,
      brand: result.rows[0]
    });
  } catch (error) {
    console.error('Get brand error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * PUT /v1/brands/:id
 * Update a brand
 */
router.put('/:id', authenticate, async (req, res) => {
  try {
    const data = updateBrandSchema.parse(req.body);
    
    // Build update query dynamically
    const updates = [];
    const values = [];
    let paramIndex = 1;
    
    if (data.name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(data.name);
    }
    if (data.slug !== undefined) {
      updates.push(`slug = $${paramIndex++}`);
      values.push(data.slug);
    }
    if (data.settings !== undefined) {
      updates.push(`settings_json = $${paramIndex++}`);
      values.push(JSON.stringify(data.settings));
    }
    if (data.logoUrl !== undefined) {
      updates.push(`logo_url = $${paramIndex++}`);
      values.push(data.logoUrl);
    }
    if (data.colors !== undefined) {
      updates.push(`colors = $${paramIndex++}`);
      values.push(JSON.stringify(data.colors));
    }
    if (data.fonts !== undefined) {
      updates.push(`fonts = $${paramIndex++}`);
      values.push(JSON.stringify(data.fonts));
    }
    if (data.tone !== undefined) {
      updates.push(`tone = $${paramIndex++}`);
      values.push(data.tone);
    }
    
    if (updates.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No fields to update'
      });
    }
    
    values.push(req.params.id);
    
    await db.query(
      `UPDATE brands SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${paramIndex}`,
      values
    );
    
    res.json({
      success: true,
      message: 'Brand updated'
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Update brand error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /v1/brands/:id
 * Delete a brand
 */
router.delete('/:id', authenticate, authorize(['admin']), async (req, res) => {
  try {
    await db.query('DELETE FROM brands WHERE id = $1', [req.params.id]);
    
    res.json({
      success: true,
      message: 'Brand deleted'
    });
  } catch (error) {
    console.error('Delete brand error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
