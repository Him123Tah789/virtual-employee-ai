/**
 * Video Job Dispatcher Worker
 * Processes video.jobs queue and dispatches to step queues
 */
// Force set environment variables before any other imports
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/virtual_employee';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
require('dotenv').config();
const { Worker } = require('bullmq');
const IORedis = require('ioredis');
const db = require('../db/pool');
const queueService = require('../services/queueService');
const jobService = require('../services/jobService');
const logger = require('../lib/logger');

const VIDEO_STEPS = queueService.VIDEO_STEPS;

let connection = null;

async function startDispatcher() {
  logger.info('Starting Video Job Dispatcher...');
  
  // Connect to Redis
  connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: null,
    enableReadyCheck: false
  });
  
  // Initialize queue service
  await queueService.initialize();
  
  // Create worker for video.jobs queue
  const worker = new Worker(
    'video.jobs',
    async (job) => {
      const { jobId, brandId, inputManifest } = job.data;
      const jobLogger = logger.forJob(jobId);
      
      jobLogger.info('Processing video job', { jobId });
      
      try {
        // Mark job as running
        await jobService.startJob(jobId);
        
        // Get first task (ingest)
        const tasksResult = await db.query(
          `SELECT * FROM tasks WHERE job_id = $1 ORDER BY step_order`,
          [jobId]
        );
        
        const tasks = tasksResult.rows;
        if (tasks.length === 0) {
          throw new Error('No tasks found for job');
        }
        
        // Dispatch first step
        const firstTask = tasks[0];
        const firstStep = firstTask.step;
        
        jobLogger.info(`Dispatching first step: ${firstStep}`, { taskId: firstTask.id });
        
        await queueService.addStepTask(firstStep, {
          jobId,
          taskId: firstTask.id,
          brandId,
          inputManifest,
          stepConfig: {
            step: firstStep,
            stepOrder: firstTask.step_order,
            totalSteps: tasks.length
          }
        });
        
        // Update job progress
        await jobService.updateJobProgress(jobId, 5, `Queued step: ${firstStep}`);
        
        return { dispatched: firstStep, taskId: firstTask.id };
        
      } catch (error) {
        jobLogger.error('Error dispatching video job', { error: error.message });
        await jobService.failJob(jobId, error);
        throw error;
      }
    },
    {
      connection,
      concurrency: 5
    }
  );
  
  worker.on('completed', (job, result) => {
    logger.info('Video job dispatched', { jobId: job.data.jobId, result });
  });
  
  worker.on('failed', (job, error) => {
    logger.error('Video job dispatch failed', { jobId: job?.data?.jobId, error: error.message });
  });
  
  worker.on('error', (error) => {
    logger.error('Worker error', { error: error.message });
  });
  
  console.log(`
╔══════════════════════════════════════════════════════╗
║     Video Job Dispatcher                             ║
║     Processing video.jobs queue...                   ║
╠══════════════════════════════════════════════════════╣
║  Listens: video.jobs                                 ║
║  Dispatches to: video.step.* queues                  ║
╚══════════════════════════════════════════════════════╝
  `);
  
  return worker;
}

// Handle graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down...');
  if (connection) await connection.quit();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down...');
  if (connection) await connection.quit();
  process.exit(0);
});

startDispatcher().catch(err => {
  logger.error('Failed to start dispatcher', { error: err.message });
  process.exit(1);
});
