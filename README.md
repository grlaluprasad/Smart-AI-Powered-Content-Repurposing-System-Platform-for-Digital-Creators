# Smart AI-Powered Content Repurposing System Platform for Digital Creators

A full-stack content repurposing platform composed of **four independent applications** with separate databases and authenticated REST publishing integrations.

## Architecture

| Application | Stack | Default Ports | Database |
|---|---|---|---|
| **Repurpose.ai (Main Platform)** | Next.js 15, React, TypeScript, Tailwind CSS, FastAPI, SQLAlchemy, Celery, Redis | Web `:3000` · API `:8001` | SQLite (`repurpose_ai.db`) |
| **Instagram Clone** | Next.js, TypeScript, Vitest | Web/API `:3001` | Independent DB |
| **YouTube Clone (`StreamTube`)** | Next.js, Express + TypeScript | Web `:3002` · API `:4000` | MongoDB (`youtube-clone`) |
| **Facebook Clone (`SocialBook`)** | Next.js, Express + TypeScript | Web `:3003` · API `:5000` | MongoDB (`facebook-clone`) |

## Repository Structure

```text
.
├── Repurpose-AI-Complete/
│   └── project_combined/
│       ├── backend/                 # FastAPI API (:8001), SQLAlchemy models, AI/FFmpeg services, pytest suite
│       ├── frontend/                # Next.js 15 App Router web app (:3000)
│       ├── INSTAGRAM_INTEGRATION.md # Instagram clone integration notes
│       └── MULTI_CLIP_CREATOR.md    # Multi-clip video creator guide
├── external_clones/
│   ├── README.md                    # Guide for all 3 independent clones
│   ├── instagram/instagram-clone-main/  # Instagram Clone (:3001)
│   ├── youtube/youtube-clone-main/      # YouTube Clone - StreamTube (:3002 / :4000)
│   └── facebook/facebook-clone-main/    # Facebook Clone - SocialBook (:3003 / :5000)
├── docs/
│   ├── README.md
│   └── THREE_PROJECTS_INTEGRATION_FINAL_REPORT.md
├── reports/                         # Team contribution, viva Q&A, and RACI PDFs
├── .gitignore
└── README.md
```

## Core Capabilities

- **AI Transcription & Summarization:** Local `Faster-Whisper` speech-to-text with hallucination filtering and transcript caching, plus `Ollama` (`qwen2.5:3b`) summarization and MMR diverse segment selection.
- **Highlight Detection & Video Editing:** `YuNet` neural face detection for 9:16 speaker reframing, `FFmpeg` multi-clip merging/trimming/subtitles, and a Multi-Track Timeline editor.
- **AI Studio Tools:** `FLUX` image generation, `Replicate` (`minimax/video-01`) video generation with a free FFmpeg Image Motion fallback, and a `Gemini`-powered **Repurpose AI** assistant chat.
- **Centralized Multi-Platform Publishing (`/publish`):** Authenticated REST + `multipart/form-data` publishing to Instagram, YouTube, and Facebook clones with encrypted integration tokens and duplicate-publish prevention.
- **Admin Console (`/admin`):** Role-based user management, activity logs, AI engine status, and system workflow/clone monitoring.
- **Project Reports (`reports/`):** Includes the Four-Member Individual Contribution Report, Team Project Viva Preparation Q&A, and Individual Module Responsibility Matrix PDFs.

## Setup (Local Development)

> Real `.env` files, databases, `node_modules/`, `.venv/`, and cached media files are intentionally excluded from Git. Copy each `.env.example` to `.env` (or `.env.local`) and fill in your local values before running.

### 1. Repurpose.ai Backend (`:8001`)
```powershell
cd Repurpose-AI-Complete/project_combined/backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```

### 2. Repurpose.ai Frontend (`:3000`)
```powershell
cd Repurpose-AI-Complete/project_combined/frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

### 3. Social Media Clones (Optional Independent Services)
- **Instagram Clone (`:3001`):** `external_clones/instagram/instagram-clone-main`
- **YouTube Clone (`:3002` / `:4000`):** `external_clones/youtube/youtube-clone-main` (`server/` + `client/`)
- **Facebook Clone (`:3003` / `:5000`):** `external_clones/facebook/facebook-clone-main` (`server/` + `client/`)

Ensure MongoDB is running locally on `127.0.0.1:27017` when running the YouTube and Facebook clones.

## Verification Baseline

- backend automated tests (`pytest`): `75 passed`
- frontend TypeScript check (`npx tsc --noEmit`): `0 errors`
