"""Google's Gemini models for the bots, always inside the AI budget: checked before each call, its cost recorded after.

Google has two doors to the same models: the Gemini API (keys made in AI Studio) and Vertex AI express mode (Google
Cloud keys bound to a service account). GEMINI_VIA picks the one to try first; the other is tried if Google refuses
the key there, so either kind of key works. Needs GEMINI_API_KEY. Errors never repeat what was sent: the run logs are
public.
"""
import base64
import json
import os

import httpx

from .broker import AgentError
from .budget import Budget

URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
    "vertex": "https://aiplatform.googleapis.com/v1/publishers/google/models/{model}:generateContent",
}
READ = "gemini-3.5-flash-lite"  # sorting and reading: cheap, thinking "minimal"
WRITE = "gemini-3.8-flash"  # writing in Tom's voice: lowest thinking level is "low"


class GeminiError(AgentError):
    pass


def available() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY"))


def ask(db, helper: str, model: str, prompt: str, *, image: bytes | None = None, files: list[tuple[str, bytes]] = (),
        file_tokens: int = 0, max_output: int = 800, thinking: str = "minimal", business_id: str | None = None,
        as_json: bool = True, http=httpx):
    """One call. Returns the parsed JSON (as_json) or the text. Raises BudgetBlocked when the cap says no.

    files are (mime type, bytes) pairs, such as PDFs and pictures, sent with the prompt; file_tokens is the caller's
    estimate of what they cost to read, so the budget check before the call is honest.
    """
    budget = Budget(db)
    attached = ([("image/png", image)] if image else []) + list(files)
    estimate = len(prompt) // 3 + (file_tokens or 1500 * len(attached))
    price = budget.check(helper, model, estimate, max_output, business_id)
    parts: list[dict] = [{"text": prompt}]
    for mime, data in attached:
        parts.append({"inline_data": {"mime_type": mime, "data": base64.b64encode(data).decode()}})
    config: dict = {"maxOutputTokens": max_output, "thinkingConfig": {"thinkingLevel": thinking}}
    if as_json:
        config["responseMimeType"] = "application/json"
    data = _post(model, {"contents": [{"role": "user", "parts": parts}], "generationConfig": config}, http)
    budget.record(helper, price, data.get("usageMetadata") or {}, business_id)
    try:
        candidate = data["candidates"][0]
        text = "".join(p.get("text", "") for p in candidate["content"]["parts"] if not p.get("thought"))
        if not as_json:
            return text.strip()
        found = json.loads(text)
        # Every helper asks for one JSON object; now and then Gemini wraps it in a list.
        if isinstance(found, list) and found and isinstance(found[0], dict):
            found = found[0]
        if not isinstance(found, dict):
            raise ValueError("not an object")
        return found
    except (KeyError, IndexError, ValueError):
        reason = ((data.get("candidates") or [{}])[0] or {}).get("finishReason") or "unknown"
        raise GeminiError(f"Gemini's answer wasn't complete (it stopped with {reason}).") from None


def _post(model: str, body: dict, http) -> dict:
    key = os.environ.get("GEMINI_API_KEY")
    if not key:
        raise GeminiError("GEMINI_API_KEY isn't set.")
    first = os.environ.get("GEMINI_VIA", "gemini")
    doors = [first] + [d for d in URLS if d != first]
    for i, door in enumerate(doors):
        response = http.post(URLS[door].format(model=model), headers={"x-goog-api-key": key}, json=body, timeout=300)
        if response.status_code in (401, 403) and i + 1 < len(doors):
            continue
        if response.status_code >= 300:
            raise GeminiError(f"Google refused the call (HTTP {response.status_code}).")
        return response.json()
    raise GeminiError("Google refused the key.")


def no_dashes(text: str) -> str:
    """Tom never writes long dashes: they read as AI. A dash between words becomes a comma."""
    import re

    return re.sub(r"\s*[—–]\s*", ", ", text)
