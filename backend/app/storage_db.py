"""Local SQLite persistence with optional non-blocking Supabase REST sync."""

import json
import logging
import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import httpx
from dotenv import load_dotenv

from .models import (
    BadgeItem,
    CaseDetail,
    CaseSummaryItem,
    UserProfile,
    UserSettings,
)

logger = logging.getLogger(__name__)

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_ENV_PATH = _BACKEND_DIR / ".env"
if _ENV_PATH.exists():
    load_dotenv(_ENV_PATH, override=False)

DB_PATH = _BACKEND_DIR / "contradiction_hunter.db"
_DB_LOCK = threading.RLock()

BADGE_DEFINITIONS: list[dict[str, str]] = [
    {
        "badge_code": "first_clue",
        "title": "First Clue Cracked",
        "description": "Solve your first interactive detective mission step.",
        "icon": "Search",
    },
    {
        "badge_code": "quote_sleuth",
        "title": "Quote Sleuth",
        "description": "Verify verbatim source quotes across conflicting documents.",
        "icon": "FileCheck",
    },
    {
        "badge_code": "timeline_tactician",
        "title": "Timeline Tactician",
        "description": "Spot a timestamp or chronological sequence discrepancy.",
        "icon": "Clock",
    },
    {
        "badge_code": "zero_bias",
        "title": "Zero-Bias Reviewer",
        "description": "Review a discrepancy with human judgment and neutral notes.",
        "icon": "Scale",
    },
    {
        "badge_code": "study_graduate",
        "title": "Academy Graduate",
        "description": "Complete a Study Mode Academy training lesson.",
        "icon": "GraduationCap",
    },
    {
        "badge_code": "multi_format",
        "title": "Cross-Format Hunter",
        "description": "Analyze a multi-document case and submit a final verdict.",
        "icon": "Layers",
    },
]

RANK_TIERS: list[tuple[int, str]] = [
    (5, "Chief Contradiction Hunter"),
    (4, "Lead Auditor"),
    (3, "Senior Investigator"),
    (2, "Field Analyst"),
    (1, "Junior Sleuth"),
]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _compute_level_and_rank(xp: int) -> tuple[int, str]:
    level = max(1, 1 + max(0, xp) // 250)
    rank = "Junior Sleuth"
    for min_level, title in RANK_TIERS:
        if level >= min_level:
            rank = title
            break
    return level, rank


def is_supabase_configured() -> bool:
    """Return True when both SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set."""
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    return bool(url and key)


def _get_conn() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Initialize SQLite tables for cases, profiles, study_progress, and activity_log."""
    with _DB_LOCK:
        with _get_conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS cases (
                    case_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL DEFAULT 'demo-investigator',
                    title TEXT NOT NULL,
                    subtitle TEXT NOT NULL DEFAULT '',
                    difficulty TEXT NOT NULL DEFAULT 'Custom',
                    is_sample INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL DEFAULT 'queued',
                    job_id TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS profiles (
                    user_id TEXT PRIMARY KEY,
                    display_name TEXT NOT NULL,
                    email TEXT NOT NULL,
                    avatar_url TEXT,
                    is_demo INTEGER NOT NULL DEFAULT 1,
                    xp INTEGER NOT NULL DEFAULT 0,
                    level INTEGER NOT NULL DEFAULT 1,
                    rank_title TEXT NOT NULL DEFAULT 'Junior Sleuth',
                    streak_count INTEGER NOT NULL DEFAULT 1,
                    cases_completed INTEGER NOT NULL DEFAULT 0,
                    study_completed INTEGER NOT NULL DEFAULT 0,
                    accuracy_rate INTEGER NOT NULL DEFAULT 0,
                    badges_json TEXT NOT NULL DEFAULT '{}',
                    settings_json TEXT NOT NULL DEFAULT '{}',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS study_progress (
                    user_id TEXT NOT NULL,
                    lesson_id TEXT NOT NULL,
                    completed INTEGER NOT NULL DEFAULT 0,
                    best_score INTEGER NOT NULL DEFAULT 0,
                    total_questions INTEGER NOT NULL DEFAULT 0,
                    xp_earned INTEGER NOT NULL DEFAULT 0,
                    completed_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, lesson_id)
                );

                CREATE TABLE IF NOT EXISTS activity_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    action TEXT NOT NULL,
                    xp_delta INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                """
            )
            conn.commit()


