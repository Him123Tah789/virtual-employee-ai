/**
 * Shopify Structuring Agent
 * Automated Shopify store analysis, structuring, and management
 */

const BaseAgent = require('./BaseAgent');
const { OpenAI } = require('openai');
const axios = require('axios');
const cheerio = require('cheerio');
const puppeteer = require('puppeteer');

class ShopifyAgent extends BaseAgent {
  constructor(config = {}) {
    super({
      ...config,
      name: config.name || 'Shopify Structuring Agent',
      type: 'shopify',
      capabilities: [
        'store-analysis',
        'layout-extraction',
        'structure-recreation',
        'product-management',
        'collection-organization',
        'seo-optimization',
        'theme-customization',
        'navigation-setup',
        'page-creation',
        'competitor-store-analysis'
      ]
    });

    this.openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    this.shopifyClient = null;
    this.initializeShopifyClient();
  }

  /**
   * Initialize Shopify API client
   */
  initializeShopifyClient() {
    if (process.env.SHOPIFY_SHOP_NAME && process.env.SHOPIFY_ACCESS_TOKEN) {
      const Shopify = require('shopify-api-node');
      this.shopifyClient = new Shopify({
        shopName: process.env.SHOPIFY_SHOP_NAME,
        accessToken: process.env.SHOPIFY_ACCESS_TOKEN
      });
      this.logger.info('Shopify client initialized');
    } else {
      this.logger.warn('Shopify credentials not configured');
    }
  }

  /**
   * Execute a Shopify task
   */
  async execute(task) {
    const { type, ...params } = task;

    switch (type) {
      case 'analyze-store':
        return this.analyzeStore(params);
      case 'analyze-reference':
        return this.analyzeReferenceWebsite(params);
      case 'extract-structure':
        return this.extractStoreStructure(params);
      case 'create-structure':
        return this.createStoreStructure(params);
      case 'optimize-seo':
        return this.optimizeSEO(params);
      case 'manage-products':
        return this.manageProducts(params);
      case 'organize-collections':
        return this.organizeCollections(params);
      case 'setup-navigation':
        return this.setupNavigation(params);
      case 'create-pages':
        return this.createPages(params);
      case 'clone-structure':
        return this.cloneStoreStructure(params);
      case 'full-setup':
        return this.fullStoreSetup(params);
      default:
        throw new Error(`Unknown task type: ${type}`);
    }
  }

