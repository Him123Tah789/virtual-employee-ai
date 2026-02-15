/**
 * Step-Based Queue Service
 * BullMQ queues for video pipeline steps with retries and observability
 */

const { Queue, Worker, QueueEvents, FlowProducer } = require('bullmq');
const IORedis = require('ioredis');
const logger = require('../lib/logger');
const db = require('../db/pool');

// Redis connection with error handling
let connection = null;
let connectionPromise = null;

function getConnection() {
  if (connection) return connection;
  
  connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
    retryStrategy: (times) => {
      if (times > 3) {
        logger.warn('Redis connection failed, queues disabled');
        return null; // Stop retrying
      }
      return Math.min(times * 200, 2000);
    }
  });
  
  connection.on('error', (err) => {
    logger.error('Redis connection error', { error: err.message });
  });
  
  connection.on('connect', () => {
    logger.info('Redis connected');
  });
  
  return connection;
}

async function ensureConnection() {
  const conn = getConnection();
  if (!connectionPromise) {
    connectionPromise = conn.connect().catch(err => {
      logger.warn('Redis not available', { error: err.message });
      return null;
    });
  }
  return connectionPromise;
}

// Pipeline steps in order
const VIDEO_STEPS = [
  'ingest',
  'style-inference',
  'script',
  'tts',
  'align',
  'render',
  'export',
  'qa'
];

// Queue configurations per step
const stepConfigs = {
  // Video pipeline steps
  'video.step.ingest': { concurrency: 3, timeout: 120000 },
  'video.step.style-inference': { concurrency: 2, timeout: 60000 },
  'video.step.script': { concurrency: 5, timeout: 90000 },
  'video.step.tts': { concurrency: 3, timeout: 180000 },
  'video.step.align': { concurrency: 3, timeout: 120000 },
  'video.step.render': { concurrency: 2, timeout: 600000 },
  'video.step.export': { concurrency: 2, timeout: 300000 },
  'video.step.qa': { concurrency: 3, timeout: 60000 },
  
  // High-level job queues
  'video.jobs': { concurrency: 5, timeout: 1800000 },
  
  // Agent queues
  'agent.analysis': { concurrency: 5, timeout: 120000 },
  'agent.advertising': { concurrency: 5, timeout: 90000 },
  'agent.shopify': { concurrency: 3, timeout: 180000 }
};

// Retry policies per step
const retryPolicies = {
  'ingest': { attempts: 2, backoff: 5000 },
  'style-inference': { attempts: 2, backoff: 3000 },
  'script': { attempts: 3, backoff: 5000, adjustParams: true },
  'tts': { attempts: 3, backoff: 10000, adjustParams: true },
  'align': { attempts: 3, backoff: 5000, adjustParams: true },
  'render': { attempts: 2, backoff: 30000, adjustParams: true },
  'export': { attempts: 2, backoff: 10000 },
  'qa': { attempts: 1, backoff: 5000 }
};

// Store instances
const queues = new Map();
const workers = new Map();
const queueEvents = new Map();
let flowProducer = null;

// Metrics storage (in-memory for simplicity)
const metrics = {
  stepDurations: new Map(),
  stepCounts: new Map()
};

function recordMetric(name, value, labels = {}) {
  const key = `${name}:${JSON.stringify(labels)}`;
  if (name.includes('duration')) {
    if (!metrics.stepDurations.has(key)) {
      metrics.stepDurations.set(key, []);
    }
    metrics.stepDurations.get(key).push(value);
  } else {
    metrics.stepCounts.set(key, (metrics.stepCounts.get(key) || 0) + value);
  }
}

/**
 * Get or create a queue
 */
function getQueue(name) {
  if (!queues.has(name)) {
    const config = stepConfigs[name] || { concurrency: 3, timeout: 60000 };
    const step = name.split('.').pop();
    const retry = retryPolicies[step] || { attempts: 3, backoff: 5000 };
    
    const queue = new Queue(name, {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: retry.attempts,
        backoff: {
          type: 'exponential',
          delay: retry.backoff
        },
        removeOnComplete: { count: 500, age: 86400 },
        removeOnFail: { count: 200, age: 604800 }
      }
    });
    
    queues.set(name, queue);
    logger.info('Queue created', { name });
  }
  return queues.get(name);
}

