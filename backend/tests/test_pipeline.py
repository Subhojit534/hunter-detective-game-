"""End-to-end verification tests for Contradiction Hunter backend."""

from __future__ import annotations

import csv
import inspect
import io
import json
from pathlib import Path
import sys
import time
from typing import Any
import xml.etree.ElementTree as ET
import zipfile

import httpx
import pytest
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import main as app_main  # noqa: E402
from app import storage_db  # noqa: E402
from app.models import DEFAULT_DISCLAIMER  # noqa: E402


@pytest.fixture(scope="module")
def client(tmp_path_factory: pytest.TempPathFactory):
    """Provide a TestClient backed by an isolated SQLite database."""
    original_db_path = storage_db.DB_PATH
    test_db_path = tmp_path_factory.mktemp("db") / "test_contradiction_hunter.db"
    storage_db.DB_PATH = test_db_path

    orig_client_init = httpx.Client.__init__
    if "app" not in inspect.signature(orig_client_init).parameters:
        def _compat_client_init(self: httpx.Client, *args: Any, app: Any = None, **kwargs: Any) -> None:
            orig_client_init(self, *args, **kwargs)

        httpx.Client.__init__ = _compat_client_init  # type: ignore[method-assign]

    try:
        with TestClient(app_main.app) as test_client:
            yield test_client
    finally:
        httpx.Client.__init__ = orig_client_init  # type: ignore[method-assign]
        storage_db.DB_PATH = original_db_path


def _wait_for_case_completion(
    client: TestClient,
    case_id: str,
    timeout_s: float = 20.0,
) -> dict[str, Any]:
    """Poll GET /api/cases/{case_id} until background job reaches completed or error."""
    deadline = time.monotonic() + timeout_s
    last_payload: dict[str, Any] = {}
    while time.monotonic() < deadline:
        resp = client.get(f"/api/cases/{case_id}")
        assert resp.status_code == 200
        last_payload = resp.json()
        if last_payload["status"] in ("completed", "error"):
            return last_payload
        time.sleep(0.05)
    raise AssertionError(f"Timed out waiting for case {case_id}; last status={last_payload.get('status')}")


def _read_sse_events(client: TestClient, job_id: str) -> list[dict[str, Any]]:
    """Consume SSE stream for a job until completed/error event."""
    events: list[dict[str, Any]] = []
    with client.stream("GET", f"/api/jobs/{job_id}/stream") as resp:
        assert resp.status_code == 200
        assert "text/event-stream" in resp.headers.get("content-type", "")
        assert resp.headers.get("cache-control") == "no-cache"
        assert resp.headers.get("x-accel-buffering") == "no"
        for line in resp.iter_lines():
            if not line or not line.startswith("data:"):
                continue
            payload = json.loads(line[len("data:") :].strip())
            events.append(payload)
            if payload.get("stage") in ("completed", "error"):
                break
    return events


def test_health_endpoint(client: TestClient) -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert isinstance(data["groq_configured"], bool)
    assert isinstance(data["supabase_configured"], bool)
    assert isinstance(data["elevenlabs_configured"], bool)
    assert data["engine_mode"] in ("groq-hybrid", "deterministic-local")


def test_preloaded_cases_seeded(client: TestClient) -> None:
    resp = client.get("/api/cases")
    assert resp.status_code == 200
    cases = resp.json()["cases"]
    ids = {c["case_id"] for c in cases}
    assert {"sample-warehouse", "sample-insurance", "sample-clean"}.issubset(ids)

    missing = client.get("/api/cases/non-existent-case")
    assert missing.status_code == 404


