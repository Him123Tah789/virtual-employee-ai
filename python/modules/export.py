"""
Export Module
Export to multiple aspect ratios and generate thumbnails
"""

import os
import json
import subprocess
from typing import Dict, Any, List, Optional
from dataclasses import dataclass
from concurrent.futures import ThreadPoolExecutor, as_completed

@dataclass
class ExportPreset:
    name: str
    width: int
    height: int
    aspect_ratio: str
    platform: str
    codec: str = 'libx264'
    bitrate: str = '5M'
    audio_bitrate: str = '192k'
    fps: int = 30

# Platform presets
EXPORT_PRESETS = {
    # Vertical (9:16)
    'tiktok': ExportPreset('tiktok', 1080, 1920, '9:16', 'TikTok'),
    'instagram_reels': ExportPreset('instagram_reels', 1080, 1920, '9:16', 'Instagram Reels'),
    'youtube_shorts': ExportPreset('youtube_shorts', 1080, 1920, '9:16', 'YouTube Shorts'),
    
    # Square (1:1)
    'instagram_feed': ExportPreset('instagram_feed', 1080, 1080, '1:1', 'Instagram Feed'),
    'facebook_feed': ExportPreset('facebook_feed', 1080, 1080, '1:1', 'Facebook Feed'),
    
    # Horizontal (16:9)
    'youtube': ExportPreset('youtube', 1920, 1080, '16:9', 'YouTube'),
    'twitter': ExportPreset('twitter', 1280, 720, '16:9', 'Twitter/X'),
    'linkedin': ExportPreset('linkedin', 1920, 1080, '16:9', 'LinkedIn'),
    
    # Stories (9:16)
    'instagram_story': ExportPreset('instagram_story', 1080, 1920, '9:16', 'Instagram Story'),
    'facebook_story': ExportPreset('facebook_story', 1080, 1920, '9:16', 'Facebook Story'),
}

def get_video_dimensions(video_path: str) -> tuple:
    """Get video dimensions"""
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-select_streams', 'v:0',
         '-show_entries', 'stream=width,height',
         '-of', 'json', video_path],
        capture_output=True, text=True
    )
    
    data = json.loads(result.stdout)
    streams = data.get('streams', [{}])
    width = streams[0].get('width', 1080)
    height = streams[0].get('height', 1920)
    
    return width, height

def calculate_crop_scale(
    src_width: int,
    src_height: int,
    dst_width: int,
    dst_height: int
) -> str:
    """Calculate FFmpeg filter for crop and scale"""
    src_ratio = src_width / src_height
    dst_ratio = dst_width / dst_height
    
    if src_ratio > dst_ratio:
        # Source is wider - crop sides
        new_width = int(src_height * dst_ratio)
        crop = f"crop={new_width}:{src_height}:(iw-{new_width})/2:0"
    else:
        # Source is taller - crop top/bottom
        new_height = int(src_width / dst_ratio)
        crop = f"crop={src_width}:{new_height}:0:(ih-{new_height})/2"
    
    scale = f"scale={dst_width}:{dst_height}"
    
    return f"{crop},{scale}"

