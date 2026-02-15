/**
 * Step Workers
 * Processes video pipeline steps via BullMQ
 * Calls Python processors via subprocess/HTTP
 */

// Force set environment variables before any other imports
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/virtual_employee';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

require('dotenv').config();
const { Worker } = require('bullmq');
const IORedis = require('ioredis');
const { spawn } = require('child_process');
const path = require('path');
const db = require('../db/pool');
const queueService = require('../services/queueService');
const jobService = require('../services/jobService');
const logger = require('../lib/logger');

const VIDEO_STEPS = queueService.VIDEO_STEPS;

let connection = null;

/**
 * Call Python processor for a step
 */
async function callPythonProcessor(step, data) {
  return new Promise((resolve, reject) => {
    const pythonPath = process.env.PYTHON_PATH || 'python';
    const scriptPath = path.join(__dirname, '../../python/process_step.py');
    
    const proc = spawn(pythonPath, [scriptPath, step], {
      env: { ...process.env },
      cwd: path.join(__dirname, '../../python')
    });
    
    let stdout = '';
    let stderr = '';
    
    proc.stdin.write(JSON.stringify(data));
    proc.stdin.end();
    
    proc.stdout.on('data', (chunk) => { stdout += chunk; });
    proc.stderr.on('data', (chunk) => { stderr += chunk; });
    
    proc.on('close', (code) => {
      if (code === 0) {
        try {
          resolve(JSON.parse(stdout));
        } catch (e) {
          resolve({ success: true, output: stdout });
        }
      } else {
        reject(new Error(stderr || `Process exited with code ${code}`));
      }
    });
    
    proc.on('error', reject);
  });
}

/**
 * Simple mock processor for testing
 */
async function mockProcessor(step, data) {
  logger.info(`[${step.toUpperCase()}] Processing`, { jobId: data.jobId });
  
  // Simulate processing time
  await new Promise(r => setTimeout(r, 1000 + Math.random() * 2000));
  
  // Return mock result based on step
  const results = {
    'ingest': { 
      normalized_path: `/tmp/video-work/${data.jobId}/source.mp4`,
      duration: 30.5,
      resolution: '1080x1920'
    },
    'style-inference': {
      style: 'modern-tiktok',
      colors: ['#FF4500', '#1E90FF'],
      font: 'Montserrat'
    },
    'script': {
      script: data.inputManifest?.script || 'Default script',
      segments: [
        { text: 'Segment 1', duration: 5 },
        { text: 'Segment 2', duration: 5 }
      ]
    },
    'tts': {
      audio_path: `/tmp/video-work/${data.jobId}/voiceover.mp3`,
      duration: 28.5
    },
    'align': {
      subtitle_path: `/tmp/video-work/${data.jobId}/subtitles.srt`,
      word_timestamps: []
    },
    'render': {
      output_path: `/tmp/video-work/${data.jobId}/rendered.mp4`,
      duration: 30.0
    },
    'export': {
      formats: ['mp4'],
      outputs: [`/tmp/video-work/${data.jobId}/final.mp4`]
    },
    'qa': {
      passed: true,
      score: 0.95,
      checks: { audio: true, video: true, subtitles: true }
    }
  };
  
  return results[step] || { success: true };
}

/**
 * Create step worker
 */
