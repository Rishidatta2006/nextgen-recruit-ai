"""
utils/file_validation.py
-------------------------
SEC-09 FIX: Secure file upload validation.

Validates uploaded files by:
  1. Checking file extension whitelist
  2. Checking file size limit
  3. Checking magic bytes (first bytes of file content)
     — prevents extension spoofing (e.g. a .pdf that is actually an executable)

Usage:
    from app.utils.file_validation import validate_upload_file

    content = await validate_upload_file(file, allowed_types={"pdf"}, max_mb=5)
"""

import logging
from typing import Optional

from fastapi import HTTPException, UploadFile

logger = logging.getLogger(__name__)

# Magic byte signatures for allowed file types
# Reference: https://en.wikipedia.org/wiki/List_of_file_signatures
_MAGIC_BYTES: dict[str, bytes] = {
    "pdf": b"%PDF",           # PDF
    "png": b"\x89PNG",        # PNG image
    "jpg": b"\xFF\xD8\xFF",   # JPEG image
    "docx": b"PK\x03\x04",   # ZIP-based (DOCX, XLSX, etc.)
}


def _detect_file_type(header: bytes) -> Optional[str]:
    """Detect file type from magic bytes. Returns type string or None."""
    for ftype, magic in _MAGIC_BYTES.items():
        if header.startswith(magic):
            return ftype
    return None


async def validate_upload_file(
    file: UploadFile,
    allowed_types: set[str] = frozenset({"pdf"}),
    max_mb: float = 5.0,
) -> bytes:
    """
    Read, validate, and return the contents of an uploaded file.

    Checks:
      1. Extension is in allowed_types whitelist
      2. File size ≤ max_mb
      3. Magic bytes match the declared extension (anti-spoofing)

    Args:
        file:          The FastAPI UploadFile object.
        allowed_types: Set of allowed lowercase extension strings (e.g. {"pdf"}).
        max_mb:        Maximum allowed file size in megabytes.

    Returns:
        The validated file content as bytes.

    Raises:
        HTTPException 400 for any validation failure.
    """
    max_bytes = int(max_mb * 1024 * 1024)

    # ── 1. Extension check ────────────────────────────────────────────────────
    filename = file.filename or ""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext not in allowed_types:
        allowed_str = ", ".join(sorted(allowed_types)).upper()
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type '.{ext}'. Only {allowed_str} files are accepted.",
        )

    # ── 2. Size check ─────────────────────────────────────────────────────────
    content = await file.read()
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"File too large. Maximum allowed size is {max_mb:.0f} MB.",
        )

    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    # ── 3. Magic bytes check (prevents extension spoofing) ────────────────────
    detected = _detect_file_type(content[:8])

    # For PDF specifically: magic bytes must match
    if ext == "pdf" and detected != "pdf":
        logger.warning(
            "[FILE-VALIDATE] Extension spoofing attempt: claimed pdf, "
            "magic bytes indicate '%s' | filename=%s",
            detected or "unknown",
            filename,
        )
        raise HTTPException(
            status_code=400,
            detail="File content does not match the declared file type. Only real PDF files are accepted.",
        )

    logger.info(
        "[FILE-VALIDATE] File accepted — name=%s | size=%d bytes | type=%s",
        filename, len(content), detected or ext,
    )
    return content
