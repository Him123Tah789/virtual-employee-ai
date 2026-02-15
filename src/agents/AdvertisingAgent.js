/**
 * Advertising Agent
 * AI-powered advertising creative and campaign support
 */

const BaseAgent = require('./BaseAgent');
const { OpenAI } = require('openai');
const axios = require('axios');
const path = require('path');
const fs = require('fs').promises;

class AdvertisingAgent extends BaseAgent {
  constructor(config = {}) {
    super({
      ...config,
      name: config.name || 'Advertising Agent',
      type: 'advertising',
      capabilities: [
        'ad-copy-generation',
        'creative-concepts',
        'campaign-planning',
        'audience-targeting',
        'a-b-testing-suggestions',
        'performance-analysis',
        'brand-consistency',
        'multilingual-ads',
        'headline-generation',
        'cta-optimization'
      ]
    });

    this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    this.brandGuidelines = null;
  }

  /**
   * Execute an advertising task
   */
  async execute(task) {
    const { type, ...params } = task;

    switch (type) {
      case 'generate-ad-copy':
        return this.generateAdCopy(params);
      case 'generate-headlines':
        return this.generateHeadlines(params);
      case 'create-campaign':
        return this.createCampaignPlan(params);
      case 'generate-creative-concepts':
        return this.generateCreativeConcepts(params);
      case 'optimize-cta':
        return this.optimizeCTA(params);
      case 'analyze-ad-performance':
        return this.analyzeAdPerformance(params);
      case 'generate-variations':
        return this.generateAdVariations(params);
      case 'localize-ads':
        return this.localizeAds(params);
      case 'brand-check':
        return this.checkBrandConsistency(params);
      case 'full-creative-package':
        return this.generateFullCreativePackage(params);
      default:
        throw new Error(`Unknown task type: ${type}`);
    }
  }

  /**
   * Set brand guidelines for consistent output
   */
  async setBrandGuidelines(guidelines) {
    this.brandGuidelines = guidelines;
    this.logger.info('Brand guidelines updated');
  }

