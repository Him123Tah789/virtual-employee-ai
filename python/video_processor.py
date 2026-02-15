"""
Video Processing Service
Core Python service for AI video processing, voiceover generation, and subtitle creation
"""

import os
import sys
import json
import asyncio
from pathlib import Path
from typing import Optional, Dict, Any, List
from dataclasses import dataclass
from enum import Enum

import ffmpeg
from moviepy.editor import VideoFileClip, AudioFileClip, CompositeVideoClip, TextClip
import whisper
from dotenv import load_dotenv
import structlog

# Load environment variables
load_dotenv()

# Configure logging
logger = structlog.get_logger()


class VoiceProvider(Enum):
    ELEVENLABS = "elevenlabs"
    AZURE = "azure"
    GOOGLE = "google"
    OPENAI = "openai"


@dataclass
class VideoMetadata:
    duration: float
    width: int
    height: int
    fps: float
    codec: str
    audio_codec: Optional[str]
    file_size: int


class VideoProcessor:
    """Main video processing class"""

    def __init__(self):
        self.temp_dir = Path(os.getenv("TEMP_VIDEO_DIR", "./temp/videos"))
        self.temp_dir.mkdir(parents=True, exist_ok=True)
        self.whisper_model = None

    def analyze_video(self, video_path: str) -> Dict[str, Any]:
        """Analyze video and extract metadata"""
        try:
            probe = ffmpeg.probe(video_path)
            video_stream = next(
                (s for s in probe["streams"] if s["codec_type"] == "video"), None
            )
            audio_stream = next(
                (s for s in probe["streams"] if s["codec_type"] == "audio"), None
            )

            if not video_stream:
                raise ValueError("No video stream found")

            duration = float(probe["format"]["duration"])
            
            return {
                "duration": duration,
                "width": int(video_stream["width"]),
                "height": int(video_stream["height"]),
                "fps": eval(video_stream.get("r_frame_rate", "30/1")),
                "codec": video_stream["codec_name"],
                "audio_codec": audio_stream["codec_name"] if audio_stream else None,
                "file_size": int(probe["format"]["size"]),
                "bit_rate": int(probe["format"].get("bit_rate", 0)),
            }
        except Exception as e:
            logger.error("Video analysis failed", error=str(e), path=video_path)
            raise

    def extract_audio(
        self, video_path: str, output_path: str, format: str = "mp3"
    ) -> Dict[str, Any]:
        """Extract audio from video"""
        try:
            stream = ffmpeg.input(video_path)
            stream = ffmpeg.output(stream.audio, output_path, acodec="libmp3lame", ab="192k")
            ffmpeg.run(stream, overwrite_output=True, quiet=True)
            
            return {
                "success": True,
                "audioPath": output_path,
                "format": format
            }
        except Exception as e:
            logger.error("Audio extraction failed", error=str(e))
            raise

    def add_audio_to_video(
        self,
        video_path: str,
        audio_path: str,
        output_path: str,
        replace_original: bool = True
    ) -> Dict[str, Any]:
        """Add or replace audio in video"""
        try:
            video = ffmpeg.input(video_path)
            audio = ffmpeg.input(audio_path)
            
            if replace_original:
                # Replace original audio
                stream = ffmpeg.output(
                    video.video,
                    audio.audio,
                    output_path,
                    vcodec="copy",
                    acodec="aac",
                    shortest=None
                )
            else:
                # Mix with original audio
                stream = ffmpeg.output(
                    video,
                    audio.audio,
                    output_path,
                    vcodec="copy",
                    acodec="aac",
                    filter_complex="amix=inputs=2:duration=first"
                )
            
            ffmpeg.run(stream, overwrite_output=True, quiet=True)
            
            return {
                "success": True,
                "outputPath": output_path
            }
        except Exception as e:
            logger.error("Adding audio failed", error=str(e))
            raise

    def burn_subtitles(
        self,
        video_path: str,
        subtitles_path: str,
        output_path: str,
        style: Dict[str, Any] = None
    ) -> Dict[str, Any]:
        """Burn subtitles into video"""
        style = style or {}
        
        # Default subtitle style
        font_name = style.get("font", "Arial")
        font_size = style.get("fontSize", 24)
        font_color = style.get("fontColor", "white")
        outline_color = style.get("outlineColor", "black")
        outline_width = style.get("outlineWidth", 2)
        position = style.get("position", "bottom")
        margin = style.get("margin", 30)

        try:
            # Build subtitles filter
            subtitle_filter = (
                f"subtitles='{subtitles_path}':"
                f"force_style='FontName={font_name},"
                f"FontSize={font_size},"
                f"PrimaryColour=&H{self._color_to_ass(font_color)},"
                f"OutlineColour=&H{self._color_to_ass(outline_color)},"
                f"Outline={outline_width},"
                f"MarginV={margin}'"
            )

            stream = ffmpeg.input(video_path)
            stream = ffmpeg.output(
                stream,
                output_path,
                vf=subtitle_filter,
                acodec="copy"
            )
            ffmpeg.run(stream, overwrite_output=True, quiet=True)

            return {
                "success": True,
                "outputPath": output_path
            }
        except Exception as e:
            logger.error("Subtitle burning failed", error=str(e))
            raise

    def _color_to_ass(self, color: str) -> str:
        """Convert color name to ASS format (BGR)"""
        colors = {
            "white": "FFFFFF",
            "black": "000000",
            "red": "0000FF",
            "green": "00FF00",
            "blue": "FF0000",
            "yellow": "00FFFF",
        }
        return colors.get(color.lower(), "FFFFFF")

    def process_video(
        self,
        input_video_path: str,
        audio_path: str,
        subtitles_path: str,
        work_dir: str,
        output_format: str = "mp4",
        quality: str = "high",
        **kwargs
    ) -> Dict[str, Any]:
        """Full video processing pipeline"""
        
        quality_presets = {
            "low": {"crf": 28, "preset": "fast"},
            "medium": {"crf": 23, "preset": "medium"},
            "high": {"crf": 18, "preset": "slow"},
        }
        
        preset = quality_presets.get(quality, quality_presets["high"])
        
        try:
            # Step 1: Add audio to video
            video_with_audio = os.path.join(work_dir, "with_audio.mp4")
            self.add_audio_to_video(
                input_video_path, 
                audio_path, 
                video_with_audio, 
                replace_original=True
            )
            
            # Step 2: Burn subtitles
            output_path = os.path.join(work_dir, f"final.{output_format}")
            self.burn_subtitles(
                video_with_audio,
                subtitles_path,
                output_path,
                style=kwargs.get("subtitleStyle", {})
            )
            
            # Get final video info
            final_info = self.analyze_video(output_path)
            
            return {
                "success": True,
                "outputPath": output_path,
                "duration": final_info["duration"],
                "resolution": f"{final_info['width']}x{final_info['height']}"
            }
        except Exception as e:
            logger.error("Video processing failed", error=str(e))
            raise


