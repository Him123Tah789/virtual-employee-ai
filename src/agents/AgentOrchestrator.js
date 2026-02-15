/**
 * Agent Orchestrator
 * Manages and coordinates all AI agents in the system
 */

const EventEmitter = require('events');
const winston = require('winston');

// Import agents
const CreativeVideoAgent = require('./CreativeVideoAgent');
const ProductAnalysisAgent = require('./ProductAnalysisAgent');
const AdvertisingAgent = require('./AdvertisingAgent');
const ShopifyAgent = require('./ShopifyAgent');

class AgentOrchestrator extends EventEmitter {
  constructor() {
    super();
    this.agents = new Map();
    this.taskQueue = [];
    this.isProcessing = false;
    
    this.logger = winston.createLogger({
      level: process.env.LOG_LEVEL || 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [
        new winston.transports.Console({
          format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
          )
        }),
        new winston.transports.File({ filename: 'logs/orchestrator.log' })
      ]
    });
  }

  /**
   * Initialize all agents
   */
  async initialize() {
    this.logger.info('Initializing Agent Orchestrator...');

    // Initialize Creative Video Agent
    const videoAgent = new CreativeVideoAgent({
      name: 'Creative Video Agent',
      type: 'video'
    });
    this.registerAgent('video', videoAgent);

    // Initialize Product Analysis Agent
    const analysisAgent = new ProductAnalysisAgent({
      name: 'Product Analysis Agent',
      type: 'analysis'
    });
    this.registerAgent('analysis', analysisAgent);

    // Initialize Advertising Agent
    const advertisingAgent = new AdvertisingAgent({
      name: 'Advertising Agent',
      type: 'advertising'
    });
    this.registerAgent('advertising', advertisingAgent);

    // Initialize Shopify Agent
    const shopifyAgent = new ShopifyAgent({
      name: 'Shopify Structuring Agent',
      type: 'shopify'
    });
    this.registerAgent('shopify', shopifyAgent);

    this.logger.info(`Initialized ${this.agents.size} agents`);
    return this;
  }

  /**
   * Register an agent with the orchestrator
   * @param {string} type - Agent type identifier
   * @param {BaseAgent} agent - Agent instance
   */
  registerAgent(type, agent) {
    this.agents.set(type, agent);
    
    // Forward agent events
    agent.on('task:started', (task) => {
      this.emit('agent:task:started', { agentType: type, task });
    });
    
    agent.on('task:completed', (task) => {
      this.emit('agent:task:completed', { agentType: type, task });
    });
    
    agent.on('task:failed', (task) => {
      this.emit('agent:task:failed', { agentType: type, task });
    });
    
    agent.on('task:progress', (progress) => {
      this.emit('agent:task:progress', { agentType: type, ...progress });
    });

    this.logger.info(`Registered agent: ${agent.name} (${type})`);
  }

  /**
   * Get an agent by type
   * @param {string} type - Agent type
   */
  getAgent(type) {
    const agent = this.agents.get(type);
    if (!agent) {
      throw new Error(`Agent not found: ${type}`);
    }
    return agent;
  }

  /**
   * Execute a task with the appropriate agent
   * @param {string} agentType - Type of agent to use
   * @param {Object} task - Task to execute
   */
  async executeTask(agentType, task) {
    const agent = this.getAgent(agentType);
    return agent.startTask(task);
  }

  /**
   * Execute multiple tasks in parallel
   * @param {Array} tasks - Array of {agentType, task} objects
   */
  async executeParallel(tasks) {
    const promises = tasks.map(({ agentType, task }) => 
      this.executeTask(agentType, task)
    );
    return Promise.all(promises);
  }

  /**
   * Execute tasks in sequence (pipeline)
   * @param {Array} tasks - Array of {agentType, task} objects
   */
  async executePipeline(tasks) {
    const results = [];
    let previousResult = null;

    for (const { agentType, task, transformInput } of tasks) {
      const taskInput = transformInput && previousResult 
        ? transformInput(previousResult, task) 
        : task;
      
      const result = await this.executeTask(agentType, taskInput);
      results.push(result);
      previousResult = result;
    }

    return results;
  }

  /**
   * Get status of all agents
   */
  getAllAgentStatus() {
    const status = {};
    for (const [type, agent] of this.agents) {
      status[type] = agent.getStatus();
    }
    return status;
  }

  /**
   * Get available agent types and their capabilities
   */
  getAvailableAgents() {
    const available = [];
    for (const [type, agent] of this.agents) {
      available.push({
        type,
        name: agent.name,
        capabilities: agent.capabilities,
        status: agent.status
      });
    }
    return available;
  }

  /**
   * Create a complex workflow combining multiple agents
   * @param {Object} workflow - Workflow definition
   */
  async createWorkflow(workflow) {
    const { name, steps, onError = 'stop' } = workflow;
    const results = [];
    let workflowStatus = 'success';

    this.logger.info(`Starting workflow: ${name}`);

    for (const step of steps) {
      try {
        if (step.parallel) {
          const parallelResults = await this.executeParallel(step.tasks);
          results.push({ step: step.name, results: parallelResults });
        } else {
          const result = await this.executeTask(step.agentType, step.task);
          results.push({ step: step.name, result });
        }
      } catch (error) {
        this.logger.error(`Workflow step failed: ${step.name}`, { error: error.message });
        
        if (onError === 'stop') {
          workflowStatus = 'failed';
          break;
        } else if (onError === 'continue') {
          results.push({ step: step.name, error: error.message });
        }
      }
    }

    return {
      workflow: name,
      status: workflowStatus,
      results
    };
  }
}

// Singleton instance
let orchestratorInstance = null;

const getOrchestrator = async () => {
  if (!orchestratorInstance) {
    orchestratorInstance = new AgentOrchestrator();
    await orchestratorInstance.initialize();
  }
  return orchestratorInstance;
};

module.exports = { AgentOrchestrator, getOrchestrator };
