"""
TTS Module
Turkish Text-to-Speech generation with multiple providers
"""

import os
import io
import requests
from typing import Dict, Any, Optional
from dataclasses import dataclass
import tempfile

@dataclass
class VoiceConfig:
    provider: str
    voice_id: str
    speed: float = 1.0
    pitch: float = 1.0
    language: str = 'tr-TR'

# Provider configurations
PROVIDER_VOICES = {
    'elevenlabs': {
        'default': 'pNInz6obpgDQGcFmaJgB',  # Adam
        'female': '21m00Tcm4TlvDq8ikWAM',   # Rachel
        'male': 'VR6AewLTigWG4xSOukaG'      # Arnold Turkish
    },
    'azure': {
        'default': 'tr-TR-AhmetNeural',
        'female': 'tr-TR-EmelNeural',
        'male': 'tr-TR-AhmetNeural'
    },
    'google': {
        'default': 'tr-TR-Wavenet-E',
        'female': 'tr-TR-Wavenet-C',
        'male': 'tr-TR-Wavenet-E'
    },
    'openai': {
        'default': 'nova',
        'female': 'nova',
        'male': 'onyx'
    }
}

class TTSProvider:
    """Base TTS provider interface"""
    
    def generate(self, text: str, config: VoiceConfig) -> bytes:
        raise NotImplementedError

class ElevenLabsTTS(TTSProvider):
    """ElevenLabs TTS provider"""
    
    def __init__(self, api_key: str):
        self.api_key = api_key
        self.base_url = "https://api.elevenlabs.io/v1"
    
    def generate(self, text: str, config: VoiceConfig) -> bytes:
        url = f"{self.base_url}/text-to-speech/{config.voice_id}"
        
        headers = {
            "Accept": "audio/mpeg",
            "Content-Type": "application/json",
            "xi-api-key": self.api_key
        }
        
        data = {
            "text": text,
            "model_id": "eleven_multilingual_v2",
            "voice_settings": {
                "stability": 0.5,
                "similarity_boost": 0.8,
                "style": 0.0,
                "use_speaker_boost": True
            }
        }
        
        response = requests.post(url, json=data, headers=headers)
        response.raise_for_status()
        
        return response.content

class AzureTTS(TTSProvider):
    """Azure Cognitive Services TTS provider"""
    
    def __init__(self, api_key: str, region: str = 'westeurope'):
        self.api_key = api_key
        self.region = region
        self.token_url = f"https://{region}.api.cognitive.microsoft.com/sts/v1.0/issueToken"
        self.tts_url = f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
    
    def _get_token(self) -> str:
        headers = {'Ocp-Apim-Subscription-Key': self.api_key}
        response = requests.post(self.token_url, headers=headers)
        response.raise_for_status()
        return response.text
    
    def generate(self, text: str, config: VoiceConfig) -> bytes:
        token = self._get_token()
        
        ssml = f"""
        <speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='{config.language}'>
            <voice name='{config.voice_id}'>
                <prosody rate='{config.speed}' pitch='{config.pitch}'>
                    {text}
                </prosody>
            </voice>
        </speak>
        """
        
        headers = {
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3'
        }
        
        response = requests.post(self.tts_url, headers=headers, data=ssml.encode('utf-8'))
        response.raise_for_status()
        
        return response.content

class GoogleTTS(TTSProvider):
    """Google Cloud TTS provider"""
    
    def __init__(self, credentials_path: str = None):
        from google.cloud import texttospeech
        self.client = texttospeech.TextToSpeechClient()
    
    def generate(self, text: str, config: VoiceConfig) -> bytes:
        from google.cloud import texttospeech
        
        synthesis_input = texttospeech.SynthesisInput(text=text)
        
        voice = texttospeech.VoiceSelectionParams(
            language_code=config.language,
            name=config.voice_id
        )
        
        audio_config = texttospeech.AudioConfig(
            audio_encoding=texttospeech.AudioEncoding.MP3,
            speaking_rate=config.speed,
            pitch=config.pitch
        )
        
        response = self.client.synthesize_speech(
            input=synthesis_input,
            voice=voice,
            audio_config=audio_config
        )
        
        return response.audio_content

class OpenAITTS(TTSProvider):
    """OpenAI TTS provider"""
    
    def __init__(self, api_key: str):
        from openai import OpenAI
        self.client = OpenAI(api_key=api_key)
    
    def generate(self, text: str, config: VoiceConfig) -> bytes:
        response = self.client.audio.speech.create(
            model="tts-1-hd",
            voice=config.voice_id,
            input=text,
            speed=config.speed
        )
        
        return response.content

