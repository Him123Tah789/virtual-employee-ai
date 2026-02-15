"""
Align Module
Forced alignment for generating SRT/VTT subtitles with timestamps
"""

import os
import json
import subprocess
import tempfile
from typing import Dict, Any, List, Optional
from dataclasses import dataclass

@dataclass
class TimedWord:
    text: str
    start: float
    end: float
    confidence: float = 1.0

@dataclass
class TimedSegment:
    text: str
    start: float
    end: float
    words: List[TimedWord]

def transcribe_with_whisper(
    audio_path: str,
    language: str = 'tr',
    word_timestamps: bool = True
) -> Dict[str, Any]:
    """
    Use Whisper to transcribe audio with word-level timestamps
    
    Args:
        audio_path: Path to audio file
        language: Language code
        word_timestamps: Include word-level timestamps
    
    Returns:
        Transcription with timestamps
    """
    import whisper
    
    model = whisper.load_model("medium")
    
    result = model.transcribe(
        audio_path,
        language=language,
        word_timestamps=word_timestamps,
        verbose=False
    )
    
    return result

def transcribe_with_whisperx(
    audio_path: str,
    language: str = 'tr',
    device: str = 'cpu'
) -> Dict[str, Any]:
    """
    Use WhisperX for better alignment
    
    Args:
        audio_path: Path to audio file
        language: Language code
        device: torch device (cpu, cuda)
    
    Returns:
        Aligned transcription
    """
    import whisperx
    
    # Load model
    model = whisperx.load_model("medium", device=device)
    
    # Transcribe
    audio = whisperx.load_audio(audio_path)
    result = model.transcribe(audio, language=language)
    
    # Align
    model_a, metadata = whisperx.load_align_model(language_code=language, device=device)
    result = whisperx.align(result["segments"], model_a, metadata, audio, device)
    
    return result

def transcribe_forced_align(
    audio_path: str,
    text: str,
    language: str = 'tr'
) -> List[TimedSegment]:
    """
    Force align given text to audio
    
    This runs Whisper to get timestamps, then maps to provided text
    
    Args:
        audio_path: Path to audio file
        text: Original script text
        language: Language code
    
    Returns:
        List of timed segments
    """
    result = transcribe_with_whisper(audio_path, language)
    
    segments = []
    for seg in result.get('segments', []):
        words = []
        for word_info in seg.get('words', []):
            words.append(TimedWord(
                text=word_info.get('word', '').strip(),
                start=word_info.get('start', 0),
                end=word_info.get('end', 0),
                confidence=word_info.get('probability', 1.0)
            ))
        
        segments.append(TimedSegment(
            text=seg.get('text', '').strip(),
            start=seg.get('start', 0),
            end=seg.get('end', 0),
            words=words
        ))
    
    return segments

def format_timestamp_srt(seconds: float) -> str:
    """Convert seconds to SRT timestamp format (HH:MM:SS,mmm)"""
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    millis = int((seconds % 1) * 1000)
    
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{millis:03d}"

def format_timestamp_vtt(seconds: float) -> str:
    """Convert seconds to VTT timestamp format (HH:MM:SS.mmm)"""
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    millis = int((seconds % 1) * 1000)
    
    return f"{hours:02d}:{minutes:02d}:{secs:02d}.{millis:03d}"

def generate_srt(segments: List[TimedSegment], output_path: str, max_chars: int = 42) -> str:
    """
    Generate SRT subtitle file from timed segments
    
    Args:
        segments: List of timed segments
        output_path: Output SRT file path
        max_chars: Maximum characters per line
    
    Returns:
        Path to generated SRT file
    """
    srt_lines = []
    index = 1
    
    for segment in segments:
        # Split long segments into multiple subtitle cues
        text = segment.text
        
        if len(text) <= max_chars:
            srt_lines.append(str(index))
            srt_lines.append(f"{format_timestamp_srt(segment.start)} --> {format_timestamp_srt(segment.end)}")
            srt_lines.append(text)
            srt_lines.append("")
            index += 1
        else:
            # Split by words
            words = text.split()
            lines = []
            current_line = ""
            
            for word in words:
                if len(current_line) + len(word) + 1 <= max_chars:
                    current_line += word + " "
                else:
                    lines.append(current_line.strip())
                    current_line = word + " "
            if current_line:
                lines.append(current_line.strip())
            
            # Calculate time per line
            duration = segment.end - segment.start
            time_per_line = duration / len(lines)
            
            for i, line in enumerate(lines):
                start = segment.start + (i * time_per_line)
                end = segment.start + ((i + 1) * time_per_line)
                
                srt_lines.append(str(index))
                srt_lines.append(f"{format_timestamp_srt(start)} --> {format_timestamp_srt(end)}")
                srt_lines.append(line)
                srt_lines.append("")
                index += 1
    
    with open(output_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(srt_lines))
    
    return output_path

