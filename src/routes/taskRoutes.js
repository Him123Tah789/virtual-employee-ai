/**
 * Task Routes
 * API endpoints for task management and monitoring
 */

const express = require('express');
const router = express.Router();
const { getAllQueues, getJobStatus, getQueueStats, cancelJob, retryJob } = require('../services/queueService');
const Task = require('../models/Task');

/**
 * Get all tasks (with pagination)
 */
router.get('/', async (req, res) => {
  try {
    const { page = 1, limit = 20, status, agentType } = req.query;

    const query = {};
    if (status) query.status = status;
    if (agentType) query.agentType = agentType;

    const tasks = await Task.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit));

    const total = await Task.countDocuments(query);

    res.json({
      tasks,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get task by ID
 */
router.get('/:taskId', async (req, res) => {
  try {
    const task = await Task.findById(req.params.taskId);
    
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Get queue job status if available
    let queueStatus = null;
    if (task.jobId && task.agentType) {
      try {
        queueStatus = await getJobStatus(task.agentType, task.jobId);
      } catch {
        // Job might not exist in queue anymore
      }
    }

    res.json({ task, queueStatus });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get queue statistics
 */
router.get('/queues/stats', async (req, res) => {
  try {
    const stats = await getQueueStats();
    res.json({ stats });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Cancel a task
 */
router.post('/:taskId/cancel', async (req, res) => {
  try {
    const task = await Task.findById(req.params.taskId);
    
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    if (task.status === 'completed' || task.status === 'failed') {
      return res.status(400).json({ error: 'Cannot cancel completed or failed task' });
    }

    // Cancel in queue
    if (task.jobId && task.agentType) {
      await cancelJob(task.agentType, task.jobId);
    }

    // Update task status
    task.status = 'cancelled';
    task.cancelledAt = new Date();
    await task.save();

    res.json({ message: 'Task cancelled', task });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Retry a failed task
 */
router.post('/:taskId/retry', async (req, res) => {
  try {
    const task = await Task.findById(req.params.taskId);
    
    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    if (task.status !== 'failed') {
      return res.status(400).json({ error: 'Can only retry failed tasks' });
    }

    // Retry in queue
    const newJob = await retryJob(task.agentType, task.jobId);

    // Update task
    task.status = 'queued';
    task.retryCount = (task.retryCount || 0) + 1;
    task.lastRetryAt = new Date();
    task.jobId = newJob.id;
    await task.save();

    res.json({ message: 'Task queued for retry', task });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get task progress (real-time via SSE)
 */
router.get('/:taskId/progress', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const taskId = req.params.taskId;
  const io = req.app.get('io');

  // Send initial status
  try {
    const task = await Task.findById(taskId);
    if (task) {
      res.write(`data: ${JSON.stringify({ type: 'status', data: task })}\n\n`);
    }
  } catch (error) {
    res.write(`data: ${JSON.stringify({ type: 'error', message: error.message })}\n\n`);
  }

  // Set up socket listener for progress updates
  const progressHandler = (data) => {
    if (data.taskId === taskId) {
      res.write(`data: ${JSON.stringify({ type: 'progress', data })}\n\n`);
    }
  };

  io.on('task:progress', progressHandler);

  // Cleanup on client disconnect
  req.on('close', () => {
    io.off('task:progress', progressHandler);
  });
});

/**
 * Get recent tasks summary
 */
router.get('/summary/recent', async (req, res) => {
  try {
    const { hours = 24 } = req.query;
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);

    const summary = await Task.aggregate([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: { agentType: '$agentType', status: '$status' },
          count: { $sum: 1 }
        }
      },
      {
        $group: {
          _id: '$_id.agentType',
          statuses: {
            $push: {
              status: '$_id.status',
              count: '$count'
            }
          },
          total: { $sum: '$count' }
        }
      }
    ]);

    res.json({ summary, period: `${hours} hours` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