def test_upload_warehouse_docs_catches_all_4_and_suppresses_benign(client: TestClient) -> None:
    upload_dir = ROOT_DIR / "test_data" / "upload_docs"
    doc_names = [
        "01_manager_statement.txt",
        "02_delivery_receipt.csv",
        "03_gate_access_log.json",
    ]
    files = [
        ("files", (name, (upload_dir / name).read_bytes(), "application/octet-stream"))
        for name in doc_names
    ]

    resp = client.post(
        "/api/jobs/analyze",
        data={"title": "Warehouse Loss Upload Test", "subtitle": "3 real files"},
        files=files,
    )
    assert resp.status_code == 202
    job_info = resp.json()
    assert job_info["status"] == "queued"
    job_id = job_info["job_id"]
    case_id = job_info["case_id"]

    # Verify SSE replay/live stream emits stages ending in completed
    sse_events = _read_sse_events(client, job_id)
    assert sse_events, "Expected at least one SSE event"
    assert sse_events[-1]["stage"] == "completed"
    assert sse_events[-1]["progress"] == 100

    case = _wait_for_case_completion(client, case_id)
    assert case["status"] == "completed"
    assert len(case["documents"]) == 3

    conflicts = case["conflicts"]
    conflict_types = {c["type"] for c in conflicts}
    assert conflict_types == {"DATE_TIME", "LOCATION", "QUANTITY", "SEQUENCE"}
    assert len(conflicts) == 4

    # Verify all 4 planted conflicts specifically
    by_type = {c["type"]: c for c in conflicts}

    # C1: DATE_TIME 9:00 PM / 21:00 vs 20:15
    c_dt = by_type["DATE_TIME"]
    dt_vals = f"{c_dt['source_a']['value']} {c_dt['source_b']['value']}"
    assert "20:15" in dt_vals and ("21:00" in dt_vals or "9:00" in dt_vals)

    # C2: LOCATION North Gate vs South Gate
    c_loc = by_type["LOCATION"]
    loc_vals = f"{c_loc['source_a']['value']} {c_loc['source_b']['value']}".lower()
    assert "north gate" in loc_vals and "south gate" in loc_vals

    # C3: QUANTITY 50 vs 38 crates
    c_qty = by_type["QUANTITY"]
    qty_vals = f"{c_qty['source_a']['value']} {c_qty['source_b']['value']}"
    assert "50" in qty_vals and "38" in qty_vals

    # C4: SEQUENCE lock->alarm vs 20:42 alarm -> 21:10 lock
    c_seq = by_type["SEQUENCE"]
    seq_text = (
        f"{c_seq['source_a']['value']} {c_seq['source_b']['value']} "
        f"{c_seq['source_a']['exact_quote']} {c_seq['source_b']['exact_quote']}"
    ).lower()
    assert "lock" in seq_text and "alarm" in seq_text

    # Every quote must be verified and non-accusatory
    for c in conflicts:
        assert c["source_a"]["quote_verified"] is True
        assert c["source_b"]["quote_verified"] is True
        assert c["disclaimer"] == DEFAULT_DISCLAIMER
        assert len(c["benign_explanations"]) >= 2
        combined_text = f"{c['summary']} {c['disclaimer']}".lower()
        for banned in ("liar", "guilty", "fraudster", "criminal"):
            assert banned not in combined_text

    # B1 (VAN-07 / W-403) MUST NOT be hard-flagged
    for c in conflicts:
        blob = f"{c['entity_label']} {c['bucket_key']} {c['summary']}".upper()
        assert "VAN-07" not in blob
        assert "W-403" not in blob

    # B2 (around 9:30 PM vs 21:24) MUST be suppressed as HEDGED_ESTIMATE benign note, NOT hard conflict
    benign_notes = case["benign_notes"]
    benign_kinds = {n["kind"] for n in benign_notes}
    assert "SEPARATE_ENTITY" in benign_kinds
    assert "HEDGED_ESTIMATE" in benign_kinds
    hedged_notes = [n for n in benign_notes if n["kind"] == "HEDGED_ESTIMATE"]
    assert any("9:30" in n["description"] or "21:24" in n["description"] or "21:30" in n["description"] for n in hedged_notes)


def test_sample_clean_returns_zero_conflicts_and_valid_mission(client: TestClient) -> None:
    resp = client.post("/api/jobs/analyze", data={"sample_key": "clean"})
    assert resp.status_code == 202
    case_id = resp.json()["case_id"]

    case = _wait_for_case_completion(client, case_id)
    assert case["status"] == "completed"
    assert len(case["documents"]) == 3
    assert case["conflicts"] == []
    assert len(case["mission_steps"]) >= 3
    node_types = [s["node_type"] for s in case["mission_steps"]]
    assert node_types[0] == "briefing"
    assert node_types[-1] == "verdict"

    # Zero-conflict case must export cleanly across all 5 formats (no chart NaN/div-by-zero)
    for fmt in ("pdf", "docx", "xlsx", "csv", "md"):
        exp_resp = client.get(f"/api/cases/{case_id}/export?format={fmt}")
        assert exp_resp.status_code == 200, f"Failed zero-conflict export for {fmt}"
        assert len(exp_resp.content) > 0
    assert client.get(f"/api/cases/{case_id}/export?format=pdf").content.startswith(b"%PDF")


