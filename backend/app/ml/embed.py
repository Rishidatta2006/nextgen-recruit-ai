"""
ml/embed.py
-----------
Lazy, thread-safe singleton wrapper around SentenceTransformer.

Optional ML dependencies (`numpy` and `sentence_transformers`) are imported
only when `embed()` or `cosine_similarity()` is actually invoked, so ordinary
API modules can import and run without loading or downloading ML models.
"""

import logging
import threading
from typing import Any

from app.config.ats_config import MODEL_NAME

logger = logging.getLogger(__name__)

# Retained as a module attribute for backwards-compatible re-export in model_loader.py.
# Never initialized at module-import time.
_model: Any = None
_model_lock = threading.Lock()


def _get_model() -> Any:
    """Lazily initialize and cache the SentenceTransformer singleton once."""
    global _model
    if _model is not None:
        return _model

    with _model_lock:
        if _model is not None:
            return _model

        try:
            from sentence_transformers import SentenceTransformer
        except ImportError as exc:
            logger.error("Optional ML dependency 'sentence-transformers' is not installed.")
            raise RuntimeError(
                "ATS embedding dependencies are not available in this environment."
            ) from exc

        try:
            loaded = SentenceTransformer(MODEL_NAME)
            logger.info("SentenceTransformer model '%s' loaded successfully.", MODEL_NAME)
            _model = loaded
            return _model
        except Exception as exc:
            logger.error(
                "Failed to load SentenceTransformer model '%s': %s",
                MODEL_NAME,
                type(exc).__name__,
            )
            raise RuntimeError(
                "ATS embedding model failed to initialize."
            ) from exc


def embed(text: str) -> Any:
    """
    Encode *text* into a unit-normalised embedding vector.

    Normalisation means cosine similarity reduces to a dot product,
    which is faster and numerically equivalent.
    """
    try:
        import numpy as np
    except ImportError as exc:
        logger.error("Optional ML dependency 'numpy' is not installed.")
        raise RuntimeError(
            "ATS numeric dependencies are not available in this environment."
        ) from exc

    model = _get_model()
    if not text or not text.strip():
        dim: int = model.get_sentence_embedding_dimension()
        return np.zeros(dim, dtype=np.float32)

    return model.encode(text, convert_to_numpy=True, normalize_embeddings=True)


def cosine_similarity(vec_a: Any, vec_b: Any) -> float:
    """
    Compute cosine similarity between two *normalised* vectors.

    Returns float clamped to [0.0, 1.0].
    """
    try:
        import numpy as np
    except ImportError as exc:
        logger.error("Optional ML dependency 'numpy' is not installed.")
        raise RuntimeError(
            "ATS numeric dependencies are not available in this environment."
        ) from exc

    score: float = float(np.dot(vec_a, vec_b))
    return max(0.0, min(1.0, score))
