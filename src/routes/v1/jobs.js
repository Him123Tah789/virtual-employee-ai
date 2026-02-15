/**
 * V1 Jobs API Routes
 * Video job management endpoints
 */

const express = require('express');
const router = express.Router();
const { z } = require('zod');
const jobService = require('../../services/jobService');
const storage = require('../../services/storageService');
const queueService = require('../../services/queueService');
const { authenticate, authorize } = require('../../middleware/auth');

// Validation schemas
const createJobSchema = z.object({
  brandId: z.string().uuid().optional(),
  templateId: z.string().uuid().optional(),
  inputManifest: z.object({
    video: z.object({
      assetId: z.string().uuid().optional(),
      url: z.string().url().optional()
    }).optional(),
    script: z.string().optional(),
    product: z.object({
      title: z.string(),
      benefits: z.array(z.string()).optional(),
      price: z.string().optional(),
      ctaLink: z.string().url().optional()
    }).optional(),
    voiceSettings: z.object({
      provider: z.enum(['elevenlabs', 'azure', 'google', 'openai']).default('elevenlabs'),
      voiceId: z.string().optional(),
      speed: z.number().min(0.5).max(2.0).default(1.0),
      language: z.string().default('tr-TR')
    }).optional(),
    subtitleSettings: z.object({
      enabled: z.boolean().default(true),
      burnIn: z.boolean().default(true),
      fontSize: z.number().default(24),
      fontColor: z.string().default('white'),
      position: z.enum(['top', 'center', 'bottom']).default('bottom'),
      backgroundColor: z.string().optional()
    }).optional(),
    outputSettings: z.object({
      formats: z.array(z.enum(['mp4', 'webm', 'mov'])).default(['mp4']),
      aspectRatios: z.array(z.enum(['9:16', '1:1', '16:9'])).default(['9:16']),
      quality: z.enum(['low', 'medium', 'high']).default('high'),
      generateThumbnails: z.boolean().default(true)
    }).optional()
  }),
  priority: z.number().int().min(0).max(10).default(0),
  idempotencyKey: z.string().optional()
});

/**
 * GET /v1/jobs
 * List available jobs endpoints
 */
router.get('/info', (req, res) => {
  res.json({
    success: true,
    endpoints: {
      'POST /video': 'Create a video production job (auth required)',
      'GET /': 'List jobs with pagination (auth required)',
      'GET /:jobId': 'Get job details (auth required)',
      'POST /:jobId/retry': 'Retry a failed job (auth required)',
      'POST /:jobId/cancel': 'Cancel a job (auth required)',
      'GET /:jobId/logs': 'Get job logs (auth required)',
      'GET /:jobId/manifest': 'Get job output manifest (auth required)',
      'GET /queues/stats': 'Get queue statistics (auth required)'
    }
  });
});

/**
 * POST /v1/jobs/video
 * Create a new video production job
 */
router.post('/video', authenticate, async (req, res) => {
  try {
    const validated = createJobSchema.parse(req.body);
    
    const result = await jobService.createVideoJob({
      ...validated,
      createdBy: req.user.id
    });
    
    if (result.existing) {
      return res.status(200).json({
        success: true,
        jobId: result.jobId,
        message: 'Job already exists'
      });
    }
    
    res.status(201).json({
      success: true,
      jobId: result.jobId,
      message: 'Job created and queued'
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Create job error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/jobs/:jobId
 * Get job details, progress, and outputs
 */
router.get('/:jobId', authenticate, async (req, res) => {
  try {
    const job = await jobService.getJob(req.params.jobId);
    
    if (!job) {
      return res.status(404).json({
        success: false,
        error: 'Job not found'
      });
    }
    
    res.json({
      success: true,
      job
    });
  } catch (error) {
    console.error('Get job error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/jobs
 * List jobs with pagination and filters
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const { brandId, status, type, limit, offset } = req.query;
    
    const result = await jobService.listJobs({
      brandId,
      status,
      type,
      createdBy: req.user.role !== 'admin' ? req.user.id : undefined,
      limit: parseInt(limit) || 20,
      offset: parseInt(offset) || 0
    });
    
    res.json({
      success: true,
      ...result
    });
  } catch (error) {
    console.error('List jobs error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/jobs/:jobId/retry
 * Retry a failed job
 */
router.post('/:jobId/retry', authenticate, async (req, res) => {
  try {
    await jobService.retryJob(req.params.jobId);
    
    res.json({
      success: true,
      message: 'Job queued for retry'
    });
  } catch (error) {
    console.error('Retry job error:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/jobs/:jobId/cancel
 * Cancel a pending/running job
 */
router.post('/:jobId/cancel', authenticate, async (req, res) => {
  try {
    await jobService.cancelJob(req.params.jobId);
    
    res.json({
      success: true,
      message: 'Job cancelled'
    });
  } catch (error) {
    console.error('Cancel job error:', error);
    res.status(400).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/jobs/:jobId/logs
 * Get job logs
 */
router.get('/:jobId/logs', authenticate, async (req, res) => {
  try {
    const { level, limit } = req.query;
    
    const logs = await jobService.getJobLogs(req.params.jobId, {
      level,
      limit: parseInt(limit) || 100
    });
    
    res.json({
      success: true,
      logs
    });
  } catch (error) {
    console.error('Get logs error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/jobs/:jobId/manifest
 * Get or generate output manifest
 */
router.get('/:jobId/manifest', authenticate, async (req, res) => {
  try {
    const job = await jobService.getJob(req.params.jobId);
    
    if (!job) {
      return res.status(404).json({
        success: false,
        error: 'Job not found'
      });
    }
    
    // Return existing manifest if job completed
    if (job.status === 'success' && job.output_manifest_json) {
      return res.json({
        success: true,
        manifest: job.output_manifest_json
      });
    }
    
    // Generate manifest for in-progress jobs
    const manifest = await jobService.generateOutputManifest(req.params.jobId);
    
    res.json({
      success: true,
      manifest
    });
  } catch (error) {
    console.error('Get manifest error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/jobs/queues/stats
 * Get queue statistics
 */
router.get('/queues/stats', authenticate, authorize(['admin', 'editor']), async (req, res) => {
  try {
    const stats = await queueService.getStats();
    
    res.json({
      success: true,
      stats
    });
  } catch (error) {
    console.error('Get queue stats error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