def get_provider(provider_name: str) -> TTSProvider:
    """Factory function to get TTS provider"""
    providers = {
        'elevenlabs': lambda: ElevenLabsTTS(os.getenv('ELEVENLABS_API_KEY')),
        'azure': lambda: AzureTTS(os.getenv('AZURE_SPEECH_KEY'), os.getenv('AZURE_SPEECH_REGION', 'westeurope')),
        'google': lambda: GoogleTTS(),
        'openai': lambda: OpenAITTS(os.getenv('OPENAI_API_KEY'))
    }
    
    if provider_name not in providers:
        raise ValueError(f"Unknown TTS provider: {provider_name}")
    
    return providers[provider_name]()

def generate_voiceover(
    text: str,
    output_path: str,
    provider: str = 'elevenlabs',
    voice_id: Optional[str] = None,
    speed: float = 1.0,
    language: str = 'tr-TR'
) -> Dict[str, Any]:
    """
    Generate Turkish voiceover from text
    
    Args:
        text: Script text to convert to speech
        output_path: Path to save audio file
        provider: TTS provider (elevenlabs, azure, google, openai)
        voice_id: Specific voice ID, or uses provider default
        speed: Speech rate multiplier
        language: Language code
    
    Returns:
        Metadata about generated audio
    """
    # Get voice ID
    if not voice_id:
        voice_id = PROVIDER_VOICES.get(provider, {}).get('default', 'default')
    
    config = VoiceConfig(
        provider=provider,
        voice_id=voice_id,
        speed=speed,
        language=language
    )
    
    # Generate audio
    tts_provider = get_provider(provider)
    audio_data = tts_provider.generate(text, config)
    
    # Save to file
    with open(output_path, 'wb') as f:
        f.write(audio_data)
    
    # Get audio duration
    import subprocess
    result = subprocess.run(
        ['ffprobe', '-v', 'quiet', '-show_entries', 'format=duration',
         '-of', 'default=noprint_wrappers=1:nokey=1', output_path],
        capture_output=True, text=True
    )
    duration = float(result.stdout.strip()) if result.stdout.strip() else 0
    
    return {
        'output_path': output_path,
        'provider': provider,
        'voice_id': voice_id,
        'speed': speed,
        'language': language,
        'duration': duration,
        'size_bytes': len(audio_data),
        'text_length': len(text)
    }

def segment_text_for_tts(text: str, max_chars: int = 500) -> list:
    """Split long text into segments for TTS"""
    import re
    
    sentences = re.split(r'(?<=[.!?])\s+', text)
    segments = []
    current_segment = ""
    
    for sentence in sentences:
        if len(current_segment) + len(sentence) <= max_chars:
            current_segment += sentence + " "
        else:
            if current_segment:
                segments.append(current_segment.strip())
            current_segment = sentence + " "
    
    if current_segment:
        segments.append(current_segment.strip())
    
    return segments

def generate_long_voiceover(
    text: str,
    output_path: str,
    provider: str = 'elevenlabs',
    **kwargs
) -> Dict[str, Any]:
    """Generate voiceover for long text by segmenting"""
    segments = segment_text_for_tts(text)
    
    if len(segments) <= 1:
        return generate_voiceover(text, output_path, provider, **kwargs)
    
    # Generate each segment
    temp_files = []
    total_duration = 0
    
    with tempfile.TemporaryDirectory() as temp_dir:
        for i, segment in enumerate(segments):
            temp_path = os.path.join(temp_dir, f"segment_{i}.mp3")
            result = generate_voiceover(segment, temp_path, provider, **kwargs)
            temp_files.append(temp_path)
            total_duration += result['duration']
        
        # Concatenate segments
        list_file = os.path.join(temp_dir, 'files.txt')
        with open(list_file, 'w') as f:
            for temp_path in temp_files:
                f.write(f"file '{temp_path}'\n")
        
        import subprocess
        subprocess.run([
            'ffmpeg', '-f', 'concat', '-safe', '0',
            '-i', list_file, '-c', 'copy', '-y', output_path
        ], capture_output=True)
    
    return {
        'output_path': output_path,
        'provider': provider,
        'segments': len(segments),
        'duration': total_duration,
        'text_length': len(text)
    }

if __name__ == '__main__':
    # Test
    text = "Merhaba! Bu harika ürünü sizlere tanıtmak istiyorum."
    result = generate_voiceover(text, 'test_voice.mp3', provider='openai')
    print(result)
