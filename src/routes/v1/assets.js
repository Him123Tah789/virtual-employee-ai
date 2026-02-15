/**
 * V1 Assets API Routes
 * Asset upload and management
 */

const express = require('express');
const router = express.Router();
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const storage = require('../../services/storageService');
const db = require('../../db/pool');
const { authenticate } = require('../../middleware/auth');

// Validation schemas
const uploadUrlSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.string(),
  folder: z.enum(['raw', 'work', 'outputs']).default('raw'),
  jobId: z.string().uuid().optional()
});

const registerAssetSchema = z.object({
  storageKey: z.string(),
  kind: z.enum(['video', 'audio', 'image', 'json', 'srt', 'vtt', 'thumbnail']),
  name: z.string().optional(),
  brandId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  contentType: z.string(),
  sizeBytes: z.number().int().positive(),
  checksum: z.string().optional(),
  meta: z.record(z.any()).optional()
});

/**
 * GET /v1/assets/info
 * List available asset endpoints
 */
router.get('/info', (req, res) => {
  res.json({
    success: true,
    endpoints: {
      'POST /upload-url': 'Get presigned upload URL (auth required)',
      'POST /register': 'Register an uploaded asset (auth required)',
      'GET /': 'List assets with filters (auth required)',
      'GET /:assetId': 'Get asset details (auth required)',
      'GET /:assetId/download': 'Get download URL (auth required)',
      'DELETE /:assetId': 'Delete an asset (auth required)'
    }
  });
});

/**
 * POST /v1/assets/upload-url
 * Get a presigned upload URL
 */
router.post('/upload-url', authenticate, async (req, res) => {
  try {
    const { filename, contentType, folder, jobId } = uploadUrlSchema.parse(req.body);
    
    const key = storage.generateKey(folder, filename, jobId);
    const { url } = await storage.getUploadUrl(key, contentType, 3600);
    
    res.json({
      success: true,
      uploadUrl: url,
      storageKey: key,
      expiresIn: 3600
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Upload URL error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/assets/register
 * Register an uploaded asset
 */
router.post('/register', authenticate, async (req, res) => {
  try {
    const data = registerAssetSchema.parse(req.body);
    
    const assetId = uuidv4();
    
    await db.query(
      `INSERT INTO assets (id, brand_id, job_id, kind, name, storage_bucket, storage_key, content_type, size_bytes, checksum, meta_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        assetId,
        data.brandId,
        data.jobId,
        data.kind,
        data.name || data.storageKey.split('/').pop(),
        process.env.STORAGE_BUCKET,
        data.storageKey,
        data.contentType,
        data.sizeBytes,
        data.checksum,
        JSON.stringify(data.meta || {})
      ]
    );
    
    res.status(201).json({
      success: true,
      assetId,
      storageKey: data.storageKey
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Register asset error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/assets/:assetId
 * Get asset details
 */
router.get('/:assetId', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM assets WHERE id = $1',
      [req.params.assetId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Asset not found'
      });
    }
    
    const asset = result.rows[0];
    
    // Generate download URL
    const downloadUrl = await storage.getDownloadUrl(asset.storage_key, 3600);
    
    res.json({
      success: true,
      asset: {
        ...asset,
        downloadUrl
      }
    });
  } catch (error) {
    console.error('Get asset error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/assets/:assetId/download
 * Get presigned download URL
 */
router.get('/:assetId/download', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT storage_key FROM assets WHERE id = $1',
      [req.params.assetId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Asset not found'
      });
    }
    
    const downloadUrl = await storage.getDownloadUrl(result.rows[0].storage_key, 3600);
    
    res.json({
      success: true,
      downloadUrl,
      expiresIn: 3600
    });
  } catch (error) {
    console.error('Download URL error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /v1/assets/:assetId
 * Delete an asset
 */
router.delete('/:assetId', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT storage_key FROM assets WHERE id = $1',
      [req.params.assetId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Asset not found'
      });
    }
    
    // Delete from storage
    await storage.delete(result.rows[0].storage_key);
    
    // Delete from database
    await db.query('DELETE FROM assets WHERE id = $1', [req.params.assetId]);
    
    res.json({
      success: true,
      message: 'Asset deleted'
    });
  } catch (error) {
    console.error('Delete asset error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/assets
 * List assets with filters
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const { brandId, jobId, kind, limit, offset } = req.query;
    
    let query = 'SELECT * FROM assets WHERE 1=1';
    const params = [];
    let paramIndex = 1;
    
    if (brandId) {
      query += ` AND brand_id = $${paramIndex++}`;
      params.push(brandId);
    }
    
    if (jobId) {
      query += ` AND job_id = $${paramIndex++}`;
      params.push(jobId);
    }
    
    if (kind) {
      query += ` AND kind = $${paramIndex++}`;
      params.push(kind);
    }
    
    query += ` ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(parseInt(limit) || 20, parseInt(offset) || 0);
    
    const result = await db.query(query, params);
    
    res.json({
      success: true,
      assets: result.rows,
      limit: parseInt(limit) || 20,
      offset: parseInt(offset) || 0
    });
  } catch (error) {
    console.error('List assets error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
