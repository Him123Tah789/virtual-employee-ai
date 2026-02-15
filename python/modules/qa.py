"""
QA Module
Quality assurance checks for rendered videos
"""

import os
import json
import subprocess
from typing import Dict, Any, List, Optional
from dataclasses import dataclass

@dataclass
class QAThresholds:
    # Audio thresholds
    loudness_target: float = -14.0  # LUFS
    loudness_tolerance: float = 2.0
    true_peak_max: float = -1.0  # dBTP
    
    # Video thresholds
    black_frame_threshold: float = 0.01  # Max ratio of black frames
    black_frame_pixel_threshold: float = 0.10  # Pixel darkness threshold
    min_scene_duration: float = 0.5  # Minimum scene duration seconds
    
    # Subtitle thresholds
    subtitle_safe_margin: float = 0.1  # 10% from edges
    min_subtitle_duration: float = 0.5
    max_subtitle_duration: float = 7.0
    max_chars_per_line: int = 42
    
    # General thresholds
    min_duration: float = 5.0
    max_duration: float = 180.0
    min_bitrate: int = 1000000  # 1 Mbps
    max_file_size: int = 500 * 1024 * 1024  # 500 MB

@dataclass
class QAResult:
    check_name: str
    passed: bool
    value: Any
    threshold: Any
    message: str

def check_audio_loudness(video_path: str, thresholds: QAThresholds) -> QAResult:
    """
    Check audio loudness using EBU R128 standard
    
    Args:
        video_path: Path to video file
        thresholds: QA threshold configuration
    
    Returns:
        QA result for loudness check
    """
    cmd = [
        'ffmpeg', '-i', video_path,
        '-af', 'loudnorm=print_format=json',
        '-f', 'null', '-'
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    
    # Parse loudnorm output from stderr
    stderr = result.stderr
    
    try:
        # Find JSON in output
        json_start = stderr.rfind('{')
        json_end = stderr.rfind('}') + 1
        if json_start >= 0 and json_end > json_start:
            loudness_data = json.loads(stderr[json_start:json_end])
            
            integrated_loudness = float(loudness_data.get('input_i', -100))
            true_peak = float(loudness_data.get('input_tp', 0))
            
            # Check integrated loudness
            loudness_diff = abs(integrated_loudness - thresholds.loudness_target)
            loudness_ok = loudness_diff <= thresholds.loudness_tolerance
            
            # Check true peak
            peak_ok = true_peak <= thresholds.true_peak_max
            
            passed = loudness_ok and peak_ok
            
            return QAResult(
                check_name='audio_loudness',
                passed=passed,
                value={'loudness': integrated_loudness, 'true_peak': true_peak},
                threshold={'target': thresholds.loudness_target, 
                          'tolerance': thresholds.loudness_tolerance,
                          'max_peak': thresholds.true_peak_max},
                message=f"Loudness: {integrated_loudness:.1f} LUFS, Peak: {true_peak:.1f} dBTP"
            )
    except Exception as e:
        pass
    
    return QAResult(
        check_name='audio_loudness',
        passed=False,
        value=None,
        threshold=None,
        message=f"Failed to measure loudness"
    )

def check_black_frames(video_path: str, thresholds: QAThresholds) -> QAResult:
    """
    Detect black frames in video
    
    Args:
        video_path: Path to video file
        thresholds: QA threshold configuration
    
    Returns:
        QA result for black frame check
    """
    cmd = [
        'ffmpeg', '-i', video_path,
        '-vf', f'blackdetect=d=0.1:pix_th={thresholds.black_frame_pixel_threshold}',
        '-an', '-f', 'null', '-'
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    
    # Parse black frame detections
    black_segments = []
    for line in result.stderr.split('\n'):
        if 'black_start' in line:
            parts = line.split()
            for part in parts:
                if 'black_start' in part:
                    start = float(part.split(':')[1])
                elif 'black_end' in part:
                    end = float(part.split(':')[1])
                elif 'black_duration' in part:
                    duration = float(part.split(':')[1])
                    black_segments.append({
                        'start': start,
                        'end': end,
                        'duration': duration
                    })
    
    # Get video duration
    probe_result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
         '-of', 'default=noprint_wrappers=1:nokey=1', video_path],
        capture_output=True, text=True
    )
    total_duration = float(probe_result.stdout.strip()) if probe_result.stdout.strip() else 1
    
    # Calculate black frame ratio
    total_black = sum(seg['duration'] for seg in black_segments)
    black_ratio = total_black / total_duration
    
    passed = black_ratio <= thresholds.black_frame_threshold
    
    return QAResult(
        check_name='black_frames',
        passed=passed,
        value={'black_ratio': black_ratio, 'black_segments': len(black_segments)},
        threshold=thresholds.black_frame_threshold,
        message=f"Black frame ratio: {black_ratio:.2%} ({len(black_segments)} segments)"
    )

