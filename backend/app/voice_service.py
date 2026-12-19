"""ElevenLabs speech synthesis service with local MP3 SHA-256 cache and clean fallback."""

from __future__ import annotations

import hashlib
import logging
import os
from pathlib import Path
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

# Default public ElevenLabs voice IDs (used when ELEVENLABS_VOICE_ID is not overridden)
DEFAULT_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"  # Rachel - clear narrator
ROLE_VOICE_MAP = {
    "narrator": "21m00Tcm4TlvDq8ikWAM",
    "detective": "29vD33N1CtxCmqQRPOHJ",  # Drew
    "witness": "EXAVITQu4vr4xnSDxMaL",    # Bella
    "system": "ErXwobaYiN019PkySvjV",     # Antoni
}

AUDIO_CACHE_DIR = Path(__file__).resolve().parent.parent / "audio_cache"


def _get_api_key() -> str:
    return (os.getenv("ELEVENLABS_API_KEY") or "").strip()


def _resolve_voice_id(role: str = "narrator") -> str:
    env_voice = (os.getenv("ELEVENLABS_VOICE_ID") or "").strip()
    if env_voice:
        return env_voice
    return ROLE_VOICE_MAP.get(role.lower().strip(), DEFAULT_VOICE_ID)


def is_elevenlabs_configured() -> bool:
    """Return True when a non-empty ELEVENLABS_API_KEY is present in the environment."""
    return bool(_get_api_key())


async def synthesize_speech(text: str, role: str = "narrator") -> dict:
    """Synthesize speech to a cached MP3 via ElevenLabs, or return fallback metadata.

    Always returns:
        {
            "available": bool,
            "audio_url": Optional[str],
            "fallback_text": str,
        }
    """
    clean_text = (text or "").strip()
    if not clean_text:
        return {"available": False, "audio_url": None, "fallback_text": text or ""}

    api_key = _get_api_key()
    if not api_key:
        return {"available": False, "audio_url": None, "fallback_text": clean_text}

    voice_id = _resolve_voice_id(role)
    cache_key = hashlib.sha256(f"{voice_id}:{clean_text}".encode("utf-8")).hexdigest()
    AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cached_file = AUDIO_CACHE_DIR / f"{cache_key}.mp3"

    if cached_file.exists() and cached_file.stat().st_size > 0:
        return {
            "available": True,
            "audio_url": f"/audio-cache/{cache_key}.mp3",
            "fallback_text": clean_text,
        }

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    headers = {
        "xi-api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": clean_text[:2500],
        "model_id": os.getenv("ELEVENLABS_MODEL_ID", "eleven_multilingual_v2"),
        "voice_settings": {
            "stability": 0.45,
            "similarity_boost": 0.75,
        },
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, headers=headers, json=payload)
            if resp.status_code == 200 and resp.content:
                cached_file.write_bytes(resp.content)
                return {
                    "available": True,
                    "audio_url": f"/audio-cache/{cache_key}.mp3",
                    "fallback_text": clean_text,
                }
            logger.warning("ElevenLabs returned status %s: %s", resp.status_code, resp.text[:200])
    except Exception as exc:
        logger.warning("ElevenLabs request failed, falling back to browser TTS: %s", exc)

    return {"available": False, "audio_url": None, "fallback_text": clean_text}
