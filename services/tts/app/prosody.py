import re
from dataclasses import dataclass
from typing import Dict, List, Literal, Optional, Tuple
import numpy as np

ProsodyStyle = Literal["natural", "expressive", "calm"]

# Complementary high-expressiveness Kokoro voice pairs for dynamic pitch/emotion blending
EXPRESSIVE_BLEND_PARTNERS: Dict[str, Tuple[str, float, float]] = {
    # base_voice: (expressive_partner, base_weight_normal, base_weight_peak)
    "af_heart": ("af_bella", 0.65, 0.45),
    "af_bella": ("af_heart", 0.70, 0.85),
    "af_sarah": ("af_bella", 0.65, 0.45),
    "af_nova": ("af_bella", 0.65, 0.45),
    "af_nicole": ("af_heart", 0.70, 0.50),
    "af_alloy": ("af_bella", 0.65, 0.45),
    "af_sky": ("af_bella", 0.65, 0.45),
    "af_river": ("af_heart", 0.70, 0.50),
    "af_jessica": ("af_bella", 0.65, 0.45),
    "am_fenrir": ("am_puck", 0.65, 0.45),
    "am_michael": ("am_puck", 0.68, 0.48),
    "am_adam": ("am_puck", 0.68, 0.48),
    "am_echo": ("am_puck", 0.65, 0.45),
    "am_eric": ("am_puck", 0.68, 0.48),
    "am_liam": ("am_puck", 0.68, 0.48),
    "am_onyx": ("am_puck", 0.70, 0.50),
    "am_puck": ("am_fenrir", 0.75, 0.90),
    "bf_emma": ("bf_isabella", 0.70, 0.50),
    "bf_isabella": ("bf_emma", 0.70, 0.50),
    "bf_alice": ("bf_emma", 0.68, 0.50),
    "bf_lily": ("bf_emma", 0.68, 0.50),
    "bm_george": ("bm_fable", 0.65, 0.45),
    "bm_lewis": ("bm_fable", 0.65, 0.45),
    "bm_daniel": ("bm_fable", 0.65, 0.45),
    "bm_fable": ("bm_george", 0.75, 0.90),
}

# Context patterns for English heteronyms so Misaki chooses the intended pronunciation
# without ever altering or omitting any document words.
_READ_PAST_BEFORE = re.compile(
    r"\b(?:have|has|had|having|was|were|been|being|is|are|get|got|gotten|already|just|previously|recently|never\s+have|ever)\s+(?:already\s+|just\s+|carefully\s+|thoroughly\s+)?$",
    re.IGNORECASE,
)
_READ_PAST_AFTER = re.compile(
    r"^\s+(?:yesterday|earlier|last\s+(?:week|month|year|night)|ago|before\b|previously|by\s+)",
    re.IGNORECASE,
)
_READ_PRESENT_BEFORE = re.compile(
    r"\b(?:to|can|could|will|would|shall|should|may|might|must|do|does|did|don't|doesn't|didn't|cannot|can't|won't|wouldn't|shouldn't|please|let(?:'s|\s+\w+)|hear(?:\s+[\w-]+){1,3}|watch(?:\s+[\w-]+){1,3}|make(?:\s+[\w-]+){1,3}|help(?:\s+[\w-]+){1,3}|listen\s+to(?:\s+[\w-]+){1,3}|want\s+to|need\s+to|going\s+to|try\s+to|able\s+to|ready\s+to|how\s+to)\s+$",
    re.IGNORECASE,
)
_READ_PRESENT_AFTER = re.compile(
    r"^\s+(?:aloud|out\s+loud|verbatim|word\s+for\s+word|it\s+verbatim|this\s+aloud|every\s+word|nothing|everything)",
    re.IGNORECASE,
)

_LIVE_ADJ_AFTER = re.compile(
    r"^\s+(?:audio|grid|demo|stream|streaming|broadcast|video|music|performance|event|events|session|transcript|data|feed|updates?|synthesis|preview|playback|voice|recording|show|tv|coverage)\b",
    re.IGNORECASE,
)
_LIVE_ADJ_BEFORE = re.compile(
    r"\b(?:is|are|was|were|be|go|goes|went|going|stay|stays|running|hear\s+it|listen|stream|streaming)\s+$",
    re.IGNORECASE,
)