  /**
   * Analyze a Shopify store
   */
  async analyzeStore(params) {
    const { storeUrl } = params;
    this.validateTask(params, ['storeUrl']);

    this.updateProgress(10, 'Analyzing store...');

    const browser = await puppeteer.launch({ headless: 'new' });
    const page = await browser.newPage();
    
    try {
      await page.goto(storeUrl, { waitUntil: 'networkidle2', timeout: 30000 });

      this.updateProgress(30, 'Extracting store data...');

      // Extract basic structure
      const structure = await page.evaluate(() => {
        const data = {
          title: document.title,
          navigation: [],
          collections: [],
          products: [],
          pages: [],
          footer: {}
        };

        // Extract navigation
        document.querySelectorAll('nav a, header a').forEach(link => {
          const href = link.getAttribute('href');
          const text = link.textContent.trim();
          if (href && text && !data.navigation.find(n => n.href === href)) {
            data.navigation.push({ text, href });
          }
        });

        // Extract collections
        document.querySelectorAll('[href*="/collections/"]').forEach(link => {
          const href = link.getAttribute('href');
          const text = link.textContent.trim();
          if (href && !data.collections.find(c => c.href === href)) {
            data.collections.push({ name: text, href });
          }
        });

        // Extract products on page
        document.querySelectorAll('[href*="/products/"]').forEach(link => {
          const href = link.getAttribute('href');
          if (href && !data.products.find(p => p.href === href)) {
            data.products.push({ href });
          }
        });

        // Extract footer links
        const footer = document.querySelector('footer');
        if (footer) {
          footer.querySelectorAll('a').forEach(link => {
            const href = link.getAttribute('href');
            const text = link.textContent.trim();
            if (href && text) {
              if (!data.footer.links) data.footer.links = [];
              data.footer.links.push({ text, href });
            }
          });
        }

        return data;
      });

      this.updateProgress(60, 'Analyzing theme and design...');

      // Extract theme information
      const themeAnalysis = await page.evaluate(() => {
        const styles = {
          colors: new Set(),
          fonts: new Set()
        };

        // Get computed styles
        document.querySelectorAll('*').forEach(el => {
          const computed = window.getComputedStyle(el);
          styles.colors.add(computed.backgroundColor);
          styles.colors.add(computed.color);
          styles.fonts.add(computed.fontFamily);
        });

        return {
          colors: [...styles.colors].filter(c => c !== 'rgba(0, 0, 0, 0)').slice(0, 10),
          fonts: [...styles.fonts].slice(0, 5)
        };
      });

      // Take screenshot
      const screenshot = await page.screenshot({ 
        encoding: 'base64',
        fullPage: false
      });

      await browser.close();

      this.updateProgress(80, 'Generating analysis...');

      // AI analysis
      const aiAnalysis = await this.openai.chat.completions.create({
        model: 'gpt-4',
        messages: [
          {
            role: 'system',
            content: 'You are an e-commerce store analyst. Analyze store structure and provide insights.'
          },
          {
            role: 'user',
            content: `Analyze this store structure and provide insights:
Store: ${storeUrl}
Structure: ${JSON.stringify(structure)}
Theme: ${JSON.stringify(themeAnalysis)}

Provide:
1. Store type/niche assessment
2. Navigation effectiveness
3. Collection organization quality
4. UX observations
5. Improvement recommendations`
          }
        ]
      });

      this.updateProgress(100, 'Complete');

      return {
        storeUrl,
        structure,
        theme: themeAnalysis,
        screenshot: `data:image/png;base64,${screenshot}`,
        analysis: aiAnalysis.choices[0].message.content,
        analyzedAt: new Date().toISOString()
      };
    } catch (error) {
      await browser.close();
      throw error;
    }
  }

  /**
   * Analyze reference website for structure extraction
   */
  async analyzeReferenceWebsite(params) {
    const { websiteUrl, extractImages = false } = params;
    this.validateTask(params, ['websiteUrl']);

    this.updateProgress(10, 'Loading reference website...');

    const browser = await puppeteer.launch({ headless: 'new' });
    const page = await browser.newPage();

    try {
      await page.goto(websiteUrl, { waitUntil: 'networkidle2', timeout: 30000 });

      this.updateProgress(30, 'Extracting layout...');

      const layoutData = await page.evaluate(() => {
        const layout = {
          header: null,
          sections: [],
          footer: null,
          sidebar: null
        };

        // Analyze header
        const header = document.querySelector('header');
        if (header) {
          layout.header = {
            height: header.offsetHeight,
            hasLogo: !!header.querySelector('img, svg'),
            hasSearch: !!header.querySelector('input[type="search"], [class*="search"]'),
            hasCart: !!header.querySelector('[class*="cart"]'),
            menuItems: [...header.querySelectorAll('nav a')].map(a => ({
              text: a.textContent.trim(),
              href: a.href
            }))
          };
        }

        // Analyze main sections
        const sections = document.querySelectorAll('main section, .section, [class*="section"]');
        sections.forEach((section, index) => {
          layout.sections.push({
            index,
            type: section.className || 'generic',
            height: section.offsetHeight,
            hasImages: section.querySelectorAll('img').length,
            hasText: section.textContent.trim().length > 100,
            hasButtons: section.querySelectorAll('button, .btn, [class*="button"]').length
          });
        });

        // Analyze footer
        const footer = document.querySelector('footer');
        if (footer) {
          layout.footer = {
            height: footer.offsetHeight,
            columns: footer.querySelectorAll('[class*="col"]').length,
            hasNewsletter: !!footer.querySelector('input[type="email"]'),
            hasSocialLinks: !!footer.querySelector('[href*="facebook"], [href*="instagram"]')
          };
        }

        return layout;
      });

      // Extract color scheme
      const colorScheme = await page.evaluate(() => {
        const colors = {};
        const body = document.body;
        const computed = window.getComputedStyle(body);
        
        colors.background = computed.backgroundColor;
        colors.text = computed.color;

        // Get primary colors from buttons/links
        const buttons = document.querySelectorAll('button, .btn');
        if (buttons.length > 0) {
          colors.primary = window.getComputedStyle(buttons[0]).backgroundColor;
        }

        return colors;
      });

      // Take full page screenshot
      const screenshot = await page.screenshot({
        encoding: 'base64',
        fullPage: true
      });

      await browser.close();

      this.updateProgress(70, 'Generating blueprint...');

      // Generate recreation blueprint
      const blueprint = await this.generateRecreationBlueprint(layoutData, colorScheme);

      this.updateProgress(100, 'Complete');

      return {
        websiteUrl,
        layout: layoutData,
        colorScheme,
        screenshot: `data:image/png;base64,${screenshot}`,
        blueprint,
        extractedAt: new Date().toISOString()
      };
    } catch (error) {
      await browser.close();
      throw error;
    }
  }

