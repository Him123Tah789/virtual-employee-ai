"""
Script Generation Module
AI-powered Turkish script generation for product videos
"""

import os
import json
from typing import Dict, Any, List, Optional
from dataclasses import dataclass

@dataclass
class ScriptConfig:
    language: str = 'tr'  # Turkish
    max_duration: int = 60  # seconds
    tone: str = 'professional'  # professional, casual, enthusiastic
    style: str = 'product_showcase'  # product_showcase, testimonial, how_to, promo
    include_cta: bool = True
    brand_name: str = ''

@dataclass
class ScriptSegment:
    index: int
    text: str
    type: str  # hook, benefit, feature, social_proof, cta
    estimated_duration: float

def estimate_speech_duration(text: str, wpm: int = 150) -> float:
    """Estimate speech duration in seconds"""
    words = len(text.split())
    return (words / wpm) * 60

def generate_script_with_openai(
    product_info: Dict[str, Any],
    config: ScriptConfig = None
) -> Dict[str, Any]:
    """
    Generate Turkish product script using OpenAI
    
    Args:
        product_info: Product details (name, description, features, benefits, price)
        config: Script configuration
    
    Returns:
        Generated script with segments
    """
    from openai import OpenAI
    
    config = config or ScriptConfig()
    client = OpenAI(api_key=os.getenv('OPENAI_API_KEY'))
    
    # Build prompt
    prompt = f"""
    Sen profesyonel bir Türkçe reklam metin yazarısın. Aşağıdaki ürün için {config.max_duration} saniyelik bir video reklamı scripti yaz.
    
    Ürün Bilgileri:
    - İsim: {product_info.get('name', 'Ürün')}
    - Açıklama: {product_info.get('description', '')}
    - Özellikler: {', '.join(product_info.get('features', []))}
    - Faydalar: {', '.join(product_info.get('benefits', []))}
    - Fiyat: {product_info.get('price', '')}
    
    Script Gereksinimleri:
    - Dil: Türkçe
    - Ton: {config.tone}
    - Stil: {config.style}
    - Marka: {config.brand_name or 'belirtilmemiş'}
    
    Yapı:
    1. Hook (dikkat çekici açılış) - 5 saniye
    2. Problem/Fayda - 10 saniye  
    3. Ürün özellikleri - 15 saniye
    4. Sosyal kanıt veya güven unsuru - 10 saniye
    5. Call to Action - 5 saniye
    
    Her segment için JSON formatında döndür:
    {{
        "segments": [
            {{"type": "hook", "text": "...", "duration": 5}},
            {{"type": "benefit", "text": "...", "duration": 10}},
            {{"type": "feature", "text": "...", "duration": 15}},
            {{"type": "social_proof", "text": "...", "duration": 10}},
            {{"type": "cta", "text": "...", "duration": 5}}
        ],
        "full_script": "tüm script tek parça"
    }}
    """
    
    response = client.chat.completions.create(
        model="gpt-4",
        messages=[
            {"role": "system", "content": "Sen profesyonel bir Türkçe reklam scripti yazarısın. JSON formatında yanıt ver."},
            {"role": "user", "content": prompt}
        ],
        temperature=0.7,
        response_format={"type": "json_object"}
    )
    
    result = json.loads(response.choices[0].message.content)
    
    # Process segments
    segments = []
    for i, seg in enumerate(result.get('segments', [])):
        segments.append(ScriptSegment(
            index=i,
            text=seg.get('text', ''),
            type=seg.get('type', 'content'),
            estimated_duration=seg.get('duration', 10)
        ))
    
    # Calculate total duration
    total_duration = sum(s.estimated_duration for s in segments)
    
    return {
        'full_script': result.get('full_script', ''),
        'segments': [
            {
                'index': s.index,
                'text': s.text,
                'type': s.type,
                'estimated_duration': s.estimated_duration
            }
            for s in segments
        ],
        'total_duration': total_duration,
        'language': config.language,
        'config': {
            'tone': config.tone,
            'style': config.style,
            'brand': config.brand_name
        }
    }

def generate_script_with_anthropic(
    product_info: Dict[str, Any],
    config: ScriptConfig = None
) -> Dict[str, Any]:
    """
    Generate Turkish product script using Anthropic Claude
    
    Args:
        product_info: Product details
        config: Script configuration
    
    Returns:
        Generated script with segments
    """
    import anthropic
    
    config = config or ScriptConfig()
    client = anthropic.Anthropic(api_key=os.getenv('ANTHROPIC_API_KEY'))
    
    prompt = f"""
    Türkçe bir ürün tanıtım videosu için {config.max_duration} saniyelik script yaz.
    
    Ürün: {product_info.get('name', 'Ürün')}
    Açıklama: {product_info.get('description', '')}
    Özellikler: {', '.join(product_info.get('features', []))}
    
    JSON formatında yanıt ver:
    {{
        "segments": [
            {{"type": "hook", "text": "dikkat çekici açılış", "duration": 5}},
            {{"type": "benefit", "text": "fayda açıklaması", "duration": 15}},
            {{"type": "feature", "text": "özellik tanıtımı", "duration": 15}},
            {{"type": "cta", "text": "aksiyon çağrısı", "duration": 5}}
        ],
        "full_script": "tüm script"
    }}
    """
    
    message = client.messages.create(
        model="claude-3-sonnet-20240229",
        max_tokens=1024,
        messages=[
            {"role": "user", "content": prompt}
        ]
    )
    
    # Extract JSON from response
    response_text = message.content[0].text
    
    # Find JSON in response
    import re
    json_match = re.search(r'\{[\s\S]*\}', response_text)
    if json_match:
        result = json.loads(json_match.group())
    else:
        result = {'full_script': response_text, 'segments': []}
    
    return {
        'full_script': result.get('full_script', ''),
        'segments': result.get('segments', []),
        'total_duration': sum(s.get('duration', 10) for s in result.get('segments', [])),
        'language': config.language
    }