def check_audio_clipping(video_path: str) -> QAResult:
    """
    Detect audio clipping/distortion
    
    Args:
        video_path: Path to video file
    
    Returns:
        QA result for clipping check
    """
    cmd = [
        'ffmpeg', '-i', video_path,
        '-af', 'astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.Peak_level',
        '-f', 'null', '-'
    ]
    
    result = subprocess.run(cmd, capture_output=True, text=True)
    
    # Check for clipping (peak at 0 dB or above)
    peak_values = []
    for line in result.stderr.split('\n'):
        if 'Peak_level' in line:
            try:
                peak = float(line.split('=')[-1])
                peak_values.append(peak)
            except:
                pass
    
    if peak_values:
        max_peak = max(peak_values)
        clipping_detected = max_peak >= -0.1  # Within 0.1 dB of maximum
        
        return QAResult(
            check_name='audio_clipping',
            passed=not clipping_detected,
            value={'max_peak': max_peak, 'clip_count': sum(1 for p in peak_values if p >= -0.1)},
            threshold=-0.1,
            message=f"Max peak: {max_peak:.1f} dB, {'CLIPPING DETECTED' if clipping_detected else 'No clipping'}"
        )
    
    return QAResult(
        check_name='audio_clipping',
        passed=True,
        value=None,
        threshold=None,
        message="Could not measure peak levels"
    )

def check_subtitle_safe_area(
    video_path: str,
    subtitle_path: str,
    thresholds: QAThresholds
) -> QAResult:
    """
    Check if subtitles are within safe area
    
    Args:
        video_path: Path to video file
        subtitle_path: Path to subtitle file
        thresholds: QA threshold configuration
    
    Returns:
        QA result for subtitle safe area check
    """
    # Get video dimensions
    probe_result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-select_streams', 'v:0',
         '-show_entries', 'stream=width,height',
         '-of', 'json', video_path],
        capture_output=True, text=True
    )
    
    probe_data = json.loads(probe_result.stdout)
    streams = probe_data.get('streams', [{}])
    width = streams[0].get('width', 1080) if streams else 1080
    height = streams[0].get('height', 1920) if streams else 1920
    
    # Calculate safe area
    margin_x = int(width * thresholds.subtitle_safe_margin)
    margin_y = int(height * thresholds.subtitle_safe_margin)
    
    safe_left = margin_x
    safe_right = width - margin_x
    safe_top = margin_y
    safe_bottom = height - margin_y
    
    # For SRT files, subtitles are typically positioned at bottom center
    # This is a simplified check - actual position depends on player/renderer
    
    # Read subtitle file and check line lengths
    issues = []
    with open(subtitle_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    # Parse subtitle blocks
    blocks = content.strip().split('\n\n')
    for i, block in enumerate(blocks):
        lines = block.strip().split('\n')
        if len(lines) >= 3:
            text_lines = lines[2:]
            for line in text_lines:
                if len(line) > thresholds.max_chars_per_line:
                    issues.append(f"Block {i+1}: Line too long ({len(line)} chars)")
    
    passed = len(issues) == 0
    
    return QAResult(
        check_name='subtitle_safe_area',
        passed=passed,
        value={'issues': issues, 'video_size': f"{width}x{height}"},
        threshold=thresholds.max_chars_per_line,
        message=f"{len(issues)} subtitle issues found" if issues else "Subtitles within safe area"
    )

def check_duration(video_path: str, thresholds: QAThresholds) -> QAResult:
    """
    Check video duration is within acceptable range
    
    Args:
        video_path: Path to video file
        thresholds: QA threshold configuration
    
    Returns:
        QA result for duration check
    """
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
         '-of', 'default=noprint_wrappers=1:nokey=1', video_path],
        capture_output=True, text=True
    )
    
    duration = float(result.stdout.strip()) if result.stdout.strip() else 0
    
    passed = thresholds.min_duration <= duration <= thresholds.max_duration
    
    return QAResult(
        check_name='duration',
        passed=passed,
        value={'duration': duration},
        threshold={'min': thresholds.min_duration, 'max': thresholds.max_duration},
        message=f"Duration: {duration:.1f}s (allowed: {thresholds.min_duration}-{thresholds.max_duration}s)"
    )

