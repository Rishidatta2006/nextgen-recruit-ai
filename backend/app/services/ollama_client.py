"""
services/ollama_client.py
--------------------------
Shared base Ollama HTTP client — ACTION 2.1: Eliminate duplicated client code.

Both ollama_service.py and rejection_explanation_service.py previously had
identical _call_ollama(), _call_ollama_with_retry(), and _extract_json_safe()
implementations. This module provides a single authoritative version.

Usage:
    from app.services.ollama_client import call_ollama, extract_json_safe

The individual services import from this module instead of maintaining
their own copies.
"""

import json
import logging
import os
import re
import time
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)

# ── Configuration (reads from environment or falls back to ai_interview_config) ──
try:
    from app.config.ai_interview_config import (
        OLLAMA_BASE_URL,
        OLLAMA_MODEL,
        OLLAMA_TIMEOUT,
        OLLAMA_MAX_RETRIES,
        OLLAMA_RETRY_DELAY,
    )
except ImportError:
    # Fallback defaults if config module is not yet available
    OLLAMA_BASE_URL   = os.environ.get("OLLAMA_BASE_URL", "http://localhost:11434")
    OLLAMA_MODEL      = os.environ.get("OLLAMA_MODEL", "mistral")
    OLLAMA_TIMEOUT    = 120
    OLLAMA_MAX_RETRIES = 3
    OLLAMA_RETRY_DELAY = 2.0


# ── Low-level call ─────────────────────────────────────────────────────────────

def _call_ollama_raw(
    prompt: str,
    expect_json: bool = True,
    model: Optional[str] = None,
    timeout: Optional[float] = None,
) -> str:
    """
    Send a single prompt to Ollama, return raw response text or ''.
    Does NOT retry — use call_ollama() for retry logic.
    """
    endpoint = f"{OLLAMA_BASE_URL}/api/generate"
    payload: dict[str, Any] = {
        "model": model or OLLAMA_MODEL,
        "prompt": prompt,
        "stream": False,
    }
    if expect_json:
        payload["format"] = "json"

    logger.debug(
        "[OLLAMA-CLIENT] → %s | model=%s | prompt_len=%d",
        endpoint, payload["model"], len(prompt),
    )

    try:
        with httpx.Client(timeout=timeout or OLLAMA_TIMEOUT) as client:
            resp = client.post(endpoint, json=payload)
            resp.raise_for_status()
            data = resp.json()
            raw = data.get("response", "").strip()
            logger.debug("[OLLAMA-CLIENT] ← %d chars | preview: %s", len(raw), raw[:300])
            return raw

    except httpx.ConnectError:
        logger.error(
            "[OLLAMA-CLIENT] Cannot connect to %s — is 'ollama serve' running?",
            OLLAMA_BASE_URL,
        )
        return ""
    except httpx.TimeoutException:
        logger.error("[OLLAMA-CLIENT] Request timed out after %ds", timeout or OLLAMA_TIMEOUT)
        return ""
    except Exception as exc:
        logger.error("[OLLAMA-CLIENT] Unexpected error: %s", exc, exc_info=True)
        return ""


# ── Public API with retry logic ────────────────────────────────────────────────

def call_ollama(
    prompt: str,
    expect_json: bool = True,
    max_retries: Optional[int] = None,
    model: Optional[str] = None,
    timeout: Optional[float] = None,
) -> str:
    """
    Call Ollama with exponential backoff retry on failure.

    Args:
        prompt:      The full prompt string to send to the model.
        expect_json: If True, adds format=json to request (guides model output).
        max_retries: Override the default retry count (default: OLLAMA_MAX_RETRIES).
        model:       Override the default model name.
        timeout:     Override the default timeout in seconds.

    Returns:
        Raw response string from the model, or '' if all retries fail.
    """
    retries = max_retries if max_retries is not None else OLLAMA_MAX_RETRIES

    for attempt in range(1, retries + 1):
        raw = _call_ollama_raw(prompt, expect_json, model=model, timeout=timeout)
        if raw:
            return raw

        if attempt < retries:
            wait = OLLAMA_RETRY_DELAY * (2 ** (attempt - 1))  # exponential: 2s, 4s, 8s
            logger.warning(
                "[OLLAMA-CLIENT] Attempt %d/%d failed — retrying in %.1fs",
                attempt, retries, wait,
            )
            time.sleep(wait)
        else:
            logger.error("[OLLAMA-CLIENT] All %d attempts exhausted.", retries)

    return ""


# ── JSON extraction ────────────────────────────────────────────────────────────

def extract_json_safe(raw: str) -> Optional[dict]:
    """
    Robustly extract a JSON object from raw model output.

    Tries three strategies in order:
      1. Direct json.loads() — fastest path for well-formed responses
      2. Extract from markdown ```json ... ``` fenced block
      3. Find first { ... } blob via regex

    Returns:
        Parsed dict, or None if all strategies fail.
    """
    if not raw:
        return None

    # Strategy 1: direct parse
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        pass

    # Strategy 2: markdown code block
    md = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", raw, re.DOTALL)
    if md:
        try:
            return json.loads(md.group(1))
        except json.JSONDecodeError:
            pass

    # Strategy 3: first { ... } block
    brace = re.search(r"\{.*\}", raw, re.DOTALL)
    if brace:
        try:
            return json.loads(brace.group(0))
        except json.JSONDecodeError:
            pass

    logger.warning(
        "[OLLAMA-CLIENT] JSON extraction failed. Raw (first 400 chars): %s",
        raw[:400],
    )
    return None