def generate_script_template(
    product_info: Dict[str, Any],
    config: ScriptConfig = None
) -> Dict[str, Any]:
    """
    Generate script using templates (no AI)
    
    Args:
        product_info: Product details
        config: Script configuration
    
    Returns:
        Template-based script
    """
    config = config or ScriptConfig()
    
    name = product_info.get('name', 'Bu ürün')
    features = product_info.get('features', ['kaliteli', 'dayanıklı', 'şık'])
    benefits = product_info.get('benefits', ['hayatınızı kolaylaştırır'])
    price = product_info.get('price', '')
    
    # Turkish script templates
    templates = {
        'product_showcase': {
            'hook': [
                f"Dikkat! {name} ile tanışın!",
                f"{name} hayatınızı değiştirecek!",
                f"Bu videoyu sonuna kadar izleyin, {name}'ı keşfedin!"
            ],
            'benefit': [
                f"{benefits[0] if benefits else 'Size büyük fayda sağlayacak'}. "
                f"Artık {', '.join(features[:2])} bir ürüne sahip olabilirsiniz.",
            ],
            'feature': [
                f"{name} özellikleri: {', '.join(features)}. "
                f"Her detayı sizin için düşünüldü."
            ],
            'social_proof': [
                "Binlerce müşterimiz memnuniyetle kullanıyor.",
                "En çok tercih edilen ürünlerimizden biri.",
            ],
            'cta': [
                f"Hemen sipariş verin! {price}",
                "Linke tıklayın ve siparişinizi verin!",
                "Stoklar sınırlı, acele edin!"
            ]
        }
    }
    
    style = config.style if config.style in templates else 'product_showcase'
    template = templates[style]
    
    import random
    
    segments = [
        ScriptSegment(0, random.choice(template['hook']), 'hook', 5),
        ScriptSegment(1, random.choice(template['benefit']), 'benefit', 15),
        ScriptSegment(2, random.choice(template['feature']), 'feature', 15),
        ScriptSegment(3, random.choice(template['social_proof']), 'social_proof', 10),
        ScriptSegment(4, random.choice(template['cta']), 'cta', 5),
    ]
    
    full_script = ' '.join(s.text for s in segments)
    
    return {
        'full_script': full_script,
        'segments': [
            {'index': s.index, 'text': s.text, 'type': s.type, 'estimated_duration': s.estimated_duration}
            for s in segments
        ],
        'total_duration': sum(s.estimated_duration for s in segments),
        'language': 'tr',
        'template_based': True
    }

def generate_script(
    product_info: Dict[str, Any],
    config: ScriptConfig = None,
    provider: str = 'openai'
) -> Dict[str, Any]:
    """
    Generate product script using specified provider
    
    Args:
        product_info: Product details
        config: Script configuration
        provider: AI provider ('openai', 'anthropic', 'template')
    
    Returns:
        Generated script
    """
    config = config or ScriptConfig()
    
    providers = {
        'openai': generate_script_with_openai,
        'anthropic': generate_script_with_anthropic,
        'template': generate_script_template
    }
    
    generator = providers.get(provider, generate_script_template)
    
    try:
        return generator(product_info, config)
    except Exception as e:
        # Fallback to template
        print(f"AI generation failed ({e}), using template")
        return generate_script_template(product_info, config)

def validate_script(script: Dict[str, Any]) -> Dict[str, Any]:
    """
    Validate generated script
    
    Args:
        script: Generated script
    
    Returns:
        Validation result
    """
    issues = []
    
    full_text = script.get('full_script', '')
    segments = script.get('segments', [])
    total_duration = script.get('total_duration', 0)
    
    # Check minimum content
    if len(full_text) < 50:
        issues.append("Script too short (minimum 50 characters)")
    
    # Check maximum duration
    if total_duration > 180:
        issues.append(f"Script too long ({total_duration}s, max 180s)")
    
    # Check segments
    if len(segments) < 2:
        issues.append("Script needs at least 2 segments")
    
    # Check for CTA
    has_cta = any(s.get('type') == 'cta' for s in segments)
    if not has_cta:
        issues.append("Script missing call-to-action")
    
    # Check estimated read time
    word_count = len(full_text.split())
    estimated_wpm = word_count / (total_duration / 60) if total_duration > 0 else 0
    
    if estimated_wpm > 200:
        issues.append(f"Speaking rate too fast ({estimated_wpm:.0f} WPM)")
    
    return {
        'valid': len(issues) == 0,
        'issues': issues,
        'word_count': word_count,
        'estimated_wpm': estimated_wpm,
        'total_duration': total_duration,
        'segment_count': len(segments)
    }

if __name__ == '__main__':
    # Test template generation
    product = {
        'name': 'Akıllı Saat Pro',
        'description': 'Hayatınızı kolaylaştıran akıllı saat',
        'features': ['Su geçirmez', 'GPS özellikli', '7 gün pil ömrü', 'Spor modları'],
        'benefits': ['Sağlığınızı takip edin', 'Bağlantıda kalın'],
        'price': '1299 TL'
    }
    
    config = ScriptConfig(
        max_duration=45,
        tone='enthusiastic',
        brand_name='TechStore'
    )
    
    result = generate_script(product, config, provider='template')
    print(json.dumps(result, ensure_ascii=False, indent=2))
    
    validation = validate_script(result)
    print(f"\nValidation: {validation}")
