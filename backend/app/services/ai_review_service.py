import httpx
import json
import logging
from typing import Dict, Any

logger = logging.getLogger(__name__)

OLLAMA_BASE_URL = "http://localhost:11434"

async def get_ai_code_review(code: str, language: str) -> Dict[str, Any]:
    """
    Requests an expert code review and score from Mistral via Ollama.
    Returns a dict with 'expert_score' (0-100) and 'review_summary' (string).
    """
    if not code or len(code.strip()) < 10:
        return {
            "expert_score": 0.0,
            "review_summary": "Code is too short for meaningful analysis."
        }
        
    prompt = f"""You are an Expert Senior Software Engineer reviewing a candidate's submitted {language} coding solution.
You must critically evaluate the solution for an automated hiring system.

Code to review:
```{language}
{code}
```

Evaluate the code based on:
1. Optimal time and space complexity. Does it use proper data structures? (e.g., O(N) vs O(N^2)). Optimal solutions get higher scores.
2. Industry Best Practices, readability, and clean code principles.
3. Edge case handling (if apparent from the structure).

Provide a JSON response ONLY, with the following exact structure, no markdown wrappers, no extra text:
{{
    "expert_score": <integer between 0 and 100>,
    "review_summary": "<A 2-4 sentence summary of the code feedback, explicitly mentioning its time/space efficiency and readability>"
}}
"""

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{OLLAMA_BASE_URL}/api/generate",
                json={
                    "model": "mistral",
                    "prompt": prompt,
                    "stream": False,
                    "format": "json",
                },
                timeout=30.0
            )

            if response.status_code == 200:
                data = response.json()
                ai_response_text = data.get("response", "{}").strip()
                
                try:
                    result_json = json.loads(ai_response_text)
                    return {
                        "expert_score": float(result_json.get("expert_score", 50.0)),
                        "review_summary": str(result_json.get("review_summary", "Review completed successfully."))
                    }
                except json.JSONDecodeError:
                    logger.error(f"[AI-REVIEW] Failed to parse JSON from Mistral: {ai_response_text}")
                    return {
                        "expert_score": 50.0,
                        "review_summary": "AI review generated invalid format. The code was analyzed but structured feedback could not be parsed."
                    }
            else:
                logger.error(f"[AI-REVIEW] Ollama returned HTTP {response.status_code}")
                return {
                    "expert_score": 50.0,  # Default fallback score so it doesn't fail the candidate entirely
                    "review_summary": "AI Review engine not responding."
                }

    except Exception as e:
        logger.error(f"[AI-REVIEW] Error calling Ollama Mistral: {e}")
        return {
            "expert_score": 50.0,
            "review_summary": "AI Code Analysis is currently unavailable."
        }
