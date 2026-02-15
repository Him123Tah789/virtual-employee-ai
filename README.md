# Virtual Employee AI - E-Commerce Video Production System

A production-grade, queue-based media factory for Turkish e-commerce video production. Automates video content creation with AI voiceovers, automated subtitles, multi-platform exports, and e-commerce integrations.

## 🏗️ Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         API Gateway                              │
│                    (Node.js + Express)                           │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐   │
│  │ /v1/jobs│ │/v1/assets│ │/v1/brands│ │/v1/agents│ │/v1/auth │   │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────┘   │
└────────────────────────────┬────────────────────────────────────┘
                             │
         ┌───────────────────┼───────────────────┐
         │                   │                   │
         ▼                   ▼                   ▼
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  PostgreSQL  │     │    Redis    │     │   S3/GCS    │
│   Database   │     │   Queues    │     │   Storage   │
└─────────────┘     └──────┬──────┘     └─────────────┘
                           │
        ┌──────────────────┼──────────────────┐
        │                  │                  │
        ▼                  ▼                  ▼
┌───────────────────────────────────────────────────────┐
│                  Video Pipeline Workers               │
│  ┌──────┐ ┌──────┐ ┌─────┐ ┌──────┐ ┌──────┐ ┌────┐ │
│  │Ingest│→│Script│→│ TTS │→│Align │→│Render│→│ QA │ │
│  └──────┘ └──────┘ └─────┘ └──────┘ └──────┘ └────┘ │
└───────────────────────────────────────────────────────┘
```

## 🚀 Features

### Video Production Pipeline
- **Ingest**: Video validation, normalization, metadata extraction
- **Script**: AI-powered Turkish script generation (GPT-4, Claude)
- **TTS**: Multi-provider voice synthesis (ElevenLabs, Azure, Google, OpenAI)
- **Align**: Whisper-based forced alignment for accurate subtitles
- **Render**: FFmpeg template rendering with overlays
- **QA**: Automated quality checks (loudness, black frames, clipping)
- **Export**: Multi-platform formats (TikTok, Instagram, YouTube)

### E-commerce Integrations
- Product research and winning product identification
- Competitor analysis with pricing monitoring
- AI-generated ad copy and creative briefs
- Shopify store structure extraction and recreation

## 📋 Tech Stack

| Component | Technology |
|-----------|------------|
| API Gateway | Node.js 18+, Express, Socket.IO |
| Database | PostgreSQL 16 |
| Queue | Redis + BullMQ |
| Storage | S3 / GCS / MinIO |
| Video Processing | Python 3.11, FFmpeg |
| Speech | Whisper, ElevenLabs, Azure TTS |
| Authentication | JWT + API Keys |
| Monitoring | Prometheus, Grafana |

## 🛠️ Installation

### Prerequisites
- Node.js 18+
- Python 3.11+
- Docker & Docker Compose
- FFmpeg
- PostgreSQL 16 (or Docker)

### Quick Start with Docker

```bash
# Clone repository
git clone https://github.com/your-repo/virtual-employee-ai.git
cd virtual-employee-ai

# Copy environment config
cp .env.example .env
# Edit .env with your API keys

# Start all services
docker-compose up -d

# Run database migrations
docker-compose --profile setup run migrate

# View logs
docker-compose logs -f api video-worker
```

### Local Development

```bash
# Install Node.js dependencies
npm install

# Install Python dependencies
cd python && pip install -r requirements.txt

# Start PostgreSQL and Redis (Docker)
docker-compose up -d postgres redis

# Run database migrations
npm run migrate

# Start API server
npm run dev

# Start Python worker (separate terminal)
python python/worker.py
```

## 📡 API Endpoints

### Authentication
```
POST /v1/auth/register     - Register new user
POST /v1/auth/login        - Login and get JWT token
POST /v1/auth/api-keys     - Create API key
```

### Video Jobs
```
POST   /v1/jobs/video      - Create video job
GET    /v1/jobs            - List all jobs
GET    /v1/jobs/:id        - Get job details
POST   /v1/jobs/:id/retry  - Retry failed job
DELETE /v1/jobs/:id        - Cancel job
GET    /v1/jobs/:id/logs   - Get job logs
GET    /v1/jobs/:id/manifest - Get output manifest
```

### Assets
```
POST /v1/assets/upload-url  - Get presigned upload URL
POST /v1/assets/:id/register - Register uploaded asset
GET  /v1/assets/:id/download - Get download URL
```

### Brands
```
POST   /v1/brands          - Create brand
GET    /v1/brands          - List brands
GET    /v1/brands/:id      - Get brand details
PATCH  /v1/brands/:id      - Update brand
```

### Templates
```
POST   /v1/templates       - Create template
GET    /v1/templates       - List templates
GET    /v1/templates/:id   - Get template with config
PATCH  /v1/templates/:id   - Update template
```

### AI Agents
```
POST /v1/agents/product-research     - Research products
POST /v1/agents/competitor-analysis  - Analyze competitors
POST /v1/agents/ad-brief             - Generate ad brief
POST /v1/agents/shopify-structure    - Extract Shopify structure
```

## 🎬 Video Production Example

### 1. Create Video Job
```bash
curl -X POST http://localhost:3000/v1/jobs/video \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "brandId": "brand-uuid",
    "sourceAssetId": "asset-uuid",
    "script": "Merhaba! Bu harika ürünü sizlere tanıtmak istiyorum.",
    "ttsProvider": "elevenlabs",
    "voiceId": "turkish-voice-id",
    "exportPresets": ["tiktok", "instagram_feed", "youtube"]
  }'
