/**
 * Task Model
 * Database schema for task records
 */

const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema({
  // Agent information
  agentType: {
    type: String,
    required: true,
    enum: ['video', 'analysis', 'advertising', 'shopify'],
    index: true
  },
  type: {
    type: String,
    required: true,
    index: true
  },

  // Status tracking
  status: {
    type: String,
    required: true,
    enum: ['queued', 'processing', 'completed', 'failed', 'cancelled'],
    default: 'queued',
    index: true
  },

  // Job queue reference
  jobId: {
    type: String,
    index: true
  },

  // Input data
  input: {
    type: mongoose.Schema.Types.Mixed
  },

  // Result data
  result: {
    type: mongoose.Schema.Types.Mixed
  },

  // Error information
  error: {
    type: String
  },

  // Progress tracking
  progress: {
    type: Number,
    default: 0,
    min: 0,
    max: 100
  },
  progressMessage: {
    type: String
  },

  // Retry information
  retryCount: {
    type: Number,
    default: 0
  },
  lastRetryAt: {
    type: Date
  },

  // Timestamps
  createdAt: {
    type: Date,
    default: Date.now,
    index: true
  },
  updatedAt: {
    type: Date
  },
  processingStartedAt: {
    type: Date
  },
  completedAt: {
    type: Date
  },
  failedAt: {
    type: Date
  },
  cancelledAt: {
    type: Date
  },

  // User/session tracking
  userId: {
    type: String,
    index: true
  },
  sessionId: {
    type: String
  },

  // Priority (lower = higher priority)
  priority: {
    type: Number,
    default: 0
  },

  // Tags for organization
  tags: [{
    type: String
  }],

  // Metadata
  metadata: {
    type: mongoose.Schema.Types.Mixed
  }
}, {
  timestamps: { createdAt: false, updatedAt: 'modifiedAt' }
});

// Indexes for common queries
taskSchema.index({ agentType: 1, status: 1 });
taskSchema.index({ createdAt: -1 });
taskSchema.index({ userId: 1, createdAt: -1 });

// Virtual for duration
taskSchema.virtual('duration').get(function() {
  if (this.completedAt && this.processingStartedAt) {
    return this.completedAt - this.processingStartedAt;
  }
  return null;
});

// Instance methods
taskSchema.methods.updateProgress = function(progress, message) {
  this.progress = progress;
  this.progressMessage = message;
  this.updatedAt = new Date();
  return this.save();
};

taskSchema.methods.complete = function(result) {
  this.status = 'completed';
  this.result = result;
  this.progress = 100;
  this.completedAt = new Date();
  this.updatedAt = new Date();
  return this.save();
};

taskSchema.methods.fail = function(error) {
  this.status = 'failed';
  this.error = error.message || error;
  this.failedAt = new Date();
  this.updatedAt = new Date();
  return this.save();
};

// Static methods
taskSchema.statics.getRecentByAgent = function(agentType, limit = 10) {
  return this.find({ agentType })
    .sort({ createdAt: -1 })
    .limit(limit);
};

taskSchema.statics.getQueuedTasks = function(agentType = null) {
  const query = { status: 'queued' };
  if (agentType) query.agentType = agentType;
  return this.find(query).sort({ priority: 1, createdAt: 1 });
};

taskSchema.statics.getFailedTasks = function(since = null) {
  const query = { status: 'failed' };
  if (since) query.failedAt = { $gte: since };
  return this.find(query).sort({ failedAt: -1 });
};

taskSchema.statics.getStats = async function(agentType = null) {
  const matchStage = agentType ? { $match: { agentType } } : { $match: {} };
  
  const stats = await this.aggregate([
    matchStage,
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 }
      }
    }
  ]);

  const result = {
    total: 0,
    queued: 0,
    processing: 0,
    completed: 0,
    failed: 0,
    cancelled: 0
  };

  stats.forEach(s => {
    result[s._id] = s.count;
    result.total += s.count;
  });

  return result;
};

const Task = mongoose.model('Task', taskSchema);

module.exports = Task;
