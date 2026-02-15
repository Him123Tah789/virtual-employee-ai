/**
 * V1 Auth API Routes
 * User authentication and session management
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const db = require('../../db/pool');
const { generateToken, authenticate } = require('../../middleware/auth');

// Validation schemas
const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().optional()
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string()
});

/**
 * GET /v1/auth
 * List available auth endpoints
 */
router.get('/', (req, res) => {
  res.json({
    success: true,
    endpoints: {
      'POST /register': 'Register a new user',
      'POST /login': 'Login and get JWT token',
      'GET /me': 'Get current user info (auth required)',
      'POST /api-keys': 'Create API key (auth required)',
      'GET /api-keys': 'List API keys (auth required)',
      'DELETE /api-keys/:keyId': 'Revoke API key (auth required)'
    }
  });
});

/**
 * POST /v1/auth/register
 * Register a new user
 */
router.post('/register', async (req, res) => {
  try {
    const { email, password, name } = registerSchema.parse(req.body);
    
    // Check if user exists
    const existing = await db.query(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );
    
    if (existing.rows.length > 0) {
      return res.status(400).json({
        success: false,
        error: 'Email already registered'
      });
    }
    
    // Hash password
    const passwordHash = await bcrypt.hash(password, 12);
    
    // Create user
    const userId = uuidv4();
    await db.query(
      `INSERT INTO users (id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, 'editor')`,
      [userId, email, passwordHash, name]
    );
    
    // Generate token
    const token = generateToken({ id: userId, email, role: 'editor' });
    
    res.status(201).json({
      success: true,
      token,
      user: {
        id: userId,
        email,
        name,
        role: 'editor'
      }
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Register error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/auth/login
 * Login with email and password
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = loginSchema.parse(req.body);
    
    // Get user
    const result = await db.query(
      'SELECT * FROM users WHERE email = $1 AND is_active = true',
      [email]
    );
    
    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        error: 'Invalid email or password'
      });
    }
    
    const user = result.rows[0];
    
    // Verify password
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({
        success: false,
        error: 'Invalid email or password'
      });
    }
    
    // Update last login
    await db.query(
      'UPDATE users SET last_login_at = NOW() WHERE id = $1',
      [user.id]
    );
    
    // Generate token
    const token = generateToken({ 
      id: user.id, 
      email: user.email, 
      role: user.role 
    });
    
    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });
  } catch (error) {
    if (error.name === 'ZodError') {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: error.errors
      });
    }
    
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/auth/me
 * Get current user info
 */
router.get('/me', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      'SELECT id, email, name, role, created_at, last_login_at FROM users WHERE id = $1',
      [req.user.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    res.json({
      success: true,
      user: result.rows[0]
    });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * POST /v1/auth/api-keys
 * Create an API key
 */
router.post('/api-keys', authenticate, async (req, res) => {
  try {
    const { name, scopes, expiresAt } = req.body;
    
    // Generate random API key
    const apiKey = `vea_${crypto.randomBytes(32).toString('hex')}`;
    const keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');
    const keyPrefix = apiKey.substring(0, 7);
    
    const keyId = uuidv4();
    await db.query(
      `INSERT INTO api_keys (id, user_id, name, key_hash, key_prefix, scopes, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [keyId, req.user.id, name, keyHash, keyPrefix, JSON.stringify(scopes || ['read']), expiresAt]
    );
    
    res.status(201).json({
      success: true,
      apiKey, // Only shown once!
      keyId,
      message: 'Save this API key - it will not be shown again'
    });
  } catch (error) {
    console.error('Create API key error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * GET /v1/auth/api-keys
 * List API keys (not the actual keys)
 */
router.get('/api-keys', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, name, key_prefix, scopes, last_used_at, expires_at, created_at, is_active
       FROM api_keys WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.user.id]
    );
    
    res.json({
      success: true,
      apiKeys: result.rows
    });
  } catch (error) {
    console.error('List API keys error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

/**
 * DELETE /v1/auth/api-keys/:keyId
 * Revoke an API key
 */
router.delete('/api-keys/:keyId', authenticate, async (req, res) => {
  try {
    await db.query(
      'UPDATE api_keys SET is_active = false WHERE id = $1 AND user_id = $2',
      [req.params.keyId, req.user.id]
    );
    
    res.json({
      success: true,
      message: 'API key revoked'
    });
  } catch (error) {
    console.error('Revoke API key error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