  /**
   * Extract store structure for recreation
   */
  async extractStoreStructure(params) {
    const { storeUrl } = params;
    this.validateTask(params, ['storeUrl']);

    const analysis = await this.analyzeStore({ storeUrl });
    
    // Generate Shopify-compatible structure
    const shopifyStructure = {
      navigation: {
        main: analysis.structure.navigation.filter(n => 
          !n.href.includes('/policies/') && !n.href.includes('/pages/')
        ),
        footer: analysis.structure.footer?.links || []
      },
      collections: analysis.structure.collections.map(c => ({
        title: c.name,
        handle: c.href.split('/collections/')[1]?.split('/')[0] || c.name.toLowerCase().replace(/\s+/g, '-'),
        description: ''
      })),
      pages: analysis.structure.navigation
        .filter(n => n.href.includes('/pages/'))
        .map(p => ({
          title: p.text,
          handle: p.href.split('/pages/')[1]?.split('/')[0] || p.text.toLowerCase().replace(/\s+/g, '-')
        })),
      theme: analysis.theme
    };

    return {
      sourceUrl: storeUrl,
      structure: shopifyStructure,
      recreationSteps: await this.generateRecreationSteps(shopifyStructure)
    };
  }

  /**
   * Create store structure in Shopify
   */
  async createStoreStructure(params) {
    const { structure, overwrite = false } = params;
    this.validateTask(params, ['structure']);

    if (!this.shopifyClient) {
      throw new Error('Shopify client not configured');
    }

    const results = {
      collections: [],
      pages: [],
      navigation: [],
      errors: []
    };

    // Create collections
    this.updateProgress(20, 'Creating collections...');
    for (const collection of structure.collections || []) {
      try {
        const created = await this.shopifyClient.customCollection.create({
          title: collection.title,
          handle: collection.handle,
          body_html: collection.description || ''
        });
        results.collections.push({ success: true, id: created.id, title: collection.title });
      } catch (error) {
        results.errors.push({ type: 'collection', item: collection.title, error: error.message });
      }
    }

    // Create pages
    this.updateProgress(50, 'Creating pages...');
    for (const page of structure.pages || []) {
      try {
        const created = await this.shopifyClient.page.create({
          title: page.title,
          handle: page.handle,
          body_html: page.content || '<p>Page content coming soon.</p>'
        });
        results.pages.push({ success: true, id: created.id, title: page.title });
      } catch (error) {
        results.errors.push({ type: 'page', item: page.title, error: error.message });
      }
    }

    this.updateProgress(100, 'Complete');

    return results;
  }

