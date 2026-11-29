import io
import logging
import shutil
import subprocess
import tempfile
from contextlib import asynccontextmanager
from dataclasses import asdict
from typing import Dict, List, Literal, Optional

import soundfile as sf
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .config import settings
from .providers import EdgeNeuralTTSProvider, KokoroTTSProvider, TTSProvider

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("hearloom.tts")

PROVIDERS: Dict[str, TTSProvider] = {
    "kokoro": KokoroTTSProvider(),
    "edge_neural": EdgeNeuralTTSProvider(),
}


def register_provider(provider: TTSProvider) -> None:
    """Register an additional modular TTS engine without modifying API endpoints."""
    PROVIDERS[provider.provider_id] = provider


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.PREWARM_ON_STARTUP:
        try:
            default_prov = PROVIDERS[settings.DEFAULT_PROVIDER]
            default_prov.synthesize("Ready.", voice="af_heart", speed=1.0)
            logger.info("Prewarmed %s provider successfully.", settings.DEFAULT_PROVIDER)
        except Exception as exc:
            logger.warning("Prewarm skipped or failed: %s", exc)
    yield


app = FastAPI(
    title="Hearloom Speech Synthesis Service",
    description="Dedicated open-weight TTS inference microservice powered by Kokoro-82M (Apache-2.0).",
    version=settings.SERVICE_VERSION,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=[
        "X-Audio-Duration-Sec",
        "X-Chunk-Count",
        "X-Voice-Id",
        "X-Sample-Rate",
        "X-TTS-Provider",
    ],
)


class SynthesizeRequest(BaseModel):
    text: str = Field(..., min_length=1, description="Raw text to synthesize into speech")
    voice: str = Field(default="af_heart", description="Official voice identifier from GET /voices")
    speed: float = Field(default=1.0, ge=0.5, le=2.0, description="Playback speed multiplier")
    lang_code: Optional[str] = Field(default=None, description="Optional explicit Kokoro language code")
    pause_ms: int = Field(default=180, ge=0, le=2000, description="Natural pause between sentences in ms")
    style: Literal["natural", "expressive", "calm"] = Field(
        default="expressive",
        description="Prosody expressiveness style (expressive blends style embeddings & dynamic pacing)",
    )
    output_format: Literal["wav", "mp3"] = Field(default="wav", description="Audio container format")
    provider: str = Field(default="kokoro", description="Registered TTS provider ID")


@app.get("/health")
async def health_check():
    provider = PROVIDERS.get(settings.DEFAULT_PROVIDER)
    ffmpeg_available = shutil.which(settings.FFMPEG_BIN) is not None
    return {
        "status": "ok",
        "service": settings.SERVICE_NAME,
        "version": settings.SERVICE_VERSION,
        "default_provider": settings.DEFAULT_PROVIDER,
        "ffmpeg_available": ffmpeg_available,
        "engine": provider.get_health() if provider else None,
        "providers": list(PROVIDERS.keys()),
    }


@app.get("/providers")
async def list_providers():
    return {
        "providers": [p.get_health() for p in PROVIDERS.values()],
    }


@app.get("/voices")
async def get_voices(
    provider: Optional[str] = Query(default=None),
    lang_code: Optional[str] = Query(default=None),
    gender: Optional[str] = Query(default=None),
):
    if provider and provider != "all":
        tts = PROVIDERS.get(provider)
        if not tts:
            raise HTTPException(status_code=404, detail=f"Unknown TTS provider '{provider}'.")
        voices: List[dict] = [asdict(v) for v in tts.list_voices(lang_code=lang_code, gender=gender)]
        return {
            "provider": provider,
            "model": tts.model_name,
            "license": tts.license_name,
            "count": len(voices),
            "voices": voices,
        }

    # Return unified catalog with Ultra-Natural Conversational voices first, followed by local Kokoro-82M voices
    ordered_providers = [PROVIDERS["edge_neural"], PROVIDERS["kokoro"]] + [
        p for k, p in PROVIDERS.items() if k not in ("edge_neural", "kokoro")
    ]
    combined: List[dict] = []
    for p in ordered_providers:
        combined.extend(asdict(v) for v in p.list_voices(lang_code=lang_code, gender=gender))

    return {
        "provider": "all",
        "model": "kokoro-82m + conversational-neural",
        "license": "Apache-2.0 (Kokoro-82M)",
        "count": len(combined),
        "voices": combined,
    }


