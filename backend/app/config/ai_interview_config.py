"""
config/ai_interview_config.py
------------------------------
Central configuration for the AI Interview module.
All values are read from environment variables with safe defaults.
No cloud APIs — everything is local (Ollama + faster-whisper).

v3.0.0 — Updated for 20-question adaptive interviews with question pools.
"""

import os

# ── Ollama (local LLM) ────────────────────────────────────────────────────────
OLLAMA_BASE_URL: str = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
OLLAMA_MODEL: str    = os.getenv("OLLAMA_MODEL", "mistral")
OLLAMA_TIMEOUT: int  = int(os.getenv("OLLAMA_TIMEOUT", "180"))  # seconds — increased for pool generation
OLLAMA_MAX_RETRIES: int = int(os.getenv("OLLAMA_MAX_RETRIES", "3"))
OLLAMA_RETRY_DELAY: float = float(os.getenv("OLLAMA_RETRY_DELAY", "2.0"))  # seconds between retries

# ── Whisper (local STT) ───────────────────────────────────────────────────────
WHISPER_MODEL: str    = os.getenv("WHISPER_MODEL", "base")        # tiny|base|small|medium
WHISPER_DEVICE: str   = os.getenv("WHISPER_DEVICE", "cpu")        # cpu | cuda
WHISPER_LANGUAGE: str = os.getenv("WHISPER_LANGUAGE", "en")

# ── Interview flow limits ─────────────────────────────────────────────────────
AI_INTERVIEW_MAX_QUESTIONS: int  = int(os.getenv("AI_INTERVIEW_MAX_QUESTIONS", "20"))
AI_INTERVIEW_MIN_QUESTIONS: int  = int(os.getenv("AI_INTERVIEW_MIN_QUESTIONS", "15"))
AI_INTERVIEW_QUESTION_POOL_SIZE: int = int(os.getenv("AI_INTERVIEW_QUESTION_POOL_SIZE", "28"))

# ── Per-question time budgets (seconds) ───────────────────────────────────────
QUESTION_TIME_SIMPLE:  int = int(os.getenv("QUESTION_TIME_SIMPLE",  "45"))   # 30–45 sec
QUESTION_TIME_MEDIUM:  int = int(os.getenv("QUESTION_TIME_MEDIUM",  "90"))   # 60–90 sec
QUESTION_TIME_COMPLEX: int = int(os.getenv("QUESTION_TIME_COMPLEX", "150"))  # 120–180 sec

# ── Anti-repetition ───────────────────────────────────────────────────────────
QUESTION_SIMILARITY_THRESHOLD: float = float(os.getenv("QUESTION_SIMILARITY_THRESHOLD", "0.65"))

# ── Monitoring / warning thresholds ──────────────────────────────────────────
MAX_WARNINGS_BEFORE_TERMINATION: int = int(os.getenv("MAX_WARNINGS_BEFORE_TERMINATION", "3"))

# ── Audio upload ──────────────────────────────────────────────────────────────
AUDIO_UPLOAD_DIR: str      = os.getenv("AUDIO_UPLOAD_DIR", "storage/ai_interview_audio")
MAX_AUDIO_SIZE_MB: int     = int(os.getenv("MAX_AUDIO_SIZE_MB", "25"))
ALLOWED_AUDIO_TYPES: list  = [
    "audio/webm", "audio/ogg", "audio/wav", "audio/mp4",
    "audio/mpeg", "audio/x-m4a", "application/octet-stream",
]
