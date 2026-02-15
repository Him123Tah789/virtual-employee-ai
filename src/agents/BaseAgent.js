/**
 * Base Agent Class
 * Foundation for all AI agents in the system
 */

const { v4: uuidv4 } = require('uuid');
const winston = require('winston');
const EventEmitter = require('events');

class BaseAgent extends EventEmitter {
  constructor(config = {}) {
    super();
    this.id = uuidv4();
    this.name = config.name || 'BaseAgent';
    this.type = config.type || 'generic';
    this.status = 'idle';
    this.capabilities = config.capabilities || [];
    this.currentTask = null;
    this.taskHistory = [];
    this.config = config;
    
    // Initialize logger
    this.logger = winston.createLogger({
      level: process.env.LOG_LEVEL || 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          return `${timestamp} [${this.name}] ${level}: ${message} ${Object.keys(meta).length ? JSON.stringify(meta) : ''}`;
        })
      ),
      transports: [
        new winston.transports.Console(),
        new winston.transports.File({ filename: `logs/${this.type}-agent.log` })
      ]
    });

    this.logger.info(`Agent initialized: ${this.name} (${this.id})`);
  }

  /**
   * Execute a task - to be overridden by child classes
   * @param {Object} task - Task object containing instructions
   * @returns {Promise<Object>} - Result of the task execution
   */
  async execute(task) {
    throw new Error('execute() must be implemented by child class');
  }

  /**
   * Start processing a task
   * @param {Object} task - Task to process
   */
  async startTask(task) {
    this.currentTask = {
      ...task,
      id: task.id || uuidv4(),
      startTime: new Date(),
      status: 'in-progress'
    };
    this.status = 'working';
    this.emit('task:started', this.currentTask);
    this.logger.info(`Started task: ${this.currentTask.id}`);

    try {
      const result = await this.execute(task);
      return this.completeTask(result);
    } catch (error) {
      return this.failTask(error);
    }
  }

  /**
   * Complete a task successfully
   * @param {Object} result - Task result
   */
  completeTask(result) {
    const completedTask = {
      ...this.currentTask,
      endTime: new Date(),
      status: 'completed',
      result
    };
    completedTask.duration = completedTask.endTime - completedTask.startTime;
    
    this.taskHistory.push(completedTask);
    this.emit('task:completed', completedTask);
    this.logger.info(`Completed task: ${completedTask.id} in ${completedTask.duration}ms`);
    
    this.currentTask = null;
    this.status = 'idle';
    
    return completedTask;
  }

  /**
   * Mark a task as failed
   * @param {Error} error - Error that caused the failure
   */
  failTask(error) {
    const failedTask = {
      ...this.currentTask,
      endTime: new Date(),
      status: 'failed',
      error: {
        message: error.message,
        stack: error.stack
      }
    };
    failedTask.duration = failedTask.endTime - failedTask.startTime;
    
    this.taskHistory.push(failedTask);
    this.emit('task:failed', failedTask);
    this.logger.error(`Task failed: ${failedTask.id}`, { error: error.message });
    
    this.currentTask = null;
    this.status = 'idle';
    
    return failedTask;
  }

  /**
   * Get agent status
   */
  getStatus() {
    return {
      id: this.id,
      name: this.name,
      type: this.type,
      status: this.status,
      capabilities: this.capabilities,
      currentTask: this.currentTask ? {
        id: this.currentTask.id,
        type: this.currentTask.type,
        startTime: this.currentTask.startTime
      } : null,
      taskCount: this.taskHistory.length,
      successRate: this.calculateSuccessRate()
    };
  }

  /**
   * Calculate task success rate
   */
  calculateSuccessRate() {
    if (this.taskHistory.length === 0) return 100;
    const successful = this.taskHistory.filter(t => t.status === 'completed').length;
    return Math.round((successful / this.taskHistory.length) * 100);
  }

  /**
   * Get recent task history
   * @param {number} limit - Number of recent tasks to return
   */
  getTaskHistory(limit = 10) {
    return this.taskHistory.slice(-limit);
  }

  /**
   * Validate task input
   * @param {Object} task - Task to validate
   * @param {Array} requiredFields - Required fields
   */
  validateTask(task, requiredFields = []) {
    const missing = requiredFields.filter(field => !task[field]);
    if (missing.length > 0) {
      throw new Error(`Missing required fields: ${missing.join(', ')}`);
    }
    return true;
  }

  /**
   * Update task progress
   * @param {number} progress - Progress percentage (0-100)
   * @param {string} message - Progress message
   */
  updateProgress(progress, message = '') {
    if (this.currentTask) {
      this.currentTask.progress = progress;
      this.currentTask.progressMessage = message;
      this.emit('task:progress', {
        taskId: this.currentTask.id,
        progress,
        message
      });
      this.logger.debug(`Task progress: ${progress}% - ${message}`);
    }
  }
}

module.exports = BaseAgent;
