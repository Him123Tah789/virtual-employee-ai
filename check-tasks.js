require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: 'postgresql://postgres:postgres@localhost:5433/virtual_employee'
});

async function check() {
  const jobId = process.argv[2];
  
  let query, params;
  if (jobId) {
    query = 'SELECT id, status, progress FROM jobs WHERE id = $1';
    params = [jobId];
  } else {
    query = 'SELECT id, status, progress FROM jobs ORDER BY created_at DESC LIMIT 1';
    params = [];
  }
  
  // Get job status
  const jobResult = await pool.query(query, params);
  console.log('Job:', jobResult.rows[0]);
  
  if (jobResult.rows[0]) {
    // Get tasks
    const tasks = await pool.query(
      'SELECT step, status FROM tasks WHERE job_id = $1 ORDER BY step_order',
      [jobResult.rows[0].id]
    );
    console.log('Tasks:', tasks.rows);
  }
  
  await pool.end();
}

check().catch(console.error);
