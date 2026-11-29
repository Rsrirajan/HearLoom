from .base import TTSProvider, VoiceInfo, SynthesisResult
from .kokoro_provider import KokoroTTSProvider
from .edge_provider import EdgeNeuralTTSProvider

__all__ = [
    "TTSProvider",
    "VoiceInfo",
    "SynthesisResult",
    "KokoroTTSProvider",
    "EdgeNeuralTTSProvider",
]
