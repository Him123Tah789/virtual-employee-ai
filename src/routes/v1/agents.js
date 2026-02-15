/**
 * V1 Agents API Routes
 * Secondary agent endpoints (Product Research, Competitor Analysis, Ad Brief, Shopify)
 */

const express = require('express');
const router = express.Router();
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const db = require('../../db/pool');
const queueService = require('../../services/queueService');
const { authenticate } = require('../../middleware/auth');
const OpenAI = require('openai');

// Lazy-load OpenAI client to avoid startup errors when API key not set
let openai = null;
function getOpenAI() {
  if (!openai && process.env.OPENAI_API_KEY) {
    openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return openai;
}

// Validation schemas
const productResearchSchema = z.object({
  brandId: z.string().uuid().optional(),
  query: z.string().min(1),
  niche: z.string().optional(),
  priceRange: z.object({
    min: z.number().optional(),
    max: z.number().optional()
  }).optional(),
  targetMarket: z.string().default('TR'),
  platforms: z.array(z.string()).default(['aliexpress', 'amazon', 'temu'])
});

const competitorAnalysisSchema = z.object({
  brandId: z.string().uuid().optional(),
  competitorUrl: z.string().url(),
  analysisType: z.enum(['full', 'quick', 'pricing', 'ads']).default('full'),
  includeAds: z.boolean().default(true)
});

const adBriefSchema = z.object({
  brandId: z.string().uuid().optional(),
  product: z.object({
    name: z.string(),
    description: z.string().optional(),
    benefits: z.array(z.string()).optional(),
    price: z.string().optional(),
    targetAudience: z.string().optional()
  }),
  platforms: z.array(z.enum(['facebook', 'instagram', 'tiktok', 'google', 'youtube'])).default(['facebook', 'instagram']),
  language: z.string().default('tr'),
  tone: z.enum(['professional', 'casual', 'urgent', 'friendly', 'luxurious']).default('casual'),
  generateHooks: z.number().int().min(1).max(30).default(20),
  generateCTAs: z.number().int().min(1).max(20).default(10)
});

const shopifyStructureSchema = z.object({
  brandId: z.string().uuid().optional(),
  sourceUrl: z.string().url().optional(),
  storeType: z.enum(['general', 'single-product', 'niche', 'branded']).default('general'),
  products: z.array(z.object({
    title: z.string(),
    category: z.string().optional()
  })).optional(),
  includeCollections: z.boolean().default(true),
  includeSEO: z.boolean().default(true)
});

/**
 * GET /v1/agents/info
 * List available agent endpoints
 */
router.get('/info', (req, res) => {
  res.json({
    success: true,
    endpoints: {
      'POST /product-research': 'Research products and find winning items (auth required)',
      'POST /competitor-analysis': 'Analyze competitors (auth required)',
      'POST /ad-brief': 'Generate advertising briefs (auth required)',
      'POST /shopify-structure': 'Generate Shopify store structure (auth required)',
      'GET /runs/:runId': 'Get agent run details (auth required)',
      'GET /runs': 'List agent runs (auth required)'
    }
  });
});

/**
 * POST /v1/agents/product-research
 * Research products and find winning items
 */
router.post('/product-research', authenticate, async (req, res) => {
  try {
    const data = productResearchSchema.parse(req.body);
    
    const runId = uuidv4();
    
    // Create agent run record
    await db.query(
      `INSERT INTO agent_runs (id, brand_id, agent_type, action, input_json, status)
       VALUES ($1, $2, 'analysis', 'product-research', $3, 'running')`,
      [runId, data.brandId, JSON.stringify(data)]
    );
    
    const startTime = Date.now();
    
    // Use AI for product research
    const client = getOpenAI();
    if (!client) {
      return res.status(503).json({ error: 'OpenAI API key not configured' });
    }
    const completion = await client.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: `You are a product research expert for dropshipping/e-commerce. 
                   Analyze market trends and identify winning products with high profit potential.
                   Focus on the Turkish market (TR) and provide insights in Turkish.`
        },
        {
          role: 'user',
          content: `Research products matching: ${data.query}
                   Niche: ${data.niche || 'general'}
                   Price range: ${JSON.stringify(data.priceRange || {})}
                   Target market: ${data.targetMarket}
                   
                   Provide:
                   1. Top 5 product recommendations
                   2. Market analysis
                   3. Competition level
                   4. Profit margin estimates
                   5. Target audience suggestions
                   6. Ad angle ideas`
        }
      ],
      response_format: { type: 'json_object' }
    });
    
    const result = JSON.parse(completion.choices[0].message.content);
    const duration = Date.now() - startTime;
    
    // Update agent run
    await db.query(
      `UPDATE agent_runs SET 
         status = 'success', 
         output_json = $1, 
         tokens_used = $2,
         duration_ms = $3,
         finished_at = NOW()
       WHERE id = $4`,
      [JSON.stringify(result), completion.usage.total_tokens, duration, runId]
    );
    
    res.json({
      success: true,
      runId,
      result
    });
  } catch (error) {
    console.error('Product research error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/agents/competitor-analysis
 * Analyze competitor store/ads
 */
router.post('/competitor-analysis', authenticate, async (req, res) => {
  try {
    const data = competitorAnalysisSchema.parse(req.body);
    
    const runId = uuidv4();
    
    await db.query(
      `INSERT INTO agent_runs (id, brand_id, agent_type, action, input_json, status)
       VALUES ($1, $2, 'analysis', 'competitor-analysis', $3, 'running')`,
      [runId, data.brandId, JSON.stringify(data)]
    );
    
    const startTime = Date.now();
    
    const client = getOpenAI();
    if (!client) {
      return res.status(503).json({ error: 'OpenAI API key not configured' });
    }
    const completion = await client.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: `You are a competitive intelligence analyst for e-commerce.
                   Analyze competitor stores and provide actionable insights.`
        },
        {
          role: 'user',
          content: `Analyze competitor: ${data.competitorUrl}
                   Analysis type: ${data.analysisType}
                   Include ads analysis: ${data.includeAds}
                   
                   Provide:
                   1. Store structure analysis
                   2. Product range & pricing strategy
                   3. Marketing angles used
                   4. Strengths and weaknesses
                   5. Opportunities to differentiate
                   6. Recommended counter-strategies`
        }
      ],
      response_format: { type: 'json_object' }
    });
    
    const result = JSON.parse(completion.choices[0].message.content);
    const duration = Date.now() - startTime;
    
    await db.query(
      `UPDATE agent_runs SET 
         status = 'success', 
         output_json = $1, 
         tokens_used = $2,
         duration_ms = $3,
         finished_at = NOW()
       WHERE id = $4`,
      [JSON.stringify(result), completion.usage.total_tokens, duration, runId]
    );
    
    res.json({
      success: true,
      runId,
      result
    });
  } catch (error) {
    console.error('Competitor analysis error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/agents/ad-brief
 * Generate advertising creative brief
 */
router.post('/ad-brief', authenticate, async (req, res) => {
  try {
    const data = adBriefSchema.parse(req.body);
    
    const runId = uuidv4();
    
    await db.query(
      `INSERT INTO agent_runs (id, brand_id, agent_type, action, input_json, status)
       VALUES ($1, $2, 'advertising', 'ad-brief', $3, 'running')`,
      [runId, data.brandId, JSON.stringify(data)]
    );
    
    const startTime = Date.now();
    
    const client = getOpenAI();
    if (!client) {
      return res.status(503).json({ error: 'OpenAI API key not configured' });
    }
    const completion = await client.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: `You are an expert advertising copywriter specializing in e-commerce ads.
                   Create compelling ad copy in ${data.language === 'tr' ? 'Turkish' : data.language}.
                   Tone: ${data.tone}`
        },
        {
          role: 'user',
          content: `Create ad brief for:
                   Product: ${data.product.name}
                   Description: ${data.product.description || 'N/A'}
                   Benefits: ${(data.product.benefits || []).join(', ')}
                   Price: ${data.product.price || 'N/A'}
                   Target Audience: ${data.product.targetAudience || 'general'}
                   Platforms: ${data.platforms.join(', ')}
                   
                   Generate:
                   1. ${data.generateHooks} attention-grabbing hooks (Turkish)
                   2. ${data.generateCTAs} call-to-action phrases (Turkish)
                   3. 5 creative concepts
                   4. Ad copy variants for each platform
                   5. Shot list suggestions for video ads
                   6. A/B testing recommendations`
        }
      ],
      response_format: { type: 'json_object' }
    });
    
    const result = JSON.parse(completion.choices[0].message.content);
    const duration = Date.now() - startTime;
    
    await db.query(
      `UPDATE agent_runs SET 
         status = 'success', 
         output_json = $1, 
         tokens_used = $2,
         duration_ms = $3,
         finished_at = NOW()
       WHERE id = $4`,
      [JSON.stringify(result), completion.usage.total_tokens, duration, runId]
    );
    
    res.json({
      success: true,
      runId,
      result
    });
  } catch (error) {
    console.error('Ad brief error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/agents/shopify-structure
 * Generate Shopify store structure plan
 */
router.post('/shopify-structure', authenticate, async (req, res) => {
  try {
    const data = shopifyStructureSchema.parse(req.body);
    
    const runId = uuidv4();
    
    await db.query(
      `INSERT INTO agent_runs (id, brand_id, agent_type, action, input_json, status)
       VALUES ($1, $2, 'shopify', 'structure', $3, 'running')`,
      [runId, data.brandId, JSON.stringify(data)]
    );
    
    const startTime = Date.now();
    
    const client = getOpenAI();
    if (!client) {
      return res.status(503).json({ error: 'OpenAI API key not configured' });
    }
    const completion = await client.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: `You are a Shopify store design expert with expertise in conversion optimization.
                   Create comprehensive store structure plans.`
        },
        {
          role: 'user',
          content: `Create Shopify store structure:
                   Store type: ${data.storeType}
                   ${data.sourceUrl ? `Reference store: ${data.sourceUrl}` : ''}
                   Products: ${JSON.stringify(data.products || [])}
                   Include collections: ${data.includeCollections}
                   Include SEO: ${data.includeSEO}
                   
                   Provide:
                   1. Navigation structure (header, footer)
                   2. Collection hierarchy
                   3. Homepage section layout
                   4. Product page template recommendations
                   5. ${data.includeSEO ? 'SEO recommendations (meta titles, descriptions)' : ''}
                   6. Recommended apps for conversion
                   7. Theme settings configuration`
        }
      ],
      response_format: { type: 'json_object' }
    });
    
    const result = JSON.parse(completion.choices[0].message.content);
    const duration = Date.now() - startTime;
    
    await db.query(
      `UPDATE agent_runs SET 
         status = 'success', 
         output_json = $1, 
         tokens_used = $2,
         duration_ms = $3,
         finished_at = NOW()
       WHERE id = $4`,
      [JSON.stringify(result), completion.usage.total_tokens, duration, runId]
    );
    
    res.json({
      success: true,
      runId,
      result
    });
  } catch (error) {
    console.error('Shopify structure error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/agents/runs/:runId
 * Get agent run details
 */
router.get('/runs/:runId', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT * FROM agent_runs WHERE id = $1',
      [req.params.runId]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Agent run not found'
      });
    }
    
    res.json({
      success: true,
      run: result.rows[0]
    });
  } catch (error) {
    console.error('Get agent run error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/agents/runs
 * List agent runs
 */
router.get('/runs', authenticate, async (req, res) => {
  try {
    const { brandId, agentType, limit, offset } = req.query;
    
    let query = 'SELECT * FROM agent_runs WHERE 1=1';
    const params = [];
    let paramIndex = 1;
    
    if (brandId) {
      query += ` AND brand_id = $${paramIndex++}`;
      params.push(brandId);
    }
    
    if (agentType) {
      query += ` AND agent_type = $${paramIndex++}`;
      params.push(agentType);
    }
    
    query += ` ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(parseInt(limit) || 20, parseInt(offset) || 0);
    
    const result = await db.query(query, params);
    
    res.json({
      success: true,
      runs: result.rows,
      limit: parseInt(limit) || 20,
      offset: parseInt(offset) || 0
    });
  } catch (error) {
    console.error('List agent runs error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
