import os
import sys
from urllib.parse import urlencode

import httpx
from dotenv import load_dotenv

load_dotenv()

PLIVO_AUTH_ID = os.getenv("PLIVO_AUTH_ID", "")
PLIVO_AUTH_TOKEN = os.getenv("PLIVO_AUTH_TOKEN", "")
PLIVO_CALLER_ID = os.getenv("PLIVO_CALLER_ID", "")
PLIVO_ANSWER_BASE_URL = os.getenv(
    "PLIVO_ANSWER_BASE_URL",
    "https://sales.click4trip.in/api/voice/ai-calls/plivo-answer/",
)
PLIVO_HANGUP_URL = os.getenv(
    "PLIVO_HANGUP_URL",
    "https://sales.click4trip.in/api/voice/ai-calls/status/",
)


def pick_language(whatsapp_text: str) -> str:
    """Guess language from the lead's WhatsApp messages."""
    if any("ഀ" <= ch <= "ൿ" for ch in whatsapp_text):
        return "ml-IN"
    if any("ऀ" <= ch <= "ॿ" for ch in whatsapp_text):
        return "hi-IN"
    return "en-IN"


def call_lead(phone: str, lang: str = "ml-IN", lead_id: str = "") -> str:
    """Initiate an outbound Plivo call and return Plivo's request_uuid."""
    if not PLIVO_AUTH_ID or not PLIVO_AUTH_TOKEN or not PLIVO_CALLER_ID:
        raise RuntimeError("PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, and PLIVO_CALLER_ID must be set")

    query = urlencode({"lang": lang, "lead_id": lead_id})
    answer_url = f"{PLIVO_ANSWER_BASE_URL}?{query}"

    url = f"https://api.plivo.com/v1/Account/{PLIVO_AUTH_ID}/Call/"
    response = httpx.post(
        url,
        auth=(PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN),
        json={
            "from": PLIVO_CALLER_ID,
            "to": phone,
            "answer_url": answer_url,
            "answer_method": "POST",
            "hangup_url": PLIVO_HANGUP_URL,
            "hangup_method": "POST",
        },
        timeout=30,
    )
    response.raise_for_status()
    data = response.json()
    request_uuid = data.get("request_uuid", "")
    print("Plivo call queued. request_uuid:", request_uuid)
    return request_uuid


if __name__ == "__main__":
    # Usage: python trigger_call.py +9198XXXXXXXX ml-IN LEAD123
    target_phone = sys.argv[1]
    target_lang = sys.argv[2] if len(sys.argv) > 2 else "ml-IN"
    target_lead_id = sys.argv[3] if len(sys.argv) > 3 else ""
    call_lead(target_phone, target_lang, target_lead_id)