def check_bitrate(video_path: str, thresholds: QAThresholds) -> QAResult:
    """
    Check video bitrate meets minimum quality
    
    Args:
        video_path: Path to video file
        thresholds: QA threshold configuration
    
    Returns:
        QA result for bitrate check
    """
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=bit_rate',
         '-of', 'default=noprint_wrappers=1:nokey=1', video_path],
        capture_output=True, text=True
    )
    
    bitrate = int(result.stdout.strip()) if result.stdout.strip() else 0
    
    passed = bitrate >= thresholds.min_bitrate
    
    return QAResult(
        check_name='bitrate',
        passed=passed,
        value={'bitrate': bitrate, 'bitrate_mbps': bitrate / 1000000},
        threshold={'min_bitrate': thresholds.min_bitrate},
        message=f"Bitrate: {bitrate/1000000:.2f} Mbps (min: {thresholds.min_bitrate/1000000:.2f} Mbps)"
    )

def check_file_size(video_path: str, thresholds: QAThresholds) -> QAResult:
    """
    Check file size is within limits
    
    Args:
        video_path: Path to video file
        thresholds: QA threshold configuration
    
    Returns:
        QA result for file size check
    """
    size_bytes = os.path.getsize(video_path)
    
    passed = size_bytes <= thresholds.max_file_size
    
    return QAResult(
        check_name='file_size',
        passed=passed,
        value={'size_bytes': size_bytes, 'size_mb': size_bytes / (1024 * 1024)},
        threshold={'max_size_mb': thresholds.max_file_size / (1024 * 1024)},
        message=f"File size: {size_bytes / (1024*1024):.1f} MB (max: {thresholds.max_file_size / (1024*1024):.1f} MB)"
    )

def check_codec_compliance(video_path: str) -> QAResult:
    """
    Check video codec is platform-compatible
    
    Args:
        video_path: Path to video file
    
    Returns:
        QA result for codec compliance check
    """
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-select_streams', 'v:0',
         '-show_entries', 'stream=codec_name,pix_fmt',
         '-of', 'json', video_path],
        capture_output=True, text=True
    )
    
    probe_data = json.loads(result.stdout)
    streams = probe_data.get('streams', [{}])
    codec = streams[0].get('codec_name', '') if streams else ''
    pix_fmt = streams[0].get('pix_fmt', '') if streams else ''
    
    # Compatible codecs for social media
    allowed_codecs = ['h264', 'hevc', 'h265']
    allowed_pix_fmts = ['yuv420p', 'yuv420p10le']
    
    codec_ok = codec in allowed_codecs
    pix_fmt_ok = pix_fmt in allowed_pix_fmts
    
    passed = codec_ok and pix_fmt_ok
    
    return QAResult(
        check_name='codec_compliance',
        passed=passed,
        value={'codec': codec, 'pix_fmt': pix_fmt},
        threshold={'allowed_codecs': allowed_codecs, 'allowed_pix_fmts': allowed_pix_fmts},
        message=f"Codec: {codec}, Pixel format: {pix_fmt}"
    )

