
from urllib.parse import urlencode
from xml.sax.saxutils import escape

import requests
from django.conf import settings


def pick_language(whatsapp_text: str) -> str:
    """Detect Malayalam, Hindi, or English from the lead's recent message text."""
    text = whatsapp_text or ""
    if any("ഀ" <= ch <= "ൿ" for ch in text):
        return "ml-IN"
    if any("ऀ" <= ch <= "ॿ" for ch in text):
        return "hi-IN"
    return "en-IN"


def build_stream_xml(ws_url: str) -> str:
    """Build Plivo XML instructing Plivo to open a bidirectional 8kHz mu-law stream."""
    safe_url = escape(ws_url)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        "<Response>"
        '<Stream bidirectional="true" keepCallAlive="true" '
        'contentType="audio/x-mulaw;rate=8000">'
        f"{safe_url}"
        "</Stream>"
        "</Response>"
    )


def trigger_plivo_call(
    phone_number: str,
    language: str = "ml-IN",
    ai_call_id: str = "",
    answer_base_url: str = "",
    hangup_url: str = "",
) -> dict:
    """
    Place an outbound Plivo call via REST API.

    Returns Plivo's JSON response containing `request_uuid`.
    """
    auth_id = getattr(settings, "PLIVO_AUTH_ID", "")
    auth_token = getattr(settings, "PLIVO_AUTH_TOKEN", "")
    caller_id = getattr(settings, "PLIVO_CALLER_ID", "")

    if not auth_id or not auth_token or not caller_id:
        raise ValueError("PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, and PLIVO_CALLER_ID must be configured.")

    base_public = (getattr(settings, "BACKEND_PUBLIC_URL", "") or "http://127.0.0.1:8000").rstrip("/")
    resolved_answer_base = answer_base_url or f"{base_public}/api/voice/ai-calls/plivo-answer/"
    resolved_hangup_url = hangup_url or f"{base_public}/api/voice/ai-calls/status/"

    query = urlencode({"lang": language, "ai_call_id": str(ai_call_id)})
    answer_url = f"{resolved_answer_base}?{query}"

    url = f"https://api.plivo.com/v1/Account/{auth_id}/Call/"
    response = requests.post(
        url,
        auth=(auth_id, auth_token),
        json={
            "from": caller_id,
            "to": phone_number,
            "answer_url": answer_url,
            "answer_method": "POST",
            "hangup_url": resolved_hangup_url,
            "hangup_method": "POST",
        },
        timeout=30,
    )
    response.raise_for_status()
    return response.json()