def _wav_bytes_to_mp3(wav_bytes: bytes) -> bytes:
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=True) as wav_tmp, tempfile.NamedTemporaryFile(
        suffix=".mp3", delete=True
    ) as mp3_tmp:
        wav_tmp.write(wav_bytes)
        wav_tmp.flush()
        cmd = [
            settings.FFMPEG_BIN,
            "-y",
            "-i",
            wav_tmp.name,
            "-vn",
            "-ar",
            "24000",
            "-ac",
            "1",
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "128k",
            mp3_tmp.name,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            raise RuntimeError(f"FFmpeg MP3 encoding failed: {proc.stderr[:300]}")
        mp3_tmp.seek(0)
        return mp3_tmp.read()


@app.post("/synthesize")
def synthesize_speech(req: SynthesizeRequest):
    if len(req.text) > settings.MAX_TEXT_LENGTH:
        raise HTTPException(
            status_code=413,
            detail=f"Text length ({len(req.text)}) exceeds TTS service maximum ({settings.MAX_TEXT_LENGTH}).",
        )

    resolved_provider_id = "edge_neural" if req.voice.startswith("edge:") else req.provider
    tts = PROVIDERS.get(resolved_provider_id)
    if not tts:
        raise HTTPException(status_code=404, detail=f"Unknown TTS provider '{resolved_provider_id}'.")

    # Automatic offline fallback to local Kokoro-82M if edge_neural fails due to offline network
    try:
        logger.info(
            "Synthesizing request (provider=%s, chars=%d, voice=%s, speed=%.2f, style=%s, format=%s)",
            resolved_provider_id,
            len(req.text),
            req.voice,
            req.speed,
            req.style,
            req.output_format,
        )
        result = tts.synthesize(
            text=req.text,
            voice=req.voice,
            speed=req.speed,
            lang_code=req.lang_code,
            pause_ms=req.pause_ms,
            style=req.style,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        if resolved_provider_id == "edge_neural" and "kokoro" in PROVIDERS:
            fallback_voice = "am_fenrir" if any(m in req.voice for m in ("Andrew", "Brian", "Ryan")) else "af_heart"
            logger.warning("edge_neural unavailable (%s); falling back to local Kokoro-82M (%s)", exc, fallback_voice)
            result = PROVIDERS["kokoro"].synthesize(
                text=req.text,
                voice=fallback_voice,
                speed=req.speed,
                lang_code=req.lang_code,
                pause_ms=req.pause_ms,
                style=req.style,
            )
        else:
            logger.exception("TTS synthesis failure")
            raise HTTPException(status_code=500, detail=f"Speech synthesis failed: {exc}") from exc

    wav_buffer = io.BytesIO()
    sf.write(wav_buffer, result.waveform, result.sample_rate, format="WAV", subtype="PCM_16")
    wav_bytes = wav_buffer.getvalue()

    headers = {
        "X-Audio-Duration-Sec": f"{result.duration_sec:.3f}",
        "X-Chunk-Count": str(result.chunk_count),
        "X-Voice-Id": result.voice_id,
        "X-Sample-Rate": str(result.sample_rate),
        "X-TTS-Provider": result.provider,
    }

    if req.output_format == "mp3":
        mp3_bytes = _wav_bytes_to_mp3(wav_bytes)
        return Response(content=mp3_bytes, media_type="audio/mpeg", headers=headers)

    return Response(content=wav_bytes, media_type="audio/wav", headers=headers)