/**
 * Initialize all step queues
 */
async function initialize() {
  await ensureConnection();
  
  for (const name of Object.keys(stepConfigs)) {
    getQueue(name);
  }
  
  flowProducer = new FlowProducer({ connection: getConnection() });
  
  logger.info('Queue service initialized', { 
    queues: Object.keys(stepConfigs).length 
  });
}

/**
 * Add a job to the high-level video queue
 */
async function addVideoJob(jobData, options = {}) {
  const queue = getQueue('video.jobs');
  
  const job = await queue.add('video-production', jobData, {
    jobId: options.idempotencyKey || jobData.jobId,
    priority: options.priority || 0,
    ...options
  });
  
  logger.info('Video job added', { jobId: job.id, dataJobId: jobData.jobId });
  return job;
}

/**
 * Add a step task to the appropriate queue
 */
async function addStepTask(step, taskData, options = {}) {
  const queueName = `video.step.${step}`;
  const queue = getQueue(queueName);
  
  // Generate unique job ID for this specific job+step combo
  const queueJobId = `${taskData.jobId}-${step}-${Date.now()}`;
  
  const job = await queue.add(step, taskData, {
    jobId: queueJobId,
    priority: options.priority || 0,
    ...options
  });
  
  if (taskData.taskId) {
    try {
      await db.query(
        `UPDATE tasks SET queue_job_id = $1, status = 'queued', updated_at = NOW() WHERE id = $2`,
        [job.id, taskData.taskId]
      );
    } catch (e) {
      logger.warn('Could not update task in DB', { error: e.message });
    }
  }
  
  logger.info('Step task added', { step, jobId: taskData.jobId, queueJobId: job.id });
  return job;
}

/**
 * Add an agent task
 */
async function addAgentTask(agentType, taskData, options = {}) {
  const queueName = `agent.${agentType}`;
  const queue = getQueue(queueName);
  
  const job = await queue.add(agentType, taskData, {
    jobId: options.idempotencyKey,
    ...options
  });
  
  return job;
}

/**
 * Create step worker with processor function
 */
function createStepWorker(step, processor) {
  const queueName = `video.step.${step}`;
  const config = stepConfigs[queueName] || { concurrency: 3 };
  
  const worker = new Worker(
    queueName,
    async (job) => {
      const startTime = Date.now();
      const jobLogger = logger.forJob(job.data.jobId);
      
      try {
        jobLogger.info(`Starting step: ${step}`, { attempt: job.attemptsMade + 1 });
        
        if (job.data.taskId) {
          try {
            await db.query(
              `UPDATE tasks SET status = 'running', started_at = NOW(), attempts = attempts + 1, worker_id = $1 WHERE id = $2`,
              [process.env.WORKER_ID || 'worker-1', job.data.taskId]
            );
          } catch (e) { /* ignore db errors */ }
        }
        
        const result = await processor(job);
        const duration = Date.now() - startTime;
        
        if (job.data.taskId) {
          try {
            await db.query(
              `UPDATE tasks SET status = 'success', finished_at = NOW(), duration_ms = $1, output_json = $2 WHERE id = $3`,
              [duration, JSON.stringify(result), job.data.taskId]
            );
          } catch (e) { /* ignore db errors */ }
        }
        
        recordMetric('step_duration_ms', duration, { step, status: 'success' });
        recordMetric('step_completed_total', 1, { step });
        
        jobLogger.info(`Completed step: ${step}`, { duration });
        return result;
        
      } catch (error) {
        const duration = Date.now() - startTime;
        
        jobLogger.error(`Step failed: ${step}`, { 
          error: error.message, 
          attempt: job.attemptsMade + 1,
          maxAttempts: job.opts.attempts 
        });
        
        if (job.data.taskId) {
          const isLastAttempt = job.attemptsMade + 1 >= job.opts.attempts;
          try {
            await db.query(
              `UPDATE tasks SET 
                status = $1, 
                finished_at = CASE WHEN $1 = 'failed' THEN NOW() ELSE NULL END,
                duration_ms = $2,
                error_json = $3 
              WHERE id = $4`,
              [
                isLastAttempt ? 'failed' : 'queued',
                duration,
                JSON.stringify({ message: error.message, stack: error.stack }),
                job.data.taskId
              ]
            );
          } catch (e) { /* ignore db errors */ }
        }
        
        recordMetric('step_duration_ms', duration, { step, status: 'failed' });
        recordMetric('step_failed_total', 1, { step });
        
        throw error;
      }
    },
    {
      connection: getConnection(),
      concurrency: config.concurrency,
      limiter: {
        max: 10,
        duration: 60000
      }
    }
  );
  
  worker.on('failed', (job, error) => {
    logger.error('Worker job failed', { 
      step, 
      jobId: job?.data?.jobId, 
      error: error.message 
    });
  });
  
  worker.on('error', (error) => {
    logger.error('Worker error', { step, error: error.message });
  });
  
  workers.set(queueName, worker);
  logger.info('Step worker created', { step, concurrency: config.concurrency });
  
  return worker;
}