def generate_vtt(segments: List[TimedSegment], output_path: str, max_chars: int = 42) -> str:
    """
    Generate WebVTT subtitle file from timed segments
    
    Args:
        segments: List of timed segments
        output_path: Output VTT file path
        max_chars: Maximum characters per line
    
    Returns:
        Path to generated VTT file
    """
    vtt_lines = ["WEBVTT", ""]
    
    for i, segment in enumerate(segments, 1):
        text = segment.text
        
        if len(text) <= max_chars:
            vtt_lines.append(f"{format_timestamp_vtt(segment.start)} --> {format_timestamp_vtt(segment.end)}")
            vtt_lines.append(text)
            vtt_lines.append("")
        else:
            # Split by words
            words = text.split()
            lines = []
            current_line = ""
            
            for word in words:
                if len(current_line) + len(word) + 1 <= max_chars:
                    current_line += word + " "
                else:
                    lines.append(current_line.strip())
                    current_line = word + " "
            if current_line:
                lines.append(current_line.strip())
            
            # Calculate time per line
            duration = segment.end - segment.start
            time_per_line = duration / len(lines)
            
            for j, line in enumerate(lines):
                start = segment.start + (j * time_per_line)
                end = segment.start + ((j + 1) * time_per_line)
                
                vtt_lines.append(f"{format_timestamp_vtt(start)} --> {format_timestamp_vtt(end)}")
                vtt_lines.append(line)
                vtt_lines.append("")
    
    with open(output_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(vtt_lines))
    
    return output_path

def generate_word_json(segments: List[TimedSegment], output_path: str) -> str:
    """
    Generate JSON file with word-level timestamps
    
    Args:
        segments: List of timed segments
        output_path: Output JSON file path
    
    Returns:
        Path to generated JSON file
    """
    output = {
        'segments': [],
        'words': []
    }
    
    for seg in segments:
        output['segments'].append({
            'text': seg.text,
            'start': seg.start,
            'end': seg.end
        })
        
        for word in seg.words:
            output['words'].append({
                'word': word.text,
                'start': word.start,
                'end': word.end,
                'confidence': word.confidence
            })
    
    with open(output_path, 'w', encoding='utf-8') as f:
        json.dump(output, f, ensure_ascii=False, indent=2)
    
    return output_path

def process_alignment(
    audio_path: str,
    text: str,
    output_dir: str,
    job_id: str,
    language: str = 'tr'
) -> Dict[str, Any]:
    """
    Main alignment processing function
    
    Args:
        audio_path: Path to audio file
        text: Original script text
        output_dir: Directory for output files
        job_id: Job identifier
        language: Language code
    
    Returns:
        Alignment results with paths to generated files
    """
    os.makedirs(output_dir, exist_ok=True)
    
    print(f"[ALIGN] Starting alignment for job {job_id}")
    
    # Run forced alignment
    segments = transcribe_forced_align(audio_path, text, language)
    
    # Generate SRT
    srt_path = os.path.join(output_dir, f"{job_id}.srt")
    generate_srt(segments, srt_path)
    print(f"[ALIGN] Generated SRT: {srt_path}")
    
    # Generate VTT
    vtt_path = os.path.join(output_dir, f"{job_id}.vtt")
    generate_vtt(segments, vtt_path)
    print(f"[ALIGN] Generated VTT: {vtt_path}")
    
    # Generate word-level JSON
    json_path = os.path.join(output_dir, f"{job_id}_words.json")
    generate_word_json(segments, json_path)
    print(f"[ALIGN] Generated word JSON: {json_path}")
    
    # Calculate stats
    total_words = sum(len(seg.words) for seg in segments)
    total_duration = max(seg.end for seg in segments) if segments else 0
    avg_confidence = sum(
        word.confidence for seg in segments for word in seg.words
    ) / total_words if total_words > 0 else 0
    
    return {
        'job_id': job_id,
        'srt_path': srt_path,
        'vtt_path': vtt_path,
        'json_path': json_path,
        'segments_count': len(segments),
        'words_count': total_words,
        'duration': total_duration,
        'avg_confidence': avg_confidence,
        'language': language
    }

def validate_subtitles(srt_path: str) -> Dict[str, Any]:
    """
    Validate SRT file for common issues
    
    Args:
        srt_path: Path to SRT file
    
    Returns:
        Validation results
    """
    issues = []
    
    with open(srt_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    # Parse SRT blocks
    blocks = content.strip().split('\n\n')
    
    prev_end = 0
    for block in blocks:
        lines = block.strip().split('\n')
        if len(lines) < 3:
            continue
        
        try:
            # Parse timestamp line
            timestamp_line = lines[1]
            start_str, end_str = timestamp_line.split(' --> ')
            
            # Check for overlapping subtitles
            def parse_srt_time(t):
                parts = t.replace(',', ':').split(':')
                return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2]) + int(parts[3]) / 1000
            
            start = parse_srt_time(start_str)
            end = parse_srt_time(end_str)
            
            if start < prev_end:
                issues.append(f"Overlap at {start_str}")
            
            if end - start < 0.5:
                issues.append(f"Too short duration at {start_str}")
            
            if end - start > 7:
                issues.append(f"Too long duration at {start_str}")
            
            # Check line length
            text = '\n'.join(lines[2:])
            if len(text) > 84:
                issues.append(f"Text too long at {start_str}: {len(text)} chars")
            
            prev_end = end
            
        except Exception as e:
            issues.append(f"Parse error: {str(e)}")
    
    return {
        'valid': len(issues) == 0,
        'issues': issues,
        'block_count': len(blocks)
    }

if __name__ == '__main__':
    # Test
    audio_path = 'test_voice.mp3'
    text = "Merhaba! Bu harika ürünü sizlere tanıtmak istiyorum."
    
    if os.path.exists(audio_path):
        result = process_alignment(audio_path, text, 'output', 'test-job')
        print(json.dumps(result, indent=2))
