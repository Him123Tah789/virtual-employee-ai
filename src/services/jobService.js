/**
 * Job Service
 * Manages job lifecycle, manifests, and task orchestration
 */

const { v4: uuidv4 } = require('uuid');
const db = require('../db/pool');
const queue = require('./queueService');
const storage = require('./storageService');
const logger = require('../lib/logger');

const VIDEO_STEPS = queue.VIDEO_STEPS;

/**
 * Create a new video production job
 */
async function createVideoJob(params) {
  const {
    brandId,
    templateId,
    inputManifest,
    priority = 0,
    idempotencyKey,
    createdBy
  } = params;
  
  // Check for existing job with same idempotency key
  if (idempotencyKey) {
    const existing = await db.query(
      'SELECT id, status FROM jobs WHERE idempotency_key = $1',
      [idempotencyKey]
    );
    if (existing.rows.length > 0) {
      logger.info('Job already exists for idempotency key', { idempotencyKey, jobId: existing.rows[0].id });
      return { jobId: existing.rows[0].id, existing: true };
    }
  }
  
  // Create job record
  const jobId = uuidv4();
  const result = await db.transaction(async (client) => {
    // Insert job
    await client.query(
      `INSERT INTO jobs (id, brand_id, template_id, type, status, priority, input_manifest_json, idempotency_key, created_by)
       VALUES ($1, $2, $3, 'video-production', 'pending', $4, $5, $6, $7)`,
      [jobId, brandId, templateId, priority, JSON.stringify(inputManifest), idempotencyKey, createdBy]
    );
    
    // Create tasks for each step
    for (let i = 0; i < VIDEO_STEPS.length; i++) {
      const step = VIDEO_STEPS[i];
      await client.query(
        `INSERT INTO tasks (id, job_id, step, step_order, status)
         VALUES ($1, $2, $3, $4, 'queued')`,
        [uuidv4(), jobId, step, i]
      );
    }
    
    // Log creation
    await client.query(
      `INSERT INTO job_logs (job_id, level, message, meta_json)
       VALUES ($1, 'info', 'Job created', $2)`,
      [jobId, JSON.stringify({ inputManifest })]
    );
    
    return { jobId };
  });
  
  // Queue the job
  await queue.addVideoJob({
    jobId,
    brandId,
    templateId,
    inputManifest
  }, { idempotencyKey, priority });
  
  // Update status to queued
  await db.query(
    'UPDATE jobs SET status = $1 WHERE id = $2',
    ['queued', jobId]
  );
  
  logger.info('Video job created and queued', { jobId });
  return result;
}

/**
 * Get job details with tasks and outputs
 */
async function getJob(jobId) {
  const jobResult = await db.query(
    `SELECT j.*, b.name as brand_name, t.name as template_name
     FROM jobs j
     LEFT JOIN brands b ON j.brand_id = b.id
     LEFT JOIN templates t ON j.template_id = t.id
     WHERE j.id = $1`,
    [jobId]
  );
  
  if (jobResult.rows.length === 0) {
    return null;
  }
  
  const job = jobResult.rows[0];
  
  // Get tasks
  const tasksResult = await db.query(
    `SELECT * FROM tasks WHERE job_id = $1 ORDER BY step_order`,
    [jobId]
  );
  
  // Get assets
  const assetsResult = await db.query(
    `SELECT * FROM assets WHERE job_id = $1`,
    [jobId]
  );
  
  // Generate download URLs for outputs
  const outputs = await Promise.all(
    assetsResult.rows
      .filter(a => a.storage_key.startsWith('outputs/'))
      .map(async (asset) => ({
        ...asset,
        download_url: await storage.getDownloadUrl(asset.storage_key)
      }))
  );
  
  return {
    ...job,
    tasks: tasksResult.rows,
    assets: assetsResult.rows,
    outputs
  };
}

/**
 * List jobs with pagination and filters
 */