  /**
   * Optimize store SEO
   */
  async optimizeSEO(params) {
    const { scope = 'full' } = params;

    if (!this.shopifyClient) {
      throw new Error('Shopify client not configured');
    }

    const seoRecommendations = {
      products: [],
      collections: [],
      pages: [],
      general: []
    };

    this.updateProgress(20, 'Analyzing products...');

    // Analyze products
    const products = await this.shopifyClient.product.list({ limit: 50 });
    for (const product of products) {
      const issues = [];
      
      if (!product.metafields_global_title_tag) {
        issues.push('Missing meta title');
      }
      if (!product.metafields_global_description_tag) {
        issues.push('Missing meta description');
      }
      if (product.title.length > 70) {
        issues.push('Title too long for SEO');
      }
      if (!product.body_html || product.body_html.length < 300) {
        issues.push('Product description too short');
      }

      if (issues.length > 0) {
        const optimized = await this.generateSEOContent(product);
        seoRecommendations.products.push({
          id: product.id,
          title: product.title,
          issues,
          recommendations: optimized
        });
      }
    }

    this.updateProgress(50, 'Analyzing collections...');

    // Analyze collections
    const collections = await this.shopifyClient.customCollection.list({ limit: 50 });
    for (const collection of collections) {
      const issues = [];
      
      if (!collection.body_html || collection.body_html.length < 100) {
        issues.push('Collection description too short');
      }

      if (issues.length > 0) {
        seoRecommendations.collections.push({
          id: collection.id,
          title: collection.title,
          issues,
          recommendations: await this.generateCollectionSEO(collection)
        });
      }
    }

    this.updateProgress(100, 'Complete');

    return seoRecommendations;
  }

  /**
   * Manage products (bulk operations)
   */
  async manageProducts(params) {
    const { action, products, options = {} } = params;
    this.validateTask(params, ['action']);

    if (!this.shopifyClient) {
      throw new Error('Shopify client not configured');
    }

    switch (action) {
      case 'list':
        return this.shopifyClient.product.list(options);
      
      case 'create':
        return this.createProducts(products);
      
      case 'update':
        return this.updateProducts(products);
      
      case 'delete':
        return this.deleteProducts(products);
      
      case 'optimize-descriptions':
        return this.optimizeProductDescriptions(options);
      
      default:
        throw new Error(`Unknown product action: ${action}`);
    }
  }

  /**
   * Organize collections
   */
  async organizeCollections(params) {
    const { strategy = 'auto', categories = [] } = params;

    if (!this.shopifyClient) {
      throw new Error('Shopify client not configured');
    }

    // Get all products
    const products = await this.shopifyClient.product.list({ limit: 250 });

    if (strategy === 'auto') {
      // Use AI to suggest collection organization
      const response = await this.openai.chat.completions.create({
        model: 'gpt-4',
        messages: [
          {
            role: 'system',
            content: 'You are an e-commerce merchandising expert. Organize products into collections.'
          },
          {
            role: 'user',
            content: `Analyze these products and suggest optimal collection organization:
${JSON.stringify(products.map(p => ({ title: p.title, type: p.product_type, tags: p.tags })))}

Provide collection suggestions in JSON format with:
- Collection name
- Collection description
- Products to include (by title)
- Collection rules (if smart collection)`
          }
        ],
        response_format: { type: 'json_object' }
      });

      let suggestions;
      try {
        suggestions = JSON.parse(response.choices[0].message.content);
      } catch {
        suggestions = { collections: [] };
      }

      return {
        strategy: 'auto',
        productCount: products.length,
        suggestions: suggestions.collections || suggestions
      };
    }

    return { strategy, categories };
  }

