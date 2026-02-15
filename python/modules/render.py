"""
Render Module
FFmpeg-based video rendering with templates
"""

import os
import json
import subprocess
import tempfile
from typing import Dict, Any, List, Optional
from dataclasses import dataclass

@dataclass
class RenderConfig:
    width: int = 1080
    height: int = 1920
    fps: int = 30
    video_codec: str = 'libx264'
    audio_codec: str = 'aac'
    video_bitrate: str = '5M'
    audio_bitrate: str = '192k'
    preset: str = 'medium'
    crf: int = 23

@dataclass
class TextOverlay:
    text: str
    x: str = '(w-text_w)/2'
    y: str = 'h-100'
    font: str = 'arial'
    fontsize: int = 48
    fontcolor: str = 'white'
    fontcolor_border: str = 'black'
    borderw: int = 2
    start: float = 0
    end: float = 0

@dataclass
class ImageOverlay:
    path: str
    x: str = '(W-w)/2'
    y: str = '(H-h)/2'
    scale: str = ''
    start: float = 0
    end: float = 0
    opacity: float = 1.0

def build_ffmpeg_command(
    inputs: List[str],
    output_path: str,
    config: RenderConfig,
    filter_complex: str = None,
    extra_args: List[str] = None
) -> List[str]:
    """Build FFmpeg command with proper arguments"""
    cmd = ['ffmpeg', '-y']
    
    for inp in inputs:
        cmd.extend(['-i', inp])
    
    if filter_complex:
        cmd.extend(['-filter_complex', filter_complex])
    
    cmd.extend([
        '-c:v', config.video_codec,
        '-preset', config.preset,
        '-crf', str(config.crf),
        '-b:v', config.video_bitrate,
        '-c:a', config.audio_codec,
        '-b:a', config.audio_bitrate,
        '-r', str(config.fps)
    ])
    
    if extra_args:
        cmd.extend(extra_args)
    
    cmd.append(output_path)
    
    return cmd

def render_with_audio(
    video_path: str,
    audio_path: str,
    output_path: str,
    config: RenderConfig = None
) -> Dict[str, Any]:
    """
    Replace video audio with generated voiceover
    
    Args:
        video_path: Input video path
        audio_path: New audio track
        output_path: Output video path
        config: Render configuration
    
    Returns:
        Render result metadata
    """
    config = config or RenderConfig()
    
    # Get audio duration
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
         '-of', 'default=noprint_wrappers=1:nokey=1', audio_path],
        capture_output=True, text=True
    )
    audio_duration = float(result.stdout.strip())
    
    # Build FFmpeg command
    cmd = build_ffmpeg_command(
        inputs=[video_path, audio_path],
        output_path=output_path,
        config=config,
        extra_args=[
            '-map', '0:v:0',
            '-map', '1:a:0',
            '-t', str(audio_duration),
            '-shortest'
        ]
    )
    
    process = subprocess.run(cmd, capture_output=True, text=True)
    
    if process.returncode != 0:
        raise RuntimeError(f"FFmpeg error: {process.stderr}")
    
    return {
        'output_path': output_path,
        'duration': audio_duration,
        'success': True
    }

def burn_subtitles(
    video_path: str,
    subtitle_path: str,
    output_path: str,
    config: RenderConfig = None,
    subtitle_style: Dict[str, Any] = None
) -> Dict[str, Any]:
    """
    Burn subtitles into video
    
    Args:
        video_path: Input video path
        subtitle_path: SRT/ASS subtitle file
        output_path: Output video path
        config: Render configuration
        subtitle_style: Subtitle styling options
    
    Returns:
        Render result metadata
    """
    config = config or RenderConfig()
    style = subtitle_style or {}
    
    # Build subtitle filter
    fontsize = style.get('fontsize', 48)
    fontcolor = style.get('fontcolor', 'white')
    outline_color = style.get('outline_color', 'black')
    outline_width = style.get('outline_width', 2)
    margin_v = style.get('margin_v', 50)
    font = style.get('font', 'Arial')
    
    # Escape subtitle path for FFmpeg
    sub_path_escaped = subtitle_path.replace(':', '\\:').replace('\\', '/')
    
    filter_complex = (
        f"subtitles={sub_path_escaped}:force_style='"
        f"FontName={font},FontSize={fontsize},"
        f"PrimaryColour=&H{fontcolor},OutlineColour=&H{outline_color},"
        f"Outline={outline_width},MarginV={margin_v}'"
    )
    
    cmd = ['ffmpeg', '-y', '-i', video_path,
           '-vf', filter_complex,
           '-c:v', config.video_codec,
           '-preset', config.preset,
           '-crf', str(config.crf),
           '-c:a', 'copy',
           output_path]
    
    process = subprocess.run(cmd, capture_output=True, text=True)
    
    if process.returncode != 0:
        raise RuntimeError(f"FFmpeg error: {process.stderr}")
    
    return {
        'output_path': output_path,
        'subtitles_burned': True,
        'success': True
    }

