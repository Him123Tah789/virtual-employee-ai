/**
 * Minimal test worker to debug the 'job_id' error
 */

process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5433/virtual_employee';
process.env.REDIS_URL = 'redis://localhost:6379';

const { Worker, Queue } = require('bullmq');
const IORedis = require('ioredis');
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const connection = new IORedis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false
});

async function test() {
  console.log('Creating test worker...');
  
  const worker = new Worker(
    'test-queue',
    async (job) => {
      console.log('Processing job:', job.id);
      console.log('Job data:', JSON.stringify(job.data, null, 2));
      
      // Test database query
      try {
        const result = await pool.query('SELECT 1+1 AS result');
        console.log('DB query result:', result.rows[0]);
      } catch (e) {
        console.log('DB error:', e.message);
        throw e;
      }
      
      return { success: true };
    },
    { connection }
  );
  
  worker.on('completed', (job) => {
    console.log('Job completed:', job.id);
  });
  
  worker.on('failed', (job, error) => {
    console.log('Job failed:', job?.id);
    console.log('Error:', error.message);
    console.log('Stack:', error.stack);
  });
  
  // Create test queue and add a job
  const queue = new Queue('test-queue', { connection });
  
  console.log('Adding test job...');
  const job = await queue.add('test', { hello: 'world' });
  console.log('Added job:', job.id);
  
  // Wait for processing
  await new Promise(r => setTimeout(r, 5000));
  
  await worker.close();
  await queue.close();
  await connection.quit();
  await pool.end();
  
  console.log('Done');
}

test().catch(e => {
  console.error('Test error:', e);
  process.exit(1);
});
