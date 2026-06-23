"""
services/whisper_service.py
-----------------------------
Speech-to-text transcription using faster-whisper (local CPU-friendly).

faster-whisper is a reimplementation of OpenAI Whisper using CTranslate2,
which runs well on Windows CPUs without requiring a GPU or ffmpeg binary on PATH.

Model is loaded ONCE at module import and reused across requests (lazy singleton).
Model size is configurable via WHISPER_MODEL env var (default: "base").
"""

import os
import logging
import tempfile
from typing import Optional

logger = logging.getLogger(__name__)

# ── Lazy singleton — loaded on first call ─────────────────────────────────────
_whisper_model = None


def _get_model():
    """Load the Whisper model once and cache it."""
    global _whisper_model
    if _whisper_model is None:
        from app.config.ai_interview_config import WHISPER_MODEL, WHISPER_DEVICE
        logger.info(
            "[WHISPER] Loading faster-whisper model='%s' device='%s'",
            WHISPER_MODEL, WHISPER_DEVICE
        )
        try:
            from faster_whisper import WhisperModel
            _whisper_model = WhisperModel(
                WHISPER_MODEL,
                device=WHISPER_DEVICE,
                compute_type="int8"   # int8 is fastest on CPU, good enough quality
            )
            logger.info("[WHISPER] Model loaded successfully.")
        except Exception as exc:
            logger.error("[WHISPER] Failed to load model: %s", exc)
            raise RuntimeError(f"Whisper model load failed: {exc}") from exc
    return _whisper_model


def transcribe_audio(audio_bytes: bytes, filename: str = "audio.webm") -> str:
    """
    Transcribe audio bytes to text using faster-whisper.

    Parameters
    ----------
    audio_bytes : bytes
        Raw audio file content uploaded by the frontend (webm/ogg/wav/mp4).
    filename : str
        Original filename — used only to determine temp file extension.

    Returns
    -------
    str
        Full transcription text. Returns empty string on failure (never raises).
    """
    from app.config.ai_interview_config import WHISPER_LANGUAGE

    # Determine extension from filename so temp file is correct
    ext = os.path.splitext(filename)[-1] or ".webm"

    # Write to a temp file — faster-whisper needs a file path, not bytes
    tmp_path: Optional[str] = None
    try:
        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp.write(audio_bytes)
            tmp_path = tmp.name

        logger.info(
            "[WHISPER] Transcribing file='%s' size=%d bytes", tmp_path, len(audio_bytes)
        )

        model = _get_model()
        segments, info = model.transcribe(
            tmp_path,
            language=WHISPER_LANGUAGE,
            beam_size=5,
            vad_filter=True,           # filter silent segments
            vad_parameters={"min_silence_duration_ms": 500},
        )

        # Collect all segments into a single string
        transcript = " ".join(seg.text.strip() for seg in segments).strip()

        logger.info(
            "[WHISPER] Transcript ready — detected_lang='%s' prob=%.2f | words=%d | preview='%s'",
            info.language,
            info.language_probability,
            len(transcript.split()),
            transcript[:120],
        )
        return transcript

    except Exception as exc:
        logger.error("[WHISPER] Transcription failed: %s", exc, exc_info=True)
        return ""   # Graceful fallback — never crash the interview flow

    finally:
        # Always clean up temp file
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def save_audio_file(audio_bytes: bytes, session_id: int, question_number: int,
                    original_filename: str = "audio.webm") -> str:
    """
    Save audio bytes to persistent storage for audit purposes.

    Returns the relative file path stored in the DB.
    Never raises — returns empty string on failure.
    """
    from app.config.ai_interview_config import AUDIO_UPLOAD_DIR

    try:
        os.makedirs(AUDIO_UPLOAD_DIR, exist_ok=True)
        ext = os.path.splitext(original_filename)[-1] or ".webm"
        fname = f"session_{session_id}_q{question_number}{ext}"
        fpath = os.path.join(AUDIO_UPLOAD_DIR, fname)

        with open(fpath, "wb") as f:
            f.write(audio_bytes)

        logger.info("[WHISPER] Audio saved: %s", fpath)
        return fpath

    except Exception as exc:
        logger.warning("[WHISPER] Could not save audio file: %s", exc)
        return ""