def apply_template(
    video_path: str,
    template: Dict[str, Any],
    output_path: str,
    config: RenderConfig = None
) -> Dict[str, Any]:
    """
    Apply video template (intro, outro, overlays, transitions)
    
    Args:
        video_path: Main content video
        template: Template definition with overlays, intro, outro
        output_path: Output video path
        config: Render configuration
    
    Returns:
        Render result metadata
    """
    config = config or RenderConfig()
    
    inputs = [video_path]
    filter_parts = []
    current_video = '0:v'
    current_audio = '0:a'
    
    input_idx = 1
    
    # Add intro if present
    if template.get('intro_path'):
        inputs.append(template['intro_path'])
        filter_parts.append(
            f"[{input_idx}:v][{input_idx}:a][{current_video}][{current_audio}]"
            f"concat=n=2:v=1:a=1[vconcat][aconcat]"
        )
        current_video = 'vconcat'
        current_audio = 'aconcat'
        input_idx += 1
    
    # Add outro if present
    if template.get('outro_path'):
        inputs.append(template['outro_path'])
        filter_parts.append(
            f"[{current_video}][{current_audio}][{input_idx}:v][{input_idx}:a]"
            f"concat=n=2:v=1:a=1[vout][aout]"
        )
        current_video = 'vout'
        current_audio = 'aout'
        input_idx += 1
    
    # Add logo overlay if present
    if template.get('logo_path'):
        inputs.append(template['logo_path'])
        logo_x = template.get('logo_x', '20')
        logo_y = template.get('logo_y', '20')
        logo_scale = template.get('logo_scale', '80:-1')
        
        filter_parts.append(
            f"[{input_idx}:v]scale={logo_scale}[logo];"
            f"[{current_video}][logo]overlay={logo_x}:{logo_y}[vlogo]"
        )
        current_video = 'vlogo'
        input_idx += 1
    
    # Add watermark if present
    if template.get('watermark_text'):
        text = template['watermark_text']
        filter_parts.append(
            f"[{current_video}]drawtext=text='{text}':"
            f"x=w-tw-20:y=h-th-20:fontsize=24:fontcolor=white@0.5[vwm]"
        )
        current_video = 'vwm'
    
    # Build filter complex
    if filter_parts:
        filter_complex = ';'.join(filter_parts)
        extra_args = ['-map', f'[{current_video}]', '-map', f'[{current_audio}]']
    else:
        filter_complex = None
        extra_args = []
    
    cmd = build_ffmpeg_command(
        inputs=inputs,
        output_path=output_path,
        config=config,
        filter_complex=filter_complex,
        extra_args=extra_args
    )
    
    process = subprocess.run(cmd, capture_output=True, text=True)
    
    if process.returncode != 0:
        raise RuntimeError(f"FFmpeg error: {process.stderr}")
    
    return {
        'output_path': output_path,
        'template_applied': True,
        'has_intro': bool(template.get('intro_path')),
        'has_outro': bool(template.get('outro_path')),
        'has_logo': bool(template.get('logo_path')),
        'success': True
    }

