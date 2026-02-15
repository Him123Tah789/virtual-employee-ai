/**
 * Video Routes
 * API endpoints for Creative Video Agent operations
 */

const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { getOrchestrator } = require('../agents/AgentOrchestrator');
const { addToQueue, getJobStatus } = require('../services/queueService');

// Configure multer for video uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, process.env.TEMP_VIDEO_DIR || './temp/videos');
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}${path.extname(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['.mp4', '.mov', '.avi', '.mkv', '.webm'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowedTypes.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Invalid file type. Allowed: ${allowedTypes.join(', ')}`));
    }
  }
});

/**
 * Create full video production job
 * Uploads video and queues for processing
 */
router.post('/produce', upload.single('video'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No video file uploaded' });
    }

    const { script, voiceSettings, subtitleSettings, outputSettings } = req.body;

    if (!script) {
      return res.status(400).json({ error: 'Script is required' });
    }

    // Add to processing queue
    const job = await addToQueue('video', {
      type: 'full-production',
      inputVideoPath: req.file.path,
      script: typeof script === 'string' ? script : JSON.parse(script),
      voiceSettings: voiceSettings ? JSON.parse(voiceSettings) : {},
      subtitleSettings: subtitleSettings ? JSON.parse(subtitleSettings) : {},
      outputSettings: outputSettings ? JSON.parse(outputSettings) : {}
    });

    res.json({
      message: 'Video production job queued',
      jobId: job.id,
      status: 'queued',
      estimatedTime: '5-15 minutes'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Generate voiceover only
 */
router.post('/voiceover', async (req, res) => {
  try {
    const { script, voiceId, provider, language } = req.body;

    if (!script) {
      return res.status(400).json({ error: 'Script is required' });
    }

    const job = await addToQueue('video', {
      type: 'generate-voiceover',
      script,
      voiceId,
      provider: provider || 'elevenlabs',
      language: language || 'tr'
    });

    res.json({
      message: 'Voiceover generation queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Generate subtitles from audio
 */
router.post('/subtitles', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No audio file uploaded' });
    }

    const { language, style } = req.body;

    const job = await addToQueue('video', {
      type: 'generate-subtitles',
      audioPath: req.file.path,
      language: language || 'tr',
      style: style || 'modern'
    });

    res.json({
      message: 'Subtitle generation queued',
      jobId: job.id,
      status: 'queued'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Analyze video properties
 */
router.post('/analyze', upload.single('video'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No video file uploaded' });
    }

    const orchestrator = await getOrchestrator();
    const result = await orchestrator.executeTask('video', {
      type: 'analyze-video',
      videoPath: req.file.path
    });

    res.json({ analysis: result.result });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Get job status
 */
router.get('/job/:jobId', async (req, res) => {
  try {
    const status = await getJobStatus('video', req.params.jobId);
    res.json(status);
  } catch (error) {
    res.status(404).json({ error: error.message });
  }
});

/**
 * List available Turkish voices
 */
router.get('/voices', async (req, res) => {
  // List of available Turkish voices across providers
  const voices = {
    elevenlabs: [
      { id: 'turkish-voice-1', name: 'Zeynep', gender: 'female', sample: null },
      { id: 'turkish-voice-2', name: 'Ahmet', gender: 'male', sample: null }
    ],
    azure: [
      { id: 'tr-TR-AhmetNeural', name: 'Ahmet', gender: 'male' },
      { id: 'tr-TR-EmelNeural', name: 'Emel', gender: 'female' }
    ],
    google: [
      { id: 'tr-TR-Standard-A', name: 'Standard A', gender: 'female' },
      { id: 'tr-TR-Standard-B', name: 'Standard B', gender: 'male' },
      { id: 'tr-TR-Wavenet-A', name: 'Wavenet A', gender: 'female' },
      { id: 'tr-TR-Wavenet-B', name: 'Wavenet B', gender: 'male' }
    ]
  };

  res.json({ voices });
});

/**
 * Preview video settings
 */
router.post('/preview', async (req, res) => {
  try {
    const { settings } = req.body;

    // Generate preview of video settings
    const preview = {
      estimatedDuration: settings.videoDuration || 'Unknown',
      voiceoverProvider: settings.voiceSettings?.provider || 'elevenlabs',
      subtitleStyle: settings.subtitleSettings?.style || 'modern',
      outputFormat: settings.outputSettings?.format || 'mp4',
      quality: settings.outputSettings?.quality || 'high'
    };

    res.json({ preview });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
