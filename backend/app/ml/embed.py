"""
ml/embed.py
-----------
Singleton wrapper around SentenceTransformer.

The model is loaded ONCE at module-import time so that subsequent calls
to `embed()` are fast and do not reload the model on every request.
"""

import logging
import numpy as np
from sentence_transformers import SentenceTransformer
from app.config.ats_config import MODEL_NAME

logger = logging.getLogger(__name__)

# ── Singleton model load ──────────────────────────────────────────────────────
try:
    _model: SentenceTransformer = SentenceTransformer(MODEL_NAME)
    logger.info("SentenceTransformer model '%s' loaded successfully.", MODEL_NAME)
except Exception as exc:  # pragma: no cover
    logger.critical("Failed to load SentenceTransformer model: %s", exc)
    raise


def embed(text: str) -> np.ndarray:
    """
    Encode *text* into a unit-normalised embedding vector.

    Normalisation means cosine similarity reduces to a dot product,
    which is faster and numerically equivalent.

    Parameters
    ----------
    text : str
        Raw text to encode.

    Returns
    -------
    np.ndarray
        1-D float32 array of shape (hidden_dim,), L2-normalised.
    """
    if not text or not text.strip():
        # Return a zero vector for empty input — cosine similarity will be 0
        dim: int = _model.get_sentence_embedding_dimension()
        return np.zeros(dim, dtype=np.float32)

    vector: np.ndarray = _model.encode(text, convert_to_numpy=True, normalize_embeddings=True)
    return vector


def cosine_similarity(vec_a: np.ndarray, vec_b: np.ndarray) -> float:
    """
    Compute cosine similarity between two *normalised* vectors.

    Since both vectors are already L2-normalised by `embed()`, this is
    simply the dot product, clamped to [-1, 1].

    Returns
    -------
    float
        Similarity in the range [0.0, 1.0] (clamped; negative similarity
        is treated as 0 because it has no practical meaning in text matching).
    """
    score: float = float(np.dot(vec_a, vec_b))
    return max(0.0, min(1.0, score))