def test_sample_insurance_parses_4_docs_and_detects_conflicts(client: TestClient) -> None:
    resp = client.post("/api/jobs/analyze", data={"sample_key": "insurance"})
    assert resp.status_code == 202
    case_id = resp.json()["case_id"]

    case = _wait_for_case_completion(client, case_id)
    assert case["status"] == "completed"
    assert len(case["documents"]) == 4
    assert len(case["conflicts"]) >= 4
    detected_types = {c["type"] for c in case["conflicts"]}
    assert {"DATE_TIME", "LOCATION", "QUANTITY", "SEQUENCE"}.issubset(detected_types)


def test_analyze_text_catches_custom_mismatches(client: TestClient) -> None:
    payload = {
        "title": "Custom Pasted Shipment Check",
        "subtitle": "Ad-hoc statement comparison",
        "documents": [
            {
                "filename": "supervisor_note.txt",
                "content": (
                    "Author: K. Mehta\n"
                    "Delivery truck TRUCK-88 arrived at East Gate at 8:00 AM on December 5, 2026. "
                    "Driver unloaded 40 cartons for Order #ORD-55 at Dock 2."
                ),
            },
            {
                "filename": "gate_record.txt",
                "content": (
                    "Automated Log:\n"
                    "TRUCK-88 entered West Gate at 9:15 AM on December 5, 2026. "
                    "Dock 2 tally confirmed 28 cartons received for Order #ORD-55."
                ),
            },
        ],
    }
    resp = client.post("/api/jobs/analyze-text", json=payload)
    assert resp.status_code == 202
    job_id = resp.json()["job_id"]
    case_id = resp.json()["case_id"]

    events = _read_sse_events(client, job_id)
    assert events[-1]["stage"] == "completed"

    case = _wait_for_case_completion(client, case_id)
    assert case["status"] == "completed"
    assert len(case["documents"]) == 2
    types = {c["type"] for c in case["conflicts"]}
    assert "DATE_TIME" in types
    assert "LOCATION" in types
    assert "QUANTITY" in types


