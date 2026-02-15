/**
 * Database Service
 * MongoDB connection and management
 */

const mongoose = require('mongoose');
const winston = require('winston');

const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'logs/database.log' })
  ]
});

/**
 * Connect to MongoDB
 */
async function connectDatabase() {
  const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/virtual_employee';

  const options = {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  };

  try {
    await mongoose.connect(mongoUri, options);
    logger.info('Connected to MongoDB', { uri: mongoUri.replace(/:\/\/.*@/, '://***@') });

    // Set up connection event handlers
    mongoose.connection.on('connected', () => {
      logger.info('MongoDB connected');
    });

    mongoose.connection.on('error', (err) => {
      logger.error('MongoDB connection error', { error: err.message });
    });

    mongoose.connection.on('disconnected', () => {
      logger.warn('MongoDB disconnected');
    });

    // Handle process termination
    process.on('SIGINT', async () => {
      await mongoose.connection.close();
      logger.info('MongoDB connection closed due to app termination');
      process.exit(0);
    });

    return mongoose.connection;
  } catch (error) {
    logger.error('Failed to connect to MongoDB', { error: error.message });
    throw error;
  }
}

/**
 * Check database health
 */
async function checkHealth() {
  try {
    const adminDb = mongoose.connection.db.admin();
    const result = await adminDb.serverStatus();
    return {
      status: 'healthy',
      version: result.version,
      uptime: result.uptime,
      connections: result.connections
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error.message
    };
  }
}

/**
 * Get database statistics
 */
async function getDatabaseStats() {
  try {
    const db = mongoose.connection.db;
    const stats = await db.stats();
    return {
      database: stats.db,
      collections: stats.collections,
      documents: stats.objects,
      dataSize: stats.dataSize,
      storageSize: stats.storageSize,
      indexes: stats.indexes,
      indexSize: stats.indexSize
    };
  } catch (error) {
    logger.error('Failed to get database stats', { error: error.message });
    return null;
  }
}

/**
 * Graceful disconnect
 */
async function disconnect() {
  try {
    await mongoose.connection.close();
    logger.info('Disconnected from MongoDB');
  } catch (error) {
    logger.error('Error disconnecting from MongoDB', { error: error.message });
  }
}

module.exports = {
  connectDatabase,
  checkHealth,
  getDatabaseStats,
  disconnect
};
