/**
 * V1 Templates API Routes
 * Video template management
 */

const express = require('express');
const router = express.Router();
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const db = require('../../db/pool');
const { authenticate, authorize } = require('../../middleware/auth');

// Validation schemas
const createTemplateSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  brandId: z.string().uuid().optional(),
  config: z.object({
    // Video settings
    duration: z.object({
      min: z.number().optional(),
      max: z.number().optional(),
      target: z.number().optional()
    }).optional(),
    
    // Hook & pacing
    hookTiming: z.object({
      start: z.number().default(0),
      duration: z.number().default(3)
    }).optional(),
    
    // Caption/subtitle placement
    captions: z.object({
      style: z.string().default('default'),
      fontSize: z.number().default(24),
      fontColor: z.string().default('white'),
      backgroundColor: z.string().optional(),
      position: z.enum(['top', 'center', 'bottom']).default('bottom'),
      safeArea: z.object({
        top: z.number().default(10),
        bottom: z.number().default(10),
        left: z.number().default(5),
        right: z.number().default(5)
      }).optional()
    }).optional(),
    
    // Music settings
    music: z.object({
      enabled: z.boolean().default(false),
      duckingLevel: z.number().min(0).max(1).default(0.3),
      fadeIn: z.number().default(500),
      fadeOut: z.number().default(1000)
    }).optional(),
    
    // Transitions
    transitions: z.object({
      style: z.enum(['cut', 'fade', 'dissolve', 'wipe']).default('cut'),
      duration: z.number().default(500)
    }).optional(),
    
    // Overlays
    overlays: z.array(z.object({
      type: z.enum(['logo', 'text', 'cta', 'watermark']),
      position: z.object({
        x: z.union([z.number(), z.string()]),
        y: z.union([z.number(), z.string()])
      }),
      size: z.object({
        width: z.union([z.number(), z.string()]),
        height: z.union([z.number(), z.string()]).optional()
      }).optional(),
      timing: z.object({
        start: z.number().optional(),
        end: z.number().optional()
      }).optional()
    })).optional(),
    
    // Export settings
    exports: z.object({
      aspectRatios: z.array(z.string()).default(['9:16']),
      qualities: z.array(z.enum(['low', 'medium', 'high'])).default(['high']),
      formats: z.array(z.enum(['mp4', 'webm', 'mov'])).default(['mp4'])
    }).optional()
  })
});

const updateTemplateSchema = createTemplateSchema.partial();

/**
 * GET /v1/templates/info
 * List available template endpoints
 */
router.get('/info', (req, res) => {
  res.json({
    success: true,
    endpoints: {
      'POST /': 'Create a new template (auth required)',
      'GET /': 'List all templates (auth required)',
      'GET /:id': 'Get template details (auth required)',
      'PUT /:id': 'Update a template (auth required)',
      'DELETE /:id': 'Delete a template (admin only)'
    }
  });
});

/**
 * POST /v1/templates
 * Create a new template
 */
router.post('/', authenticate, authorize(['admin', 'editor']), async (req, res) => {
  try {
    const data = createTemplateSchema.parse(req.body);
    
    const templateId = uuidv4();
    
    await db.query(
      `INSERT INTO templates (id, brand_id, name, description, config_json, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        templateId,
        data.brandId,
        data.name,
        data.description,
        JSON.stringify(data.config),
        req.user.id
      ]
    );
    
    res.status(201).json({
      success: true,
      templateId,
      message: 'Template created'
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Create template error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/templates
 * List templates
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const { brandId, active } = req.query;
    
    let query = 'SELECT * FROM templates WHERE 1=1';
    const params = [];
    let paramIndex = 1;
    
    if (brandId) {
      query += ` AND (brand_id = $${paramIndex++} OR brand_id IS NULL)`;
      params.push(brandId);
    }
    
    if (active !== undefined) {
      query += ` AND is_active = $${paramIndex++}`;
      params.push(active === 'true');
    }
    
    query += ' ORDER BY created_at DESC';
    
    const result = await db.query(query, params);
    
    res.json({
      success: true,
      templates: result.rows
    });
  } catch (error) {
    console.error('List templates error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/templates/:id
 * Get template details
 */
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM templates WHERE id = $1',
      [req.params.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Template not found'
      });
    }
    
    res.json({
      success: true,
      template: result.rows[0]
    });
  } catch (error) {
    console.error('Get template error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * PUT /v1/templates/:id
 * Update a template (creates new version)
 */
router.put('/:id', authenticate, authorize(['admin', 'editor']), async (req, res) => {
  try {
    const data = updateTemplateSchema.parse(req.body);
    
    // Get current template
    const current = await db.query(
      'SELECT * FROM templates WHERE id = $1',
      [req.params.id]
    );
    
    if (current.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Template not found'
      });
    }
    
    const template = current.rows[0];
    
    // Create new version
    const newTemplateId = uuidv4();
    const newVersion = template.version + 1;
    
    await db.query(
      `INSERT INTO templates (id, brand_id, name, description, version, config_json, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        newTemplateId,
        data.brandId || template.brand_id,
        data.name || template.name,
        data.description || template.description,
        newVersion,
        JSON.stringify(data.config || template.config_json),
        req.user.id
      ]
    );
    
    // Deactivate old version
    await db.query(
      'UPDATE templates SET is_active = false WHERE id = $1',
      [req.params.id]
    );
    
    res.json({
      success: true,
      templateId: newTemplateId,
      version: newVersion,
      message: 'Template updated (new version created)'
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Update template error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /v1/templates/:id
 * Deactivate a template
 */
router.delete('/:id', authenticate, authorize(['admin']), async (req, res) => {
  try {
    await db.query(
      'UPDATE templates SET is_active = false WHERE id = $1',
      [req.params.id]
    );
    
    res.json({
      success: true,
      message: 'Template deactivated'
    });
  } catch (error) {
    console.error('Delete template error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