```

### 2. Check Job Status
```bash
curl http://localhost:3000/v1/jobs/$JOB_ID \
  -H "Authorization: Bearer $JWT_TOKEN"
```

### 3. Get Output Manifest
```bash
curl http://localhost:3000/v1/jobs/$JOB_ID/manifest \
  -H "Authorization: Bearer $JWT_TOKEN"
```

## 📁 Project Structure

```
virtual-employee-ai/
├── src/
│   ├── db/
│   │   ├── pool.js           # PostgreSQL connection pool
│   │   └── migrate.js        # Database migrations
│   ├── lib/
│   │   └── logger.js         # Winston structured logging
│   ├── middleware/
│   │   └── auth.js           # JWT & API key authentication
│   ├── routes/
│   │   └── v1/
│   │       ├── auth.js       # Authentication routes
│   │       ├── jobs.js       # Video job routes
│   │       ├── assets.js     # Asset management
│   │       ├── brands.js     # Brand management
│   │       ├── templates.js  # Template management
│   │       └── agents.js     # AI agent routes
│   ├── services/
│   │   ├── queueService.js   # BullMQ queue management
│   │   ├── jobService.js     # Job lifecycle
│   │   └── storageService.js # S3/GCS abstraction
│   └── server.js             # Express app entry
├── python/
│   ├── modules/
│   │   ├── ingest.py         # Video validation
│   │   ├── script_gen.py     # AI script generation
│   │   ├── tts.py            # Text-to-speech
│   │   ├── align.py          # Forced alignment
│   │   ├── render.py         # FFmpeg rendering
│   │   ├── qa.py             # Quality assurance
│   │   ├── export.py         # Multi-format export
│   │   └── storage.py        # S3/GCS client
│   ├── worker.py             # Main worker process
│   └── requirements.txt
├── docker-compose.yml
├── Dockerfile
├── Dockerfile.python
└── .env.example
```

## 🔧 Configuration

### Database Schema

The system uses PostgreSQL with the following core tables:
- `users` - User accounts with roles
- `brands` - Brand configurations (colors, fonts, tone)
- `jobs` - Video production jobs with status tracking
- `tasks` - Individual pipeline step tasks
- `assets` - Uploaded files with metadata
- `templates` - Video templates with versioning
- `job_logs` - Detailed processing logs

### Queue Architecture

Step-based queues for video pipeline:
```
video.step.ingest     - Video validation & normalization
video.step.script     - AI script generation
video.step.tts        - Voice synthesis
video.step.align      - Subtitle alignment
video.step.render     - FFmpeg rendering
video.step.export     - Multi-format export
video.step.qa         - Quality assurance
```

Agent queues:
```
agent.analysis        - Product/competitor research
agent.advertising     - Ad copy generation
agent.shopify         - Store structure extraction
```

### Storage Structure

```
bucket/
├── raw/           # Original uploaded files
│   └── {jobId}/
├── work/          # Intermediate processing files
│   └── {jobId}/
├── outputs/       # Final exported videos
│   └── {jobId}/
├── manifests/     # Job manifests (JSON)
│   └── {jobId}/
└── thumbnails/    # Generated thumbnails
    └── {jobId}/
```

## 📊 Monitoring

### Health Check
```
GET /health        - API health status
GET /health/full   - Detailed system status (DB, Redis, Storage)
```

### Metrics (Prometheus)
```
GET /metrics       - Prometheus metrics
```

Key metrics:
- `video_jobs_total` - Total jobs by status
- `video_step_duration_seconds` - Step processing time
- `queue_depth` - Current queue sizes
- `api_request_duration_seconds` - API latency

## 🔒 Security

- JWT-based authentication with refresh tokens
- API key authentication for service-to-service
- Role-based authorization (admin, editor, viewer)
- Request validation with Zod schemas
- Rate limiting per user/API key

## 🚢 Deployment

### Production Docker Compose

```bash
# Start core services
docker-compose up -d api video-worker postgres redis

# Enable monitoring
docker-compose --profile monitoring up -d

# Enable dashboard
docker-compose --profile dashboard up -d

# Scale workers
docker-compose up -d --scale video-worker=4
```

### Environment Variables

See `.env.example` for all configuration options.

Required for production:
- `DATABASE_URL` - PostgreSQL connection string
- `REDIS_URL` - Redis connection string
- `JWT_SECRET` - Strong secret for JWT signing
- `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` - S3 credentials
- `OPENAI_API_KEY` - For TTS and alignment
- TTS provider key (ElevenLabs, Azure, or Google)

## 📝 License

MIT License - See LICENSE file for details.
