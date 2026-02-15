/**
 * Creative Video Agent
 * Automated video production with Turkish AI voiceover and subtitles
 */

const BaseAgent = require('./BaseAgent');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs').promises;
const { v4: uuidv4 } = require('uuid');

class CreativeVideoAgent extends BaseAgent {
  constructor(config = {}) {
    super({
      ...config,
      name: config.name || 'Creative Video Agent',
      type: 'video',
      capabilities: [
        'video-processing',
        'turkish-voiceover',
        'subtitle-generation',
        'subtitle-sync',
        'video-editing',
        'format-conversion',
        'audio-extraction',
        'audio-mixing'
      ]
    });

    this.tempDir = process.env.TEMP_VIDEO_DIR || './temp/videos';
    this.outputDir = './output/videos';
    this.pythonServiceUrl = `http://localhost:${process.env.PYTHON_SERVICE_PORT || 8000}`;
  }

  /**
   * Execute a video production task
   * @param {Object} task - Task configuration
   */
  async execute(task) {
    const { type, ...params } = task;

    switch (type) {
      case 'full-production':
        return this.fullVideoProduction(params);
      case 'generate-voiceover':
        return this.generateVoiceover(params);
      case 'generate-subtitles':
        return this.generateSubtitles(params);
      case 'sync-subtitles':
        return this.syncSubtitles(params);
      case 'edit-video':
        return this.editVideo(params);
      case 'add-audio':
        return this.addAudioToVideo(params);
      case 'extract-audio':
        return this.extractAudio(params);
      case 'analyze-video':
        return this.analyzeVideo(params);
      default:
        throw new Error(`Unknown task type: ${type}`);
    }
  }

  /**
   * Full video production pipeline
   * Takes an example video and produces a fully edited ad-ready video
   */
  async fullVideoProduction(params) {
    const {
      inputVideoPath,
      script,
      voiceSettings = {},
      subtitleSettings = {},
      outputSettings = {}
    } = params;

    this.validateTask(params, ['inputVideoPath', 'script']);

    const taskId = uuidv4();
    const workDir = path.join(this.tempDir, taskId);
    await fs.mkdir(workDir, { recursive: true });

    try {
      // Step 1: Analyze input video (10%)
      this.updateProgress(5, 'Analyzing input video...');
      const videoAnalysis = await this.analyzeVideo({ videoPath: inputVideoPath });

      // Step 2: Generate Turkish voiceover (30%)
      this.updateProgress(15, 'Generating Turkish voiceover...');
      const voiceoverResult = await this.callPythonService('generate-voiceover', {
        script,
        language: 'tr',
        voiceId: voiceSettings.voiceId || process.env.ELEVENLABS_VOICE_ID,
        provider: voiceSettings.provider || 'elevenlabs',
        outputPath: path.join(workDir, 'voiceover.mp3'),
        ...voiceSettings
      });
      this.updateProgress(35, 'Voiceover generated');

      // Step 3: Transcribe voiceover for accurate timing (50%)
      this.updateProgress(40, 'Transcribing voiceover for timing...');
      const transcription = await this.callPythonService('transcribe-audio', {
        audioPath: voiceoverResult.audioPath,
        language: 'tr'
      });
      this.updateProgress(50, 'Transcription complete');

      // Step 4: Generate synced subtitles (65%)
      this.updateProgress(55, 'Generating synchronized subtitles...');
      const subtitlesResult = await this.callPythonService('generate-subtitles', {
        transcription: transcription.segments,
        outputPath: path.join(workDir, 'subtitles.srt'),
        style: subtitleSettings.style || 'modern',
        ...subtitleSettings
      });
      this.updateProgress(65, 'Subtitles generated');

      // Step 5: Process and edit video (85%)
      this.updateProgress(70, 'Processing video...');
      const processedVideo = await this.callPythonService('process-video', {
        inputVideoPath,
        audioPath: voiceoverResult.audioPath,
        subtitlesPath: subtitlesResult.subtitlesPath,
        workDir,
        videoDuration: videoAnalysis.duration,
        audioDuration: voiceoverResult.duration,
        outputFormat: outputSettings.format || 'mp4',
        quality: outputSettings.quality || 'high',
        ...outputSettings
      });
      this.updateProgress(85, 'Video processed');

      // Step 6: Final render (100%)
      this.updateProgress(90, 'Final rendering...');
      const outputPath = path.join(
        this.outputDir,
        `${taskId}_final.${outputSettings.format || 'mp4'}`
      );
      await fs.mkdir(this.outputDir, { recursive: true });
      await fs.copyFile(processedVideo.outputPath, outputPath);
      this.updateProgress(100, 'Complete');

      // Cleanup temp files
      await this.cleanupTempFiles(workDir);

      return {
        success: true,
        taskId,
        outputPath,
        voiceoverPath: voiceoverResult.audioPath,
        subtitlesPath: subtitlesResult.subtitlesPath,
        duration: processedVideo.duration,
        metadata: {
          originalDuration: videoAnalysis.duration,
          voiceoverDuration: voiceoverResult.duration,
          subtitleCount: subtitlesResult.subtitleCount
        }
      };
    } catch (error) {
      await this.cleanupTempFiles(workDir);
      throw error;
    }
  }