def test_mission_verdict_review_export_study_profile_and_analytics(client: TestClient) -> None:
    # Use a fresh insurance job so mutations don't affect sample cases
    create_resp = client.post("/api/jobs/analyze", data={"sample_key": "warehouse"})
    assert create_resp.status_code == 202
    case_id = create_resp.json()["case_id"]
    case = _wait_for_case_completion(client, case_id)
    assert len(case["conflicts"]) == 4
    assert len(case["mission_steps"]) >= 3

    # 1. Answer Step 1 (briefing) and verify it marks complete with 0 XP
    step1 = case["mission_steps"][0]
    assert step1["node_type"] == "briefing"
    assert step1["xp_reward"] == 0
    opt1_id = step1["options"][0]["option_id"]
    xp_before_briefing = client.get("/api/profile").json()["xp"]
    ans1 = client.post(
        f"/api/cases/{case_id}/steps/{step1['step_order']}/answer",
        json={"selected_option_id": opt1_id},
    )
    assert ans1.status_code == 200
    ans1_data = ans1.json()
    assert ans1_data["correct"] is True
    assert ans1_data["xp_awarded"] == 0
    assert ans1_data["step"]["is_completed"] is True
    assert ans1_data["step"]["was_correct"] is True
    assert ans1_data["profile"]["xp"] == xp_before_briefing

    # Repeat answer on same step -> 0 additional XP
    ans1_repeat = client.post(
        f"/api/cases/{case_id}/steps/{step1['step_order']}/answer",
        json={"selected_option_id": opt1_id},
    )
    assert ans1_repeat.status_code == 200
    assert ans1_repeat.json()["xp_awarded"] == 0

    # Answer clue step (step 2) with correct option
    step2 = case["mission_steps"][1]
    correct_opt = next(o for o in step2["options"] if o.get("is_correct") is True)
    ans2 = client.post(
        f"/api/cases/{case_id}/steps/{step2['step_order']}/answer",
        json={"selected_option_id": correct_opt["option_id"]},
    )
    assert ans2.status_code == 200
    assert ans2.json()["correct"] is True
    assert ans2.json()["xp_awarded"] > 0

    # 2. Submit final verdict matching all conflicts
    all_conflict_ids = [c["conflict_id"] for c in case["conflicts"]]
    verdict_resp = client.post(
        f"/api/cases/{case_id}/verdict",
        json={
            "flagged_conflict_ids": all_conflict_ids,
            "investigator_note": "Recommend checking gate sensor sync and physical crate tally.",
        },
    )
    assert verdict_resp.status_code == 200
    v_data = verdict_resp.json()
    assert v_data["agreement_score"] == 100
    assert v_data["user_verdict"]["submitted"] is True
    assert v_data["xp_awarded"] > 0

    # 3. Review conflicts (confirmed & dismissed)
    c_first = case["conflicts"][0]["conflict_id"]
    c_second = case["conflicts"][1]["conflict_id"]
    rev1 = client.post(
        f"/api/cases/{case_id}/conflicts/{c_first}/review",
        json={"verdict": "confirmed", "reviewer_note": "Checked log timestamp."},
    )
    assert rev1.status_code == 200
    assert rev1.json()["conflict"]["verdict"] == "confirmed"
    assert rev1.json()["conflict"]["reviewed_at"] is not None

    rev2 = client.post(
        f"/api/cases/{case_id}/conflicts/{c_second}/review",
        json={"verdict": "dismissed", "reviewer_note": "Guard noted gate reroute."},
    )
    assert rev2.status_code == 200
    assert rev2.json()["conflict"]["verdict"] == "dismissed"

    # 4. Export multi-format audit reports (PDF default + DOCX, XLSX, CSV, MD; JSON rejected)
    # 4a. Default (no query param) -> PDF
    pdf_default_resp = client.get(f"/api/cases/{case_id}/export")
    assert pdf_default_resp.status_code == 200
    assert "application/pdf" in pdf_default_resp.headers.get("content-type", "")
    assert f'filename="case_{case_id}_audit.pdf"' in pdf_default_resp.headers.get("content-disposition", "")
    assert pdf_default_resp.content.startswith(b"%PDF")
    assert len(pdf_default_resp.content) > 1000

    # 4b. Explicit case-insensitive PDF
    pdf_upper_resp = client.get(f"/api/cases/{case_id}/export?format=PDF")
    assert pdf_upper_resp.status_code == 200
    assert pdf_upper_resp.content.startswith(b"%PDF")

    # 4c. DOCX -> valid zip containing required OOXML parts & valid XML
    docx_resp = client.get(f"/api/cases/{case_id}/export?format=docx")
    assert docx_resp.status_code == 200
    assert "application/vnd.openxmlformats-officedocument.wordprocessingml.document" in docx_resp.headers.get("content-type", "")
    assert f'filename="case_{case_id}_audit.docx"' in docx_resp.headers.get("content-disposition", "")
    with zipfile.ZipFile(io.BytesIO(docx_resp.content), "r") as zf:
        names = set(zf.namelist())
        assert {
            "[Content_Types].xml",
            "_rels/.rels",
            "word/_rels/document.xml.rels",
            "word/styles.xml",
            "word/document.xml",
        }.issubset(names)
        doc_root = ET.fromstring(zf.read("word/document.xml"))
        doc_text = "".join(doc_root.itertext())
        assert case["title"] in doc_text
        assert DEFAULT_DISCLAIMER in doc_text

    # 4d. XLSX -> valid zip containing xl/workbook.xml & all 5 worksheets
    xlsx_resp = client.get(f"/api/cases/{case_id}/export?format=xlsx")
    assert xlsx_resp.status_code == 200
    assert "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" in xlsx_resp.headers.get("content-type", "")
    assert f'filename="case_{case_id}_audit.xlsx"' in xlsx_resp.headers.get("content-disposition", "")
    with zipfile.ZipFile(io.BytesIO(xlsx_resp.content), "r") as zf:
        names = set(zf.namelist())
        assert "xl/workbook.xml" in names
        wb_xml = zf.read("xl/workbook.xml").decode("utf-8")
        for sheet_name in ("Summary", "Conflicts", "Timeline", "Facts", "Benign &amp; Unchecked"):
            assert sheet_name in wb_xml

    # 4e. CSV -> UTF-8 BOM, parses cleanly with csv.reader, contains header + 4 conflict rows
    csv_resp = client.get(f"/api/cases/{case_id}/export?format=csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers.get("content-type", "")
    assert f'filename="case_{case_id}_audit.csv"' in csv_resp.headers.get("content-disposition", "")
    assert csv_resp.content.startswith(b"\xef\xbb\xbf")
    csv_rows = list(csv.reader(io.StringIO(csv_resp.content.decode("utf-8-sig"))))
    assert csv_rows[0] == [
        "Conflict ID",
        "Type",
        "Entity",
        "Delta",
        "Confidence %",
        "Verdict",
        "Reviewer Note",
        "Source A File",
        "Source A Ref",
        "Source A Value",
        "Source A Quote",
        "Source B File",
        "Source B Ref",
        "Source B Value",
        "Source B Quote",
        "Benign Explanations",
    ]
    assert len(csv_rows) == 5  # 1 header + 4 conflicts

    # 4f. Markdown -> contains case title and ethical disclaimer
    md_resp = client.get(f"/api/cases/{case_id}/export?format=md")
    assert md_resp.status_code == 200
    assert "text/markdown" in md_resp.headers.get("content-type", "")
    assert f'filename="case_{case_id}_audit.md"' in md_resp.headers.get("content-disposition", "")
    md_text = md_resp.content.decode("utf-8")
    assert case["title"] in md_text
    assert DEFAULT_DISCLAIMER in md_text

    # 4g. Unsupported format (including json) -> HTTP 400
    json_resp = client.get(f"/api/cases/{case_id}/export?format=json")
    assert json_resp.status_code == 400
    assert "Unsupported export format" in json_resp.json()["detail"]

    # 5. Study Academy list, detail, and completion
    lessons_resp = client.get("/api/study/lessons")
    assert lessons_resp.status_code == 200
    lessons = lessons_resp.json()["lessons"]
    assert len(lessons) == 5

    lesson_id = lessons[0]["lesson_id"]
    lesson_detail = client.get(f"/api/study/lessons/{lesson_id}")
    assert lesson_detail.status_code == 200
    assert len(lesson_detail.json()["questions"]) == 3

    complete_resp = client.post(
        f"/api/study/lessons/{lesson_id}/complete",
        json={"score": 3, "total": 3},
    )
    assert complete_resp.status_code == 200
    assert complete_resp.json()["lesson_id"] == lesson_id
    assert complete_resp.json()["xp_earned"] > 0

    # 6. Profile settings update & badge verification
    patch_resp = client.patch(
        "/api/profile/settings",
        json={
            "voice_mode": "browser",
            "voice_rate": 1.15,
            "comfort_font": True,
            "display_name": "Agent Maya",
        },
    )
    assert patch_resp.status_code == 200
    prof_data = patch_resp.json()
    assert prof_data["display_name"] == "Agent Maya"
    assert prof_data["settings"]["voice_mode"] == "browser"
    assert prof_data["settings"]["comfort_font"] is True

    profile_resp = client.get("/api/profile")
    assert profile_resp.status_code == 200
    profile = profile_resp.json()
    assert profile["xp"] > 0
    unlocked_badges = {b["badge_code"] for b in profile["badges"] if b["unlocked"]}
    assert {"first_clue", "zero_bias", "study_graduate"}.issubset(unlocked_badges)

    # 7. Analytics live computation
    analytics_resp = client.get("/api/analytics")
    assert analytics_resp.status_code == 200
    analytics = analytics_resp.json()
    assert analytics["total_cases"] >= 4
    assert analytics["total_documents"] >= 10
    assert analytics["confirmed_discrepancies"] >= 1
    assert analytics["dismissed_benign"] >= 1
    assert analytics["study_lessons_completed"] >= 1
    assert analytics["study_lessons_total"] == 5
    assert len(analytics["by_conflict_type"]) == 4
    assert len(analytics["weekly_activity"]) == 7

    # 8. Voice synthesis fallback cleanly works without ElevenLabs key
    voice_resp = client.post(
        "/api/voice/synthesize",
        json={"text": "Reviewing delivery log timestamp.", "role": "narrator"},
    )
    assert voice_resp.status_code == 200
    assert voice_resp.json()["fallback_text"] == "Reviewing delivery log timestamp."

    # 9. Sample case delete protection & custom case deletion
    del_sample = client.delete("/api/cases/sample-warehouse")
    assert del_sample.status_code == 200
    assert del_sample.json()["deleted"] is False

    del_custom = client.delete(f"/api/cases/{case_id}")
    assert del_custom.status_code == 200
    assert del_custom.json()["deleted"] is True
    assert client.get(f"/api/cases/{case_id}").status_code == 404


def test_briefing_step_accepts_empty_or_omitted_option_and_awards_zero_xp(client: TestClient) -> None:
    for payload in ({}, {"selected_option_id": ""}):
        create_resp = client.post("/api/jobs/analyze", data={"sample_key": "clean"})
        assert create_resp.status_code == 202
        case_id = create_resp.json()["case_id"]
        case = _wait_for_case_completion(client, case_id)
        briefing = case["mission_steps"][0]
        assert briefing["node_type"] == "briefing"
        assert briefing["xp_reward"] == 0

        xp_before = client.get("/api/profile").json()["xp"]
        resp = client.post(
            f"/api/cases/{case_id}/steps/{briefing['step_order']}/answer",
            json=payload,
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["correct"] is True
        assert data["xp_awarded"] == 0
        assert data["step"]["is_completed"] is True
        assert data["step"]["was_correct"] is True
        assert data["profile"]["xp"] == xp_before

        client.delete(f"/api/cases/{case_id}")
