import asyncio
import logging
import subprocess
import tempfile
from typing import Any, Dict, List, Literal, Optional

import numpy as np
import soundfile as sf

from ..chunker import chunk_text_for_tts
from ..config import settings
from ..prosody import apply_studio_polish
from .base import SynthesisResult, TTSProvider, VoiceInfo

logger = logging.getLogger("hearloom.tts.edge")

SAMPLE_RATE = 24000

HUMAN_NEURAL_VOICES: List[VoiceInfo] = [
    VoiceInfo(
        "edge:en-US-AvaMultilingualNeural",
        "Ava — Human Conversational",
        "English",
        "a",
        "American (Ultra-Natural)",
        "female",
        "A+",
        "Warm, expressive human-like conversational host with natural breath and pitch inflection",
        "edge_neural",
    ),
    VoiceInfo(
        "edge:en-US-AndrewMultilingualNeural",
        "Andrew — Human Conversational",
        "English",
        "a",
        "American (Ultra-Natural)",
        "male",
        "A+",
        "Natural, engaging human-sounding podcast host and long-form reader",
        "edge_neural",
    ),
    VoiceInfo(
        "edge:en-US-EmmaMultilingualNeural",
        "Emma — Expressive Studio",
        "English",
        "a",
        "American (Ultra-Natural)",
        "female",
        "A+",
        "Lively, articulate storyteller with dynamic human intonation",
        "edge_neural",
    ),
    VoiceInfo(
        "edge:en-US-BrianMultilingualNeural",
        "Brian — Casual Co-Host",
        "English",
        "a",
        "American (Ultra-Natural)",
        "male",
        "A+",
        "Relaxed, grounded human co-host tone with organic conversational rhythm",
        "edge_neural",
    ),
    VoiceInfo(
        "edge:en-GB-SoniaNeural",
        "Sonia — British Human Narrator",
        "English",
        "b",
        "British (Ultra-Natural)",
        "female",
        "A",
        "Expressive British presenter and audiobook narrator",
        "edge_neural",
    ),
    VoiceInfo(
        "edge:en-GB-RyanNeural",
        "Ryan — British Human Host",
        "English",
        "b",
        "British (Ultra-Natural)",
        "male",
        "A",
        "Warm, natural British conversational host",
        "edge_neural",
    ),
]

EDGE_VOICE_INDEX: Dict[str, VoiceInfo] = {v.id: v for v in HUMAN_NEURAL_VOICES}


def _speed_to_edge_rate(speed: float) -> str:
    pct = int(round((max(0.5, min(2.0, speed)) - 1.0) * 100))
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


async def _synthesize_chunk_mp3(text: str, short_voice: str, rate_str: str) -> bytes:
    import edge_tts  # type: ignore

    communicate = edge_tts.Communicate(text=text, voice=short_voice, rate=rate_str)
    mp3_chunks: List[bytes] = []
    async for msg in communicate.stream():
        if msg.get("type") == "audio" and msg.get("data"):
            mp3_chunks.append(msg["data"])
    if not mp3_chunks:
        raise RuntimeError("Neural TTS returned zero audio bytes.")
    return b"".join(mp3_chunks)


def _decode_mp3_to_float24k(mp3_bytes: bytes) -> np.ndarray:
    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=True) as mp3_tmp, tempfile.NamedTemporaryFile(
        suffix=".wav", delete=True
    ) as wav_tmp:
        mp3_tmp.write(mp3_bytes)
        mp3_tmp.flush()
        proc = subprocess.run(
            [
                settings.FFMPEG_BIN,
                "-y",
                "-i",
                mp3_tmp.name,
                "-vn",
                "-ar",
                str(SAMPLE_RATE),
                "-ac",
                "1",
                wav_tmp.name,
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(f"FFmpeg decode error: {proc.stderr[:240]}")
        data, _ = sf.read(wav_tmp.name, dtype="float32")
        return np.asarray(data, dtype=np.float32).squeeze()


class EdgeNeuralTTSProvider(TTSProvider):
    """Optional high-expressiveness human-like conversational neural TTS provider ($0 / free)."""

    @property
    def provider_id(self) -> str:
        return "edge_neural"

    @property
    def model_name(self) -> str:
        return "multilingual-conversational-neural"

    @property
    def license_name(self) -> str:
        return "edge-tts (free neural endpoint)"

    def list_voices(
        self,
        lang_code: Optional[str] = None,
        gender: Optional[str] = None,
    ) -> List[VoiceInfo]:
        voices = HUMAN_NEURAL_VOICES
        if lang_code:
            voices = [v for v in voices if v.lang_code == lang_code]
        if gender:
            voices = [v for v in voices if v.gender.lower() == gender.lower()]
        return voices

    def get_health(self) -> Dict[str, Any]:
        installed = False
        try:
            import edge_tts  # noqa: F401  # type: ignore

            installed = True
        except Exception:
            installed = False

        return {
            "provider": self.provider_id,
            "model": self.model_name,
            "installed": installed,
            "available_voices": len(HUMAN_NEURAL_VOICES),
            "sample_rate": SAMPLE_RATE,
        }

    def synthesize(
        self,
        text: str,
        voice: str,
        speed: float = 1.0,
        lang_code: Optional[str] = None,
        pause_ms: int = 200,
        style: Literal["natural", "expressive", "calm"] = "expressive",
    ) -> SynthesisResult:
        if voice not in EDGE_VOICE_INDEX:
            raise ValueError(f"Unknown neural voice '{voice}'.")

        short_voice = voice.split("edge:", 1)[1]
        rate_str = _speed_to_edge_rate(speed)
        chunks = chunk_text_for_tts(text, max_chars=1600)
        if not chunks:
            raise ValueError("Input text produced zero speakable chunks.")

        segments: List[np.ndarray] = []
        pause_samples = int(SAMPLE_RATE * (max(0, pause_ms) / 1000.0))
        pause_arr = np.zeros(pause_samples, dtype=np.float32) if pause_samples > 0 else None

        for chunk in chunks:
            mp3_bytes = asyncio.run(_synthesize_chunk_mp3(chunk, short_voice, rate_str))
            arr = _decode_mp3_to_float24k(mp3_bytes)
            if arr.size > 0:
                segments.append(arr)
                if pause_arr is not None:
                    segments.append(pause_arr)

        if not segments:
            raise RuntimeError("Neural TTS produced empty waveform.")

        if pause_arr is not None and len(segments) > 1 and segments[-1] is pause_arr:
            segments.pop()

        waveform = apply_studio_polish(
            np.concatenate(segments).astype(np.float32),
            sample_rate=SAMPLE_RATE,
        )
        duration_sec = float(waveform.shape[0]) / float(SAMPLE_RATE)
        return SynthesisResult(
            waveform=waveform,
            sample_rate=SAMPLE_RATE,
            duration_sec=duration_sec,
            chunk_count=len(chunks),
            voice_id=voice,
            provider=self.provider_id,
        )
