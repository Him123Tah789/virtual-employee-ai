"""
Main Worker
Video pipeline worker that processes jobs from queue
"""

import os
import sys
import json
import time
import redis
import signal
import logging
import tempfile
import traceback
from typing import Dict, Any, Optional
from datetime import datetime
from dataclasses import dataclass

# Add modules to path
sys.path.insert(0, os.path.dirname(__file__))

from modules.ingest import process_ingest
from modules.tts import generate_voiceover, generate_long_voiceover
from modules.align import process_alignment
from modules.render import process_render, RenderConfig
from modules.qa import process_qa, QAThresholds
from modules.export import process_export
from modules.storage import get_storage_client, upload_job_asset, download_job_asset, upload_job_manifest

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [%(levelname)s] %(name)s: %(message)s',
    handlers=[
        logging.StreamHandler(),
        logging.FileHandler('worker.log')
    ]
)
logger = logging.getLogger('worker')

@dataclass
class WorkerConfig:
    redis_url: str = 'redis://localhost:6379'
    queue_prefix: str = 'video.step'
    poll_interval: float = 1.0
    work_dir: str = '/tmp/video-work'
    max_retries: int = 3

class VideoWorker:
    """
    Main video processing worker
    Processes jobs from step-based queues
    """
    
    STEPS = [
        'ingest',
        'style-inference',
        'script',
        'tts',
        'align',
        'render',
        'export',
        'qa'
    ]
    
    def __init__(self, config: WorkerConfig = None):
        self.config = config or WorkerConfig(
            redis_url=os.getenv('REDIS_URL', 'redis://localhost:6379'),
            work_dir=os.getenv('WORK_DIR', '/tmp/video-work')
        )
        
        self.redis = redis.from_url(self.config.redis_url)
        self.storage = get_storage_client()
        self.running = True
        
        # Register signal handlers
        signal.signal(signal.SIGINT, self._shutdown)
        signal.signal(signal.SIGTERM, self._shutdown)
        
        os.makedirs(self.config.work_dir, exist_ok=True)
        
        logger.info(f"Worker initialized with work_dir: {self.config.work_dir}")
    
    def _shutdown(self, signum, frame):
        """Handle shutdown signal"""
        logger.info("Shutdown signal received")
        self.running = False
    
    def _get_queue_name(self, step: str) -> str:
        """Get queue name for step"""
        return f"{self.config.queue_prefix}.{step}"
    
    def _fetch_job(self, step: str) -> Optional[Dict[str, Any]]:
        """Fetch next job from queue"""
        queue = f"bull:{self._get_queue_name(step)}:wait"
        
        # BRPOPLPUSH to move job to active
        result = self.redis.brpoplpush(
            queue,
            f"bull:{self._get_queue_name(step)}:active",
            timeout=int(self.config.poll_interval)
        )
        
        if result:
            try:
                # Get job data
                job_key = f"bull:{self._get_queue_name(step)}:{result.decode()}"
                job_data = self.redis.hget(job_key, 'data')
                if job_data:
                    return {
                        'id': result.decode(),
                        'data': json.loads(job_data),
                        'key': job_key
                    }
            except Exception as e:
                logger.error(f"Error fetching job: {e}")
        
        return None
    
    def _complete_job(self, step: str, job: Dict, result: Dict):
        """Mark job as completed"""
        queue = self._get_queue_name(step)
        
        # Update job result
        self.redis.hset(job['key'], 'returnvalue', json.dumps(result))
        self.redis.hset(job['key'], 'finishedOn', int(time.time() * 1000))
        
        # Move from active to completed
        self.redis.lrem(f"bull:{queue}:active", 0, job['id'])
        self.redis.zadd(f"bull:{queue}:completed", {job['id']: time.time() * 1000})
        
        logger.info(f"[{step}] Job {job['id']} completed")
    
    def _fail_job(self, step: str, job: Dict, error: str):
        """Mark job as failed"""
        queue = self._get_queue_name(step)
        
        # Update job error
        self.redis.hset(job['key'], 'failedReason', error)
        self.redis.hset(job['key'], 'finishedOn', int(time.time() * 1000))
        
        # Move from active to failed
        self.redis.lrem(f"bull:{queue}:active", 0, job['id'])
        self.redis.zadd(f"bull:{queue}:failed", {job['id']: time.time() * 1000})
        
        logger.error(f"[{step}] Job {job['id']} failed: {error}")
    
    def _queue_next_step(self, current_step: str, job_data: Dict):
        """Queue next step in pipeline"""
        step_idx = self.STEPS.index(current_step)
        
        if step_idx < len(self.STEPS) - 1:
            next_step = self.STEPS[step_idx + 1]
            queue = self._get_queue_name(next_step)
            
            # Create job ID
            job_id = f"{job_data['job_id']}-{next_step}"
            
            # Add to queue
            self.redis.hset(
                f"bull:{queue}:{job_id}",
                mapping={
                    'data': json.dumps(job_data),
                    'timestamp': int(time.time() * 1000),
                    'delay': 0,
                    'priority': 0,
                    'attemptsMade': 0,
                    'opts': json.dumps({}),
                    'name': next_step
                }
            )
            self.redis.lpush(f"bull:{queue}:wait", job_id)
            
            logger.info(f"Queued next step: {next_step} for job {job_data['job_id']}")
    
    def process_ingest(self, job: Dict) -> Dict[str, Any]:
        """Process ingest step"""
        data = job['data']
        job_id = data['job_id']
        
        logger.info(f"[INGEST] Processing job {job_id}")
        
        # Create work directory for job
        work_dir = os.path.join(self.config.work_dir, job_id)
        os.makedirs(work_dir, exist_ok=True)
        
        # Download source video
        source_key = data.get('source_key')
        if source_key:
            local_input = os.path.join(work_dir, 'source.mp4')
            self.storage.download_file(source_key, local_input)
        else:
            local_input = data.get('source_path')
        
        # Process ingest
        result = process_ingest(local_input, work_dir, job_id)
        
        # Upload normalized video
        if result.get('normalized_path'):
            upload_result = upload_job_asset(
                self.storage, job_id,
                result['normalized_path'], 'work',
                'normalized.mp4'
            )
            result['normalized_key'] = upload_result['key']
        
        # Upload metadata
        metadata_path = os.path.join(work_dir, f'{job_id}_metadata.json')
        with open(metadata_path, 'w') as f:
            json.dump(result, f, indent=2)
        upload_job_asset(self.storage, job_id, metadata_path, 'work', 'ingest_metadata.json')
        
        return {
            'job_id': job_id,
            'step': 'ingest',
            **result
        }
    
    def process_script(self, job: Dict) -> Dict[str, Any]:
        """Process script generation step (uses external AI)"""
        data = job['data']
        job_id = data['job_id']
        
        logger.info(f"[SCRIPT] Processing job {job_id}")
        
        # Script is typically generated by the API layer
        # This step validates and formats the script
        script = data.get('script', '')
        
        if not script:
            # Generate placeholder Turkish script for demo
            script = (
                "Merhaba! Size harika bir ürün tanıtmak istiyoruz. "
                "Bu ürün hayatınızı kolaylaştıracak. "
                "Hemen sipariş verin ve avantajlardan yararlanın!"
            )
        
        # Split into segments
        import re
        sentences = re.split(r'(?<=[.!?])\s+', script)
        segments = [{'text': s, 'index': i} for i, s in enumerate(sentences)]
        
        work_dir = os.path.join(self.config.work_dir, job_id)
        os.makedirs(work_dir, exist_ok=True)
        
        script_path = os.path.join(work_dir, 'script.json')
        with open(script_path, 'w', encoding='utf-8') as f:
            json.dump({
                'full_script': script,
                'segments': segments,
                'language': 'tr'
            }, f, ensure_ascii=False, indent=2)
        
        upload_job_asset(self.storage, job_id, script_path, 'work', 'script.json')
        
        return {
            'job_id': job_id,
            'step': 'script',
            'script': script,
            'segments_count': len(segments),
            'script_key': f"work/{job_id}/script.json"
        }
    
    def process_tts(self, job: Dict) -> Dict[str, Any]:
        """Process TTS step"""
        data = job['data']
        job_id = data['job_id']
        
        logger.info(f"[TTS] Processing job {job_id}")
        
        work_dir = os.path.join(self.config.work_dir, job_id)
        os.makedirs(work_dir, exist_ok=True)
        
        # Get script
        script = data.get('script', '')
        if not script:
            # Download from storage
            script_path = download_job_asset(
                self.storage, job_id, 'work', 'script.json', work_dir
            )
            with open(script_path, 'r', encoding='utf-8') as f:
                script_data = json.load(f)
                script = script_data.get('full_script', '')
        
        # Generate voiceover
        audio_path = os.path.join(work_dir, f'{job_id}_voice.mp3')
        provider = data.get('tts_provider', os.getenv('TTS_PROVIDER', 'openai'))
        voice_id = data.get('voice_id')
        
        result = generate_long_voiceover(
            script, audio_path,
            provider=provider,
            voice_id=voice_id
        )
        
        # Upload audio
        upload_result = upload_job_asset(
            self.storage, job_id, audio_path, 'work', 'voiceover.mp3'
        )
        
        return {
            'job_id': job_id,
            'step': 'tts',
            'audio_key': upload_result['key'],
            **result
        }
    
    def process_align(self, job: Dict) -> Dict[str, Any]:
        """Process alignment step"""
        data = job['data']
        job_id = data['job_id']
        
        logger.info(f"[ALIGN] Processing job {job_id}")
        
        work_dir = os.path.join(self.config.work_dir, job_id)
        os.makedirs(work_dir, exist_ok=True)
        
        # Download audio
        audio_path = download_job_asset(
            self.storage, job_id, 'work', 'voiceover.mp3', work_dir
        )
        
        # Get script
        script_path = download_job_asset(
            self.storage, job_id, 'work', 'script.json', work_dir
        )
        with open(script_path, 'r', encoding='utf-8') as f:
            script_data = json.load(f)
            script = script_data.get('full_script', '')
        
        # Process alignment
        result = process_alignment(audio_path, script, work_dir, job_id)
        
        # Upload subtitles
        upload_job_asset(self.storage, job_id, result['srt_path'], 'work', f'{job_id}.srt')
        upload_job_asset(self.storage, job_id, result['vtt_path'], 'work', f'{job_id}.vtt')
        upload_job_asset(self.storage, job_id, result['json_path'], 'work', f'{job_id}_words.json')
        
        return {
            'job_id': job_id,
            'step': 'align',
            'srt_key': f"work/{job_id}/{job_id}.srt",
            'vtt_key': f"work/{job_id}/{job_id}.vtt",
            **result
        }
    
    def process_render(self, job: Dict) -> Dict[str, Any]:
        """Process render step"""
        data = job['data']
        job_id = data['job_id']
        
        logger.info(f"[RENDER] Processing job {job_id}")
        
        work_dir = os.path.join(self.config.work_dir, job_id)
        output_dir = os.path.join(work_dir, 'output')
        os.makedirs(output_dir, exist_ok=True)
        
        # Download required files
        video_path = download_job_asset(
            self.storage, job_id, 'work', 'normalized.mp4', work_dir
        )
        audio_path = download_job_asset(
            self.storage, job_id, 'work', 'voiceover.mp3', work_dir
        )
        subtitle_path = download_job_asset(
            self.storage, job_id, 'work', f'{job_id}.srt', work_dir
        )
        
        # Get template config
        template = data.get('template', {})
        
        # Render config
        config = RenderConfig(
            width=data.get('width', 1080),
            height=data.get('height', 1920),
            fps=data.get('fps', 30)
        )
        
        # Process render
        result = process_render(
            video_path, audio_path, subtitle_path,
            output_dir, job_id, template, config
        )
        
        # Upload rendered video
        upload_result = upload_job_asset(
            self.storage, job_id, result['output_path'], 'work', 'rendered.mp4'
        )
        
        return {
            'job_id': job_id,
            'step': 'render',
            'rendered_key': upload_result['key'],
            **result
        }
    
    def process_export(self, job: Dict) -> Dict[str, Any]:
        """Process export step"""
        data = job['data']
        job_id = data['job_id']
        
        logger.info(f"[EXPORT] Processing job {job_id}")
        
        work_dir = os.path.join(self.config.work_dir, job_id)
        output_dir = os.path.join(work_dir, 'exports')
        os.makedirs(output_dir, exist_ok=True)
        
        # Download rendered video
        video_path = download_job_asset(
            self.storage, job_id, 'work', 'rendered.mp4', work_dir
        )
        
        # Get export presets
        presets = data.get('export_presets', ['tiktok', 'instagram_feed', 'youtube'])
        
        # Process exports
        result = process_export(video_path, output_dir, job_id, presets)
        
        # Upload all exports
        export_keys = []
        for export in result.get('exports', []):
            if export.get('success') and export.get('output_path'):
                upload_result = upload_job_asset(
                    self.storage, job_id,
                    export['output_path'], 'outputs',
                    os.path.basename(export['output_path'])
                )
                export_keys.append({
                    'preset': export['preset'],
                    'key': upload_result['key']
                })
        
        # Upload thumbnails
        thumbnail_keys = []
        for thumb in result.get('thumbnails', []):
            if thumb.get('output_path'):
                upload_result = upload_job_asset(
                    self.storage, job_id,
                    thumb['output_path'], 'thumbnails',
                    os.path.basename(thumb['output_path'])
                )
                thumbnail_keys.append({
                    'type': thumb['type'],
                    'key': upload_result['key']
                })
        
        return {
            'job_id': job_id,
            'step': 'export',
            'export_keys': export_keys,
            'thumbnail_keys': thumbnail_keys,
            **result
        }
    
    def process_qa(self, job: Dict) -> Dict[str, Any]:
        """Process QA step"""
        data = job['data']
        job_id = data['job_id']
        
        logger.info(f"[QA] Processing job {job_id}")
        
        work_dir = os.path.join(self.config.work_dir, job_id)
        os.makedirs(work_dir, exist_ok=True)
        
        # Download rendered video
        video_path = download_job_asset(
            self.storage, job_id, 'work', 'rendered.mp4', work_dir
        )
        
        # Download subtitles
        try:
            subtitle_path = download_job_asset(
                self.storage, job_id, 'work', f'{job_id}.srt', work_dir
            )
        except:
            subtitle_path = None
        
        # QA thresholds
        thresholds = QAThresholds()
        
        # Process QA
        result = process_qa(video_path, work_dir, job_id, subtitle_path, thresholds)
        
        # Upload QA report
        upload_job_asset(
            self.storage, job_id,
            result['report_path'], 'manifests',
            f'{job_id}_qa_report.json'
        )
        
        # Generate final manifest
        manifest = {
            'job_id': job_id,
            'completed_at': datetime.utcnow().isoformat(),
            'qa_passed': result['passed'],
            'qa_summary': result['summary'],
            'steps_completed': self.STEPS,
            'outputs': {
                'exports': data.get('export_keys', []),
                'thumbnails': data.get('thumbnail_keys', [])
            }
        }
        upload_job_manifest(self.storage, job_id, manifest)
        
        return {
            'job_id': job_id,
            'step': 'qa',
            'manifest_key': f"manifests/{job_id}/manifest.json",
            **result
        }
    
    def process_job(self, step: str, job: Dict):
        """Process a job for given step"""
        job_data = job['data']
        job_id = job_data.get('job_id', 'unknown')
        
        try:
            logger.info(f"Processing {step} for job {job_id}")
            
            # Route to appropriate handler
            handlers = {
                'ingest': self.process_ingest,
                'script': self.process_script,
                'tts': self.process_tts,
                'align': self.process_align,
                'render': self.process_render,
                'export': self.process_export,
                'qa': self.process_qa
            }
            
            handler = handlers.get(step)
            if not handler:
                raise ValueError(f"Unknown step: {step}")
            
            # Execute step
            result = handler(job)
            
            # Mark completed
            self._complete_job(step, job, result)
            
            # Merge result data for next step
            job_data.update(result)
            
            # Queue next step
            if result.get('passed', True) or step != 'qa':
                self._queue_next_step(step, job_data)
            
        except Exception as e:
            logger.error(f"Error processing {step}: {traceback.format_exc()}")
            self._fail_job(step, job, str(e))
    
    def run(self, steps: list = None):
        """Main worker loop"""
        steps = steps or self.STEPS
        
        logger.info(f"Worker starting, listening on steps: {steps}")
        
        while self.running:
            job_found = False
            
            for step in steps:
                if not self.running:
                    break
                
                job = self._fetch_job(step)
                if job:
                    job_found = True
                    self.process_job(step, job)
                    break
            
            if not job_found:
                time.sleep(self.config.poll_interval)
        
        logger.info("Worker stopped")

def main():
    """Entry point"""
    import argparse
    
    parser = argparse.ArgumentParser(description='Video Pipeline Worker')
    parser.add_argument('--steps', nargs='+', help='Steps to process')
    parser.add_argument('--redis', default=os.getenv('REDIS_URL', 'redis://localhost:6379'),
                       help='Redis URL')
    parser.add_argument('--work-dir', default='/tmp/video-work',
                       help='Work directory')
    
    args = parser.parse_args()
    
    config = WorkerConfig(
        redis_url=args.redis,
        work_dir=args.work_dir
    )
    
    worker = VideoWorker(config)
    worker.run(args.steps)

if __name__ == '__main__':
    main()
