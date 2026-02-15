/**
 * Analysis Routes
 * API endpoints for Product Analysis Agent operations
 */

const express = require('express');
const router = express.Router();
const { getOrchestrator } = require('../agents/AgentOrchestrator');
const { addToQueue, getJobStatus } = require('../services/queueService');

/**
 * Research a product
 */
router.post('/product', async (req, res) => {
  try {
    const { productName, category, marketplaces } = req.body;

    if (!productName) {
      return res.status(400).json({ error: 'productName is required' });
    }

    const job = await addToQueue('analysis', {
      type: 'product-research',
      productName,
      category,
      marketplaces: marketplaces || ['amazon', 'aliexpress']
    });

    res.json({
      message: 'Product research queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Analyze competitors
 */
router.post('/competitors', async (req, res) => {
  try {
    const { productNiche, competitorUrls, depth } = req.body;

    if (!productNiche) {
      return res.status(400).json({ error: 'productNiche is required' });
    }

    const job = await addToQueue('analysis', {
      type: 'competitor-analysis',
      productNiche,
      competitorUrls: competitorUrls || [],
      depth: depth || 'basic'
    });

    res.json({
      message: 'Competitor analysis queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Analyze market trends
 */
router.post('/trends', async (req, res) => {
  try {
    const { keywords, timeframe, region } = req.body;

    if (!keywords || !Array.isArray(keywords)) {
      return res.status(400).json({ error: 'keywords array is required' });
    }

    const job = await addToQueue('analysis', {
      type: 'trend-analysis',
      keywords,
      timeframe: timeframe || '30d',
      region: region || 'TR'
    });

    res.json({
      message: 'Trend analysis queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Monitor prices
 */
router.post('/prices', async (req, res) => {
  try {
    const { products, platforms } = req.body;

    if (!products || !Array.isArray(products)) {
      return res.status(400).json({ error: 'products array is required' });
    }

    const job = await addToQueue('analysis', {
      type: 'price-monitoring',
      products,
      platforms: platforms || ['amazon', 'aliexpress', 'trendyol']
    });

    res.json({
      message: 'Price monitoring queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Analyze product reviews
 */
router.post('/reviews', async (req, res) => {
  try {
    const { productUrl, maxReviews } = req.body;

    if (!productUrl) {
      return res.status(400).json({ error: 'productUrl is required' });
    }

    const job = await addToQueue('analysis', {
      type: 'review-analysis',
      productUrl,
      maxReviews: maxReviews || 100
    });

    res.json({
      message: 'Review analysis queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Discover niches
 */
router.post('/niches', async (req, res) => {
  try {
    const { seedKeywords, criteria } = req.body;

    if (!seedKeywords || !Array.isArray(seedKeywords)) {
      return res.status(400).json({ error: 'seedKeywords array is required' });
    }

    const job = await addToQueue('analysis', {
      type: 'niche-discovery',
      seedKeywords,
      criteria: criteria || {}
    });

    res.json({
      message: 'Niche discovery queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Generate full market report
 */
router.post('/report', async (req, res) => {
  try {
    const { productNiche, competitorUrls, includeReviews } = req.body;

    if (!productNiche) {
      return res.status(400).json({ error: 'productNiche is required' });
    }

    const job = await addToQueue('analysis', {
      type: 'full-report',
      productNiche,
      competitorUrls: competitorUrls || [],
      includeReviews: includeReviews !== false
    });

    res.json({
      message: 'Full report generation queued',
      jobId: job.id,
      status: 'queued',
      estimatedTime: '10-20 minutes'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Quick analysis (sync)
 */
router.post('/quick', async (req, res) => {
  try {
    const { type, ...params } = req.body;

    if (!type) {
      return res.status(400).json({ error: 'type is required' });
    }

    const orchestrator = await getOrchestrator();
    const result = await orchestrator.executeTask('analysis', { type, ...params });

    res.json({ result: result.result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get job status
 */
router.get('/job/:jobId', async (req, res) => {
  try {
    const status = await getJobStatus('analysis', req.params.jobId);
    res.json(status);
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

module.exports = router;
