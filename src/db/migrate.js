/**
 * Postgres Database Migration
 * Creates the production schema for Virtual Employee AI
 */

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

const migrations = [
  // Extensions
  `CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`,
  `CREATE EXTENSION IF NOT EXISTS "pgcrypto";`,
  
  // Enums
  `DO $$ BEGIN
    CREATE TYPE job_status AS ENUM ('pending', 'queued', 'running', 'success', 'failed', 'cancelled');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  
  `DO $$ BEGIN
    CREATE TYPE task_status AS ENUM ('queued', 'running', 'success', 'failed', 'skipped');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  
  `DO $$ BEGIN
    CREATE TYPE asset_kind AS ENUM ('video', 'audio', 'image', 'json', 'srt', 'vtt', 'thumbnail');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  
  `DO $$ BEGIN
    CREATE TYPE agent_type AS ENUM ('video', 'analysis', 'advertising', 'shopify');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  
  `DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('admin', 'editor', 'viewer');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  
  // Users table
  `CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    name VARCHAR(255),
    role user_role DEFAULT 'editor',
    is_active BOOLEAN DEFAULT true,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Brands table
  `CREATE TABLE IF NOT EXISTS brands (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    slug VARCHAR(255) UNIQUE NOT NULL,
    settings_json JSONB DEFAULT '{}',
    logo_url TEXT,
    colors JSONB DEFAULT '{"primary": "#000000", "secondary": "#ffffff"}',
    fonts JSONB DEFAULT '{"heading": "Inter", "body": "Inter"}',
    tone VARCHAR(100) DEFAULT 'professional',
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Templates table
  `CREATE TABLE IF NOT EXISTS templates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    brand_id UUID REFERENCES brands(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    version INTEGER DEFAULT 1,
    config_json JSONB NOT NULL DEFAULT '{}',
    preview_url TEXT,
    is_active BOOLEAN DEFAULT true,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(brand_id, name, version)
  );`,
  
  // Jobs table
  `CREATE TABLE IF NOT EXISTS jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
    template_id UUID REFERENCES templates(id) ON DELETE SET NULL,
    type VARCHAR(100) NOT NULL,
    status job_status DEFAULT 'pending',
    priority INTEGER DEFAULT 0,
    progress INTEGER DEFAULT 0,
    progress_message TEXT,
    input_manifest_json JSONB NOT NULL DEFAULT '{}',
    output_manifest_json JSONB DEFAULT '{}',
    error_json JSONB,
    idempotency_key VARCHAR(255) UNIQUE,
    retry_count INTEGER DEFAULT 0,
    max_retries INTEGER DEFAULT 3,
    created_by UUID REFERENCES users(id),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Tasks table (pipeline steps)
  `CREATE TABLE IF NOT EXISTS tasks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID REFERENCES jobs(id) ON DELETE CASCADE,
    step VARCHAR(100) NOT NULL,
    step_order INTEGER NOT NULL,
    status task_status DEFAULT 'queued',
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    input_json JSONB DEFAULT '{}',
    output_json JSONB DEFAULT '{}',
    error_json JSONB,
    worker_id VARCHAR(255),
    queue_job_id VARCHAR(255),
    started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    duration_ms INTEGER,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Assets table
  `CREATE TABLE IF NOT EXISTS assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
    job_id UUID REFERENCES jobs(id) ON DELETE SET NULL,
    task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
    kind asset_kind NOT NULL,
    name VARCHAR(255),
    storage_bucket VARCHAR(255) NOT NULL,
    storage_key TEXT NOT NULL,
    storage_url TEXT,
    content_type VARCHAR(100),
    size_bytes BIGINT,
    checksum VARCHAR(64),
    meta_json JSONB DEFAULT '{}',
    is_public BOOLEAN DEFAULT false,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Agent runs table
  `CREATE TABLE IF NOT EXISTS agent_runs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    brand_id UUID REFERENCES brands(id) ON DELETE SET NULL,
    job_id UUID REFERENCES jobs(id) ON DELETE SET NULL,
    agent_type agent_type NOT NULL,
    action VARCHAR(100) NOT NULL,
    input_json JSONB NOT NULL DEFAULT '{}',
    output_json JSONB DEFAULT '{}',
    status job_status DEFAULT 'pending',
    tokens_used INTEGER DEFAULT 0,
    cost_usd DECIMAL(10, 6) DEFAULT 0,
    duration_ms INTEGER,
    error_json JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    finished_at TIMESTAMPTZ
  );`,
  
  // Job logs table
  `CREATE TABLE IF NOT EXISTS job_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id UUID REFERENCES jobs(id) ON DELETE CASCADE,
    task_id UUID REFERENCES tasks(id) ON DELETE CASCADE,
    level VARCHAR(20) NOT NULL DEFAULT 'info',
    message TEXT NOT NULL,
    meta_json JSONB DEFAULT '{}',
    ts TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Metrics table
  `CREATE TABLE IF NOT EXISTS metrics (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    metric_name VARCHAR(100) NOT NULL,
    metric_value DECIMAL(20, 6) NOT NULL,
    labels JSONB DEFAULT '{}',
    recorded_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // API keys table (for external integrations)
  `CREATE TABLE IF NOT EXISTS api_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    key_hash VARCHAR(255) NOT NULL,
    key_prefix VARCHAR(10) NOT NULL,
    scopes JSONB DEFAULT '["read"]',
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Refresh tokens table
  `CREATE TABLE IF NOT EXISTS refresh_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(255) NOT NULL,
    device_info JSONB DEFAULT '{}',
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
  );`,
  
  // Indexes
  `CREATE INDEX IF NOT EXISTS idx_jobs_brand_id ON jobs(brand_id);`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs(created_at DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_idempotency ON jobs(idempotency_key);`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_job_id ON tasks(job_id);`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_step ON tasks(step);`,
  `CREATE INDEX IF NOT EXISTS idx_assets_brand_id ON assets(brand_id);`,
  `CREATE INDEX IF NOT EXISTS idx_assets_job_id ON assets(job_id);`,
  `CREATE INDEX IF NOT EXISTS idx_assets_kind ON assets(kind);`,
  `CREATE INDEX IF NOT EXISTS idx_agent_runs_brand_id ON agent_runs(brand_id);`,
  `CREATE INDEX IF NOT EXISTS idx_agent_runs_agent_type ON agent_runs(agent_type);`,
  `CREATE INDEX IF NOT EXISTS idx_job_logs_job_id ON job_logs(job_id);`,
  `CREATE INDEX IF NOT EXISTS idx_job_logs_ts ON job_logs(ts DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_metrics_name ON metrics(metric_name);`,
  `CREATE INDEX IF NOT EXISTS idx_metrics_recorded_at ON metrics(recorded_at DESC);`,
  
  // Function to update updated_at timestamp
  `CREATE OR REPLACE FUNCTION update_updated_at_column()
  RETURNS TRIGGER AS $$
  BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
  END;
  $$ language 'plpgsql';`,
  
  // Triggers for updated_at
  `DROP TRIGGER IF EXISTS update_users_updated_at ON users;
  CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`,
  
  `DROP TRIGGER IF EXISTS update_brands_updated_at ON brands;
  CREATE TRIGGER update_brands_updated_at BEFORE UPDATE ON brands
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`,
  
  `DROP TRIGGER IF EXISTS update_templates_updated_at ON templates;
  CREATE TRIGGER update_templates_updated_at BEFORE UPDATE ON templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`,
  
  `DROP TRIGGER IF EXISTS update_jobs_updated_at ON jobs;
  CREATE TRIGGER update_jobs_updated_at BEFORE UPDATE ON jobs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`,
  
  `DROP TRIGGER IF EXISTS update_tasks_updated_at ON tasks;
  CREATE TRIGGER update_tasks_updated_at BEFORE UPDATE ON tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`
];