_LEAD_METAL_AFTER = re.compile(
    r"^\s+(?:pipe|pipes|paint|battery|batteries|acid|poisoning|solder|weights?|lining|shielding)\b",
    re.IGNORECASE,
)
_LEAD_FRONT_AFTER = re.compile(
    r"^\s+(?:host|speaker|analyst|researcher|author|investigator|engineer|role|the\s+|to\s+|in\s+)\b",
    re.IGNORECASE,
)


def apply_pronunciation_hints(text: str, lang_code: str = "a") -> str:
    """
    Adds Misaki IPA pronunciation hints [word](/ipa/) for ambiguous English heteronyms
    (like 'read' = reed vs red, 'live' = laiv vs liv, 'lead' = leed vs led) and
    proper nouns ('Kokoro', 'Hearloom') while keeping every spoken word 100% verbatim.
    """
    if lang_code not in ("a", "b"):
        return text

    # Do not double-annotate already-bracketed Misaki markdown tokens
    if "](/" in text:
        return text

    # 1. Brand / model proper nouns so Misaki never emits unknown phonemes
    out = re.sub(r"\bKokoro-82M\b", "[Kokoro](/kOkˈɔɹO/) eighty-two M", text)
    out = re.sub(r"(?<!\[)\bKokoro\b", "[Kokoro](/kOkˈɔɹO/)", out)
    out = re.sub(r"(?<!\[)\bHearloom\b", "[Hearloom](/hˈɪɹlum/)", out, flags=re.IGNORECASE)

    # 2. Disambiguate 'read' (/ɹˈid/ "reed" vs /ɹˈɛd/ "red")
    def _replace_read(match: re.Match[str]) -> str:
        word = match.group(0)
        start, end = match.span()
        before = out[max(0, start - 65) : start]
        after = out[end : min(len(out), end + 45)]

        if _READ_PAST_BEFORE.search(before) or _READ_PAST_AFTER.search(after):
            return f"[{word}](/ɹˈɛd/)"

        is_sentence_start = not before.strip() or bool(re.search(r"[.!?:\n—–]\s*$", before))
        if (
            is_sentence_start
            or _READ_PRESENT_BEFORE.search(before)
            or _READ_PRESENT_AFTER.search(after)
        ):
            return f"[{word}](/ɹˈid/)"

        return word

    out = re.sub(r"\bread\b", _replace_read, out, flags=re.IGNORECASE)

    # 3. Disambiguate 'live' (/lˈIv/ adjective "lyve" vs /lˈɪv/ verb)
    def _replace_live(match: re.Match[str]) -> str:
        word = match.group(0)
        start, end = match.span()
        before = out[max(0, start - 40) : start]
        after = out[end : min(len(out), end + 35)]
        if _LIVE_ADJ_AFTER.search(after) or _LIVE_ADJ_BEFORE.search(before):
            return f"[{word}](/lˈIv/)"
        return word

    out = re.sub(r"\blive\b", _replace_live, out, flags=re.IGNORECASE)

    # 4. Disambiguate 'lead' (/lˈid/ "leed" vs /lˈɛd/ metal)
    def _replace_lead(match: re.Match[str]) -> str:
        word = match.group(0)
        start, end = match.span()
        after = out[end : min(len(out), end + 30)]
        if _LEAD_METAL_AFTER.search(after):
            return f"[{word}](/lˈɛd/)"
        if _LEAD_FRONT_AFTER.search(after):
            return f"[{word}](/lˈid/)"
        return word

    out = re.sub(r"\blead\b", _replace_lead, out, flags=re.IGNORECASE)

    return out


@dataclass
class ProsodicBeat:
    text: str
    speed: float
    pause_after_ms: int
    intensity: Literal["normal", "peak"]


_SENTENCE_BREAK_RE = re.compile(r"(?<=[.!?…])\s+")