  /**
   * Generate ad copy for various platforms
   */
  async generateAdCopy(params) {
    const {
      product,
      platform,
      tone = 'professional',
      targetAudience,
      keyBenefits = [],
      language = 'tr',
      variations = 3
    } = params;

    this.validateTask(params, ['product', 'platform']);
    this.updateProgress(20, 'Generating ad copy...');

    const platformSpecs = this.getPlatformSpecs(platform);
    
    const prompt = `
Generate ${variations} variations of ad copy for the following:

Product: ${product}
Platform: ${platform}
Platform Specs: ${JSON.stringify(platformSpecs)}
Tone: ${tone}
Target Audience: ${targetAudience || 'General'}
Key Benefits: ${keyBenefits.join(', ') || 'Not specified'}
Language: ${language === 'tr' ? 'Turkish' : language}

${this.brandGuidelines ? `Brand Guidelines: ${JSON.stringify(this.brandGuidelines)}` : ''}

For each variation, provide:
1. Primary headline (max ${platformSpecs.headlineLength} chars)
2. Secondary headline (if applicable)
3. Description/Body copy (max ${platformSpecs.descriptionLength} chars)
4. Call-to-action
5. Hashtags (if social platform)

Format as JSON array.
`;

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: `You are an expert advertising copywriter specializing in ${language === 'tr' ? 'Turkish' : 'English'} e-commerce ads. Create compelling, conversion-focused copy.`
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      response_format: { type: 'json_object' }
    });

    this.updateProgress(100, 'Complete');

    let adCopies;
    try {
      adCopies = JSON.parse(response.choices[0].message.content);
    } catch {
      adCopies = { variations: [response.choices[0].message.content] };
    }

    return {
      product,
      platform,
      platformSpecs,
      language,
      variations: adCopies.variations || adCopies,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Generate headline variations
   */
  async generateHeadlines(params) {
    const {
      product,
      style = 'mixed',
      count = 10,
      maxLength = 30,
      language = 'tr',
      includeEmojis = false
    } = params;

    this.validateTask(params, ['product']);

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: `You are a headline specialist. Generate attention-grabbing headlines in ${language === 'tr' ? 'Turkish' : 'English'}.`
        },
        {
          role: 'user',
          content: `Generate ${count} headlines for: "${product}"
Style: ${style} (options: benefit-focused, curiosity, urgency, social-proof, mixed)
Max length: ${maxLength} characters
${includeEmojis ? 'Include relevant emojis' : 'No emojis'}

Return as JSON array with format: [{"headline": "...", "style": "...", "charCount": X}]`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let headlines;
    try {
      const parsed = JSON.parse(response.choices[0].message.content);
      headlines = parsed.headlines || parsed;
    } catch {
      headlines = [];
    }

    return {
      product,
      headlines,
      totalGenerated: Array.isArray(headlines) ? headlines.length : 0
    };
  }

  /**
   * Create a full campaign plan
   */
  async createCampaignPlan(params) {
    const {
      product,
      objective,
      budget,
      duration,
      targetAudience,
      platforms = ['facebook', 'instagram', 'google'],
      language = 'tr'
    } = params;

    this.validateTask(params, ['product', 'objective']);

    this.updateProgress(10, 'Creating campaign strategy...');

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a digital marketing strategist specializing in e-commerce campaigns.'
        },
        {
          role: 'user',
          content: `Create a comprehensive campaign plan:

Product: ${product}
Objective: ${objective}
Budget: ${budget || 'Not specified'}
Duration: ${duration || '30 days'}
Target Audience: ${JSON.stringify(targetAudience) || 'Not specified'}
Platforms: ${platforms.join(', ')}
Language: ${language}

Include:
1. Campaign overview and goals
2. Audience segmentation strategy
3. Platform-specific strategies
4. Content calendar outline
5. Budget allocation recommendations
6. KPIs and success metrics
7. A/B testing recommendations
8. Optimization schedule

Format as structured JSON.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    this.updateProgress(60, 'Generating creative briefs...');

    // Generate creative briefs for each platform
    const creativeBriefs = {};
    for (const platform of platforms) {
      creativeBriefs[platform] = await this.generateCreativeBrief(product, platform, targetAudience);
    }

    this.updateProgress(100, 'Complete');

    let campaignPlan;
    try {
      campaignPlan = JSON.parse(response.choices[0].message.content);
    } catch {
      campaignPlan = { plan: response.choices[0].message.content };
    }

    return {
      product,
      objective,
      campaignPlan,
      creativeBriefs,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Generate creative concepts
   */
  async generateCreativeConcepts(params) {
    const {
      product,
      theme,
      format = 'video',
      count = 5,
      targetEmotion
    } = params;

    this.validateTask(params, ['product']);

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a creative director specializing in advertising concepts.'
        },
        {
          role: 'user',
          content: `Generate ${count} creative concepts for:

Product: ${product}
Theme: ${theme || 'Open'}
Format: ${format}
Target Emotion: ${targetEmotion || 'Desire/Want'}

For each concept, provide:
1. Concept name
2. Core idea/hook
3. Visual description
4. Script outline (if video)
5. Key message
6. Suggested music/audio mood
7. Call-to-action

Format as JSON array.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let concepts;
    try {
      concepts = JSON.parse(response.choices[0].message.content);
    } catch {
      concepts = { concepts: [response.choices[0].message.content] };
    }

    return {
      product,
      format,
      concepts: concepts.concepts || concepts,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Optimize call-to-action
   */
  async optimizeCTA(params) {
    const { currentCTA, product, platform, objective } = params;
    this.validateTask(params, ['product', 'objective']);

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a CTA optimization expert. Generate high-converting CTAs.'
        },
        {
          role: 'user',
          content: `Optimize/generate CTAs for:

${currentCTA ? `Current CTA: ${currentCTA}` : ''}
Product: ${product}
Platform: ${platform || 'General'}
Objective: ${objective}

Provide 10 CTA variations with:
1. CTA text
2. Psychology principle used
3. Expected effectiveness (1-10)
4. Best use case

Format as JSON.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let optimizedCTAs;
    try {
      optimizedCTAs = JSON.parse(response.choices[0].message.content);
    } catch {
      optimizedCTAs = { ctas: [] };
    }

    return {
      product,
      currentCTA,
      optimizedCTAs: optimizedCTAs.ctas || optimizedCTAs
    };
  }

  /**
   * Analyze ad performance and provide recommendations
   */
  async analyzeAdPerformance(params) {
    const { adData, metrics, benchmarks } = params;
    this.validateTask(params, ['adData', 'metrics']);

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a performance marketing analyst. Analyze ad performance and provide actionable insights.'
        },
        {
          role: 'user',
          content: `Analyze this ad performance data:

Ad Data: ${JSON.stringify(adData)}
Metrics: ${JSON.stringify(metrics)}
${benchmarks ? `Industry Benchmarks: ${JSON.stringify(benchmarks)}` : ''}

Provide:
1. Performance summary
2. Strengths and weaknesses
3. Specific optimization recommendations
4. A/B test suggestions
5. Budget reallocation recommendations
6. Creative refresh suggestions

Format as JSON.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let analysis;
    try {
      analysis = JSON.parse(response.choices[0].message.content);
    } catch {
      analysis = { analysis: response.choices[0].message.content };
    }

    return analysis;
  }

  /**
   * Generate ad variations for A/B testing
   */
  async generateAdVariations(params) {
    const { originalAd, variationType = 'all', count = 5 } = params;
    this.validateTask(params, ['originalAd']);

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are an A/B testing specialist. Create strategic ad variations.'
        },
        {
          role: 'user',
          content: `Create ${count} variations of this ad for A/B testing:

Original Ad: ${JSON.stringify(originalAd)}
Variation Type: ${variationType} (options: headline, description, cta, all)

For each variation:
1. Changed element(s)
2. Hypothesis for why it might perform better
3. The variation copy
4. Testing priority (1-5)

Format as JSON array.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let variations;
    try {
      variations = JSON.parse(response.choices[0].message.content);
    } catch {
      variations = { variations: [] };
    }

    return {
      originalAd,
      variations: variations.variations || variations
    };
  }

  /**
   * Localize ads for different markets
   */
  async localizeAds(params) {
    const { originalAd, targetLanguages = ['tr'], targetMarkets = [] } = params;
    this.validateTask(params, ['originalAd']);

    const localizedAds = {};

    for (const language of targetLanguages) {
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4',
        messages: [
          {
            role: 'system',
            content: `You are a localization expert fluent in ${language}. Adapt ads for local markets while maintaining brand consistency.`
          },
          {
            role: 'user',
            content: `Localize this ad to ${language}:

Original Ad: ${JSON.stringify(originalAd)}
${targetMarkets.length ? `Target Market: ${targetMarkets.join(', ')}` : ''}

Provide:
1. Translated/localized headline
2. Translated/localized description
3. Culturally adapted CTA
4. Cultural notes/adaptations made
5. Local keywords/hashtags

Format as JSON.`
          }
        ],
        response_format: { type: 'json_object' }
      });

      try {
        localizedAds[language] = JSON.parse(response.choices[0].message.content);
      } catch {
        localizedAds[language] = { content: response.choices[0].message.content };
      }
    }

    return {
      originalAd,
      localizedAds
    };
  }

  /**
   * Check brand consistency
   */
  async checkBrandConsistency(params) {
    const { content, brandGuidelines } = params;
    this.validateTask(params, ['content']);

    const guidelines = brandGuidelines || this.brandGuidelines;
    if (!guidelines) {
      return { warning: 'No brand guidelines provided', score: null };
    }

    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a brand consistency auditor. Check content against brand guidelines.'
        },
        {
          role: 'user',
          content: `Check this content against brand guidelines:

Content: ${JSON.stringify(content)}
Brand Guidelines: ${JSON.stringify(guidelines)}

Provide:
1. Overall consistency score (1-100)
2. Voice/tone alignment
3. Messaging alignment
4. Visual direction alignment (if applicable)
5. Specific issues found
6. Recommendations for improvement

Format as JSON.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let result;
    try {
      result = JSON.parse(response.choices[0].message.content);
    } catch {
      result = { analysis: response.choices[0].message.content };
    }

    return result;
  }

  /**
   * Generate full creative package for a product
   */
  async generateFullCreativePackage(params) {
    const {
      product,
      platforms = ['facebook', 'instagram', 'google'],
      language = 'tr'
    } = params;

    this.validateTask(params, ['product']);

    const creativePackage = {
      product,
      platforms: {},
      generatedAt: new Date().toISOString()
    };

    for (const platform of platforms) {
      this.updateProgress(
        Math.round((platforms.indexOf(platform) / platforms.length) * 80),
        `Generating creatives for ${platform}...`
      );

      creativePackage.platforms[platform] = {
        adCopy: await this.generateAdCopy({ product, platform, language, variations: 3 }),
        headlines: await this.generateHeadlines({ product, count: 5, language }),
        concepts: await this.generateCreativeConcepts({ product, count: 2 })
      };
    }

    this.updateProgress(100, 'Complete');

    return creativePackage;
  }

  // Helper methods
  getPlatformSpecs(platform) {
    const specs = {
      facebook: { headlineLength: 40, descriptionLength: 125, imageRatio: '1.91:1' },
      instagram: { headlineLength: 40, descriptionLength: 2200, imageRatio: '1:1' },
      google: { headlineLength: 30, descriptionLength: 90, headlines: 3, descriptions: 2 },
      tiktok: { headlineLength: 100, descriptionLength: 100, videoLength: '9-15s' },
      youtube: { headlineLength: 100, descriptionLength: 5000, videoLength: '15-60s' },
      twitter: { headlineLength: 280, descriptionLength: 280, imageRatio: '16:9' }
    };

    return specs[platform.toLowerCase()] || specs.facebook;
  }

  async generateCreativeBrief(product, platform, targetAudience) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'Create concise creative briefs for advertising.'
        },
        {
          role: 'user',
          content: `Create a creative brief for ${product} on ${platform}. Target: ${JSON.stringify(targetAudience) || 'General'}. Format as JSON with: objective, keyMessage, tone, visualDirection, cta.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    try {
      return JSON.parse(response.choices[0].message.content);
    } catch {
      return { brief: response.choices[0].message.content };
    }
  }
}

module.exports = AdvertisingAgent;