const dropMigrations = [
  'DROP TABLE IF EXISTS refresh_tokens CASCADE;',
  'DROP TABLE IF EXISTS api_keys CASCADE;',
  'DROP TABLE IF EXISTS metrics CASCADE;',
  'DROP TABLE IF EXISTS job_logs CASCADE;',
  'DROP TABLE IF EXISTS agent_runs CASCADE;',
  'DROP TABLE IF EXISTS assets CASCADE;',
  'DROP TABLE IF EXISTS tasks CASCADE;',
  'DROP TABLE IF EXISTS jobs CASCADE;',
  'DROP TABLE IF EXISTS templates CASCADE;',
  'DROP TABLE IF EXISTS brands CASCADE;',
  'DROP TABLE IF EXISTS users CASCADE;',
  'DROP TYPE IF EXISTS user_role CASCADE;',
  'DROP TYPE IF EXISTS agent_type CASCADE;',
  'DROP TYPE IF EXISTS asset_kind CASCADE;',
  'DROP TYPE IF EXISTS task_status CASCADE;',
  'DROP TYPE IF EXISTS job_status CASCADE;'
];

async function migrate() {
  const client = await pool.connect();
  const direction = process.argv[2];
  
  try {
    if (direction === 'down') {
      console.log('Rolling back migrations...');
      for (const sql of dropMigrations) {
        await client.query(sql);
        console.log('✓ Dropped:', sql.substring(0, 50) + '...');
      }
      console.log('\n✅ Rollback complete!');
    } else {
      console.log('Running migrations...');
      for (const sql of migrations) {
        await client.query(sql);
        const preview = sql.replace(/\s+/g, ' ').substring(0, 60);
        console.log('✓', preview + '...');
      }
      console.log('\n✅ Migrations complete!');
    }
  } catch (error) {
    console.error('Migration failed:', error.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