def plan_prosodic_beats(
    chunk_text: str,
    base_speed: float = 1.0,
    base_pause_ms: int = 180,
    style: ProsodyStyle = "expressive",
    lang_code: str = "a",
) -> List[ProsodicBeat]:
    """
    Breaks a chunk into sentence-level prosodic beats with natural human pacing,
    pitch/style intensity shifts for questions/exclamations/emphatic turns, and
    organic breathing pauses.
    """
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", chunk_text.strip()) if p.strip()]
    beats: List[ProsodicBeat] = []

    for p_idx, para in enumerate(paragraphs):
        sentences = [s.strip() for s in _SENTENCE_BREAK_RE.split(para) if s.strip()]
        for s_idx, raw_sentence in enumerate(sentences):
            annotated = apply_pronunciation_hints(raw_sentence, lang_code=lang_code)
            is_last_in_para = s_idx == len(sentences) - 1
            is_last_para = p_idx == len(paragraphs) - 1

            ends_question = raw_sentence.endswith("?")
            ends_exclaim = raw_sentence.endswith("!")
            has_contrast_dash = "—" in raw_sentence or " - " in raw_sentence
            is_short_punch = len(raw_sentence) <= 55
            is_long_clause = len(raw_sentence) >= 165

            speed_mult = 1.0
            pause_ms = base_pause_ms
            intensity: Literal["normal", "peak"] = "normal"

            if style == "expressive":
                if ends_exclaim:
                    speed_mult = 1.04
                    pause_ms = max(base_pause_ms, 260)
                    intensity = "peak"
                elif ends_question:
                    speed_mult = 1.03
                    pause_ms = max(base_pause_ms, 310)
                    intensity = "peak"
                elif is_short_punch:
                    speed_mult = 1.02
                    pause_ms = max(base_pause_ms, 220)
                    intensity = "peak"
                elif has_contrast_dash:
                    speed_mult = 0.98
                    pause_ms = max(base_pause_ms, 250)
                elif is_long_clause:
                    speed_mult = 0.97
                    pause_ms = max(base_pause_ms, 270)
                else:
                    # Subtle alternating cadence so multi-sentence paragraphs feel alive
                    speed_mult = 1.01 if s_idx % 2 == 0 else 0.985
                    pause_ms = max(base_pause_ms, 230)
            elif style == "calm":
                speed_mult = 0.94
                pause_ms = max(base_pause_ms, 300)
            else:
                # 'natural'
                if ends_question or ends_exclaim:
                    speed_mult = 1.02
                    pause_ms = max(base_pause_ms, 250)
                else:
                    pause_ms = max(base_pause_ms, 200)

            if is_last_in_para and not is_last_para:
                pause_ms = max(pause_ms, 400)

            effective_speed = max(0.65, min(1.85, base_speed * speed_mult))
            beats.append(
                ProsodicBeat(
                    text=annotated,
                    speed=effective_speed,
                    pause_after_ms=pause_ms,
                    intensity=intensity,
                )
            )

    return beats


def apply_studio_polish(waveform: np.ndarray, sample_rate: int = 24000) -> np.ndarray:
    """
    Applies gentle fade edges and consistent podcast-broadcast RMS loudness leveling
    with soft-knee peak limiting so voices sound clear, balanced, and free of clicks.
    """
    if waveform.size == 0:
        return waveform

    arr = waveform.astype(np.float32, copy=True)

    # 5ms click-free fade-in / fade-out
    fade_len = min(int(sample_rate * 0.005), arr.size // 4)
    if fade_len > 1:
        ramp = np.linspace(0.0, 1.0, fade_len, dtype=np.float32)
        arr[:fade_len] *= ramp
        arr[-fade_len:] *= ramp[::-1]

    # Target natural broadcast RMS (~0.11) with soft limiting
    rms = float(np.sqrt(np.mean(arr * arr)))
    if rms > 1e-4:
        gain = min(2.0, max(0.5, 0.11 / rms))
        arr *= gain

    # Soft tanh saturation only above 0.88 to keep dynamics crisp without clipping
    peak = float(np.max(np.abs(arr)))
    if peak > 0.95:
        arr = np.tanh(arr * 1.15) * 0.94

    return arr.astype(np.float32)