def export_to_preset(
    video_path: str,
    output_path: str,
    preset: ExportPreset
) -> Dict[str, Any]:
    """
    Export video to specific preset
    
    Args:
        video_path: Input video path
        output_path: Output video path
        preset: Export preset configuration
    
    Returns:
        Export result metadata
    """
    src_width, src_height = get_video_dimensions(video_path)
    
    # Calculate filter
    filter_str = calculate_crop_scale(
        src_width, src_height,
        preset.width, preset.height
    )
    
    cmd = [
        'ffmpeg', '-y',
        '-i', video_path,
        '-vf', filter_str,
        '-c:v', preset.codec,
        '-b:v', preset.bitrate,
        '-c:a', 'aac',
        '-b:a', preset.audio_bitrate,
        '-r', str(preset.fps),
        '-movflags', '+faststart',
        output_path
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    
    if result.returncode != 0:
        raise RuntimeError(f"Export failed: {result.stderr}")
    
    # Get output file size
    size_bytes = os.path.getsize(output_path)
    
    return {
        'preset': preset.name,
        'platform': preset.platform,
        'output_path': output_path,
        'dimensions': f"{preset.width}x{preset.height}",
        'aspect_ratio': preset.aspect_ratio,
        'size_bytes': size_bytes,
        'size_mb': size_bytes / (1024 * 1024)
    }

def generate_thumbnail(
    video_path: str,
    output_path: str,
    timestamp: float = None,
    width: int = 1280,
    height: int = 720
) -> Dict[str, Any]:
    """
    Generate thumbnail from video
    
    Args:
        video_path: Input video path
        output_path: Output image path (jpg, png)
        timestamp: Time in seconds for thumbnail (None = auto-select)
        width: Thumbnail width
        height: Thumbnail height
    
    Returns:
        Thumbnail generation result
    """
    # Get video duration
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
         '-of', 'default=noprint_wrappers=1:nokey=1', video_path],
        capture_output=True, text=True
    )
    duration = float(result.stdout.strip()) if result.stdout.strip() else 10
    
    # Auto-select timestamp (1/3 into video)
    if timestamp is None:
        timestamp = duration / 3
    
    timestamp = min(timestamp, duration - 1)
    
    cmd = [
        'ffmpeg', '-y',
        '-ss', str(timestamp),
        '-i', video_path,
        '-vframes', '1',
        '-vf', f'scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2',
        '-q:v', '2',
        output_path
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    
    if result.returncode != 0:
        raise RuntimeError(f"Thumbnail generation failed: {result.stderr}")
    
    return {
        'output_path': output_path,
        'timestamp': timestamp,
        'dimensions': f"{width}x{height}",
        'size_bytes': os.path.getsize(output_path)
    }

def generate_thumbnail_grid(
    video_path: str,
    output_path: str,
    columns: int = 4,
    rows: int = 4,
    width: int = 1920,
    height: int = 1080
) -> Dict[str, Any]:
    """
    Generate thumbnail grid showing video timeline
    
    Args:
        video_path: Input video path
        output_path: Output image path
        columns: Number of columns
        rows: Number of rows
        width: Output image width
        height: Output image height
    
    Returns:
        Grid generation result
    """
    # Get video duration
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
         '-of', 'default=noprint_wrappers=1:nokey=1', video_path],
        capture_output=True, text=True
    )
    duration = float(result.stdout.strip()) if result.stdout.strip() else 10
    
    total_frames = columns * rows
    tile_width = width // columns
    tile_height = height // rows
    
    cmd = [
        'ffmpeg', '-y',
        '-i', video_path,
        '-vf', f'fps=1/{duration/total_frames},scale={tile_width}:{tile_height},tile={columns}x{rows}',
        '-frames:v', '1',
        output_path
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    
    if result.returncode != 0:
        raise RuntimeError(f"Grid generation failed: {result.stderr}")
    
    return {
        'output_path': output_path,
        'grid': f"{columns}x{rows}",
        'dimensions': f"{width}x{height}",
        'size_bytes': os.path.getsize(output_path)
    }

def generate_animated_thumbnail(
    video_path: str,
    output_path: str,
    start: float = None,
    duration: float = 3.0,
    width: int = 480,
    fps: int = 10
) -> Dict[str, Any]:
    """
    Generate animated GIF thumbnail
    
    Args:
        video_path: Input video path
        output_path: Output GIF path
        start: Start time in seconds
        duration: Duration of GIF
        width: GIF width (height auto-calculated)
        fps: Frames per second
    
    Returns:
        Animated thumbnail result
    """
    # Get video duration
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
         '-of', 'default=noprint_wrappers=1:nokey=1', video_path],
        capture_output=True, text=True
    )
    video_duration = float(result.stdout.strip()) if result.stdout.strip() else 10
    
    if start is None:
        start = video_duration / 4
    
    # Generate palette
    palette_path = output_path.replace('.gif', '_palette.png')
    
    palette_cmd = [
        'ffmpeg', '-y',
        '-ss', str(start),
        '-t', str(duration),
        '-i', video_path,
        '-vf', f"fps={fps},scale={width}:-1:flags=lanczos,palettegen",
        palette_path
    ]
    subprocess.run(palette_cmd, capture_output=True)
    
    # Generate GIF
    gif_cmd = [
        'ffmpeg', '-y',
        '-ss', str(start),
        '-t', str(duration),
        '-i', video_path,
        '-i', palette_path,
        '-filter_complex', f"fps={fps},scale={width}:-1:flags=lanczos[x];[x][1:v]paletteuse",
        output_path
    ]
    
    result = subprocess.run(gif_cmd, capture_output=True, text=True)
    
    # Clean up palette
    if os.path.exists(palette_path):
        os.remove(palette_path)
    
    if result.returncode != 0:
        raise RuntimeError(f"GIF generation failed: {result.stderr}")
    
    return {
        'output_path': output_path,
        'start': start,
        'duration': duration,
        'width': width,
        'fps': fps,
        'size_bytes': os.path.getsize(output_path)
    }

