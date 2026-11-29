import re
from typing import List


_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?…])\s+|\n{2,}")
_CLAUSE_SPLIT_RE = re.compile(r"(?<=[;:—,])\s+|\n+")


def chunk_text_for_tts(text: str, max_chars: int = 450) -> List[str]:
    """
    Deterministically split arbitrarily long text into TTS-safe chunks without
    rewriting, censoring, summarizing, or omitting any characters of content.
    """
    cleaned = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not cleaned:
        return []

    if len(cleaned) <= max_chars:
        return [cleaned]

    raw_sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(cleaned) if s.strip()]
    chunks: List[str] = []
    current = ""

    def flush() -> None:
        nonlocal current
        if current.strip():
            chunks.append(current.strip())
        current = ""

    for sentence in raw_sentences:
        if len(sentence) <= max_chars:
            candidate = f"{current} {sentence}".strip() if current else sentence
            if len(candidate) <= max_chars:
                current = candidate
            else:
                flush()
                current = sentence
        else:
            flush()
            # Split extra-long sentence on clauses, then words if needed
            clauses = [c.strip() for c in _CLAUSE_SPLIT_RE.split(sentence) if c.strip()]
            for clause in clauses:
                if len(clause) <= max_chars:
                    candidate = f"{current} {clause}".strip() if current else clause
                    if len(candidate) <= max_chars:
                        current = candidate
                    else:
                        flush()
                        current = clause
                else:
                    flush()
                    words = clause.split()
                    for word in words:
                        if len(word) > max_chars:
                            # Hard slice pathological unbroken tokens so nothing is dropped
                            flush()
                            for idx in range(0, len(word), max_chars):
                                chunks.append(word[idx : idx + max_chars])
                        else:
                            candidate = f"{current} {word}".strip() if current else word
                            if len(candidate) <= max_chars:
                                current = candidate
                            else:
                                flush()
                                current = word
                    flush()
            flush()

    flush()
    return chunks
