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
    Read (bounded), validate, and return the contents of an uploaded file.

    Checks:
      1. Extension is in allowed_types whitelist
      2. Streamed read capped at max_bytes + 1 (never reads unbounded bodies)
      3. Non-empty file content
      4. Magic bytes match the declared extension (anti-spoofing; does NOT
         guarantee a PDF document is free of malicious content)

    Note: Endpoint-level bounded reads complement — but do not replace —
    reverse-proxy or ASGI multipart request-body size limits.
    """
    max_bytes = int(max_mb * 1024 * 1024)
    chunk_size = 64 * 1024

    # ── 1. Extension check ────────────────────────────────────────────────────
    filename = file.filename or ""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext not in allowed_types:
        allowed_str = ", ".join(sorted(allowed_types)).upper()
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type '.{ext}'. Only {allowed_str} files are accepted.",
        )

    # ── 2. Bounded streaming size check (at most max_bytes + 1 bytes) ─────────
    buffer = bytearray()
    try:
        while len(buffer) <= max_bytes:
            remaining = (max_bytes + 1) - len(buffer)
            chunk = await file.read(min(chunk_size, remaining))
            if not chunk:
                break
            buffer.extend(chunk)
    finally:
        try:
            await file.seek(0)
        except Exception:
            pass

    if len(buffer) > max_bytes:
        raise HTTPException(
            status_code=400,
            detail=f"File too large. Maximum allowed size is {max_mb:.0f} MB.",
        )

    if len(buffer) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    content = bytes(buffer)

    # ── 3. Magic bytes check (do not rely solely on client MIME type) ─────────
    detected = _detect_file_type(content[:8])

    if ext == "pdf" and detected != "pdf":
        logger.warning(
            "[FILE-VALIDATE] Extension/signature mismatch: claimed=.pdf | detected=%s | size=%d bytes",
            detected or "unknown",
            len(content),
        )
        raise HTTPException(
            status_code=400,
            detail="File content does not match the declared file type. Only real PDF files are accepted.",
        )

    logger.info(
        "[FILE-VALIDATE] File accepted — type=%s | size=%d bytes",
        detected or ext,
        len(content),
    )
    return content


def build_safe_resume_download_response(
    resume_path: Optional[str],
    storage_dir: str,
    download_filename: str,
):
    """
    Validate storage-root containment, PDF extension, existence, and PDF magic
    bytes before returning an authenticated attachment Response with no-store
    caching. Never exposes filesystem paths in errors or headers.
    """
    import os
    import re
    from fastapi.responses import FileResponse

    if not resume_path or not isinstance(resume_path, str):
        raise HTTPException(status_code=404, detail="No resume is on file.")

    root_real = os.path.realpath(storage_dir)
    # Reject relative traversal outside storage_dir and symlink escapes
    raw_target = resume_path if os.path.isabs(resume_path) else os.path.join(root_real, os.path.basename(resume_path))
    target_real = os.path.realpath(raw_target)

    try:
        contained = os.path.commonpath([root_real, target_real]) == root_real
    except ValueError:
        contained = False

    if not contained or target_real == root_real:
        logger.warning("[FILE-DOWNLOAD] Blocked resume path outside storage root.")
        raise HTTPException(status_code=404, detail="Resume file is unavailable.")

    if not target_real.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Stored resume is not a valid PDF file.")

    if not os.path.isfile(target_real):
        raise HTTPException(status_code=404, detail="Resume file was not found.")

    try:
        with open(target_real, "rb") as fh:
            header = fh.read(8)
    except OSError:
        raise HTTPException(status_code=404, detail="Resume file is unavailable.")

    if not header.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Stored resume is not a valid PDF file.")

    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", os.path.basename(download_filename)) or "resume.pdf"
    if not safe_name.lower().endswith(".pdf"):
        safe_name = f"{safe_name}.pdf"

    return FileResponse(
        path=target_real,
        media_type="application/pdf",
        filename=safe_name,
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