def _supabase_post(table: str, payload: dict | list[dict], on_conflict: Optional[str] = None) -> None:
    """Best-effort synchronous Supabase REST upsert; never raises."""
    if not is_supabase_configured():
        return
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    endpoint = f"{url}/rest/v1/{table}"
    params = {"on_conflict": on_conflict} if on_conflict else None
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }
    try:
        with httpx.Client(timeout=3.5) as client:
            resp = client.post(endpoint, params=params, headers=headers, json=payload)
        if resp.status_code >= 400:
            logger.warning("Supabase sync to %s failed (%s): %s", table, resp.status_code, resp.text[:200])
    except Exception as exc:
        logger.warning("Supabase sync to %s unreachable (%s); local SQLite preserved", table, exc)


def _supabase_delete(table: str, filters: dict[str, str]) -> None:
    """Best-effort synchronous Supabase REST delete; never raises."""
    if not is_supabase_configured():
        return
    url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    endpoint = f"{url}/rest/v1/{table}"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    try:
        with httpx.Client(timeout=3.5) as client:
            resp = client.delete(endpoint, params=filters, headers=headers)
        if resp.status_code >= 400:
            logger.warning("Supabase delete on %s failed (%s)", table, resp.status_code)
    except Exception as exc:
        logger.warning("Supabase delete on %s unreachable (%s)", table, exc)


def _case_to_summary(case: CaseDetail) -> CaseSummaryItem:
    doc_types = sorted({doc.doc_type for doc in case.documents})
    steps_completed = sum(1 for step in case.mission_steps if step.is_completed)
    reviewed_count = sum(1 for c in case.conflicts if c.verdict != "pending")
    return CaseSummaryItem(
        case_id=case.case_id,
        title=case.title,
        subtitle=case.subtitle,
        difficulty=case.difficulty,
        is_sample=case.is_sample,
        status=case.status,
        job_id=case.job_id,
        created_at=case.created_at,
        files_count=len(case.documents),
        doc_types=doc_types,
        conflicts_count=len(case.conflicts),
        steps_completed=steps_completed,
        steps_total=len(case.mission_steps),
        reviewed_count=reviewed_count,
    )


def save_case(case: CaseDetail, user_id: str = "demo-investigator") -> None:
    """Persist a full CaseDetail record to SQLite and optionally sync to Supabase."""
    init_db()
    now = _utc_now_iso()
    payload_json = case.model_dump_json()
    with _DB_LOCK:
        with _get_conn() as conn:
            conn.execute(
                """
                INSERT INTO cases (
                    case_id, user_id, title, subtitle, difficulty, is_sample,
                    status, job_id, created_at, updated_at, payload_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(case_id) DO UPDATE SET
                    user_id = excluded.user_id,
                    title = excluded.title,
                    subtitle = excluded.subtitle,
                    difficulty = excluded.difficulty,
                    is_sample = excluded.is_sample,
                    status = excluded.status,
                    job_id = excluded.job_id,
                    updated_at = excluded.updated_at,
                    payload_json = excluded.payload_json
                """,
                (
                    case.case_id,
                    user_id,
                    case.title,
                    case.subtitle,
                    case.difficulty,
                    1 if case.is_sample else 0,
                    case.status,
                    case.job_id,
                    case.created_at,
                    now,
                    payload_json,
                ),
            )
            conn.commit()

    if is_supabase_configured():
        _supabase_post(
            "cases",
            {
                "case_id": case.case_id,
                "user_id": user_id,
                "title": case.title,
                "subtitle": case.subtitle,
                "difficulty": case.difficulty,
                "is_sample": case.is_sample,
                "status": case.status,
                "job_id": case.job_id,
                "created_at": case.created_at,
                "updated_at": now,
                "case_payload": case.model_dump(mode="json"),
            },
            on_conflict="case_id",
        )


def get_case(case_id: str) -> Optional[CaseDetail]:
    """Load a full CaseDetail from SQLite by case_id."""
    init_db()
    with _DB_LOCK:
        with _get_conn() as conn:
            row = conn.execute(
                "SELECT payload_json FROM cases WHERE case_id = ?",
                (case_id,),
            ).fetchone()
    if not row:
        return None
    return CaseDetail.model_validate_json(row["payload_json"])


