# Hearloom — Production & Custom Domain Guide

This guide covers everything needed to take **Hearloom** (`github.com/Rsrirajan/HearLoom`) live tonight once you purchase your custom domain.

---

## 1. Architecture Summary

Hearloom consists of two decoupled services so heavy speech synthesis never hits serverless timeouts:

1. **Web & Audio Assembly App (`Dockerfile.web` / Next.js 14):**
   - Serves the landing page, Studio (`/app`), Audio Workspace (`/workspace/[jobId]`), Terms (`/terms`), and Privacy Policy (`/privacy`).
   - Runs deterministic document extraction, Tesseract OCR, and FFmpeg MP3 assembly.
2. **Dedicated Speech Service (`services/tts/Dockerfile` / Python FastAPI):**
   - Serves both **Human Conversational Neural Voices** (`edge_neural`) and **100% Self-Hosted Kokoro-82M** (`hexgrad/Kokoro-82M`, Apache-2.0).

---

## 2. Easiest Recommended Hosting Stack (With Custom Domain + Auto SSL)

Because Hearloom uses **FFmpeg** and **Tesseract OCR** inside its backend routes alongside the **Python FastAPI TTS service**, deploying both containers together on **Railway** (or **Render** / **Fly.io** / a **$12–$20 DigitalOcean / Hetzner VPS** with Coolify) is the fastest, cleanest production path:

### Option A: Railway (Fastest — ~5 Minutes)
1. Log in to [railway.app](https://railway.app) with your `Rsrirajan` GitHub account and click **New Project → Deploy from GitHub repo → `Rsrirajan/HearLoom`**.
2. Create **Service 1 (`tts`)**:
   - **Root Directory:** `/services/tts`
   - **Dockerfile Path:** `Dockerfile`
   - **Port:** `8001`
   - Copy its internal Railway private URL: `http://tts.railway.internal:8001`
3. Create **Service 2 (`web`)**:
   - **Root Directory:** `/`
   - **Dockerfile Path:** `Dockerfile.web`
   - **Port:** `3000`
   - **Environment Variables:**
     ```env
     TTS_SERVICE_URL=http://tts.railway.internal:8001
     LLM_BASE_URL=https://api.groq.com/openai/v1
     LLM_API_KEY=your-api-key-here
     LLM_MODEL=llama-3.3-70b-versatile
     TEMP_STORAGE_DIR=/tmp/hearloom-ephemeral
     TEMP_FILE_TTL_MINUTES=60
     MAX_UPLOAD_FILE_BYTES=52428800
     MAX_DAILY_GENERATIONS=50
     MAX_CONCURRENT_JOBS=3
     ```
     *(Tip: Groq's free/low-cost `llama-3.3-70b-versatile` or OpenRouter models like `nousresearch/hermes-3-llama-3.1-70b` are super fast OpenAI-compatible endpoints for Podcast Mode in production!)*

### Option B: Single VPS (`docker compose up -d`)
On any Ubuntu 24.04 VPS (Hetzner / DigitalOcean, 4 GB+ RAM):
```bash
git clone https://github.com/Rsrirajan/HearLoom.git
cd HearLoom
cp .env.example .env
# Edit .env with your production LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
docker compose up -d --build
```
Place **Caddy** in front for automatic Let's Encrypt HTTPS in 3 lines (`/etc/caddy/Caddyfile`):
```caddyfile
yourdomain.com, www.yourdomain.com {
    reverse_proxy 127.0.0.1:3000
}
```

---

## 3. Connecting Your Custom Domain Tonight (Namecheap / Cloudflare / Porkbun)

Once you buy your domain tonight (for example `hearloom.ai`, `hearloom.fm`, `gethearloom.com`, or `hearloom.app`):

1. **In your hosting dashboard (Railway / Render / Coolify):**
   - Open the `web` service → **Settings → Networking → Custom Domain**.
   - Add both `yourdomain.com` (apex) and `www.yourdomain.com`.
2. **In your domain registrar's DNS settings (Cloudflare DNS recommended):**
   - **If using Cloudflare DNS (Recommended — supports CNAME flattening on root `@`):**
     - Type `CNAME` | Name `@` | Target `<your-host-target>` | Proxy status: **DNS only** (grey cloud until SSL verifies, then orange cloud if desired)
     - Type `CNAME` | Name `www` | Target `<your-host-target>`
   - **If pointing to a VPS IP address:**
     - Type `A` | Name `@` | Value `<your-vps-ipv4>`
     - Type `CNAME` | Name `www` | Target `yourdomain.com`
3. **SSL Certificate Verification:**
   - Automatic Let's Encrypt TLS certificates usually issue within **1 to 5 minutes** once DNS propagates.

---

## 4. Running Locally Anytime ($0 Cost)

1. Make sure **Ollama** is running (`llama3.2:latest` is configured in `.env.local`).
2. Terminal 1 — Speech Service:
   ```bash
   npm run tts:dev
   ```
3. Terminal 2 — Web App:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`.
