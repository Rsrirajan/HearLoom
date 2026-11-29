import os
import shutil


class Settings:
    """Runtime configuration for the dedicated Kokoro-82M speech service."""

    SERVICE_NAME: str = "hearloom-tts-service"
    SERVICE_VERSION: str = "0.1.0"
    DEFAULT_PROVIDER: str = os.getenv("TTS_DEFAULT_PROVIDER", "kokoro")
    KOKORO_REPO_ID: str = os.getenv("KOKORO_REPO_ID", "hexgrad/Kokoro-82M")
    # auto -> uses CUDA if available, otherwise CPU (explicit 'mps' also supported)
    TTS_DEVICE: str = os.getenv("TTS_DEVICE", "auto").strip().lower()
    MAX_CHARS_PER_CHUNK: int = int(os.getenv("TTS_MAX_CHARS_PER_CHUNK", "450"))
    MAX_TEXT_LENGTH: int = int(os.getenv("TTS_MAX_TEXT_LENGTH", "250000"))
    FFMPEG_BIN: str = os.getenv("FFMPEG_PATH", shutil.which("ffmpeg") or "ffmpeg")
    PREWARM_ON_STARTUP: bool = os.getenv("TTS_PREWARM", "false").lower() == "true"


settings = Settings()
