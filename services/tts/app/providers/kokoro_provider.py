import logging
import os
import shutil
import threading
from typing import Any, Dict, List, Literal, Optional, Tuple

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

# Configure bundled espeakng-loader paths if system espeak-ng binary is absent
try:
    import espeakng_loader  # type: ignore

    _espeak_data = str(espeakng_loader.get_data_path())
    _espeak_lib = str(espeakng_loader.get_library_path())
    os.environ.setdefault("ESPEAK_DATA_PATH", _espeak_data)
    if not shutil.which("espeak-ng"):
        os.environ.setdefault("PHONEMIZER_ESPEAK_LIBRARY", _espeak_lib)
        try:
            from phonemizer.backend.espeak.wrapper import EspeakWrapper  # type: ignore

            if hasattr(EspeakWrapper, "set_library"):
                EspeakWrapper.set_library(_espeak_lib)
            if hasattr(EspeakWrapper, "set_data_path"):
                EspeakWrapper.set_data_path(_espeak_data)
        except Exception:
            pass
except Exception:
    pass

import numpy as np

from ..chunker import chunk_text_for_tts
from ..config import settings
from ..prosody import (
    EXPRESSIVE_BLEND_PARTNERS,
    ProsodyStyle,
    apply_pronunciation_hints,
    apply_studio_polish,
)
from .base import SynthesisResult, TTSProvider, VoiceInfo

logger = logging.getLogger("hearloom.tts.kokoro")

SAMPLE_RATE = 24000

# Verified official voices from https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md
OFFICIAL_KOKORO_VOICES: List[VoiceInfo] = [
    # American English (lang_code='a')
    VoiceInfo("af_heart", "Heart", "English", "a", "American", "female", "A", "Warm, natural flagship narrator and host voice", "kokoro"),
    VoiceInfo("af_bella", "Bella", "English", "a", "American", "female", "A-", "Expressive, articulate studio host voice", "kokoro"),
    VoiceInfo("af_nicole", "Nicole", "English", "a", "American", "female", "B-", "Calm, intimate late-night reading tone", "kokoro"),
    VoiceInfo("af_sarah", "Sarah", "English", "a", "American", "female", "C+", "Clear, brisk non-fiction and briefing voice", "kokoro"),
    VoiceInfo("af_nova", "Nova", "English", "a", "American", "female", "C", "Bright, conversational podcast co-host", "kokoro"),
    VoiceInfo("af_sky", "Sky", "English", "a", "American", "female", "C-", "Light, airy documentary narrator", "kokoro"),
    VoiceInfo("af_alloy", "Alloy", "English", "a", "American", "female", "C", "Balanced neutral studio reader", "kokoro"),
    VoiceInfo("af_jessica", "Jessica", "English", "a", "American", "female", "D", "Upbeat American conversational voice", "kokoro"),
    VoiceInfo("af_river", "River", "English", "a", "American", "female", "D", "Smooth, measured long-form reader", "kokoro"),
    VoiceInfo("am_fenrir", "Fenrir", "English", "a", "American", "male", "C+", "Deep, resonant analytical podcast host", "kokoro"),
    VoiceInfo("am_michael", "Michael", "English", "a", "American", "male", "C+", "Grounded, authoritative documentary and host voice", "kokoro"),
    VoiceInfo("am_puck", "Puck", "English", "a", "American", "male", "C+", "Energetic, inquisitive podcast co-host", "kokoro"),
    VoiceInfo("am_adam", "Adam", "English", "a", "American", "male", "F+", "Classic deep audiobook narrator", "kokoro"),
    VoiceInfo("am_echo", "Echo", "English", "a", "American", "male", "D", "Crisp technical and research reader", "kokoro"),
    VoiceInfo("am_eric", "Eric", "English", "a", "American", "male", "D", "Steady journalistic narrator", "kokoro"),
    VoiceInfo("am_liam", "Liam", "English", "a", "American", "male", "D", "Friendly, approachable explainer voice", "kokoro"),
    VoiceInfo("am_onyx", "Onyx", "English", "a", "American", "male", "D", "Low, composed broadcast voice", "kokoro"),
    # British English (lang_code='b')
    VoiceInfo("bf_emma", "Emma", "English", "b", "British", "female", "B-", "Polished British broadcast and academic host", "kokoro"),
    VoiceInfo("bf_isabella", "Isabella", "English", "b", "British", "female", "C", "Refined British literary narrator", "kokoro"),
    VoiceInfo("bf_alice", "Alice", "English", "b", "British", "female", "D", "Clear British commentary voice", "kokoro"),
    VoiceInfo("bf_lily", "Lily", "English", "b", "British", "female", "D", "Gentle British reading voice", "kokoro"),
    VoiceInfo("bm_george", "George", "English", "b", "British", "male", "C", "Distinguished British presenter and narrator", "kokoro"),
    VoiceInfo("bm_fable", "Fable", "English", "b", "British", "male", "C", "Expressive British storytelling host", "kokoro"),
    VoiceInfo("bm_lewis", "Lewis", "English", "b", "British", "male", "D+", "Measured British analytical co-host", "kokoro"),
    VoiceInfo("bm_daniel", "Daniel", "English", "b", "British", "male", "D", "Crisp British news-style briefing voice", "kokoro"),
    # Multilingual Kokoro-82M voices supported via espeak-ng G2P
    VoiceInfo("ef_dora", "Dora", "Spanish", "e", "Spanish", "female", "C", "Clear Spanish female narrator", "kokoro"),
    VoiceInfo("em_alex", "Alex", "Spanish", "e", "Spanish", "male", "C", "Natural Spanish male host", "kokoro"),
    VoiceInfo("ff_siwis", "Siwis", "French", "f", "French", "female", "B-", "Studio French female narrator", "kokoro"),
    VoiceInfo("hf_alpha", "Alpha", "Hindi", "h", "Hindi", "female", "C", "Clear Hindi female narrator", "kokoro"),
    VoiceInfo("hm_omega", "Omega", "Hindi", "h", "Hindi", "male", "C", "Natural Hindi male narrator", "kokoro"),
    VoiceInfo("if_sara", "Sara", "Italian", "i", "Italian", "female", "C", "Warm Italian female voice", "kokoro"),
    VoiceInfo("im_nicola", "Nicola", "Italian", "i", "Italian", "male", "C", "Steady Italian male voice", "kokoro"),
    VoiceInfo("pf_dora", "Dora (BR)", "Portuguese", "p", "Brazilian", "female", "C", "Brazilian Portuguese female voice", "kokoro"),
    VoiceInfo("pm_alex", "Alex (BR)", "Portuguese", "p", "Brazilian", "male", "C", "Brazilian Portuguese male voice", "kokoro"),
]