/**
 * Create agent worker
 */
function createAgentWorker(agentType, processor) {
  const queueName = `agent.${agentType}`;
  const config = stepConfigs[queueName] || { concurrency: 3 };
  
  const worker = new Worker(
    queueName,
    processor,
    {
      connection: getConnection(),
      concurrency: config.concurrency
    }
  );
  
  workers.set(queueName, worker);
  return worker;
}

/**
 * Get queue statistics
 */
async function getStats() {
  const stats = {};
  
  for (const [name, queue] of queues) {
    try {
      const [waiting, active, completed, failed, delayed] = await Promise.all([
        queue.getWaitingCount(),
        queue.getActiveCount(),
        queue.getCompletedCount(),
        queue.getFailedCount(),
        queue.getDelayedCount()
      ]);
      
      stats[name] = { waiting, active, completed, failed, delayed };
    } catch (e) {
      stats[name] = { error: e.message };
    }
  }
  
  return stats;
}

/**
 * Get job details
 */
async function getJob(queueName, jobId) {
  const queue = getQueue(queueName);
  return queue.getJob(jobId);
}

/**
 * Cancel/remove a job
 */
async function cancelJob(queueName, jobId) {
  const queue = getQueue(queueName);
  const job = await queue.getJob(jobId);
  
  if (job) {
    await job.remove();
    return true;
  }
  return false;
}

/**
 * Retry a failed job
 */
async function retryJob(queueName, jobId) {
  const queue = getQueue(queueName);
  const job = await queue.getJob(jobId);
  
  if (job) {
    await job.retry();
    return true;
  }
  return false;
}

/**
 * Pause all queues
 */
async function pauseAll() {
  for (const queue of queues.values()) {
    await queue.pause();
  }
  logger.info('All queues paused');
}

/**
 * Resume all queues
 */
async function resumeAll() {
  for (const queue of queues.values()) {
    await queue.resume();
  }
  logger.info('All queues resumed');
}

/**
 * Graceful shutdown
 */
async function shutdown() {
  logger.info('Shutting down queue service...');
  
  for (const worker of workers.values()) {
    await worker.close();
  }
  
  for (const queue of queues.values()) {
    await queue.close();
  }
  
  if (flowProducer) {
    await flowProducer.close();
  }
  
  if (connection) {
    await connection.quit();
  }
  
  logger.info('Queue service shut down');
}

/**
 * Get metrics summary
 */
function getMetrics() {
  const summary = {};
  
  for (const [key, values] of metrics.stepDurations) {
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    summary[key] = { avg, count: values.length, min: Math.min(...values), max: Math.max(...values) };
  }
  
  for (const [key, count] of metrics.stepCounts) {
    summary[key] = count;
  }
  
  return summary;
}

module.exports = {
  initialize,
  getQueue,
  addVideoJob,
  addStepTask,
  addAgentTask,
  createStepWorker,
  createAgentWorker,
  getStats,
  getJob,
  cancelJob,
  retryJob,
  pauseAll,
  resumeAll,
  shutdown,
  getMetrics,
  VIDEO_STEPS,
  getConnection
};