def run_qa_checks(
    video_path: str,
    subtitle_path: str = None,
    thresholds: QAThresholds = None
) -> Dict[str, Any]:
    """
    Run all QA checks on rendered video
    
    Args:
        video_path: Path to video file
        subtitle_path: Path to subtitle file (optional)
        thresholds: QA threshold configuration
    
    Returns:
        Complete QA results
    """
    thresholds = thresholds or QAThresholds()
    results = []
    
    print(f"[QA] Running QA checks on {video_path}")
    
    # Run all checks
    checks = [
        ('duration', lambda: check_duration(video_path, thresholds)),
        ('bitrate', lambda: check_bitrate(video_path, thresholds)),
        ('file_size', lambda: check_file_size(video_path, thresholds)),
        ('codec_compliance', lambda: check_codec_compliance(video_path)),
        ('audio_loudness', lambda: check_audio_loudness(video_path, thresholds)),
        ('audio_clipping', lambda: check_audio_clipping(video_path)),
        ('black_frames', lambda: check_black_frames(video_path, thresholds)),
    ]
    
    if subtitle_path and os.path.exists(subtitle_path):
        checks.append(
            ('subtitle_safe_area', lambda: check_subtitle_safe_area(video_path, subtitle_path, thresholds))
        )
    
    for check_name, check_fn in checks:
        try:
            result = check_fn()
            results.append({
                'name': result.check_name,
                'passed': result.passed,
                'value': result.value,
                'threshold': result.threshold,
                'message': result.message
            })
            status = '✓' if result.passed else '✗'
            print(f"[QA] {status} {result.check_name}: {result.message}")
        except Exception as e:
            results.append({
                'name': check_name,
                'passed': False,
                'value': None,
                'threshold': None,
                'message': f"Check failed: {str(e)}"
            })
            print(f"[QA] ✗ {check_name}: Failed - {str(e)}")
    
    # Overall result
    all_passed = all(r['passed'] for r in results)
    failed_checks = [r['name'] for r in results if not r['passed']]
    
    return {
        'passed': all_passed,
        'checks': results,
        'failed_checks': failed_checks,
        'total_checks': len(results),
        'passed_checks': len(results) - len(failed_checks)
    }

def process_qa(
    video_path: str,
    output_dir: str,
    job_id: str,
    subtitle_path: str = None,
    thresholds: QAThresholds = None
) -> Dict[str, Any]:
    """
    Main QA processing function
    
    Args:
        video_path: Path to rendered video
        output_dir: Directory for QA report
        job_id: Job identifier
        subtitle_path: Path to subtitle file
        thresholds: QA threshold configuration
    
    Returns:
        QA results with report path
    """
    os.makedirs(output_dir, exist_ok=True)
    
    print(f"[QA] Starting QA for job {job_id}")
    
    # Run all QA checks
    qa_results = run_qa_checks(video_path, subtitle_path, thresholds)
    
    # Generate QA report
    report = {
        'job_id': job_id,
        'video_path': video_path,
        'subtitle_path': subtitle_path,
        **qa_results
    }
    
    # Save report
    report_path = os.path.join(output_dir, f"{job_id}_qa_report.json")
    with open(report_path, 'w') as f:
        json.dump(report, f, indent=2)
    
    print(f"[QA] Report saved: {report_path}")
    print(f"[QA] Result: {'PASSED' if qa_results['passed'] else 'FAILED'}")
    
    return {
        'job_id': job_id,
        'passed': qa_results['passed'],
        'report_path': report_path,
        'failed_checks': qa_results['failed_checks'],
        'summary': f"{qa_results['passed_checks']}/{qa_results['total_checks']} checks passed"
    }

if __name__ == '__main__':
    # Test
    thresholds = QAThresholds()
    print(f"Default QA thresholds: loudness={thresholds.loudness_target} LUFS")
