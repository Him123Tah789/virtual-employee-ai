/**
 * Task Worker
 * Background worker process for handling queued tasks
 */

require('dotenv').config();
const winston = require('winston');
const { connectDatabase } = require('../services/databaseService');
const { initializeQueues, shutdown } = require('../services/queueService');

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.colorize(),
    winston.format.printf(({ timestamp, level, message }) => {
      return `${timestamp} [Worker] ${level}: ${message}`;
    })
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'logs/worker.log' })
  ]
});

async function startWorker() {
  logger.info('Starting Task Worker...');

  try {
    // Connect to database
    await connectDatabase();
    logger.info('Connected to database');

    // Initialize and start processing queues
    await initializeQueues();
    logger.info('Task queues initialized and processing');

    console.log(`
╔══════════════════════════════════════════════════════╗
║     Virtual Employee AI - Task Worker                ║
║     Processing tasks from queues...                  ║
╠══════════════════════════════════════════════════════╣
║  Queues:                                             ║
║  • video-processing                                  ║
║  • analysis-tasks                                    ║
║  • advertising-tasks                                 ║
║  • shopify-tasks                                     ║
╚══════════════════════════════════════════════════════╝
    `);

  } catch (error) {
    logger.error('Failed to start worker:', { error: error.message });
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down worker...');
  await shutdown();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down worker...');
  await shutdown();
  process.exit(0);
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', { error: error.message, stack: error.stack });
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled rejection:', { reason });
});

startWorker();