function createWorker(step) {
  const queueName = `video.step.${step}`;
  const stepIndex = VIDEO_STEPS.indexOf(step);
  
  const worker = new Worker(
    queueName,
    async (job) => {
      const { jobId, taskId, inputManifest } = job.data;
      const jobLogger = logger.forJob(jobId);
      
      jobLogger.info(`Starting step: ${step}`, { taskId, attempt: job.attemptsMade + 1 });
      
      // Update task status
      await db.query(
        `UPDATE tasks SET status = 'running', started_at = NOW(), attempts = attempts + 1 WHERE id = $1`,
        [taskId]
      );
      
      const startTime = Date.now();
      
      try {
        // Process step (use mock for now, can switch to Python)
        const result = await mockProcessor(step, job.data);
        
        const duration = Date.now() - startTime;
        
        // Update task as success
        await db.query(
          `UPDATE tasks SET status = 'success', finished_at = NOW(), duration_ms = $1, output_json = $2 WHERE id = $3`,
          [duration, JSON.stringify(result), taskId]
        );
        
        // Calculate progress
        const progress = Math.round(((stepIndex + 1) / VIDEO_STEPS.length) * 100);
        await jobService.updateJobProgress(jobId, progress, `Completed step: ${step}`);
        
        jobLogger.info(`Completed step: ${step}`, { duration, progress });
        
        // If last step, complete job
        if (step === 'qa') {
          // For mock mode, just update DB directly (skip S3 upload)
          const outputManifest = { 
            processedAt: new Date().toISOString(),
            steps: VIDEO_STEPS.length,
            mock: true,
            ...result
          };
          
          await db.query(
            `UPDATE jobs SET status = 'success', finished_at = NOW(), output_manifest_json = $1, progress = 100 WHERE id = $2`,
            [JSON.stringify(outputManifest), jobId]
          );
          
          jobLogger.info('Job completed successfully (mock mode)');
        } else {
          // Queue next step
          const nextStep = VIDEO_STEPS[stepIndex + 1];
          const nextTaskResult = await db.query(
            `SELECT id FROM tasks WHERE job_id = $1 AND step = $2`,
            [jobId, nextStep]
          );
          
          if (nextTaskResult.rows.length > 0) {
            await queueService.addStepTask(nextStep, {
              jobId,
              taskId: nextTaskResult.rows[0].id,
              inputManifest,
              previousStepResult: result,
              stepConfig: {
                step: nextStep,
                stepOrder: stepIndex + 1,
                totalSteps: VIDEO_STEPS.length
              }
            });
            
            jobLogger.info(`Queued next step: ${nextStep}`);
          }
        }
        
        return result;
        
      } catch (error) {
        const duration = Date.now() - startTime;
        
        // Update task as failed
        await db.query(
          `UPDATE tasks SET status = 'failed', finished_at = NOW(), duration_ms = $1, error_json = $2 WHERE id = $3`,
          [duration, JSON.stringify({ message: error.message }), taskId]
        );
        
        // If all attempts exhausted, fail the job
        if (job.attemptsMade + 1 >= job.opts.attempts) {
          await jobService.failJob(jobId, error);
        }
        
        jobLogger.error(`Step failed: ${step}`, { error: error.message });
        throw error;
      }
    },
    {
      connection,
      concurrency: 2,
      limiter: { max: 5, duration: 60000 }
    }
  );
  
  worker.on('completed', (job) => {
    logger.info(`[${step}] Job completed`, { jobId: job.data.jobId });
  });
  
  worker.on('failed', (job, error) => {
    logger.error(`[${step}] Job failed`, { jobId: job?.data?.jobId, error: error.message });
  });
  
  logger.info(`Step worker created: ${step}`);
  return worker;
}

async function startStepWorkers() {
  logger.info('Starting Step Workers...');
  
  // Connect to Redis
  connection = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', {
    maxRetriesPerRequest: null,
    enableReadyCheck: false
  });
  
  // Initialize queue service
  await queueService.initialize();
  
  // Create workers for all steps
  const workers = VIDEO_STEPS.map(step => createWorker(step));
  
  console.log(`
╔══════════════════════════════════════════════════════╗
║     Video Step Workers                               ║
║     Processing video pipeline steps...               ║
╠══════════════════════════════════════════════════════╣
║  Steps: ${VIDEO_STEPS.join(', ')}
╚══════════════════════════════════════════════════════╝
  `);
  
  return workers;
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

startStepWorkers().catch(err => {
  logger.error('Failed to start step workers', { error: err.message });
  process.exit(1);
});
