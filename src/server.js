/**
 * Virtual Employee AI - API Gateway
 * Production-ready Express server with queue-based media factory architecture
 */

// Force set environment variables before any other imports
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/virtual_employee';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const { createServer } = require('http');
const { Server } = require('socket.io');

const logger = require('./lib/logger');
const db = require('./db/pool');
const queueService = require('./services/queueService');

// Import v1 routes
const authRoutes = require('./routes/v1/auth');
const jobRoutes = require('./routes/v1/jobs');
const assetRoutes = require('./routes/v1/assets');
const templateRoutes = require('./routes/v1/templates');
const agentRoutes = require('./routes/v1/agents');
const brandRoutes = require('./routes/v1/brands');

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST']
  }
});

// Security middleware
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key']
}));

// Compression
app.use(compression());

// Rate limiting
const limiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: parseInt(process.env.RATE_LIMIT_MAX) || 100,
  message: { success: false, error: 'Too many requests' },
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/v1/', limiter);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.debug('Request', {
      method: req.method,
      path: req.path,
      status: res.statusCode,
      duration
    });
  });
  next();
});

// Root endpoint - API info
app.get('/', (req, res) => {
  res.json({
    name: 'Virtual Employee AI',
    version: '2.0.0',
    description: 'AI-powered video production API',
    endpoints: {
      health: '/health',
      metrics: '/metrics',
      api: '/v1/',
      docs: {
        auth: '/v1/auth',
        jobs: '/v1/jobs',
        brands: '/v1/brands',
        templates: '/v1/templates',
        assets: '/v1/assets',
        agents: '/v1/agents'
      }
    }
  });
});

// Health check endpoint
app.get('/health', async (req, res) => {
  try {
    const dbHealth = await db.healthCheck();
    const queueStats = await queueService.getStats();
    
    res.json({
      status: 'healthy',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      services: {
        database: dbHealth,
        queues: {
          status: 'healthy',
          summary: Object.keys(queueStats).length + ' queues active'
        }
      }
    });
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      error: error.message
    });
  }
});

// API v1 routes
app.use('/v1/auth', authRoutes);
app.use('/v1/jobs', jobRoutes);
app.use('/v1/assets', assetRoutes);
app.use('/v1/templates', templateRoutes);
app.use('/v1/agents', agentRoutes);
app.use('/v1/brands', brandRoutes);

// Metrics endpoint (for Prometheus)
app.get('/metrics', async (req, res) => {
  try {
    const queueMetrics = queueService.getMetrics();
    const queueStats = await queueService.getStats();
    
    // Format as Prometheus metrics
    let output = '# HELP queue_jobs_total Total jobs by queue and status\n';
    output += '# TYPE queue_jobs_total counter\n';
    
    for (const [queue, stats] of Object.entries(queueStats)) {
      output += `queue_jobs_waiting{queue="${queue}"} ${stats.waiting || 0}\n`;
      output += `queue_jobs_active{queue="${queue}"} ${stats.active || 0}\n`;
      output += `queue_jobs_completed{queue="${queue}"} ${stats.completed || 0}\n`;
      output += `queue_jobs_failed{queue="${queue}"} ${stats.failed || 0}\n`;
    }
    
    res.set('Content-Type', 'text/plain');
    res.send(output);
  } catch (error) {
    res.status(500).send('# Error collecting metrics');
  }
});

// Socket.IO for real-time updates
io.on('connection', (socket) => {
  logger.debug('Socket connected', { socketId: socket.id });
  
  socket.on('subscribe:job', (jobId) => {
    socket.join(`job:${jobId}`);
    logger.debug('Subscribed to job', { socketId: socket.id, jobId });
  });
  
  socket.on('unsubscribe:job', (jobId) => {
    socket.leave(`job:${jobId}`);
  });
  
  socket.on('disconnect', () => {
    logger.debug('Socket disconnected', { socketId: socket.id });
  });
});

// Expose io for workers to emit events
app.set('io', io);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Not found',
    path: req.path
  });
});

// Error handler
app.use((err, req, res, next) => {
  logger.error('Unhandled error', { 
    error: err.message, 
    stack: err.stack,
    path: req.path 
  });
  
  res.status(err.status || 500).json({
    success: false,
    error: process.env.NODE_ENV === 'production' 
      ? 'Internal server error' 
      : err.message
  });
});

// Initialize and start server
async function start() {
  try {
    // Test database connection
    const dbHealth = await db.healthCheck();
    if (dbHealth.status !== 'healthy') {
      throw new Error('Database connection failed');
    }
    logger.info('Database connected');
    
    // Initialize queue service
    await queueService.initialize();
    logger.info('Queue service initialized');
    
    // Start server
    const PORT = process.env.PORT || 3000;
    httpServer.listen(PORT, () => {
      logger.info(`API Gateway started`, { port: PORT, env: process.env.NODE_ENV });
      console.log(`\n🚀 Virtual Employee AI API running at http://localhost:${PORT}`);
      console.log(`   Health check: http://localhost:${PORT}/health`);
      console.log(`   API v1: http://localhost:${PORT}/v1/`);
    });
    
  } catch (error) {
    logger.error('Failed to start server', { error: error.message });
    console.error('Startup failed:', error.message);
    process.exit(1);
  }
}

// Graceful shutdown
async function shutdown(signal) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  
  httpServer.close(async () => {
    try {
      await queueService.shutdown();
      await db.close();
      logger.info('Server shut down complete');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown', { error: error.message });
      process.exit(1);
    }
  });
  
  // Force exit after 30 seconds
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 30000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Start the server
start();

module.exports = { app, io };