def export_all_presets(
    video_path: str,
    output_dir: str,
    job_id: str,
    presets: List[str] = None,
    parallel: bool = True
) -> Dict[str, Any]:
    """
    Export video to multiple platform presets
    
    Args:
        video_path: Input video path
        output_dir: Output directory
        job_id: Job identifier
        presets: List of preset names (None = all presets)
        parallel: Run exports in parallel
    
    Returns:
        Export results for all presets
    """
    os.makedirs(output_dir, exist_ok=True)
    
    # Default to main presets
    if presets is None:
        presets = ['tiktok', 'instagram_feed', 'youtube']
    
    results = []
    
    def export_preset(preset_name: str) -> Dict[str, Any]:
        preset = EXPORT_PRESETS.get(preset_name)
        if not preset:
            return {'preset': preset_name, 'error': 'Unknown preset'}
        
        output_path = os.path.join(output_dir, f"{job_id}_{preset_name}.mp4")
        
        try:
            result = export_to_preset(video_path, output_path, preset)
            result['success'] = True
            return result
        except Exception as e:
            return {'preset': preset_name, 'error': str(e), 'success': False}
    
    if parallel:
        with ThreadPoolExecutor(max_workers=3) as executor:
            futures = {executor.submit(export_preset, p): p for p in presets}
            for future in as_completed(futures):
                preset_name = futures[future]
                try:
                    result = future.result()
                    results.append(result)
                    print(f"[EXPORT] Completed: {preset_name}")
                except Exception as e:
                    results.append({'preset': preset_name, 'error': str(e)})
                    print(f"[EXPORT] Failed: {preset_name} - {e}")
    else:
        for preset_name in presets:
            result = export_preset(preset_name)
            results.append(result)
            print(f"[EXPORT] Completed: {preset_name}" if result.get('success') else f"[EXPORT] Failed: {preset_name}")
    
    return {
        'job_id': job_id,
        'exports': results,
        'successful': sum(1 for r in results if r.get('success', False)),
        'failed': sum(1 for r in results if not r.get('success', True))
    }

def process_export(
    video_path: str,
    output_dir: str,
    job_id: str,
    presets: List[str] = None,
    generate_thumbnails: bool = True
) -> Dict[str, Any]:
    """
    Main export processing function
    
    Args:
        video_path: Input video path
        output_dir: Output directory
        job_id: Job identifier
        presets: List of export presets
        generate_thumbnails: Generate thumbnail images
    
    Returns:
        Complete export results
    """
    os.makedirs(output_dir, exist_ok=True)
    
    print(f"[EXPORT] Starting export for job {job_id}")
    
    results = {
        'job_id': job_id,
        'exports': [],
        'thumbnails': []
    }
    
    # Export to presets
    export_result = export_all_presets(video_path, output_dir, job_id, presets)
    results['exports'] = export_result['exports']
    
    print(f"[EXPORT] {export_result['successful']}/{len(export_result['exports'])} exports completed")
    
    # Generate thumbnails
    if generate_thumbnails:
        thumbnails_dir = os.path.join(output_dir, 'thumbnails')
        os.makedirs(thumbnails_dir, exist_ok=True)
        
        # Main thumbnail
        thumb_path = os.path.join(thumbnails_dir, f"{job_id}_thumb.jpg")
        try:
            thumb_result = generate_thumbnail(video_path, thumb_path)
            results['thumbnails'].append({
                'type': 'main',
                **thumb_result
            })
            print(f"[EXPORT] Main thumbnail generated")
        except Exception as e:
            print(f"[EXPORT] Thumbnail failed: {e}")
        
        # Thumbnail grid
        grid_path = os.path.join(thumbnails_dir, f"{job_id}_grid.jpg")
        try:
            grid_result = generate_thumbnail_grid(video_path, grid_path)
            results['thumbnails'].append({
                'type': 'grid',
                **grid_result
            })
            print(f"[EXPORT] Thumbnail grid generated")
        except Exception as e:
            print(f"[EXPORT] Grid failed: {e}")
        
        # Animated thumbnail
        gif_path = os.path.join(thumbnails_dir, f"{job_id}_preview.gif")
        try:
            gif_result = generate_animated_thumbnail(video_path, gif_path)
            results['thumbnails'].append({
                'type': 'animated',
                **gif_result
            })
            print(f"[EXPORT] Animated thumbnail generated")
        except Exception as e:
            print(f"[EXPORT] GIF failed: {e}")
    
    print(f"[EXPORT] Complete for job {job_id}")
    
    return results

if __name__ == '__main__':
    # List available presets
    print("Available export presets:")
    for name, preset in EXPORT_PRESETS.items():
        print(f"  {name}: {preset.width}x{preset.height} ({preset.aspect_ratio}) - {preset.platform}")
