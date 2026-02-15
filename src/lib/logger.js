/**
 * Structured Logger
 * JSON logging with levels and context
 */

const winston = require('winston');

const logFormat = winston.format.combine(
  winston.format.timestamp(),
  winston.format.errors({ stack: true }),
  winston.format.json()
);

const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'HH:mm:ss' }),
  winston.format.printf(({ level, message, timestamp, ...meta }) => {
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `${timestamp} ${level}: ${message}${metaStr}`;
  })
);

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: logFormat,
  defaultMeta: { service: 'virtual-employee-ai' },
  transports: [
    new winston.transports.File({ 
      filename: 'logs/error.log', 
      level: 'error',
      maxsize: 10485760, // 10MB
      maxFiles: 5
    }),
    new winston.transports.File({ 
      filename: 'logs/combined.log',
      maxsize: 10485760,
      maxFiles: 10
    })
  ]
});

if (process.env.NODE_ENV !== 'production') {
  logger.add(new winston.transports.Console({
    format: consoleFormat
  }));
} else {
  logger.add(new winston.transports.Console({
    format: logFormat
  }));
}

// Create child logger with context
logger.child = (meta) => {
  return logger.child(meta);
};

// Job-specific logger
logger.forJob = (jobId) => {
  return {
    info: (msg, meta = {}) => logger.info(msg, { ...meta, jobId }),
    error: (msg, meta = {}) => logger.error(msg, { ...meta, jobId }),
    warn: (msg, meta = {}) => logger.warn(msg, { ...meta, jobId }),
    debug: (msg, meta = {}) => logger.debug(msg, { ...meta, jobId })
  };
};

module.exports = logger;