  /**
   * Setup store navigation
   */
  async setupNavigation(params) {
    const { menuStructure, location = 'main-menu' } = params;
    this.validateTask(params, ['menuStructure']);

    // Navigation setup would use Shopify's Navigation API
    // This is a simplified implementation
    
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a UX expert for e-commerce. Optimize navigation structure.'
        },
        {
          role: 'user',
          content: `Optimize this navigation structure for e-commerce:
${JSON.stringify(menuStructure)}

Provide:
1. Optimized menu structure
2. Recommended changes
3. Mobile navigation considerations
4. Mega menu suggestions (if applicable)

Format as JSON.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let optimizedNav;
    try {
      optimizedNav = JSON.parse(response.choices[0].message.content);
    } catch {
      optimizedNav = { navigation: menuStructure };
    }

    return {
      original: menuStructure,
      optimized: optimizedNav,
      location
    };
  }

  /**
   * Create store pages
   */
  async createPages(params) {
    const { pages, template = 'default' } = params;
    this.validateTask(params, ['pages']);

    if (!this.shopifyClient) {
      throw new Error('Shopify client not configured');
    }

    const results = [];

    for (const page of pages) {
      // Generate content if not provided
      let content = page.content;
      if (!content && page.title) {
        content = await this.generatePageContent(page.title, page.type || 'general');
      }

      try {
        const created = await this.shopifyClient.page.create({
          title: page.title,
          handle: page.handle || page.title.toLowerCase().replace(/\s+/g, '-'),
          body_html: content,
          template_suffix: template !== 'default' ? template : undefined
        });
        results.push({ success: true, id: created.id, title: page.title });
      } catch (error) {
        results.push({ success: false, title: page.title, error: error.message });
      }
    }

    return { pages: results };
  }

  /**
   * Clone store structure from reference
   */
  async cloneStoreStructure(params) {
    const { referenceUrl, targetStore } = params;
    this.validateTask(params, ['referenceUrl']);

    // Extract structure from reference
    const extracted = await this.extractStoreStructure({ storeUrl: referenceUrl });

    // Generate adapted structure
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are an e-commerce store architect. Adapt store structures while maintaining best practices.'
        },
        {
          role: 'user',
          content: `Adapt this store structure for recreation:
${JSON.stringify(extracted.structure)}

Provide:
1. Adapted collection structure
2. Adapted page structure
3. Navigation recommendations
4. Theme recommendations
5. Implementation steps

Format as JSON.`
        }
      ],
      response_format: { type: 'json_object' }
    });

    let adaptedStructure;
    try {
      adaptedStructure = JSON.parse(response.choices[0].message.content);
    } catch {
      adaptedStructure = extracted.structure;
    }

    return {
      reference: referenceUrl,
      originalStructure: extracted.structure,
      adaptedStructure,
      implementationSteps: extracted.recreationSteps
    };
  }

  /**
   * Full store setup automation
   */
  async fullStoreSetup(params) {
    const {
      storeName,
      niche,
      referenceStores = [],
      products = []
    } = params;

    this.validateTask(params, ['storeName', 'niche']);

    const setupResults = {
      storeName,
      niche,
      steps: {}
    };

    // Step 1: Analyze references
    this.updateProgress(10, 'Analyzing reference stores...');
    if (referenceStores.length > 0) {
      setupResults.steps.referenceAnalysis = [];
      for (const ref of referenceStores.slice(0, 3)) {
        try {
          const analysis = await this.analyzeReferenceWebsite({ websiteUrl: ref });
          setupResults.steps.referenceAnalysis.push(analysis);
        } catch (error) {
          this.logger.warn(`Failed to analyze ${ref}`, { error: error.message });
        }
      }
    }

    // Step 2: Generate store structure
    this.updateProgress(30, 'Generating store structure...');
    setupResults.steps.structure = await this.generateStoreStructure(niche, setupResults.steps.referenceAnalysis);

    // Step 3: Create collections
    this.updateProgress(50, 'Setting up collections...');
    if (this.shopifyClient) {
      setupResults.steps.collections = await this.createStoreStructure({
        structure: setupResults.steps.structure
      });
    }

    // Step 4: Setup navigation
    this.updateProgress(70, 'Configuring navigation...');
    setupResults.steps.navigation = await this.setupNavigation({
      menuStructure: setupResults.steps.structure.navigation
    });

    // Step 5: Generate essential pages
    this.updateProgress(85, 'Creating essential pages...');
    const essentialPages = [
      { title: 'About Us', type: 'about' },
      { title: 'Contact', type: 'contact' },
      { title: 'FAQ', type: 'faq' },
      { title: 'Shipping & Returns', type: 'policy' }
    ];
    
    if (this.shopifyClient) {
      setupResults.steps.pages = await this.createPages({ pages: essentialPages });
    }

    this.updateProgress(100, 'Setup complete');

    return setupResults;
  }

  // Helper methods
  async generateRecreationBlueprint(layoutData, colorScheme) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a Shopify theme developer. Create recreation blueprints.'
        },
        {
          role: 'user',
          content: `Create a Shopify recreation blueprint for:
Layout: ${JSON.stringify(layoutData)}
Colors: ${JSON.stringify(colorScheme)}

Provide step-by-step instructions for recreating this layout in Shopify, including:
1. Theme recommendations
2. Section configurations
3. Color settings
4. Navigation setup`
        }
      ]
    });

    return response.choices[0].message.content;
  }

  async generateRecreationSteps(structure) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a Shopify expert. Provide clear recreation instructions.'
        },
        {
          role: 'user',
          content: `Generate step-by-step instructions to recreate this store structure in Shopify:
${JSON.stringify(structure)}

Include:
1. Collection creation order
2. Navigation setup
3. Theme configuration
4. Page creation`
        }
      ]
    });

    return response.choices[0].message.content;
  }

  async generateSEOContent(product) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are an SEO expert for e-commerce. Generate optimized meta content.'
        },
        {
          role: 'user',
          content: `Generate SEO-optimized content for this product:
Title: ${product.title}
Current Description: ${product.body_html}

Provide:
1. Optimized meta title (max 60 chars)
2. Meta description (max 155 chars)
3. Optimized product description (300+ words)
4. Suggested alt text for images`
        }
      ]
    });

    return response.choices[0].message.content;
  }

  async generateCollectionSEO(collection) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are an SEO expert. Generate collection descriptions.'
        },
        {
          role: 'user',
          content: `Generate SEO-optimized description for collection "${collection.title}". Include relevant keywords and be at least 150 words.`
        }
      ]
    });

    return response.choices[0].message.content;
  }

  async generatePageContent(title, type) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are a copywriter for e-commerce stores. Generate page content.'
        },
        {
          role: 'user',
          content: `Generate content for a "${title}" page (type: ${type}) for an e-commerce store. Use HTML formatting. Make it professional and engaging.`
        }
      ]
    });

    return response.choices[0].message.content;
  }

  async generateStoreStructure(niche, referenceAnalysis) {
    const response = await this.openai.chat.completions.create({
      model: 'gpt-4',
      messages: [
        {
          role: 'system',
          content: 'You are an e-commerce strategist. Design store structures.'
        },
        {
          role: 'user',
          content: `Design a Shopify store structure for the "${niche}" niche.
${referenceAnalysis ? `Reference analysis: ${JSON.stringify(referenceAnalysis)}` : ''}

Provide JSON with:
- collections (name, handle, description)
- pages (title, handle, type)
- navigation (main menu items, footer links)`
        }
      ],
      response_format: { type: 'json_object' }
    });

    try {
      return JSON.parse(response.choices[0].message.content);
    } catch {
      return { collections: [], pages: [], navigation: {} };
    }
  }

  async createProducts(products) {
    const results = [];
    for (const product of products) {
      try {
        const created = await this.shopifyClient.product.create(product);
        results.push({ success: true, id: created.id, title: product.title });
      } catch (error) {
        results.push({ success: false, title: product.title, error: error.message });
      }
    }
    return results;
  }

  async updateProducts(products) {
    const results = [];
    for (const product of products) {
      try {
        const updated = await this.shopifyClient.product.update(product.id, product);
        results.push({ success: true, id: updated.id });
      } catch (error) {
        results.push({ success: false, id: product.id, error: error.message });
      }
    }
    return results;
  }

  async deleteProducts(productIds) {
    const results = [];
    for (const id of productIds) {
      try {
        await this.shopifyClient.product.delete(id);
        results.push({ success: true, id });
      } catch (error) {
        results.push({ success: false, id, error: error.message });
      }
    }
    return results;
  }

  async optimizeProductDescriptions(options) {
    const products = await this.shopifyClient.product.list(options);
    const results = [];

    for (const product of products) {
      const optimized = await this.generateSEOContent(product);
      results.push({
        id: product.id,
        title: product.title,
        optimizedContent: optimized
      });
    }

    return results;
  }
}

module.exports = ShopifyAgent;