def list_cases(user_id: Optional[str] = None) -> list[CaseSummaryItem]:
    """List case summaries, showing user's own cases plus sample cases."""
    init_db()
    with _DB_LOCK:
        with _get_conn() as conn:
            if user_id:
                rows = conn.execute(
                    """
                    SELECT payload_json FROM cases
                    WHERE user_id = ? OR is_sample = 1
                    ORDER BY is_sample DESC, created_at DESC
                    """,
                    (user_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT payload_json FROM cases ORDER BY is_sample DESC, created_at DESC"
                ).fetchall()
    summaries: list[CaseSummaryItem] = []
    for row in rows:
        try:
            case = CaseDetail.model_validate_json(row["payload_json"])
            summaries.append(_case_to_summary(case))
        except Exception as exc:
            logger.warning("Skipping corrupt case row: %s", exc)
    return summaries


def delete_case(case_id: str) -> bool:
    """Delete a non-sample case from SQLite (and optionally Supabase)."""
    init_db()
    with _DB_LOCK:
        with _get_conn() as conn:
            row = conn.execute(
                "SELECT is_sample FROM cases WHERE case_id = ?",
                (case_id,),
            ).fetchone()
            if not row or bool(row["is_sample"]):
                return False
            cur = conn.execute("DELETE FROM cases WHERE case_id = ?", (case_id,))
            conn.commit()
            deleted = cur.rowcount > 0

    if deleted and is_supabase_configured():
        _supabase_delete("cases", {"case_id": f"eq.{case_id}"})
    return deleted


def normalize_briefing_xp() -> int:
    """Ensure all persisted briefing steps have xp_reward=0."""
    init_db()
    updated_count = 0
    now = _utc_now_iso()
    rows_to_sync: list[tuple[CaseDetail, str]] = []

    with _DB_LOCK:
        with _get_conn() as conn:
            rows = conn.execute(
                "SELECT case_id, user_id, payload_json FROM cases"
            ).fetchall()
            for row in rows:
                try:
                    case = CaseDetail.model_validate_json(row["payload_json"])
                except Exception as exc:
                    logger.warning("Skipping corrupt case row during briefing normalization: %s", exc)
                    continue
                changed = False
                new_steps = []
                for step in case.mission_steps:
                    if step.node_type == "briefing" and step.xp_reward != 0:
                        new_steps.append(step.model_copy(update={"xp_reward": 0}))
                        changed = True
                    else:
                        new_steps.append(step)
                if changed:
                    updated_case = case.model_copy(update={"mission_steps": new_steps})
                    conn.execute(
                        "UPDATE cases SET payload_json = ?, updated_at = ? WHERE case_id = ?",
                        (updated_case.model_dump_json(), now, case.case_id),
                    )
                    rows_to_sync.append((updated_case, row["user_id"]))
                    updated_count += 1
            if updated_count:
                conn.commit()

    if rows_to_sync and is_supabase_configured():
        for updated_case, uid in rows_to_sync:
            _supabase_post(
                "cases",
                {
                    "case_id": updated_case.case_id,
                    "user_id": uid,
                    "title": updated_case.title,
                    "subtitle": updated_case.subtitle,
                    "difficulty": updated_case.difficulty,
                    "is_sample": updated_case.is_sample,
                    "status": updated_case.status,
                    "job_id": updated_case.job_id,
                    "created_at": updated_case.created_at,
                    "updated_at": now,
                    "case_payload": updated_case.model_dump(mode="json"),
                },
                on_conflict="case_id",
            )
    return updated_count


def _build_badges(unlocked_map: dict[str, str]) -> list[BadgeItem]:
    items: list[BadgeItem] = []
    for definition in BADGE_DEFINITIONS:
        code = definition["badge_code"]
        unlocked_at = unlocked_map.get(code)
        items.append(
            BadgeItem(
                badge_code=code,
                title=definition["title"],
                description=definition["description"],
                icon=definition["icon"],
                unlocked=bool(unlocked_at),
                unlocked_at=unlocked_at,
            )
        )
    return items


def _row_to_profile(row: sqlite3.Row) -> UserProfile:
    unlocked_map = json.loads(row["badges_json"] or "{}")
    settings_dict = json.loads(row["settings_json"] or "{}")
    settings = UserSettings(**settings_dict)
    xp = int(row["xp"])
    level, rank_title = _compute_level_and_rank(xp)
    return UserProfile(
        user_id=row["user_id"],
        display_name=row["display_name"],
        email=row["email"],
        avatar_url=row["avatar_url"],
        is_demo=bool(row["is_demo"]),
        xp=xp,
        level=level,
        rank_title=rank_title,
        streak_count=int(row["streak_count"]),
        cases_completed=int(row["cases_completed"]),
        study_completed=int(row["study_completed"]),
        accuracy_rate=int(row["accuracy_rate"]),
        badges=_build_badges(unlocked_map),
        settings=settings,
    )


def get_or_create_profile(user_info: dict) -> UserProfile:
    """Return an existing UserProfile or create one from auth user_info."""
    init_db()
    user_id = str(user_info.get("user_id") or "demo-investigator")
    display_name = str(user_info.get("display_name") or "Demo Investigator")
    email = str(user_info.get("email") or "demo@contradictionhunter.local")
    avatar_url = user_info.get("avatar_url")
    is_demo = bool(user_info.get("is_demo", user_id == "demo-investigator"))
    now = _utc_now_iso()

    with _DB_LOCK:
        with _get_conn() as conn:
            row = conn.execute(
                "SELECT * FROM profiles WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            if not row:
                default_settings = UserSettings().model_dump_json()
                conn.execute(
                    """
                    INSERT INTO profiles (
                        user_id, display_name, email, avatar_url, is_demo,
                        xp, level, rank_title, streak_count, cases_completed,
                        study_completed, accuracy_rate, badges_json, settings_json, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, 0, 1, 'Junior Sleuth', 1, 0, 0, 0, '{}', ?, ?)
                    """,
                    (
                        user_id,
                        display_name,
                        email,
                        avatar_url,
                        1 if is_demo else 0,
                        default_settings,
                        now,
                    ),
                )
                conn.commit()
                row = conn.execute(
                    "SELECT * FROM profiles WHERE user_id = ?",
                    (user_id,),
                ).fetchone()
            profile = _row_to_profile(row)

    if is_supabase_configured():
        _supabase_post(
            "profiles",
            {
                "id": profile.user_id,
                "display_name": profile.display_name,
                "email": profile.email,
                "avatar_url": profile.avatar_url,
                "is_demo": profile.is_demo,
                "xp": profile.xp,
                "level": profile.level,
                "rank_title": profile.rank_title,
                "streak_count": profile.streak_count,
                "cases_completed": profile.cases_completed,
                "study_completed": profile.study_completed,
                "accuracy_rate": profile.accuracy_rate,
                "settings": profile.settings.model_dump(mode="json"),
                "updated_at": now,
            },
            on_conflict="id",
        )
    return profile


def unlock_badge(user_id: str, badge_code: str) -> None:
    """Unlock an achievement badge for the user if not already unlocked."""
    valid_codes = {b["badge_code"] for b in BADGE_DEFINITIONS}
    if badge_code not in valid_codes:
        return

    get_or_create_profile({"user_id": user_id})
    now = _utc_now_iso()
    with _DB_LOCK:
        with _get_conn() as conn:
            row = conn.execute(
                "SELECT badges_json FROM profiles WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            unlocked = json.loads((row["badges_json"] if row else "{}") or "{}")
            if badge_code in unlocked:
                return
            unlocked[badge_code] = now
            conn.execute(
                "UPDATE profiles SET badges_json = ?, updated_at = ? WHERE user_id = ?",
                (json.dumps(unlocked), now, user_id),
            )
            conn.commit()

    if is_supabase_configured():
        _supabase_post(
            "user_badges",
            {"user_id": user_id, "badge_code": badge_code, "unlocked_at": now},
            on_conflict="user_id,badge_code",
        )


def add_xp(
    user_id: str,
    amount: int,
    action: str = "clue",
    badge_code: Optional[str] = None,
) -> UserProfile:
    """Add XP to the investigator profile, log activity, and optionally unlock a badge."""
    profile = get_or_create_profile({"user_id": user_id})
    now = _utc_now_iso()
    new_xp = max(0, profile.xp + max(0, int(amount)))
    new_level, new_rank = _compute_level_and_rank(new_xp)

    with _DB_LOCK:
        with _get_conn() as conn:
            cases_completed = profile.cases_completed
            if action == "verdict":
                cases_completed += 1
            conn.execute(
                """
                UPDATE profiles
                SET xp = ?, level = ?, rank_title = ?, cases_completed = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (new_xp, new_level, new_rank, cases_completed, now, user_id),
            )
            conn.execute(
                "INSERT INTO activity_log (user_id, action, xp_delta, created_at) VALUES (?, ?, ?, ?)",
                (user_id, action, max(0, int(amount)), now),
            )
            conn.commit()

    if badge_code:
        unlock_badge(user_id, badge_code)

    return get_or_create_profile({"user_id": user_id})


def update_user_settings(user_id: str, patch: dict) -> UserProfile:
    """Merge non-None settings fields (and optional display_name) onto UserProfile."""
    profile = get_or_create_profile({"user_id": user_id})
    now = _utc_now_iso()

    clean_patch = {k: v for k, v in patch.items() if v is not None}
    display_name = clean_patch.pop("display_name", None)

    merged_settings = profile.settings.model_dump()
    for key, val in clean_patch.items():
        if key in merged_settings:
            merged_settings[key] = val
    validated_settings = UserSettings(**merged_settings)

    with _DB_LOCK:
        with _get_conn() as conn:
            conn.execute(
                """
                UPDATE profiles
                SET display_name = ?, settings_json = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (
                    str(display_name) if display_name else profile.display_name,
                    validated_settings.model_dump_json(),
                    now,
                    user_id,
                ),
            )
            conn.commit()

    return get_or_create_profile({"user_id": user_id})


def save_study_progress(
    user_id: str,
    lesson_id: str,
    score: int,
    total: int,
    xp_earned: int,
) -> None:
    """Persist Study Mode lesson completion and update profile study metrics."""
    get_or_create_profile({"user_id": user_id})
    now = _utc_now_iso()
    with _DB_LOCK:
        with _get_conn() as conn:
            existing = conn.execute(
                "SELECT best_score, xp_earned FROM study_progress WHERE user_id = ? AND lesson_id = ?",
                (user_id, lesson_id),
            ).fetchone()
            best_score = max(score, int(existing["best_score"])) if existing else score
            total_xp_for_lesson = max(xp_earned, int(existing["xp_earned"])) if existing else xp_earned
            conn.execute(
                """
                INSERT INTO study_progress (
                    user_id, lesson_id, completed, best_score, total_questions, xp_earned, completed_at
                )
                VALUES (?, ?, 1, ?, ?, ?, ?)
                ON CONFLICT(user_id, lesson_id) DO UPDATE SET
                    completed = 1,
                    best_score = excluded.best_score,
                    total_questions = excluded.total_questions,
                    xp_earned = excluded.xp_earned,
                    completed_at = excluded.completed_at
                """,
                (user_id, lesson_id, best_score, total, total_xp_for_lesson, now),
            )
            count_row = conn.execute(
                "SELECT COUNT(*) AS cnt FROM study_progress WHERE user_id = ? AND completed = 1",
                (user_id,),
            ).fetchone()
            study_completed = int(count_row["cnt"]) if count_row else 0
            conn.execute(
                "UPDATE profiles SET study_completed = ?, updated_at = ? WHERE user_id = ?",
                (study_completed, now, user_id),
            )
            conn.commit()

    if is_supabase_configured():
        _supabase_post(
            "study_progress",
            {
                "user_id": user_id,
                "lesson_id": lesson_id,
                "completed": True,
                "best_score": best_score,
                "total_questions": total,
                "xp_earned": total_xp_for_lesson,
                "completed_at": now,
            },
            on_conflict="user_id,lesson_id",
        )


def get_study_progress_map(user_id: str) -> dict[str, dict]:
    """Return a dict keyed by lesson_id with completion and best score metadata."""
    init_db()
    with _DB_LOCK:
        with _get_conn() as conn:
            rows = conn.execute(
                "SELECT * FROM study_progress WHERE user_id = ?",
                (user_id,),
            ).fetchall()
    return {
        row["lesson_id"]: {
            "lesson_id": row["lesson_id"],
            "completed": bool(row["completed"]),
            "best_score": int(row["best_score"]),
            "total_questions": int(row["total_questions"]),
            "xp_earned": int(row["xp_earned"]),
            "completed_at": row["completed_at"],
        }
        for row in rows
    }


def get_activity_log(user_id: str) -> list[dict]:
    """Return chronological activity log entries for the user."""
    init_db()
    with _DB_LOCK:
        with _get_conn() as conn:
            rows = conn.execute(
                """
                SELECT id, user_id, action, xp_delta, created_at
                FROM activity_log
                WHERE user_id = ?
                ORDER BY id DESC
                LIMIT 200
                """,
                (user_id,),
            ).fetchall()
    return [
        {
            "id": int(row["id"]),
            "user_id": row["user_id"],
            "action": row["action"],
            "xp_delta": int(row["xp_delta"]),
            "created_at": row["created_at"],
        }
        for row in rows
    ]