VOICE_INDEX: Dict[str, VoiceInfo] = {v.id: v for v in OFFICIAL_KOKORO_VOICES}


class KokoroTTSProvider(TTSProvider):
    """Official hexgrad/Kokoro-82M open-weight TTS provider with expressive prosody & G2P disambiguation."""

    def __init__(self) -> None:
        self._pipelines: Dict[str, Any] = {}
        self._blended_voices: Dict[Tuple[str, str, str], Any] = {}
        self._lock = threading.Lock()
        self._resolved_device = self._detect_device()

    @property
    def provider_id(self) -> str:
        return "kokoro"

    @property
    def model_name(self) -> str:
        return settings.KOKORO_REPO_ID

    @property
    def license_name(self) -> str:
        return "Apache-2.0"

    def _detect_device(self) -> str:
        try:
            import torch

            configured = settings.TTS_DEVICE
            if configured == "cuda" and torch.cuda.is_available():
                return "cuda"
            if configured == "mps" and getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
                return "mps"
            if configured == "cpu":
                return "cpu"
            if torch.cuda.is_available():
                return "cuda"
            return "cpu"
        except Exception:
            return "cpu"

    def _get_pipeline(self, lang_code: str) -> Any:
        with self._lock:
            if lang_code in self._pipelines:
                return self._pipelines[lang_code]

            from kokoro import KPipeline  # type: ignore

            logger.info(
                "Loading Kokoro-82M KPipeline (lang_code=%s, device=%s)",
                lang_code,
                self._resolved_device,
            )
            pipeline = KPipeline(
                lang_code=lang_code,
                repo_id=settings.KOKORO_REPO_ID,
                device=self._resolved_device,
            )
            self._pipelines[lang_code] = pipeline
            return pipeline

    def _resolve_voice_embedding(
        self,
        pipeline: Any,
        voice_id: str,
        style: ProsodyStyle,
        intensity: Literal["normal", "peak"],
    ) -> Any:
        """
        In 'expressive' mode, smoothly blends the base voice style tensor with its
        high-expressiveness partner tensor (shifting slightly more expressive on
        questions, exclamations, and punchy beats) to create richer pitch & emotion.
        """
        if style != "expressive" or voice_id not in EXPRESSIVE_BLEND_PARTNERS:
            return voice_id

        cache_key = (voice_id, style, intensity)
        with self._lock:
            if cache_key in self._blended_voices:
                return self._blended_voices[cache_key]

        partner_id, normal_w, peak_w = EXPRESSIVE_BLEND_PARTNERS[voice_id]
        w = peak_w if intensity == "peak" else normal_w
        try:
            base_tensor = pipeline.load_voice(voice_id)
            partner_tensor = pipeline.load_voice(partner_id)
            blended = (w * base_tensor) + ((1.0 - w) * partner_tensor)
            with self._lock:
                self._blended_voices[cache_key] = blended
            return blended
        except Exception as exc:
            logger.warning("Voice style blending fell back to base voice (%s): %s", voice_id, exc)
            return voice_id

    def list_voices(
        self,
        lang_code: Optional[str] = None,
        gender: Optional[str] = None,
    ) -> List[VoiceInfo]:
        voices = OFFICIAL_KOKORO_VOICES
        if lang_code:
            voices = [v for v in voices if v.lang_code == lang_code]
        if gender:
            voices = [v for v in voices if v.gender.lower() == gender.lower()]
        return voices

    def get_health(self) -> Dict[str, Any]:
        kokoro_installed = False
        torch_version = None
        try:
            import torch
            import kokoro  # noqa: F401  # type: ignore

            kokoro_installed = True
            torch_version = torch.__version__
        except Exception:
            kokoro_installed = False

        return {
            "provider": self.provider_id,
            "model": self.model_name,
            "license": self.license_name,
            "kokoro_installed": kokoro_installed,
            "torch_version": torch_version,
            "device": self._resolved_device,
            "loaded_lang_pipelines": list(self._pipelines.keys()),
            "available_voices": len(OFFICIAL_KOKORO_VOICES),
            "sample_rate": SAMPLE_RATE,
            "prosody_styles": ["expressive", "natural", "calm"],
        }

    def synthesize(
        self,
        text: str,
        voice: str = "af_heart",
        speed: float = 1.0,
        lang_code: Optional[str] = None,
        pause_ms: int = 180,
        style: ProsodyStyle = "expressive",
    ) -> SynthesisResult:
        if voice not in VOICE_INDEX:
            raise ValueError(
                f"Unsupported Kokoro voice '{voice}'. Query GET /voices for valid voice identifiers."
            )

        voice_meta = VOICE_INDEX[voice]
        effective_lang = lang_code or voice_meta.lang_code
        clamped_speed = max(0.5, min(2.0, float(speed)))

        chunks = chunk_text_for_tts(text, max_chars=settings.MAX_CHARS_PER_CHUNK)
        if not chunks:
            raise ValueError("Input text produced zero speakable chunks.")

        pipeline = self._get_pipeline(effective_lang)
        segments: List[np.ndarray] = []
        pause_samples = int(SAMPLE_RATE * (max(0, pause_ms) / 1000.0))
        pause_arr = np.zeros(pause_samples, dtype=np.float32) if pause_samples > 0 else None

        # Keep full multi-sentence chunks intact so Kokoro's StyleTTS2 encoder builds smooth
        # cross-sentence intonation arcs instead of choppy isolated single-sentence clips.
        for chunk in chunks:
            annotated_chunk = apply_pronunciation_hints(chunk, lang_code=effective_lang)
            intensity: Literal["normal", "peak"] = (
                "peak" if ("!" in chunk or "?" in chunk) else "normal"
            )
            voice_arg = self._resolve_voice_embedding(
                pipeline=pipeline,
                voice_id=voice,
                style=style,
                intensity=intensity,
            )
            generator = pipeline(
                annotated_chunk,
                voice=voice_arg,
                speed=clamped_speed,
                split_pattern=r"\n+",
            )

            for _, _, audio in generator:
                if audio is None:
                    continue
                if hasattr(audio, "detach"):
                    arr = audio.detach().cpu().numpy().astype(np.float32)
                else:
                    arr = np.asarray(audio, dtype=np.float32)
                if arr.ndim > 1:
                    arr = arr.squeeze()
                if arr.size > 0:
                    segments.append(arr)
                    if pause_arr is not None:
                        segments.append(pause_arr)

        if not segments:
            raise RuntimeError("Kokoro synthesis returned empty audio segments.")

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
