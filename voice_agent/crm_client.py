"""HTTP client helpers for syncing AI call details and recordings to the Django CRM."""

import io
import json
import wave
from datetime import datetime
from typing import Any

import httpx
from loguru import logger

from config import CRM_API_KEY, CRM_BASE_URL


def pcm_to_wav(pcm: bytes, sample_rate: int, channels: int) -> bytes:
    """Convert raw 16-bit PCM bytes into an in-memory WAV byte buffer."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)  # 16-bit PCM
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buf.getvalue()


async def post_to_crm(path: str, **kwargs: Any) -> httpx.Response:
    """POST data to the Django CRM voice endpoints using the shared service key."""
    headers = {"Authorization": f"Bearer {CRM_API_KEY}"}
    url = f"{CRM_BASE_URL}{path}"
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(url, headers=headers, **kwargs)
        logger.info(f"CRM POST {path} -> {response.status_code}")
        response.raise_for_status()
        return response


async def save_trip_details_to_crm(call_sid: str, language: str, arguments: dict[str, Any]) -> bool:
    """Send extracted trip details to /ai-calls/trip-details/."""
    payload = dict(arguments)
    payload.update({"call_sid": call_sid, "language": language})
    try:
        await post_to_crm("/ai-calls/trip-details/", json=payload)
        return True
    except Exception as exc:
        logger.error(f"CRM trip-details save failed for call_sid={call_sid}: {exc}")
        return False


async def upload_recording_to_crm(
    call_sid: str,
    language: str,
    trip_saved: bool,
    transcript: list[dict[str, str]],
    audio: bytes,
    sample_rate: int,
    num_channels: int,
) -> bool:
    """Upload the mixed call WAV recording and transcript JSON to /ai-calls/recording/."""
    wav_bytes = pcm_to_wav(audio, sample_rate, num_channels)
    filename = f"{call_sid}_{datetime.now():%Y%m%d_%H%M%S}.wav"
    try:
        await post_to_crm(
            "/ai-calls/recording/",
            data={
                "call_sid": call_sid,
                "language": language,
                "trip_saved": str(trip_saved).lower(),
                "transcript": json.dumps(transcript, ensure_ascii=False),
            },
            files={"recording": (filename, wav_bytes, "audio/wav")},
        )
        return True
    except Exception as exc:
        logger.error(f"CRM recording upload failed for call_sid={call_sid}: {exc}")
        return False

