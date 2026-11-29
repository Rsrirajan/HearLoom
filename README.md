# Hearloom — Universal Document-to-Audio Engine & AI Podcast Platform

Hearloom transforms text-bearing documents into faithful spoken audio or structured multi-host educational podcast episodes.

Unlike conventional AI podcast wrappers that force every document through an LLM, Hearloom enforces a strict architectural separation between **Mode 1: Verbatim Document Reading** and **Mode 2: Document-to-Podcast Adaptation**:

- **Mode 1 — Verbatim Document Reader (Primary Differentiator):**
  - **Zero LLM involvement** in text processing or speech synthesis.
  - **No application-level subject-matter editorial filtering**, rewriting, censorship, sanitization, summarization, or passage omission.
  - Preserves authoritative original wording, punctuation, headings, page order, and section boundaries with verified character-count accounting across arbitrarily long documents.
- **Mode 2 — Document-to-Podcast Studio (Optional Adaptation):**
  - Connects to any configurable OpenAI-compatible chat completions provider (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) — local Ollama/vLLM or hosted APIs.
  - Generates grounded single-host or two-host chaptered scripts with explicit compression disclosures, hierarchical section summarization for long sources, and cross-document theme comparison.
  - Provides a full **Interactive Script Editor** (edit lines, switch speakers, add/delete turns, regenerate individual chapters or the whole script) before audio synthesis begins.

---

## Architecture Overview

| Layer | Stack & Responsibility |
| :--- | :--- |
| **Web Frontend & API** | Next.js 14 (App Router), TypeScript, Tailwind CSS, `shadcn/ui`, Lucide icons (`src/`) |
| **Dedicated Speech Service** | Python FastAPI microservice (`services/tts/`) running open-weight **Kokoro-82M** (`hexgrad/Kokoro-82M`, **Apache-2.0** license) |
| **Audio Assembly** | FFmpeg (`libmp3lame`) + `ffprobe` for speaker voice isolation, natural conversational silence pauses, exact chapter timestamps, and continuous MP3 merging |
| **Document Ingestion & OCR** | Modular `DocumentIngestionRegistry` (`src/lib/extraction/`) supporting PDF, Scanned PDF (via `@napi-rs/canvas` rasterizer + Tesseract OCR), DOCX (`mammoth`), DOC (`word-extractor`), EPUB, ODT, PPTX, XLSX, CSV, HTML, RTF, Markdown, TXT, PNG, JPG, Pasted Text, and optional **Apache Tika** REST fallback (`TIKA_SERVER_URL`) |
| **Privacy & Limits** | Zero registration, ephemeral project workspaces (`TEMP_STORAGE_DIR`), automatic TTL deletion (`TEMP_FILE_TTL_MINUTES`), redacting logger (never logs document contents or API keys), and server-side usage limits |

---

## Prerequisites (Local Development)

1. **Node.js** `>= 18.18` (tested on Node 18.20+ and Node 20+)
2. **Python** `3.10+` (for the dedicated FastAPI Kokoro-82M TTS service)
3. **FFmpeg & FFprobe** on `PATH`:
   - macOS: `brew install ffmpeg`
   - Ubuntu/Debian: `sudo apt-get install ffmpeg`
4. **Tesseract OCR** on `PATH` (automatic `tesseract.js` fallback is also built in):
   - macOS: `brew install tesseract`
   - Ubuntu/Debian: `sudo apt-get install tesseract-ocr`

*(Note: `espeakng-loader` is bundled automatically in the Python virtual environment for Kokoro-82M phonemization on macOS/Linux; optionally `brew install espeak-ng` or `apt-get install espeak-ng`.)*

---

## Local Setup Instructions

### 1. Configure Environment Variables

```bash
cp .env.example .env.local
```

Key variables in `.env.local`:

- **Speech Service (Required for audio synthesis):**
  ```env
  TTS_SERVICE_URL=http://127.0.0.1:8001
  ```
- **LLM Provider (Required ONLY for Podcast Mode; Verbatim Mode works without any LLM):**
  - **Option A — Local Ollama (Free / Private):**
    ```env
    LLM_BASE_URL=http://127.0.0.1:11434/v1
    LLM_API_KEY=ollama
    LLM_MODEL=llama3.2:latest
    ```
  - **Option B — OpenAI / Groq / OpenRouter / vLLM:**
    ```env
    LLM_BASE_URL=https://api.openai.com/v1
    LLM_API_KEY=sk-your-key-here
    LLM_MODEL=gpt-4o-mini
    ```

### 2. Install & Run the Python FastAPI Kokoro-82M Speech Service

```bash
python3 -m venv services/tts/.venv
services/tts/.venv/bin/pip install -r services/tts/requirements.txt
npm run tts:dev
```

Verify the TTS service health and official voice catalog:
- Health check: `http://127.0.0.1:8001/health`
- Voice catalog: `http://127.0.0.1:8001/voices`

*(On the very first synthesis call, `hexgrad/Kokoro-82M` downloads its ~330 MB Apache-2.0 weights and voice tensors from Hugging Face and caches them locally.)*

### 3. Install & Run the Next.js Application

In a second terminal:

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser (`http://localhost:3000/app` for the Studio).

---

## Running with Docker Compose

Run both the Next.js app and the dedicated Kokoro-82M FastAPI service:

```bash
docker compose up --build
```

To also run the optional **Apache Tika** broad-format fallback container on port `9998`:

```bash
TIKA_SERVER_URL=http://tika:9998 docker compose --profile tika up --build
```

---

## Running Automated Tests

Execute the Vitest suite covering document formats, scanned PDF & image OCR, multi-document ordering, non-LLM verbatim guarantees, podcast script generation & editing, multi-voice Kokoro synthesis, FFmpeg MP3 & chapter assembly, malformed document handling, missing credential errors, and temporary file deletion:

```bash
npm test
```

---

## Production Deployment Guide

**Important:** Never deploy the Kokoro-82M PyTorch/GPU speech engine inside a Vercel serverless function. Keep the frontend and speech inference separated:

1. **Speech Inference Service (`services/tts/Dockerfile`):**
   - Deploy on dedicated CPU or NVIDIA GPU container infrastructure (e.g., Fly.io Machines, Railway, Render, AWS ECS, Google Cloud Run with CPU/GPU allocation, or RunPod).
   - Set `TTS_DEVICE=cuda` on NVIDIA GPU instances or `TTS_DEVICE=cpu` on multi-core CPU nodes.
   - Mount persistent storage at `/root/.cache/huggingface` so `hexgrad/Kokoro-82M` weights persist across restarts.
2. **Next.js Application:**
   - Note that FFmpeg audio assembly and native Tesseract CLI require a Node server/container (`Dockerfile.web` on Railway, Render, Fly.io, AWS App Runner, or Cloud Run) — or if hosting the UI layer on Vercel, move `/api/projects/*/generate-audio` assembly to the backend container worker and point `TTS_SERVICE_URL` to your private/authenticated TTS service URL.
   - Configure `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, and usage limits (`MAX_UPLOAD_FILE_BYTES`, `MAX_DAILY_GENERATIONS`, `MAX_CONCURRENT_JOBS`) as server-side environment secrets.