class VoiceGenerator:
    """Text-to-Speech voice generation for Turkish"""

    def __init__(self):
        self.provider = os.getenv("TTS_PROVIDER", "elevenlabs")

    async def generate_voiceover(
        self,
        script: str,
        output_path: str,
        language: str = "tr",
        voice_id: Optional[str] = None,
        provider: str = "elevenlabs",
        **kwargs
    ) -> Dict[str, Any]:
        """Generate voiceover from script"""
        
        if provider == "elevenlabs":
            return await self._generate_elevenlabs(script, output_path, voice_id, **kwargs)
        elif provider == "azure":
            return await self._generate_azure(script, output_path, language, **kwargs)
        elif provider == "google":
            return await self._generate_google(script, output_path, language, **kwargs)
        elif provider == "openai":
            return await self._generate_openai(script, output_path, **kwargs)
        else:
            raise ValueError(f"Unsupported TTS provider: {provider}")

    async def _generate_elevenlabs(
        self, 
        script: str, 
        output_path: str, 
        voice_id: Optional[str],
        **kwargs
    ) -> Dict[str, Any]:
        """Generate voice using ElevenLabs"""
        try:
            from elevenlabs import generate, save, set_api_key, Voice, VoiceSettings
            
            set_api_key(os.getenv("ELEVENLABS_API_KEY"))
            voice_id = voice_id or os.getenv("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")
            
            audio = generate(
                text=script,
                voice=Voice(
                    voice_id=voice_id,
                    settings=VoiceSettings(
                        stability=kwargs.get("stability", 0.5),
                        similarity_boost=kwargs.get("similarity_boost", 0.75),
                    )
                ),
                model="eleven_multilingual_v2"  # Supports Turkish
            )
            
            save(audio, output_path)
            
            # Get audio duration
            from pydub import AudioSegment
            audio_segment = AudioSegment.from_mp3(output_path)
            duration = len(audio_segment) / 1000.0
            
            return {
                "success": True,
                "audioPath": output_path,
                "duration": duration,
                "provider": "elevenlabs"
            }
        except Exception as e:
            logger.error("ElevenLabs generation failed", error=str(e))
            raise

    async def _generate_azure(
        self, 
        script: str, 
        output_path: str, 
        language: str,
        **kwargs
    ) -> Dict[str, Any]:
        """Generate voice using Azure Cognitive Services"""
        try:
            import azure.cognitiveservices.speech as speechsdk
            
            speech_config = speechsdk.SpeechConfig(
                subscription=os.getenv("AZURE_SPEECH_KEY"),
                region=os.getenv("AZURE_SPEECH_REGION")
            )
            
            # Turkish voices
            voice_name = kwargs.get("voice_name", "tr-TR-AhmetNeural")
            speech_config.speech_synthesis_voice_name = voice_name
            
            audio_config = speechsdk.audio.AudioOutputConfig(filename=output_path)
            synthesizer = speechsdk.SpeechSynthesizer(
                speech_config=speech_config, 
                audio_config=audio_config
            )
            
            result = synthesizer.speak_text_async(script).get()
            
            if result.reason == speechsdk.ResultReason.SynthesizingAudioCompleted:
                from pydub import AudioSegment
                audio = AudioSegment.from_wav(output_path)
                
                # Convert to MP3
                mp3_path = output_path.replace(".wav", ".mp3")
                audio.export(mp3_path, format="mp3")
                
                return {
                    "success": True,
                    "audioPath": mp3_path,
                    "duration": len(audio) / 1000.0,
                    "provider": "azure"
                }
            else:
                raise Exception(f"Speech synthesis failed: {result.reason}")
                
        except Exception as e:
            logger.error("Azure TTS generation failed", error=str(e))
            raise

    async def _generate_google(
        self, 
        script: str, 
        output_path: str, 
        language: str,
        **kwargs
    ) -> Dict[str, Any]:
        """Generate voice using Google Cloud TTS"""
        try:
            from google.cloud import texttospeech
            
            client = texttospeech.TextToSpeechClient()
            
            synthesis_input = texttospeech.SynthesisInput(text=script)
            
            voice = texttospeech.VoiceSelectionParams(
                language_code="tr-TR",
                name=kwargs.get("voice_name", "tr-TR-Standard-A"),
                ssml_gender=texttospeech.SsmlVoiceGender.FEMALE
            )
            
            audio_config = texttospeech.AudioConfig(
                audio_encoding=texttospeech.AudioEncoding.MP3,
                speaking_rate=kwargs.get("speaking_rate", 1.0),
                pitch=kwargs.get("pitch", 0.0)
            )
            
            response = client.synthesize_speech(
                input=synthesis_input, 
                voice=voice, 
                audio_config=audio_config
            )
            
            with open(output_path, "wb") as out:
                out.write(response.audio_content)
            
            from pydub import AudioSegment
            audio = AudioSegment.from_mp3(output_path)
            
            return {
                "success": True,
                "audioPath": output_path,
                "duration": len(audio) / 1000.0,
                "provider": "google"
            }
        except Exception as e:
            logger.error("Google TTS generation failed", error=str(e))
            raise

    async def _generate_openai(
        self, 
        script: str, 
        output_path: str,
        **kwargs
    ) -> Dict[str, Any]:
        """Generate voice using OpenAI TTS"""
        try:
            from openai import OpenAI
            
            client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
            
            response = client.audio.speech.create(
                model="tts-1-hd",
                voice=kwargs.get("voice", "alloy"),
                input=script
            )
            
            response.stream_to_file(output_path)
            
            from pydub import AudioSegment
            audio = AudioSegment.from_mp3(output_path)
            
            return {
                "success": True,
                "audioPath": output_path,
                "duration": len(audio) / 1000.0,
                "provider": "openai"
            }
        except Exception as e:
            logger.error("OpenAI TTS generation failed", error=str(e))
            raise


