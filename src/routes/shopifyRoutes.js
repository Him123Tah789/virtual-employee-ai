/**
 * Shopify Routes
 * API endpoints for Shopify Agent operations
 */

const express = require('express');
const router = express.Router();
const { getOrchestrator } = require('../agents/AgentOrchestrator');
const { addToQueue, getJobStatus } = require('../services/queueService');

/**
 * Analyze a Shopify store
 */
router.post('/analyze', async (req, res) => {
  try {
    const { storeUrl } = req.body;

    if (!storeUrl) {
      return res.status(400).json({ error: 'storeUrl is required' });
    }

    const job = await addToQueue('shopify', {
      type: 'analyze-store',
      storeUrl
    });

    res.json({
      message: 'Store analysis queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Analyze reference website
 */
router.post('/reference', async (req, res) => {
  try {
    const { websiteUrl, extractImages } = req.body;

    if (!websiteUrl) {
      return res.status(400).json({ error: 'websiteUrl is required' });
    }

    const job = await addToQueue('shopify', {
      type: 'analyze-reference',
      websiteUrl,
      extractImages: extractImages || false
    });

    res.json({
      message: 'Reference analysis queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Extract store structure
 */
router.post('/extract', async (req, res) => {
  try {
    const { storeUrl } = req.body;

    if (!storeUrl) {
      return res.status(400).json({ error: 'storeUrl is required' });
    }

    const job = await addToQueue('shopify', {
      type: 'extract-structure',
      storeUrl
    });

    res.json({
      message: 'Structure extraction queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Create store structure
 */
router.post('/create', async (req, res) => {
  try {
    const { structure, overwrite } = req.body;

    if (!structure) {
      return res.status(400).json({ error: 'structure is required' });
    }

    const orchestrator = await getOrchestrator();
    const result = await orchestrator.executeTask('shopify', {
      type: 'create-structure',
      structure,
      overwrite: overwrite || false
    });

    res.json({ result: result.result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Optimize store SEO
 */
router.post('/seo', async (req, res) => {
  try {
    const { scope } = req.body;

    const job = await addToQueue('shopify', {
      type: 'optimize-seo',
      scope: scope || 'full'
    });

    res.json({
      message: 'SEO optimization queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Manage products
 */
router.post('/products', async (req, res) => {
  try {
    const { action, products, options } = req.body;

    if (!action) {
      return res.status(400).json({ error: 'action is required' });
    }

    const orchestrator = await getOrchestrator();
    const result = await orchestrator.executeTask('shopify', {
      type: 'manage-products',
      action,
      products,
      options
    });

    res.json({ result: result.result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Organize collections
 */
router.post('/collections', async (req, res) => {
  try {
    const { strategy, categories } = req.body;

    const orchestrator = await getOrchestrator();
    const result = await orchestrator.executeTask('shopify', {
      type: 'organize-collections',
      strategy: strategy || 'auto',
      categories: categories || []
    });

    res.json({ result: result.result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Setup navigation
 */
router.post('/navigation', async (req, res) => {
  try {
    const { menuStructure, location } = req.body;

    if (!menuStructure) {
      return res.status(400).json({ error: 'menuStructure is required' });
    }

    const orchestrator = await getOrchestrator();
    const result = await orchestrator.executeTask('shopify', {
      type: 'setup-navigation',
      menuStructure,
      location: location || 'main-menu'
    });

    res.json({ result: result.result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Create pages
 */
router.post('/pages', async (req, res) => {
  try {
    const { pages, template } = req.body;

    if (!pages || !Array.isArray(pages)) {
      return res.status(400).json({ error: 'pages array is required' });
    }

    const orchestrator = await getOrchestrator();
    const result = await orchestrator.executeTask('shopify', {
      type: 'create-pages',
      pages,
      template: template || 'default'
    });

    res.json({ result: result.result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Clone store structure from reference
 */
router.post('/clone', async (req, res) => {
  try {
    const { referenceUrl, targetStore } = req.body;

    if (!referenceUrl) {
      return res.status(400).json({ error: 'referenceUrl is required' });
    }

    const job = await addToQueue('shopify', {
      type: 'clone-structure',
      referenceUrl,
      targetStore
    });

    res.json({
      message: 'Store cloning queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Full store setup
 */
router.post('/setup', async (req, res) => {
  try {
    const { storeName, niche, referenceStores, products } = req.body;

    if (!storeName || !niche) {
      return res.status(400).json({ error: 'storeName and niche are required' });
    }

    const job = await addToQueue('shopify', {
      type: 'full-setup',
      storeName,
      niche,
      referenceStores: referenceStores || [],
      products: products || []
    });

    res.json({
      message: 'Full store setup queued',
      jobId: job.id,
      status: 'queued',
      estimatedTime: '15-30 minutes'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get job status
 */
router.get('/job/:jobId', async (req, res) => {
  try {
    const status = await getJobStatus('shopify', req.params.jobId);
    res.json(status);
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

module.exports = router;
