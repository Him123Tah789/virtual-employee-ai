/**
 * Combined Worker Runner
 * Runs dispatcher and step workers together
 */

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5433/virtual_employee';
process.env.REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

console.log('Environment:', {
  DATABASE_URL: process.env.DATABASE_URL ? '✓ Set' : '✗ Missing',
  REDIS_URL: process.env.REDIS_URL ? '✓ Set' : '✗ Missing'
});

// Run both workers
require('./videoDispatcher');

setTimeout(() => {
  require('./stepWorkers');
}, 1000);
