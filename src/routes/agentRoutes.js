/**
 * Agent Routes
 * API endpoints for agent management and orchestration
 */

const express = require('express');
const router = express.Router();
const { getOrchestrator } = require('../agents/AgentOrchestrator');

/**
 * Get all available agents and their status
 */
router.get('/', async (req, res) => {
  try {
    const orchestrator = await getOrchestrator();
    const agents = orchestrator.getAvailableAgents();
    res.json({ agents });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get status of all agents
 */
router.get('/status', async (req, res) => {
  try {
    const orchestrator = await getOrchestrator();
    const status = orchestrator.getAllAgentStatus();
    res.json({ status });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get specific agent details
 */
router.get('/:type', async (req, res) => {
  try {
    const orchestrator = await getOrchestrator();
    const agent = orchestrator.getAgent(req.params.type);
    res.json({
      agent: agent.getStatus(),
      taskHistory: agent.getTaskHistory(10)
    });
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

/**
 * Execute a task with a specific agent
 */
router.post('/:type/execute', async (req, res) => {
  try {
    const orchestrator = await getOrchestrator();
    const { type } = req.params;
    const task = req.body;

    // Get socket.io instance for real-time updates
    const io = req.app.get('io');

    // Subscribe to progress updates
    const agent = orchestrator.getAgent(type);
    const progressHandler = (progress) => {
      io.to(`task:${progress.taskId}`).emit('task:progress', progress);
    };
    agent.on('task:progress', progressHandler);

    // Execute task
    const result = await orchestrator.executeTask(type, task);

    // Cleanup listener
    agent.off('task:progress', progressHandler);

    // Emit completion
    io.to(`task:${result.id}`).emit('task:completed', result);

    res.json({ result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Execute a workflow (multiple agents in sequence)
 */
router.post('/workflow', async (req, res) => {
  try {
    const orchestrator = await getOrchestrator();
    const workflow = req.body;

    const result = await orchestrator.createWorkflow(workflow);
    res.json({ result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Execute tasks in parallel across multiple agents
 */
router.post('/parallel', async (req, res) => {
  try {
    const orchestrator = await getOrchestrator();
    const { tasks } = req.body;

    const results = await orchestrator.executeParallel(tasks);
    res.json({ results });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
