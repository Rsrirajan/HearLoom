from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Dict, List, Literal, Optional
import numpy as np


@dataclass
class VoiceInfo:
    id: str
    name: str
    language: str
    lang_code: str
    accent: str
    gender: str
    grade: str
    description: str
    provider: str


@dataclass
class SynthesisResult:
    waveform: np.ndarray
    sample_rate: int
    duration_sec: float
    chunk_count: int
    voice_id: str
    provider: str


class TTSProvider(ABC):
    """Modular base interface so additional open-weight TTS engines can be registered cleanly."""

    @property
    @abstractmethod
    def provider_id(self) -> str:
        ...

    @property
    @abstractmethod
    def model_name(self) -> str:
        ...

    @property
    @abstractmethod
    def license_name(self) -> str:
        ...

    @abstractmethod
    def list_voices(
        self,
        lang_code: Optional[str] = None,
        gender: Optional[str] = None,
    ) -> List[VoiceInfo]:
        ...

    @abstractmethod
    def get_health(self) -> Dict[str, Any]:
        ...

    @abstractmethod
    def synthesize(
        self,
        text: str,
        voice: str,
        speed: float = 1.0,
        lang_code: Optional[str] = None,
        pause_ms: int = 160,
        style: Literal["natural", "expressive", "calm"] = "expressive",
    ) -> SynthesisResult:
        ...