async function listJobs(filters = {}) {
  const {
    brandId,
    status,
    type,
    createdBy,
    limit = 20,
    offset = 0
  } = filters;
  
  let query = 'SELECT * FROM jobs WHERE 1=1';
  const params = [];
  let paramIndex = 1;
  
  if (brandId) {
    query += ` AND brand_id = $${paramIndex++}`;
    params.push(brandId);
  }
  
  if (status) {
    query += ` AND status = $${paramIndex++}`;
    params.push(status);
  }
  
  if (type) {
    query += ` AND type = $${paramIndex++}`;
    params.push(type);
  }
  
  if (createdBy) {
    query += ` AND created_by = $${paramIndex++}`;
    params.push(createdBy);
  }
  
  query += ` ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
  params.push(limit, offset);
  
  const result = await db.query(query, params);
  
  // Get total count
  let countQuery = 'SELECT COUNT(*) FROM jobs WHERE 1=1';
  const countParams = params.slice(0, -2); // Remove limit and offset
  
  if (brandId) countQuery += ' AND brand_id = $1';
  if (status) countQuery += ` AND status = $${countParams.indexOf(status) + 1}`;
  
  const countResult = await db.query(
    'SELECT COUNT(*) FROM jobs' + (brandId ? ' WHERE brand_id = $1' : ''),
    brandId ? [brandId] : []
  );
  
  return {
    jobs: result.rows,
    total: parseInt(countResult.rows[0].count),
    limit,
    offset
  };
}

/**
 * Update job progress
 */
async function updateJobProgress(jobId, progress, message = null) {
  await db.query(
    `UPDATE jobs SET progress = $1, progress_message = $2, updated_at = NOW() WHERE id = $3`,
    [progress, message, jobId]
  );
}

/**
 * Start a job (move to running)
 */
async function startJob(jobId) {
  await db.query(
    `UPDATE jobs SET status = 'running', started_at = NOW() WHERE id = $1`,
    [jobId]
  );
  
  await logJob(jobId, 'info', 'Job started');
}

/**
 * Complete a job successfully
 */
async function completeJob(jobId, outputManifest) {
  await db.query(
    `UPDATE jobs SET status = 'success', finished_at = NOW(), output_manifest_json = $1, progress = 100 WHERE id = $2`,
    [JSON.stringify(outputManifest), jobId]
  );
  
  // Save manifest to storage
  const manifestKey = storage.generateKey('manifests', 'manifest.json', jobId);
  await storage.upload(
    manifestKey,
    Buffer.from(JSON.stringify(outputManifest, null, 2)),
    'application/json'
  );
  
  await logJob(jobId, 'info', 'Job completed successfully', { outputManifest });
}

/**
 * Fail a job
 */
async function failJob(jobId, error) {
  await db.query(
    `UPDATE jobs SET status = 'failed', finished_at = NOW(), error_json = $1 WHERE id = $2`,
    [JSON.stringify({ message: error.message, stack: error.stack }), jobId]
  );
  
  await logJob(jobId, 'error', 'Job failed', { error: error.message });
}

/**
 * Cancel a job
 */
async function cancelJob(jobId) {
  // Get current status
  const result = await db.query('SELECT status FROM jobs WHERE id = $1', [jobId]);
  if (result.rows.length === 0) {
    throw new Error('Job not found');
  }
  
  const currentStatus = result.rows[0].status;
  if (!['pending', 'queued', 'running'].includes(currentStatus)) {
    throw new Error(`Cannot cancel job with status: ${currentStatus}`);
  }
  
  // Cancel in queue
  await queue.cancelJob('video.jobs', jobId);
  
  // Update status
  await db.query(
    `UPDATE jobs SET status = 'cancelled', finished_at = NOW() WHERE id = $1`,
    [jobId]
  );
  
  // Cancel pending tasks
  await db.query(
    `UPDATE tasks SET status = 'skipped' WHERE job_id = $1 AND status = 'queued'`,
    [jobId]
  );
  
  await logJob(jobId, 'info', 'Job cancelled');
}

/**
 * Retry a failed job
 */
async function retryJob(jobId) {
  const result = await db.query('SELECT status, retry_count, max_retries FROM jobs WHERE id = $1', [jobId]);
  if (result.rows.length === 0) {
    throw new Error('Job not found');
  }
  
  const job = result.rows[0];
  if (job.status !== 'failed') {
    throw new Error('Can only retry failed jobs');
  }
  
  if (job.retry_count >= job.max_retries) {
    throw new Error('Max retries exceeded');
  }
  
  // Reset job and failed tasks
  await db.transaction(async (client) => {
    await client.query(
      `UPDATE jobs SET status = 'queued', retry_count = retry_count + 1, error_json = NULL, finished_at = NULL WHERE id = $1`,
      [jobId]
    );
    
    await client.query(
      `UPDATE tasks SET status = 'queued', error_json = NULL, finished_at = NULL WHERE job_id = $1 AND status = 'failed'`,
      [jobId]
    );
  });
  
  // Re-queue
  const jobData = await db.query('SELECT * FROM jobs WHERE id = $1', [jobId]);
  await queue.addVideoJob({
    jobId,
    brandId: jobData.rows[0].brand_id,
    templateId: jobData.rows[0].template_id,
    inputManifest: jobData.rows[0].input_manifest_json,
    isRetry: true
  });
  
  await logJob(jobId, 'info', 'Job retried', { retryCount: job.retry_count + 1 });
}

/**
 * Get job logs
 */
async function getJobLogs(jobId, options = {}) {
  const { level, limit = 100 } = options;
  
  let query = 'SELECT * FROM job_logs WHERE job_id = $1';
  const params = [jobId];
  
  if (level) {
    query += ' AND level = $2';
    params.push(level);
  }
  
  query += ' ORDER BY ts DESC LIMIT $' + (params.length + 1);
  params.push(limit);
  
  const result = await db.query(query, params);
  return result.rows;
}

/**
 * Log a job event
 */
async function logJob(jobId, level, message, meta = {}) {
  await db.query(
    `INSERT INTO job_logs (job_id, level, message, meta_json) VALUES ($1, $2, $3, $4)`,
    [jobId, level, message, JSON.stringify(meta)]
  );
}

/**
 * Register an asset for a job
 */
async function registerAsset(params) {
  const {
    jobId,
    taskId,
    brandId,
    kind,
    name,
    storageKey,
    contentType,
    sizeBytes,
    checksum,
    meta = {}
  } = params;
  
  const assetId = uuidv4();
  
  await db.query(
    `INSERT INTO assets (id, brand_id, job_id, task_id, kind, name, storage_bucket, storage_key, content_type, size_bytes, checksum, meta_json)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [assetId, brandId, jobId, taskId, kind, name, process.env.STORAGE_BUCKET, storageKey, contentType, sizeBytes, checksum, JSON.stringify(meta)]
  );
  
  return assetId;
}

