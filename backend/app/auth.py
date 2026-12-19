"""Authentication helper with optional Supabase JWT/API validation and safe demo fallback."""

import logging
import os
from pathlib import Path
from typing import Optional

import httpx
from dotenv import load_dotenv
from jose import JWTError, jwt

logger = logging.getLogger(__name__)

_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
if _ENV_PATH.exists():
    load_dotenv(_ENV_PATH, override=False)
else:
    load_dotenv(override=False)

DEMO_USER: dict = {
    "user_id": "demo-investigator",
    "email": "demo@contradictionhunter.local",
    "display_name": "Demo Investigator",
    "avatar_url": None,
    "is_demo": True,
}


def get_supabase_auth_config() -> tuple[str, str, str, str]:
    """Return Supabase URL, anon key, service role key, and JWT secret from environment."""
    return (
        os.getenv("SUPABASE_URL", "").strip().rstrip("/"),
        os.getenv("SUPABASE_ANON_KEY", "").strip(),
        os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip(),
        os.getenv("SUPABASE_JWT_SECRET", "").strip(),
    )


def is_supabase_auth_configured() -> bool:
    """Return True when Supabase URL and either anon key or JWT secret are configured."""
    url, anon_key, _, jwt_secret = get_supabase_auth_config()
    return bool(url and (anon_key or jwt_secret))


def _extract_user_from_claims(claims: dict) -> dict:
    user_id = str(claims.get("sub") or claims.get("id") or DEMO_USER["user_id"])
    email = str(claims.get("email") or "investigator@contradictionhunter.local")
    meta = claims.get("user_metadata") or {}
    display_name = str(
        meta.get("full_name")
        or meta.get("name")
        or meta.get("display_name")
        or email.split("@")[0]
        or "Investigator"
    )
    avatar_url = meta.get("avatar_url")
    return {
        "user_id": user_id,
        "email": email,
        "display_name": display_name,
        "avatar_url": avatar_url,
        "is_demo": False,
    }


async def get_current_user(authorization: Optional[str] = None) -> dict:
    """Validate Bearer token against Supabase when configured, else return demo profile."""
    if not authorization or not authorization.lower().startswith("bearer "):
        return dict(DEMO_USER)

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        return dict(DEMO_USER)

    supabase_url, anon_key, _, jwt_secret = get_supabase_auth_config()
    if not supabase_url:
        return dict(DEMO_USER)

    # 1. Try local HS256 JWT verification if SUPABASE_JWT_SECRET is provided
    if jwt_secret:
        try:
            claims = jwt.decode(
                token,
                jwt_secret,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
            if claims.get("sub"):
                return _extract_user_from_claims(claims)
        except JWTError as exc:
            logger.debug("Supabase JWT decode failed (%s); falling back to Auth REST check", exc)

    # 2. Validate token via Supabase Auth REST endpoint when anon key is present
    if anon_key:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(
                    f"{supabase_url}/auth/v1/user",
                    headers={
                        "Authorization": f"Bearer {token}",
                        "apikey": anon_key,
                    },
                )
            if resp.status_code == 200:
                payload = resp.json()
                return _extract_user_from_claims(payload)
            logger.warning("Supabase /auth/v1/user returned status %s; using demo mode", resp.status_code)
        except Exception as exc:
            logger.warning("Supabase auth lookup failed (%s); using demo mode", exc)

    return dict(DEMO_USER)
