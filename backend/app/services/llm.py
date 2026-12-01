"""Small Groq client for the chatbot checks (Qwen3, which also reads images).

Returns parsed JSON or None. None means "no AI available" (offline, no key, timeout, bad answer): the
caller then falls back to rule checks and marks the answer "not verified automatically".
Privacy: callers never send ID cards or ownership papers here, only bills, panel photos and text answers.
"""
import base64
import io
import json
import logging
import re
import time

import httpx
from PIL import Image

from ..config import settings

log = logging.getLogger("gpc.llm")
URL = "https://api.groq.com/openai/v1/chat/completions"


def _shrink(image: bytes, mime: str) -> tuple[bytes, str]:
    """Downscale to 1024 px max (JPEG) so one photo costs fewer tokens; the free Groq tier allows ~7000 per minute."""
    try:
        im = Image.open(io.BytesIO(image)).convert("RGB")
        im.thumbnail((1024, 1024))
        out = io.BytesIO()
        im.save(out, "JPEG", quality=85)
        return out.getvalue(), "image/jpeg"
    except Exception:
        return image, mime


def ask_json(instruction: str, text: str = "", image: bytes | None = None, mime: str = "image/jpeg") -> dict | None:
    content: list = [{"type": "text", "text": instruction + ("\n\nClient answer:\n" + text if text else "") +
                      "\n\nReply with one JSON object only, no explanation."}]
    if image is not None:
        image, mime = _shrink(image, mime)
        content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{base64.b64encode(image).decode()}"}})
    headers = {"Authorization": f"Bearer {settings.groq_api_key or 'proxy-injected'}", "Content-Type": "application/json"}
    body = {"model": settings.groq_model, "messages": [{"role": "user", "content": content}], "temperature": 0, "max_tokens": 700}
    try:
        r = httpx.post(URL, headers=headers, json=body, timeout=30)
        if r.status_code == 429:  # per-minute token limit: wait as told (max 20 s) and retry once
            m = re.search(r"try again in ([0-9.]+)s", r.text)
            time.sleep(min(20.0, float(m.group(1)) + 0.5) if m else 10)
            r = httpx.post(URL, headers=headers, json=body, timeout=30)
        if r.status_code != 200:
            log.info("groq status %s", r.status_code)
            return None
        out = r.json()["choices"][0]["message"]["content"]
        out = re.sub(r"<think>.*?</think>", "", out, flags=re.S)
        m = re.search(r"\{.*\}", out, flags=re.S)
        return json.loads(m.group(0)) if m else None
    except Exception as e:  # offline, timeout, bad JSON
        log.info("groq unavailable: %s", type(e).__name__)
        return None