def add_background_music(
    video_path: str,
    music_path: str,
    output_path: str,
    music_volume: float = 0.1,
    config: RenderConfig = None
) -> Dict[str, Any]:
    """
    Add background music to video
    
    Args:
        video_path: Input video path
        music_path: Background music file
        output_path: Output video path
        music_volume: Music volume (0.0 - 1.0)
        config: Render configuration
    
    Returns:
        Render result metadata
    """
    config = config or RenderConfig()
    
    filter_complex = (
        f"[1:a]volume={music_volume}[bgm];"
        f"[0:a][bgm]amix=inputs=2:duration=first[aout]"
    )
    
    cmd = ['ffmpeg', '-y',
           '-i', video_path,
           '-i', music_path,
           '-filter_complex', filter_complex,
           '-map', '0:v',
           '-map', '[aout]',
           '-c:v', 'copy',
           '-c:a', config.audio_codec,
           '-shortest',
           output_path]
    
    process = subprocess.run(cmd, capture_output=True, text=True)
    
    if process.returncode != 0:
        raise RuntimeError(f"FFmpeg error: {process.stderr}")
    
    return {
        'output_path': output_path,
        'music_added': True,
        'music_volume': music_volume,
        'success': True
    }

def process_render(
    video_path: str,
    audio_path: str,
    subtitle_path: str,
    output_dir: str,
    job_id: str,
    template: Dict[str, Any] = None,
    config: RenderConfig = None
) -> Dict[str, Any]:
    """
    Main render processing function
    
    Args:
        video_path: Input video path
        audio_path: Voiceover audio path
        subtitle_path: Subtitle file path
        output_dir: Output directory
        job_id: Job identifier
        template: Optional template configuration
        config: Render configuration
    
    Returns:
        Render results with output paths
    """
    config = config or RenderConfig()
    os.makedirs(output_dir, exist_ok=True)
    
    print(f"[RENDER] Starting render for job {job_id}")
    
    with tempfile.TemporaryDirectory() as temp_dir:
        # Step 1: Replace audio
        audio_replaced = os.path.join(temp_dir, 'audio_replaced.mp4')
        render_with_audio(video_path, audio_path, audio_replaced, config)
        print(f"[RENDER] Audio replaced")
        
        # Step 2: Burn subtitles
        subtitled = os.path.join(temp_dir, 'subtitled.mp4')
        burn_subtitles(audio_replaced, subtitle_path, subtitled, config)
        print(f"[RENDER] Subtitles burned")
        
        # Step 3: Apply template if provided
        if template:
            templated = os.path.join(temp_dir, 'templated.mp4')
            apply_template(subtitled, template, templated, config)
            current = templated
            print(f"[RENDER] Template applied")
        else:
            current = subtitled
        
        # Step 4: Add background music if provided
        if template and template.get('music_path'):
            music_added = os.path.join(temp_dir, 'with_music.mp4')
            add_background_music(
                current, template['music_path'], music_added,
                template.get('music_volume', 0.1), config
            )
            current = music_added
            print(f"[RENDER] Background music added")
        
        # Final output
        final_path = os.path.join(output_dir, f"{job_id}_rendered.mp4")
        subprocess.run(['cp', current, final_path] if os.name != 'nt' 
                      else ['copy', current, final_path], shell=os.name=='nt')
        
        # Windows-compatible copy
        import shutil
        shutil.copy2(current, final_path)
    
    # Get output metadata
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-print_format', 'json',
         '-show_format', '-show_streams', final_path],
        capture_output=True, text=True
    )
    metadata = json.loads(result.stdout) if result.stdout else {}
    
    duration = float(metadata.get('format', {}).get('duration', 0))
    size_bytes = int(metadata.get('format', {}).get('size', 0))
    
    print(f"[RENDER] Complete: {final_path}")
    
    return {
        'job_id': job_id,
        'output_path': final_path,
        'duration': duration,
        'size_bytes': size_bytes,
        'config': {
            'width': config.width,
            'height': config.height,
            'fps': config.fps,
            'video_codec': config.video_codec,
            'audio_codec': config.audio_codec
        },
        'template_applied': template is not None,
        'success': True
    }

if __name__ == '__main__':
    # Test
    config = RenderConfig(width=1080, height=1920, fps=30)
    print(f"Default config: {config}")
