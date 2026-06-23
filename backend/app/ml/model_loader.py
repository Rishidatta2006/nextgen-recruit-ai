"""
ml/model_loader.py
------------------
Public re-export of the SentenceTransformer singleton and helpers.

The actual model is loaded *once* at import time in embed.py.
This module simply re-exports those symbols so other parts of the
codebase can import from `app.ml.model_loader` without coupling
themselves directly to embed.py internals.

Usage:
    from app.ml.model_loader import embed, cosine_similarity
"""

from app.ml.embed import embed, cosine_similarity, _model as model  # noqa: F401

__all__ = ["embed", "cosine_similarity", "model"]
