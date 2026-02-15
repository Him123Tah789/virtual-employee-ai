/**
 * Test step workers directly
 */

process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5433/virtual_employee';
process.env.REDIS_URL = 'redis://localhost:6379';

require('dotenv').config();
const { Worker, Queue } = require('bullmq');
const IORedis = require('ioredis');
const db = require('./src/db/pool');
const queueService = require('./src/services/queueService');

const VIDEO_STEPS = ['ingest'];

let connection = null;

async function mockProcessor(step, data) {
  console.log(`[${step}] Processing:`, data.jobId);
  await new Promise(r => setTimeout(r, 1000));
  return { ok: true };
}

function createWorker(step) {
  const queueName = `video.step.${step}`;
  
  console.log(`Creating worker for ${queueName}...`);
  
  const worker = new Worker(
    queueName,
    async (job) => {
      console.log(`Job received:`, job.id, job.data);
      
      const { jobId, taskId } = job.data;
      
      console.log('Attempting DB update for task:', taskId);
      
      try {
        // This is the problematic line
        await db.query(
          `UPDATE tasks SET status = 'running', started_at = NOW(), attempts = attempts + 1 WHERE id = $1`,
          [taskId]
        );
        console.log('DB update successful');
      } catch (e) {
        console.log('DB update error:', e.message);
        throw e;
      }
      
      const result = await mockProcessor(step, job.data);
      
      return result;
    },
    { connection }
  );
  
  worker.on('completed', (job) => {
    console.log(`[${step}] Job completed:`, job.id);
  });
  
  worker.on('failed', (job, error) => {
    console.log(`[${step}] Job FAILED:`, job?.id);
    console.log('Error message:', error.message);
    console.log('Error stack:', error.stack);
  });
  
  worker.on('error', (error) => {
    console.log('Worker error:', error.message);
  });
  
  return worker;
}

async function main() {
  console.log('Starting test...');
  
  // Test DB connection
  try {
    const r = await db.query('SELECT 1 AS test');
    console.log('DB connection OK');
  } catch (e) {
    console.log('DB connection FAILED:', e.message);
    process.exit(1);
  }
  
  // Connect to Redis
  connection = new IORedis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false
  });
  
  // Init queue service
  await queueService.initialize();
  
  // Create worker
  const worker = createWorker('ingest');
  
  // Create a test task in DB
  console.log('Creating test task in DB...');
  const taskResult = await db.query(
    `INSERT INTO tasks (id, job_id, step, step_order, status) 
     VALUES (gen_random_uuid(), (SELECT id FROM jobs LIMIT 1), 'ingest', 0, 'queued')
     RETURNING id`
  );
  const taskId = taskResult.rows[0].id;
  console.log('Created task:', taskId);
  
  // Add a job to the queue
  const queue = new Queue('video.step.ingest', { connection });
  const testJobId = `test-${Date.now()}`;
  
  console.log('Adding job to queue...');
  await queue.add('ingest', {
    jobId: testJobId,
    taskId: taskId,
    inputManifest: {}
  }, {
    jobId: `${testJobId}-ingest`
  });
  
  console.log('Job added, waiting for processing...');
  
  // Wait for processing
  await new Promise(r => setTimeout(r, 5000));
  
  // Cleanup
  await worker.close();
  await queue.close();
  await connection.quit();
  await db.end();
  
  console.log('Done');
}

main().catch(e => {
  console.error('Main error:', e);
  process.exit(1);
});
