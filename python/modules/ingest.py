"""
Ingest Module
Video validation, normalization, and metadata extraction
"""

import os
import json
import subprocess
import hashlib
from pathlib import Path
from dataclasses import dataclass
from typing import Optional, Dict, Any

@dataclass
class VideoMetadata:
    duration: float
    width: int
    height: int
    fps: float
    codec: str
    audio_codec: Optional[str]
    audio_channels: Optional[int]
    audio_sample_rate: Optional[int]
    loudness: Optional[float]
    file_size: int
    checksum: str

def get_video_info(file_path: str) -> Dict[str, Any]:
    """Extract video metadata using ffprobe"""
    cmd = [
        'ffprobe',
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        file_path
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise ValueError(f"ffprobe failed: {result.stderr}")
    
    return json.loads(result.stdout)

def get_loudness(file_path: str) -> float:
    """Measure integrated loudness using EBU R128"""
    cmd = [
        'ffmpeg',
        '-i', file_path,
        '-af', 'loudnorm=I=-23:print_format=json',
        '-f', 'null',
        '-'
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    # Parse loudness from stderr output
    try:
        for line in result.stderr.split('\n'):
            if '"input_i"' in line:
                import re
                match = re.search(r'"input_i"\s*:\s*"([^"]+)"', line)
                if match:
                    return float(match.group(1))
    except:
        pass
    return -23.0  # Default

def calculate_checksum(file_path: str) -> str:
    """Calculate MD5 checksum of file"""
    md5 = hashlib.md5()
    with open(file_path, 'rb') as f:
        for chunk in iter(lambda: f.read(8192), b''):
            md5.update(chunk)
    return md5.hexdigest()

def extract_metadata(file_path: str) -> VideoMetadata:
    """Extract comprehensive metadata from video file"""
    info = get_video_info(file_path)
    
    video_stream = None
    audio_stream = None
    
    for stream in info.get('streams', []):
        if stream['codec_type'] == 'video' and not video_stream:
            video_stream = stream
        elif stream['codec_type'] == 'audio' and not audio_stream:
            audio_stream = stream
    
    if not video_stream:
        raise ValueError("No video stream found")
    
    format_info = info.get('format', {})
    
    return VideoMetadata(
        duration=float(format_info.get('duration', 0)),
        width=int(video_stream.get('width', 0)),
        height=int(video_stream.get('height', 0)),
        fps=eval(video_stream.get('avg_frame_rate', '0/1')) if '/' in video_stream.get('avg_frame_rate', '0') else float(video_stream.get('avg_frame_rate', 0)),
        codec=video_stream.get('codec_name', 'unknown'),
        audio_codec=audio_stream.get('codec_name') if audio_stream else None,
        audio_channels=int(audio_stream.get('channels', 0)) if audio_stream else None,
        audio_sample_rate=int(audio_stream.get('sample_rate', 0)) if audio_stream else None,
        loudness=get_loudness(file_path),
        file_size=int(format_info.get('size', os.path.getsize(file_path))),
        checksum=calculate_checksum(file_path)
    )

def normalize_video(input_path: str, output_path: str, target_fps: int = 30, target_codec: str = 'h264') -> str:
    """Normalize video to standard format for processing"""
    cmd = [
        'ffmpeg',
        '-i', input_path,
        '-c:v', target_codec,
        '-preset', 'fast',
        '-crf', '18',
        '-r', str(target_fps),
        '-c:a', 'aac',
        '-b:a', '192k',
        '-ar', '44100',
        '-movflags', '+faststart',
        '-y',
        output_path
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"Normalization failed: {result.stderr}")
    
    return output_path

def validate_video(file_path: str, max_duration: float = 300, max_size_mb: float = 500) -> Dict[str, Any]:
    """Validate video meets requirements"""
    errors = []
    warnings = []
    
    try:
        metadata = extract_metadata(file_path)
        
        if metadata.duration > max_duration:
            errors.append(f"Video too long: {metadata.duration}s (max: {max_duration}s)")
        
        if metadata.file_size > max_size_mb * 1024 * 1024:
            errors.append(f"File too large: {metadata.file_size / 1024 / 1024:.1f}MB (max: {max_size_mb}MB)")
        
        if metadata.width < 480 or metadata.height < 480:
            warnings.append(f"Low resolution: {metadata.width}x{metadata.height}")
        
        if metadata.fps < 24:
            warnings.append(f"Low frame rate: {metadata.fps} fps")
        
        if metadata.loudness and metadata.loudness < -30:
            warnings.append(f"Audio may be too quiet: {metadata.loudness} LUFS")
        
        return {
            'valid': len(errors) == 0,
            'errors': errors,
            'warnings': warnings,
            'metadata': {
                'duration': metadata.duration,
                'resolution': f"{metadata.width}x{metadata.height}",
                'fps': metadata.fps,
                'codec': metadata.codec,
                'audio_codec': metadata.audio_codec,
                'loudness': metadata.loudness,
                'file_size': metadata.file_size,
                'checksum': metadata.checksum
            }
        }
    except Exception as e:
        return {
            'valid': False,
            'errors': [str(e)],
            'warnings': [],
            'metadata': None
        }

def process_ingest(input_path: str, output_dir: str, job_id: str) -> Dict[str, Any]:
    """
    Full ingest pipeline:
    1. Validate input
    2. Extract metadata
    3. Normalize video
    4. Return manifest data
    """
    os.makedirs(output_dir, exist_ok=True)
    
    # Validate
    validation = validate_video(input_path)
    if not validation['valid']:
        return {
            'success': False,
            'errors': validation['errors'],
            'step': 'validation'
        }
    
    # Normalize
    normalized_path = os.path.join(output_dir, f"{job_id}_normalized.mp4")
    normalize_video(input_path, normalized_path)
    
    # Extract final metadata
    final_metadata = extract_metadata(normalized_path)
    
    return {
        'success': True,
        'input_metadata': validation['metadata'],
        'normalized_path': normalized_path,
        'normalized_metadata': {
            'duration': final_metadata.duration,
            'width': final_metadata.width,
            'height': final_metadata.height,
            'fps': final_metadata.fps,
            'checksum': final_metadata.checksum
        },
        'warnings': validation['warnings']
    }

if __name__ == '__main__':
    import sys
    if len(sys.argv) > 1:
        result = process_ingest(sys.argv[1], './work', 'test')
        print(json.dumps(result, indent=2))
