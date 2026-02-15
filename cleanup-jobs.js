// Cleanup stuck jobs
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/virtual_employee';

const db = require('./src/db/pool');

async function cleanup() {
  // Mark all running jobs as failed
  const result = await db.query(
    "UPDATE jobs SET status = 'failed' WHERE status = 'running'"
  );
  console.log('Updated', result.rowCount, 'stuck jobs to failed');
  process.exit(0);
}

cleanup().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