/**
 * Generate output manifest for a completed job
 */
async function generateOutputManifest(jobId) {
  const job = await getJob(jobId);
  if (!job) throw new Error('Job not found');
  
  const tasks = await db.query(
    'SELECT step, output_json, duration_ms FROM tasks WHERE job_id = $1 ORDER BY step_order',
    [jobId]
  );
  
  const assets = await db.query(
    'SELECT kind, storage_key, content_type, size_bytes, checksum, meta_json FROM assets WHERE job_id = $1',
    [jobId]
  );
  
  return {
    jobId,
    version: '2.0.0',
    createdAt: new Date().toISOString(),
    inputs: job.input_manifest_json,
    template: {
      id: job.template_id,
      name: job.template_name
    },
    brand: {
      id: job.brand_id,
      name: job.brand_name
    },
    pipeline: {
      steps: tasks.rows.map(t => ({
        step: t.step,
        output: t.output_json,
        durationMs: t.duration_ms
      })),
      totalDurationMs: tasks.rows.reduce((sum, t) => sum + (t.duration_ms || 0), 0)
    },
    outputs: assets.rows.filter(a => a.storage_key.startsWith('outputs/')).map(a => ({
      kind: a.kind,
      path: a.storage_key,
      contentType: a.content_type,
      sizeBytes: a.size_bytes,
      checksum: a.checksum,
      meta: a.meta_json
    })),
    intermediates: assets.rows.filter(a => a.storage_key.startsWith('work/')).map(a => ({
      kind: a.kind,
      path: a.storage_key
    }))
  };
}

module.exports = {
  createVideoJob,
  getJob,
  listJobs,
  updateJobProgress,
  startJob,
  completeJob,
  failJob,
  cancelJob,
  retryJob,
  getJobLogs,
  logJob,
  registerAsset,
  generateOutputManifest
};