  /**
   * Generate Turkish voiceover from script
   */
  async generateVoiceover(params) {
    const { script, voiceId, provider = 'elevenlabs', outputPath } = params;
    this.validateTask(params, ['script']);

    return this.callPythonService('generate-voiceover', {
      script,
      language: 'tr',
      voiceId: voiceId || process.env.ELEVENLABS_VOICE_ID,
      provider,
      outputPath: outputPath || path.join(this.tempDir, `${uuidv4()}_voiceover.mp3`)
    });
  }

  /**
   * Generate subtitles from audio
   */
  async generateSubtitles(params) {
    const { audioPath, language = 'tr', style = 'modern' } = params;
    this.validateTask(params, ['audioPath']);

    // First transcribe the audio
    const transcription = await this.callPythonService('transcribe-audio', {
      audioPath,
      language
    });

    // Then generate subtitle file
    return this.callPythonService('generate-subtitles', {
      transcription: transcription.segments,
      style,
      outputPath: params.outputPath || path.join(this.tempDir, `${uuidv4()}_subtitles.srt`)
    });
  }

  /**
   * Sync subtitles with video
   */
  async syncSubtitles(params) {
    const { videoPath, subtitlesPath, outputPath } = params;
    this.validateTask(params, ['videoPath', 'subtitlesPath']);

    return this.callPythonService('sync-subtitles', {
      videoPath,
      subtitlesPath,
      outputPath: outputPath || path.join(this.tempDir, `${uuidv4()}_synced.mp4`)
    });
  }

  /**
   * Edit video with various effects
   */
  async editVideo(params) {
    const {
      inputPath,
      effects = [],
      transitions = [],
      overlays = [],
      outputPath
    } = params;
    this.validateTask(params, ['inputPath']);

    return this.callPythonService('edit-video', {
      inputPath,
      effects,
      transitions,
      overlays,
      outputPath: outputPath || path.join(this.tempDir, `${uuidv4()}_edited.mp4`)
    });
  }

  /**
   * Add audio track to video
   */
  async addAudioToVideo(params) {
    const { videoPath, audioPath, replaceOriginal = true, outputPath } = params;
    this.validateTask(params, ['videoPath', 'audioPath']);

    return this.callPythonService('add-audio', {
      videoPath,
      audioPath,
      replaceOriginal,
      outputPath: outputPath || path.join(this.tempDir, `${uuidv4()}_with_audio.mp4`)
    });
  }

  /**
   * Extract audio from video
   */
  async extractAudio(params) {
    const { videoPath, outputPath, format = 'mp3' } = params;
    this.validateTask(params, ['videoPath']);

    return this.callPythonService('extract-audio', {
      videoPath,
      format,
      outputPath: outputPath || path.join(this.tempDir, `${uuidv4()}_audio.${format}`)
    });
  }

  /**
   * Analyze video properties
   */
  async analyzeVideo(params) {
    const { videoPath } = params;
    this.validateTask(params, ['videoPath']);

    return this.callPythonService('analyze-video', { videoPath });
  }

  /**
   * Call Python service for AI/ML tasks
   */
  async callPythonService(endpoint, data) {
    const axios = require('axios');
    
    try {
      const response = await axios.post(
        `${this.pythonServiceUrl}/api/video/${endpoint}`,
        data,
        { timeout: 300000 } // 5 minute timeout for video processing
      );
      return response.data;
    } catch (error) {
      if (error.code === 'ECONNREFUSED') {
        this.logger.error('Python service not available, attempting local processing');
        return this.localFallback(endpoint, data);
      }
      throw error;
    }
  }

  /**
   * Local fallback when Python service is unavailable
   */
  async localFallback(endpoint, data) {
    const pythonScript = path.join(__dirname, '../../python/video_processor.py');
    
    return new Promise((resolve, reject) => {
      const process = spawn('python', [
        pythonScript,
        endpoint,
        JSON.stringify(data)
      ]);

      let output = '';
      let errorOutput = '';

      process.stdout.on('data', (chunk) => {
        output += chunk.toString();
      });

      process.stderr.on('data', (chunk) => {
        errorOutput += chunk.toString();
      });

      process.on('close', (code) => {
        if (code === 0) {
          try {
            resolve(JSON.parse(output));
          } catch {
            resolve({ output });
          }
        } else {
          reject(new Error(`Python process failed: ${errorOutput}`));
        }
      });
    });
  }

  /**
   * Cleanup temporary files
   */
  async cleanupTempFiles(dir) {
    try {
      await fs.rm(dir, { recursive: true, force: true });
      this.logger.debug(`Cleaned up temp directory: ${dir}`);
    } catch (error) {
      this.logger.warn(`Failed to cleanup temp directory: ${dir}`, { error: error.message });
    }
  }
}

module.exports = CreativeVideoAgent;