class SubtitleGenerator:
    """Subtitle generation and synchronization"""

    def __init__(self):
        self.whisper_model = None

    def _load_whisper(self, model_size: str = "medium"):
        """Lazy load Whisper model"""
        if self.whisper_model is None:
            logger.info(f"Loading Whisper model: {model_size}")
            self.whisper_model = whisper.load_model(model_size)
        return self.whisper_model

    def transcribe_audio(
        self, 
        audio_path: str, 
        language: str = "tr"
    ) -> Dict[str, Any]:
        """Transcribe audio to text with timestamps"""
        try:
            model = self._load_whisper()
            
            result = model.transcribe(
                audio_path,
                language=language,
                task="transcribe",
                word_timestamps=True
            )
            
            segments = []
            for segment in result["segments"]:
                segments.append({
                    "start": segment["start"],
                    "end": segment["end"],
                    "text": segment["text"].strip(),
                    "words": segment.get("words", [])
                })
            
            return {
                "success": True,
                "text": result["text"],
                "segments": segments,
                "language": result.get("language", language)
            }
        except Exception as e:
            logger.error("Transcription failed", error=str(e))
            raise

    def generate_srt(
        self, 
        segments: List[Dict], 
        output_path: str,
        max_chars_per_line: int = 42,
        max_lines: int = 2
    ) -> Dict[str, Any]:
        """Generate SRT subtitle file from segments"""
        try:
            import pysrt
            
            subs = pysrt.SubRipFile()
            
            for i, segment in enumerate(segments, 1):
                # Format text for subtitle display
                text = self._format_subtitle_text(
                    segment["text"], 
                    max_chars_per_line, 
                    max_lines
                )
                
                sub = pysrt.SubRipItem(
                    index=i,
                    start=pysrt.SubRipTime(seconds=segment["start"]),
                    end=pysrt.SubRipTime(seconds=segment["end"]),
                    text=text
                )
                subs.append(sub)
            
            subs.save(output_path, encoding="utf-8")
            
            return {
                "success": True,
                "subtitlesPath": output_path,
                "subtitleCount": len(subs)
            }
        except Exception as e:
            logger.error("SRT generation failed", error=str(e))
            raise

    def _format_subtitle_text(
        self, 
        text: str, 
        max_chars: int, 
        max_lines: int
    ) -> str:
        """Format text for subtitle display"""
        words = text.split()
        lines = []
        current_line = []
        current_length = 0
        
        for word in words:
            word_length = len(word) + (1 if current_line else 0)
            
            if current_length + word_length <= max_chars:
                current_line.append(word)
                current_length += word_length
            else:
                if current_line:
                    lines.append(" ".join(current_line))
                current_line = [word]
                current_length = len(word)
                
                if len(lines) >= max_lines:
                    break
        
        if current_line and len(lines) < max_lines:
            lines.append(" ".join(current_line))
        
        return "\n".join(lines)


