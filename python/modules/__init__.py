"""
Video Processing Modules Package
"""

from .ingest import process_ingest, extract_metadata, validate_video
from .tts import generate_voiceover, generate_long_voiceover, get_provider as get_tts_provider
from .align import process_alignment, generate_srt, generate_vtt
from .render import process_render, RenderConfig, burn_subtitles
from .qa import process_qa, run_qa_checks, QAThresholds
from .export import process_export, export_all_presets, generate_thumbnail, EXPORT_PRESETS
from .storage import StorageClient, get_storage_client, upload_job_asset
from .script_gen import generate_script, ScriptConfig, validate_script

__all__ = [
    # Ingest
    'process_ingest',
    'extract_metadata',
    'validate_video',
    
    # TTS
    'generate_voiceover',
    'generate_long_voiceover',
    'get_tts_provider',
    
    # Align
    'process_alignment',
    'generate_srt',
    'generate_vtt',
    
    # Render
    'process_render',
    'RenderConfig',
    'burn_subtitles',
    
    # QA
    'process_qa',
    'run_qa_checks',
    'QAThresholds',
    
    # Export
    'process_export',
    'export_all_presets',
    'generate_thumbnail',
    'EXPORT_PRESETS',
    
    # Storage
    'StorageClient',
    'get_storage_client',
    'upload_job_asset',
    
    # Script
    'generate_script',
    'ScriptConfig',
    'validate_script',
]
