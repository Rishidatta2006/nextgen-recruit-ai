"""
utils/resume_parser.py
----------------------
Extract and clean text from a PDF resume using pdfplumber.

Why pdfplumber?
  - Handles multi-column layouts better than PyPDF2
  - Returns per-page text cleanly
  - Pure-Python, no system dependencies

Usage:
    from app.utils.resume_parser import extract_resume_text
    text = extract_resume_text("storage/resumes/1_resume.pdf")
"""

import logging
from app.utils.text_processing import clean_text

logger = logging.getLogger(__name__)


def extract_resume_text(pdf_path: str) -> str:
    """
    Extract all text from a PDF file and return it as a single cleaned string.

    Parameters
    ----------
    pdf_path : str
        Absolute or relative path to the PDF file.

    Returns
    -------
    str
        Cleaned, lowercased, whitespace-normalised text.
        Returns empty string if the file cannot be read or has no text.
    """
    try:
        import pdfplumber  # late import — only loaded when needed
    except ImportError:
        logger.error(
            "pdfplumber is not installed. Run: pip install pdfplumber"
        )
        return ""

    raw_pages: list[str] = []

    try:
        with pdfplumber.open(pdf_path) as pdf:
            for page_num, page in enumerate(pdf.pages, start=1):
                page_text = page.extract_text()
                if page_text:
                    raw_pages.append(page_text)
                else:
                    logger.debug(
                        "Page %d of '%s' returned no text (image-only?).",
                        page_num, pdf_path,
                    )
    except FileNotFoundError:
        logger.error("Resume file not found: %s", pdf_path)
        return ""
    except Exception as exc:
        logger.error("Failed to parse PDF '%s': %s", pdf_path, exc)
        return ""

    if not raw_pages:
        logger.warning("No text could be extracted from '%s'.", pdf_path)
        return ""

    raw_text = " ".join(raw_pages)
    cleaned = clean_text(raw_text)
    logger.debug(
        "Extracted %d chars from '%s' (cleaned: %d chars).",
        len(raw_text), pdf_path, len(cleaned),
    )
    return cleaned
