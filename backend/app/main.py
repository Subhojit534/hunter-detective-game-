"""FastAPI server, async SSE job broker, and REST API for Contradiction Hunter."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import json
import logging
import os
from pathlib import Path
import time
from typing import Any, Optional
import uuid

from dotenv import load_dotenv

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_ENV_PATH = _BACKEND_DIR / ".env"
if _ENV_PATH.exists():
    load_dotenv(_ENV_PATH, override=False)
else:
    load_dotenv(override=False)

from fastapi import Body, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import (
    auth,
    detector,
    exporters,
    groq_engine,
    mission_builder,
    parsers,
    seed_data,
    storage_db,
    study_service,
    voice_service,
)
from .models import (
    AnalysisSummary,
    AnalyticsPayload,
    AnalyzeTextRequest,
    CONFLICT_TYPES,
    CaseDetail,
    CaseSummaryItem,
    ConflictReviewRequest,
    ConflictTypeMetric,
    DEFAULT_DISCLAIMER,
    DocTypeMetric,
    ParsedDocument,
    SAMPLE_CASE_IDS,
    SettingsUpdateRequest,
    StepAnswerRequest,
    StudyCompleteRequest,
    StudyLessonDetail,
    UserCaseVerdict,
    UserProfile,
    VerdictSubmitRequest,
    VoiceSynthesizeRequest,
    WeeklyActivityItem,
)

logger = logging.getLogger(__name__)

AUDIO_CACHE_DIR = _BACKEND_DIR / "audio_cache"
AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class JobProgressBroker:
    """In-memory job event store with live subscriber queues and SSE replay support."""

    def __init__(self) -> None:
        self._events: dict[str, list[dict[str, Any]]] = {}
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)

    def create_job(self, job_id: str) -> None:
        self._events.setdefault(job_id, [])

    def has_job(self, job_id: str) -> bool:
        return job_id in self._events

    def emit(
        self,
        job_id: str,
        case_id: str,
        stage: str,
        progress: int,
        message: str,
        *,
        file: Optional[str] = None,
        conflicts_count: Optional[int] = None,
        error: Optional[str] = None,
    ) -> dict[str, Any]:
        history = self._events.setdefault(job_id, [])
        event: dict[str, Any] = {
            "_seq": len(history),
            "job_id": job_id,
            "case_id": case_id,
            "stage": stage,
            "progress": max(0, min(100, int(progress))),
            "message": message,
            "file": file,
            "timestamp": _utc_now_iso(),
        }
        if conflicts_count is not None:
            event["conflicts_count"] = conflicts_count
        if error is not None:
            event["error"] = error

        history.append(event)
        for queue in list(self._subscribers.get(job_id, set())):
            queue.put_nowait(event)
        return event

    def subscribe(self, job_id: str) -> tuple[list[dict[str, Any]], asyncio.Queue[dict[str, Any]]]:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._subscribers[job_id].add(queue)
        snapshot = list(self._events.get(job_id, []))
        return snapshot, queue

    def unsubscribe(self, job_id: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subscribers.get(job_id)
        if subs is not None:
            subs.discard(queue)
            if not subs:
                self._subscribers.pop(job_id, None)


job_broker = JobProgressBroker()
_BACKGROUND_TASKS: set[asyncio.Task[Any]] = set()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    AUDIO_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    storage_db.init_db()
    await seed_data.seed_preloaded_cases()
    yield
    for task in list(_BACKGROUND_TASKS):
        if not task.done():
            task.cancel()


app = FastAPI(
    title="Contradiction Hunter API",
    description="Multi-format grounded fact-checking & gamified detective mission engine.",
    version="1.0.0",
    lifespan=lifespan,
)

_raw_origins = os.getenv("ALLOWED_ORIGINS", "*").strip()
if _raw_origins and _raw_origins != "*":
    _cors_origins = [o.strip().rstrip("/") for o in _raw_origins.split(",") if o.strip()]
    _cors_credentials = True
else:
    _cors_origins = ["*"]
    _cors_credentials = False

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=_cors_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

app.mount("/audio-cache", StaticFiles(directory=str(AUDIO_CACHE_DIR)), name="audio-cache")


def _spawn_background_job(coro: Any) -> asyncio.Task[Any]:
    task = asyncio.create_task(coro)
    _BACKGROUND_TASKS.add(task)
    task.add_done_callback(_BACKGROUND_TASKS.discard)
    return task


def _format_sse(event: dict[str, Any]) -> str:
    payload = {k: v for k, v in event.items() if k != "_seq"}
    return f"data: {json.dumps(payload)}\n\n"


async def _run_analysis_job(
    *,
    job_id: str,
    case_id: str,
    user_id: str,
    title: str,
    subtitle: str,
    difficulty: str,
    file_payloads: Optional[list[tuple[str, bytes]]] = None,
    text_payloads: Optional[list[tuple[str, str, Optional[str]]]] = None,
) -> None:
    """Execute parse -> extract -> detect -> verify -> build_mission pipeline asynchronously."""
    started = time.perf_counter()
    created_at = _utc_now_iso()

    def _save_status(status: str, error_message: Optional[str] = None) -> None:
        existing = storage_db.get_case(case_id)
        if existing is not None:
            updated = existing.model_copy(
                update={"status": status, "error_message": error_message}
            )
        else:
            updated = CaseDetail(
                case_id=case_id,
                title=title,
                subtitle=subtitle,
                difficulty=difficulty,  # type: ignore[arg-type]
                is_sample=False,
                status=status,  # type: ignore[arg-type]
                job_id=job_id,
                created_at=created_at,
                error_message=error_message,
            )
        storage_db.save_case(updated, user_id=user_id)

    try:
        _save_status("processing")
        documents: list[ParsedDocument] = []

        if file_payloads is not None:
            total = max(1, len(file_payloads))
            for idx, (fname, raw_bytes) in enumerate(file_payloads):
                pct = 10 + int(((idx + 1) / total) * 20)
                doc = parsers.parse_file_bytes(
                    filename=fname,
                    data=raw_bytes,
                    doc_id=f"{case_id}-doc-{idx + 1}",
                )
                documents.append(doc)
                job_broker.emit(
                    job_id,
                    case_id,
                    "parsing",
                    pct,
                    f"Parsed {fname} ({len(doc.segments)} segments)",
                    file=fname,
                )
        elif text_payloads is not None:
            total = max(1, len(text_payloads))
            for idx, (fname, content, role) in enumerate(text_payloads):
                pct = 10 + int(((idx + 1) / total) * 20)
                doc = parsers.parse_text_content(
                    filename=fname,
                    content=content,
                    doc_id=f"{case_id}-doc-{idx + 1}",
                )
                if role and not doc.character_role:
                    doc = doc.model_copy(update={"character_role": role})
                documents.append(doc)
                job_broker.emit(
                    job_id,
                    case_id,
                    "parsing",
                    pct,
                    f"Parsed {fname} ({len(doc.segments)} segments)",
                    file=fname,
                )

        if not documents:
            raise ValueError("No readable documents were parsed.")

        job_broker.emit(
            job_id,
            case_id,
            "extracting",
            35,
            f"Extracting structured facts across {len(documents)} documents...",
        )

        async def _on_extract_progress(payload: dict[str, Any]) -> None:
            current = int(payload.get("completed") or 1)
            total_docs = max(1, int(payload.get("total") or len(documents)))
            filename = str(payload.get("file") or "")
            engine_label = str(payload.get("engine_mode") or "extractor")
            facts_count = int(payload.get("facts_count") or 0)
            pct = 35 + int((current / total_docs) * 25)
            job_broker.emit(
                job_id,
                case_id,
                "extracting",
                pct,
                f"Extracted {facts_count} facts from {filename} ({engine_label})",
                file=filename or None,
            )

        facts, engine_mode = await groq_engine.extract_facts_parallel(
            documents,
            progress_cb=_on_extract_progress,
        )

        job_broker.emit(
            job_id,
            case_id,
            "detecting",
            68,
            f"Bucketing {len(facts)} facts and comparing cross-document claims...",
        )
        detection = detector.detect_conflicts(documents, facts)
        conflicts = detection["conflicts"]
        benign_notes = detection["benign_notes"]
        timeline = detection["timeline"]
        unchecked_claims = detection["unchecked_claims"]

        verified_quotes = sum(
            int(c.source_a.quote_verified) + int(c.source_b.quote_verified)
            for c in conflicts
        )
        total_quotes = len(conflicts) * 2
        job_broker.emit(
            job_id,
            case_id,
            "verifying",
            82,
            (
                f"Verified {verified_quotes}/{total_quotes} verbatim source quotes"
                if total_quotes
                else "Verified all document segments — 0 discrepancies flagged"
            ),
        )

        job_broker.emit(
            job_id,
            case_id,
            "building_mission",
            92,
            "Building your custom Duolingo-style detective mission path...",
        )
        mission_steps = await mission_builder.build_mission_steps(
            case_title=title,
            documents=documents,
            conflicts=conflicts,
            benign_notes=benign_notes,
        )

        elapsed_ms = max(1, int((time.perf_counter() - started) * 1000))
        summary = AnalysisSummary(
            files_total=len(documents),
            files_parsed=len(documents),
            doc_types=sorted({doc.doc_type for doc in documents}),
            facts_extracted=len(facts),
            buckets_formed=int(detection.get("buckets_formed", 0)),
            conflicts_found=len(conflicts),
            benign_suppressed=int(detection.get("benign_suppressed", 0)),
            unchecked_claims=len(unchecked_claims),
            engine_mode=engine_mode,
            processing_ms=elapsed_ms,
            disclaimer=DEFAULT_DISCLAIMER,
        )

        final_case = CaseDetail(
            case_id=case_id,
            title=title,
            subtitle=subtitle,
            difficulty=difficulty,  # type: ignore[arg-type]
            is_sample=False,
            status="completed",
            job_id=job_id,
            created_at=created_at,
            documents=documents,
            facts=facts,
            conflicts=conflicts,
            benign_notes=benign_notes,
            timeline=timeline,
            unchecked_claims=unchecked_claims,
            mission_steps=mission_steps,
            user_verdict=UserCaseVerdict(),
            summary=summary,
        )
        storage_db.save_case(final_case, user_id=user_id)

        job_broker.emit(
            job_id,
            case_id,
            "completed",
            100,
            f"Analysis complete: {len(conflicts)} potential discrepancies ready for review.",
            conflicts_count=len(conflicts),
        )
    except Exception as exc:
        logger.exception("Analysis job %s failed", job_id)
        _save_status("error", error_message=str(exc))
        job_broker.emit(
            job_id,
            case_id,
            "error",
            100,
            f"Analysis failed: {exc}",
            error=str(exc),
        )


def _find_case_by_job_id(job_id: str) -> Optional[CaseDetail]:
    for summary in storage_db.list_cases():
        if summary.job_id == job_id:
            return storage_db.get_case(summary.case_id)
    return None


@app.get("/api/health")
async def health_check() -> dict[str, Any]:
    groq_ok = groq_engine.is_groq_configured()
    return {
        "status": "ok",
        "groq_configured": groq_ok,
        "supabase_configured": storage_db.is_supabase_configured() or auth.is_supabase_auth_configured(),
        "elevenlabs_configured": voice_service.is_elevenlabs_configured(),
        "engine_mode": "groq-hybrid" if groq_ok else "deterministic-local",
    }


@app.get("/api/cases")
async def list_cases(authorization: Optional[str] = Header(default=None)) -> dict[str, list[CaseSummaryItem]]:
    user = await auth.get_current_user(authorization)
    cases = storage_db.list_cases(user_id=user["user_id"])
    return {"cases": cases}


@app.get("/api/cases/{case_id}", response_model=CaseDetail)
async def get_case_detail(case_id: str) -> CaseDetail:
    case = storage_db.get_case(case_id)
    if case is None:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found")
    return case


@app.post("/api/jobs/analyze", status_code=202)
async def analyze_files(
    title: Optional[str] = Form(default=None),
    subtitle: Optional[str] = Form(default=None),
    sample_key: Optional[str] = Form(default=None),
    files: list[UploadFile] = File(default=[]),
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    user = await auth.get_current_user(authorization)
    user_id = user["user_id"]

    file_payloads: list[tuple[str, bytes]] = []
    case_title = (title or "").strip()
    case_subtitle = (subtitle or "").strip()
    difficulty = "Custom"

    if sample_key and sample_key.strip():
        try:
            s_title, s_subtitle, s_difficulty, sample_files = seed_data.get_sample_file_payloads(
                sample_key.strip()
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        case_title = case_title or s_title
        case_subtitle = case_subtitle or s_subtitle
        difficulty = s_difficulty
        file_payloads = sample_files
    else:
        for idx, upload in enumerate(files):
            raw = await upload.read()
            if not raw and not upload.filename:
                continue
            fname = upload.filename or f"document_{idx + 1}.txt"
            file_payloads.append((fname, raw))
        if not file_payloads:
            raise HTTPException(
                status_code=400,
                detail="Please upload at least one file or specify a valid sample_key.",
            )
        case_title = case_title or f"Uploaded Case ({len(file_payloads)} files)"
        case_subtitle = case_subtitle or "Multi-document cross-verification case"

    job_id = f"job-{uuid.uuid4().hex[:12]}"
    case_id = f"case-{uuid.uuid4().hex[:10]}"
    now = _utc_now_iso()

    initial_case = CaseDetail(
        case_id=case_id,
        title=case_title,
        subtitle=case_subtitle,
        difficulty=difficulty,  # type: ignore[arg-type]
        is_sample=False,
        status="queued",
        job_id=job_id,
        created_at=now,
    )
    storage_db.save_case(initial_case, user_id=user_id)

    job_broker.create_job(job_id)
    job_broker.emit(
        job_id,
        case_id,
        "queued",
        5,
        f"Queued {len(file_payloads)} document(s) for multi-format analysis...",
    )

    _spawn_background_job(
        _run_analysis_job(
            job_id=job_id,
            case_id=case_id,
            user_id=user_id,
            title=case_title,
            subtitle=case_subtitle,
            difficulty=difficulty,
            file_payloads=file_payloads,
        )
    )

    return JSONResponse(
        status_code=202,
        content={"job_id": job_id, "case_id": case_id, "status": "queued"},
    )


@app.post("/api/jobs/analyze-text", status_code=202)
async def analyze_text(
    payload: AnalyzeTextRequest,
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    user = await auth.get_current_user(authorization)
    user_id = user["user_id"]

    cleaned_docs: list[tuple[str, str, Optional[str]]] = [
        (
            doc.filename.strip() or f"statement_{idx + 1}.txt",
            doc.content,
            doc.role,
        )
        for idx, doc in enumerate(payload.documents)
        if doc.content and doc.content.strip()
    ]
    if not cleaned_docs:
        raise HTTPException(
            status_code=400,
            detail="Provide at least one non-empty text statement.",
        )

    case_title = payload.title.strip() or "Custom Case"
    case_subtitle = payload.subtitle.strip() or "Pasted evidence analysis"
    job_id = f"job-{uuid.uuid4().hex[:12]}"
    case_id = f"case-{uuid.uuid4().hex[:10]}"
    now = _utc_now_iso()

    initial_case = CaseDetail(
        case_id=case_id,
        title=case_title,
        subtitle=case_subtitle,
        difficulty="Custom",
        is_sample=False,
        status="queued",
        job_id=job_id,
        created_at=now,
    )
    storage_db.save_case(initial_case, user_id=user_id)

    job_broker.create_job(job_id)
    job_broker.emit(
        job_id,
        case_id,
        "queued",
        5,
        f"Queued {len(cleaned_docs)} pasted statement(s) for analysis...",
    )

    _spawn_background_job(
        _run_analysis_job(
            job_id=job_id,
            case_id=case_id,
            user_id=user_id,
            title=case_title,
            subtitle=case_subtitle,
            difficulty="Custom",
            text_payloads=cleaned_docs,
        )
    )

    return JSONResponse(
        status_code=202,
        content={"job_id": job_id, "case_id": case_id, "status": "queued"},
    )


@app.get("/api/jobs/{job_id}/stream")
async def stream_job_progress(job_id: str) -> StreamingResponse:
    if not job_broker.has_job(job_id):
        existing = _find_case_by_job_id(job_id)
        if existing is None:
            raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
        if existing.status in ("completed", "error"):
            terminal = {
                "job_id": job_id,
                "case_id": existing.case_id,
                "stage": existing.status,
                "progress": 100,
                "message": (
                    "Analysis completed."
                    if existing.status == "completed"
                    else (existing.error_message or "Analysis failed.")
                ),
                "conflicts_count": len(existing.conflicts),
                "error": existing.error_message,
                "timestamp": _utc_now_iso(),
            }

            async def _replay_terminal():
                yield _format_sse(terminal)

            return StreamingResponse(
                _replay_terminal(),
                media_type="text/event-stream",
                headers={
                    "Cache-Control": "no-cache",
                    "X-Accel-Buffering": "no",
                    "Connection": "keep-alive",
                },
            )

    async def _event_generator():
        snapshot, queue = job_broker.subscribe(job_id)
        last_seq = -1
        try:
            for ev in snapshot:
                last_seq = max(last_seq, int(ev.get("_seq", -1)))
                yield _format_sse(ev)
                if ev.get("stage") in ("completed", "error"):
                    return

            while True:
                try:
                    ev = await asyncio.wait_for(queue.get(), timeout=15.0)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
                    continue

                seq = int(ev.get("_seq", -1))
                if seq <= last_seq:
                    continue
                last_seq = seq
                yield _format_sse(ev)
                if ev.get("stage") in ("completed", "error"):
                    return
        finally:
            job_broker.unsubscribe(job_id, queue)

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            "Connection": "keep-alive",
        },
    )


@app.post("/api/cases/{case_id}/steps/{step_order}/answer")
async def answer_mission_step(
    case_id: str,
    step_order: int,
    body: StepAnswerRequest = Body(default_factory=StepAnswerRequest),
    authorization: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    user = await auth.get_current_user(authorization)
    user_id = user["user_id"]

    case = storage_db.get_case(case_id)
    if case is None:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found")

    target_idx = next(
        (idx for idx, s in enumerate(case.mission_steps) if s.step_order == step_order),
        None,
    )
    if target_idx is None:
        raise HTTPException(status_code=404, detail=f"Step {step_order} not found")

    step = case.mission_steps[target_idx]
    already_completed = step.is_completed
    raw_option_id = (body.selected_option_id or "").strip()

    if step.node_type == "briefing":
        chosen_option_id = raw_option_id or (step.options[0].option_id if step.options else "start")
        correct = True
        xp_awarded = 0
        if not already_completed:
            updated_step = step.model_copy(
                update={
                    "is_completed": True,
                    "selected_option_id": chosen_option_id,
                    "was_correct": True,
                    "xp_reward": 0,
                }
            )
            case.mission_steps[target_idx] = updated_step
            storage_db.save_case(case, user_id=user_id)
        else:
            updated_step = step
        profile = storage_db.get_or_create_profile(user)
        return {
            "correct": correct,
            "xp_awarded": xp_awarded,
            "explanation": updated_step.explanation,
            "step": updated_step,
            "profile": profile,
        }

    selected_opt = next(
        (opt for opt in step.options if opt.option_id == raw_option_id),
        None,
    )
    if selected_opt is None:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid option_id '{body.selected_option_id}' for step {step_order}",
        )

    correct = True if selected_opt.is_correct is None else bool(selected_opt.is_correct)

    xp_awarded = 0
    if not already_completed:
        xp_awarded = step.xp_reward if correct else 10
        updated_step = step.model_copy(
            update={
                "is_completed": True,
                "selected_option_id": raw_option_id,
                "was_correct": correct,
            }
        )
        case.mission_steps[target_idx] = updated_step
        storage_db.save_case(case, user_id=user_id)

        badge_code: Optional[str] = "first_clue" if correct else None
        profile = storage_db.add_xp(
            user_id,
            xp_awarded,
            action=f"step_{step.node_type}",
            badge_code=badge_code,
        )
        if correct and step.linked_conflict_id:
            linked = next(
                (c for c in case.conflicts if c.conflict_id == step.linked_conflict_id),
                None,
            )
            if linked is not None:
                if linked.type in ("DATE_TIME", "SEQUENCE"):
                    storage_db.unlock_badge(user_id, "timeline_tactician")
                if linked.source_a.quote_verified and linked.source_b.quote_verified:
                    storage_db.unlock_badge(user_id, "quote_sleuth")
            profile = storage_db.get_or_create_profile(user)
    else:
        updated_step = step
        profile = storage_db.get_or_create_profile(user)

    return {
        "correct": correct,
        "xp_awarded": xp_awarded,
        "explanation": updated_step.explanation,
        "step": updated_step,
        "profile": profile,
    }


@app.post("/api/cases/{case_id}/verdict")
async def submit_case_verdict(
    case_id: str,
    body: VerdictSubmitRequest,
    authorization: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    user = await auth.get_current_user(authorization)
    user_id = user["user_id"]

    case = storage_db.get_case(case_id)
    if case is None:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found")

    already_submitted = bool(case.user_verdict and case.user_verdict.submitted)
    agreement_score = mission_builder.compute_agreement_score(
        case.conflicts,
        body.flagged_conflict_ids,
    )
    user_verdict = UserCaseVerdict(
        submitted=True,
        flagged_conflict_ids=list(dict.fromkeys(body.flagged_conflict_ids)),
        investigator_note=body.investigator_note.strip(),
        agreement_score=agreement_score,
        submitted_at=_utc_now_iso(),
    )

    verdict_xp = 0
    for idx, step in enumerate(case.mission_steps):
        if step.node_type == "verdict":
            verdict_xp = step.xp_reward
            case.mission_steps[idx] = step.model_copy(
                update={
                    "is_completed": True,
                    "was_correct": True,
                    "selected_option_id": (
                        step.options[0].option_id if step.options else "submit_verdict"
                    ),
                }
            )

    case.user_verdict = user_verdict
    storage_db.save_case(case, user_id=user_id)

    xp_awarded = 0
    if not already_submitted:
        xp_awarded = verdict_xp or 100
        badge_code = "multi_format" if len({d.doc_type for d in case.documents}) >= 2 else None
        storage_db.add_xp(user_id, xp_awarded, action="verdict", badge_code=badge_code)

    return {
        "user_verdict": user_verdict,
        "agreement_score": agreement_score,
        "xp_awarded": xp_awarded,
        "case": case,
    }


@app.post("/api/cases/{case_id}/conflicts/{conflict_id}/review")
async def review_conflict(
    case_id: str,
    conflict_id: str,
    body: ConflictReviewRequest,
    authorization: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    user = await auth.get_current_user(authorization)
    user_id = user["user_id"]

    case = storage_db.get_case(case_id)
    if case is None:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found")

    target_idx = next(
        (idx for idx, c in enumerate(case.conflicts) if c.conflict_id == conflict_id),
        None,
    )
    if target_idx is None:
        raise HTTPException(
            status_code=404,
            detail=f"Conflict '{conflict_id}' not found in case '{case_id}'",
        )

    updated_conflict = case.conflicts[target_idx].model_copy(
        update={
            "verdict": body.verdict,
            "reviewer_note": body.reviewer_note.strip(),
            "reviewed_at": _utc_now_iso(),
        }
    )
    case.conflicts[target_idx] = updated_conflict
    storage_db.save_case(case, user_id=user_id)
    storage_db.unlock_badge(user_id, "zero_bias")
    storage_db.add_xp(user_id, 15, action="review_conflict", badge_code="zero_bias")

    return {"conflict": updated_conflict}


@app.delete("/api/cases/{case_id}")
async def delete_case(case_id: str) -> dict[str, bool]:
    if case_id in SAMPLE_CASE_IDS:
        return {"deleted": False}
    deleted = storage_db.delete_case(case_id)
    return {"deleted": deleted}


@app.get("/api/cases/{case_id}/export")
async def export_case_audit(
    case_id: str,
    format: str = Query(default="pdf"),
) -> Response:
    fmt = (format or "").strip().lower()
    if fmt not in exporters.EXPORT_FORMATS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported export format. Choose one of: pdf, docx, xlsx, csv, md.",
        )
    case = storage_db.get_case(case_id)
    if case is None:
        raise HTTPException(status_code=404, detail=f"Case '{case_id}' not found")
    data, media_type, filename = exporters.build_export(case, fmt)
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        },
    )


@app.get("/api/study/lessons")
async def list_study_lessons(
    authorization: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    user = await auth.get_current_user(authorization)
    progress_map = storage_db.get_study_progress_map(user["user_id"])
    return {"lessons": study_service.list_lessons(progress_map)}


@app.get("/api/study/lessons/{lesson_id}", response_model=StudyLessonDetail)
async def get_study_lesson(
    lesson_id: str,
    authorization: Optional[str] = Header(default=None),
) -> StudyLessonDetail:
    user = await auth.get_current_user(authorization)
    progress_map = storage_db.get_study_progress_map(user["user_id"])
    lesson = study_service.get_lesson(lesson_id, progress_map)
    if lesson is None:
        raise HTTPException(status_code=404, detail=f"Study lesson '{lesson_id}' not found")
    return lesson


@app.post("/api/study/lessons/{lesson_id}/complete")
async def complete_study_lesson(
    lesson_id: str,
    body: StudyCompleteRequest,
    authorization: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    user = await auth.get_current_user(authorization)
    user_id = user["user_id"]
    progress_map = storage_db.get_study_progress_map(user_id)
    lesson = study_service.get_lesson(lesson_id, progress_map)
    if lesson is None:
        raise HTTPException(status_code=404, detail=f"Study lesson '{lesson_id}' not found")

    total = max(1, body.total)
    score = max(0, min(total, body.score))
    ratio = score / total
    xp_earned = lesson.xp_reward if ratio >= 0.65 else max(20, round(lesson.xp_reward * ratio))

    already_completed = bool(progress_map.get(lesson_id, {}).get("completed"))
    storage_db.save_study_progress(user_id, lesson_id, score, total, xp_earned)
    xp_delta = 0 if already_completed else xp_earned
    profile = storage_db.add_xp(
        user_id,
        xp_delta,
        action="study",
        badge_code="study_graduate",
    )
    return {
        "xp_earned": xp_delta,
        "lesson_id": lesson_id,
        "profile": profile,
    }


@app.get("/api/profile", response_model=UserProfile)
async def get_profile(authorization: Optional[str] = Header(default=None)) -> UserProfile:
    user = await auth.get_current_user(authorization)
    return storage_db.get_or_create_profile(user)


@app.patch("/api/profile/settings", response_model=UserProfile)
async def update_profile_settings(
    body: SettingsUpdateRequest,
    authorization: Optional[str] = Header(default=None),
) -> UserProfile:
    user = await auth.get_current_user(authorization)
    storage_db.get_or_create_profile(user)
    return storage_db.update_user_settings(
        user["user_id"],
        body.model_dump(exclude_none=True),
    )


@app.get("/api/analytics", response_model=AnalyticsPayload)
async def get_analytics(
    authorization: Optional[str] = Header(default=None),
) -> AnalyticsPayload:
    user = await auth.get_current_user(authorization)
    user_id = user["user_id"]

    summaries = storage_db.list_cases(user_id=user_id)
    total_documents = 0
    total_conflicts_detected = 0
    confirmed_discrepancies = 0
    dismissed_benign = 0
    agreement_scores: list[int] = []

    conflict_detected_counts: dict[str, int] = defaultdict(int)
    conflict_matched_counts: dict[str, int] = defaultdict(int)
    doc_type_counts: dict[str, int] = defaultdict(int)

    completed_cases = 0
    for item in summaries:
        case = storage_db.get_case(item.case_id)
        if case is None or case.status != "completed":
            continue
        completed_cases += 1
        total_documents += len(case.documents)
        for doc in case.documents:
            doc_type_counts[doc.doc_type] += 1

        flagged_set = set(case.user_verdict.flagged_conflict_ids) if case.user_verdict else set()
        if case.user_verdict and case.user_verdict.submitted:
            agreement_scores.append(int(case.user_verdict.agreement_score))

        for conflict in case.conflicts:
            total_conflicts_detected += 1
            conflict_detected_counts[conflict.type] += 1
            if conflict.verdict == "confirmed":
                confirmed_discrepancies += 1
            elif conflict.verdict == "dismissed":
                dismissed_benign += 1
            if conflict.conflict_id in flagged_set or conflict.verdict == "confirmed":
                conflict_matched_counts[conflict.type] += 1

    avg_agreement = (
        round(sum(agreement_scores) / len(agreement_scores))
        if agreement_scores
        else 0
    )

    progress_map = storage_db.get_study_progress_map(user_id)
    lessons = study_service.list_lessons(progress_map)
    study_completed = sum(1 for lesson in lessons if lesson.completed)

    by_conflict_type = [
        ConflictTypeMetric(
            type=ctype,
            detected=conflict_detected_counts.get(ctype, 0),
            user_matched=conflict_matched_counts.get(ctype, 0),
        )
        for ctype in CONFLICT_TYPES
    ]

    by_doc_type = [
        DocTypeMetric(doc_type=dtype, count=cnt)
        for dtype, cnt in sorted(doc_type_counts.items(), key=lambda pair: (-pair[1], pair[0]))
    ]

    # Build 7-day rolling activity window
    today = datetime.now(timezone.utc).date()
    day_buckets: dict[str, dict[str, int]] = {}
    day_keys: list[tuple[str, str]] = []
    for offset in range(6, -1, -1):
        d = today - timedelta(days=offset)
        iso_day = d.isoformat()
        label = d.strftime("%a")
        day_keys.append((iso_day, label))
        day_buckets[iso_day] = {"xp": 0, "actions": 0}

    for entry in storage_db.get_activity_log(user_id):
        created_day = str(entry.get("created_at") or "")[:10]
        if created_day in day_buckets:
            day_buckets[created_day]["xp"] += int(entry.get("xp_delta") or 0)
            day_buckets[created_day]["actions"] += 1

    weekly_activity = [
        WeeklyActivityItem(
            day=label,
            xp=day_buckets[iso_day]["xp"],
            actions=day_buckets[iso_day]["actions"],
        )
        for iso_day, label in day_keys
    ]

    return AnalyticsPayload(
        total_cases=completed_cases,
        total_documents=total_documents,
        total_conflicts_detected=total_conflicts_detected,
        confirmed_discrepancies=confirmed_discrepancies,
        dismissed_benign=dismissed_benign,
        avg_agreement_score=avg_agreement,
        study_lessons_completed=study_completed,
        study_lessons_total=len(lessons),
        by_conflict_type=by_conflict_type,
        by_doc_type=by_doc_type,
        weekly_activity=weekly_activity,
    )


@app.post("/api/voice/synthesize")
async def synthesize_voice(body: VoiceSynthesizeRequest) -> dict[str, Any]:
    return await voice_service.synthesize_speech(body.text, role=body.role)