# FastAPI Application
from fastapi import FastAPI, HTTPException, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uvicorn

app = FastAPI(
    title="Virtual Employee AI - Video Processing Service",
    description="AI-powered video processing, voiceover, and subtitle generation",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize services
video_processor = VideoProcessor()
voice_generator = VoiceGenerator()
subtitle_generator = SubtitleGenerator()


# Request models
class AnalyzeVideoRequest(BaseModel):
    videoPath: str


class GenerateVoiceoverRequest(BaseModel):
    script: str
    language: str = "tr"
    voiceId: Optional[str] = None
    provider: str = "elevenlabs"
    outputPath: str
    stability: float = 0.5
    similarity_boost: float = 0.75


class TranscribeAudioRequest(BaseModel):
    audioPath: str
    language: str = "tr"


class GenerateSubtitlesRequest(BaseModel):
    transcription: List[Dict]
    outputPath: str
    style: str = "modern"
    maxCharsPerLine: int = 42
    maxLines: int = 2


class ProcessVideoRequest(BaseModel):
    inputVideoPath: str
    audioPath: str
    subtitlesPath: str
    workDir: str
    outputFormat: str = "mp4"
    quality: str = "high"


class AddAudioRequest(BaseModel):
    videoPath: str
    audioPath: str
    outputPath: str
    replaceOriginal: bool = True


class ExtractAudioRequest(BaseModel):
    videoPath: str
    outputPath: str
    format: str = "mp3"


# API Endpoints
@app.get("/health")
async def health_check():
    return {"status": "healthy", "service": "video-processor"}


@app.post("/api/video/analyze-video")
async def analyze_video(request: AnalyzeVideoRequest):
    try:
        result = video_processor.analyze_video(request.videoPath)
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/video/generate-voiceover")
async def generate_voiceover(request: GenerateVoiceoverRequest):
    try:
        result = await voice_generator.generate_voiceover(
            script=request.script,
            output_path=request.outputPath,
            language=request.language,
            voice_id=request.voiceId,
            provider=request.provider,
            stability=request.stability,
            similarity_boost=request.similarity_boost
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/video/transcribe-audio")
async def transcribe_audio(request: TranscribeAudioRequest):
    try:
        result = subtitle_generator.transcribe_audio(
            audio_path=request.audioPath,
            language=request.language
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/video/generate-subtitles")
async def generate_subtitles(request: GenerateSubtitlesRequest):
    try:
        result = subtitle_generator.generate_srt(
            segments=request.transcription,
            output_path=request.outputPath,
            max_chars_per_line=request.maxCharsPerLine,
            max_lines=request.maxLines
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/video/process-video")
async def process_video(request: ProcessVideoRequest):
    try:
        result = video_processor.process_video(
            input_video_path=request.inputVideoPath,
            audio_path=request.audioPath,
            subtitles_path=request.subtitlesPath,
            work_dir=request.workDir,
            output_format=request.outputFormat,
            quality=request.quality
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/video/add-audio")
async def add_audio(request: AddAudioRequest):
    try:
        result = video_processor.add_audio_to_video(
            video_path=request.videoPath,
            audio_path=request.audioPath,
            output_path=request.outputPath,
            replace_original=request.replaceOriginal
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/video/extract-audio")
async def extract_audio(request: ExtractAudioRequest):
    try:
        result = video_processor.extract_audio(
            video_path=request.videoPath,
            output_path=request.outputPath,
            format=request.format
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# CLI mode for direct execution
def main():
    if len(sys.argv) >= 3:
        endpoint = sys.argv[1]
        data = json.loads(sys.argv[2])
        
        handlers = {
            "analyze-video": lambda: video_processor.analyze_video(data["videoPath"]),
            "extract-audio": lambda: video_processor.extract_audio(
                data["videoPath"], data["outputPath"], data.get("format", "mp3")
            ),
            "add-audio": lambda: video_processor.add_audio_to_video(
                data["videoPath"], data["audioPath"], data["outputPath"],
                data.get("replaceOriginal", True)
            ),
            "transcribe-audio": lambda: subtitle_generator.transcribe_audio(
                data["audioPath"], data.get("language", "tr")
            ),
            "generate-subtitles": lambda: subtitle_generator.generate_srt(
                data["transcription"], data["outputPath"]
            ),
            "process-video": lambda: video_processor.process_video(**data),
        }
        
        if endpoint in handlers:
            result = handlers[endpoint]()
            print(json.dumps(result))
        else:
            print(json.dumps({"error": f"Unknown endpoint: {endpoint}"}))
    else:
        # Run as FastAPI server
        port = int(os.getenv("PYTHON_SERVICE_PORT", 8000))
        uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
