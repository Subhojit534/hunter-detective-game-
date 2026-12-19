"""Preloaded sample case payloads and real-pipeline database seeder."""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from pathlib import Path

from . import detector, groq_engine, mission_builder, parsers, storage_db
from .models import AnalysisSummary, CaseDetail, DEFAULT_DISCLAIMER, UserCaseVerdict

logger = logging.getLogger(__name__)

_PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
_WAREHOUSE_DIR = _PROJECT_ROOT / "test_data" / "upload_docs"

# Exact fallback strings matching test_data/upload_docs/ so seeding never fails
_WAREHOUSE_FALLBACKS: dict[str, str] = {
    "01_manager_statement.txt": (
        "Document ID: DOC-01\n"
        "Title: Shift Manager Statement — Batch #W-402\n"
        "Author: M. Nair\n"
        "Role: Shift Manager\n"
        "Batch: #W-402\n"
        "Date Filed: 2026-11-13\n\n"
        "On the evening of November 12, 2026, I supervised the incoming shipment for Batch #W-402.\n"
        "Delivery van VAN-19 arrived at the North Gate at 9:00 PM on November 12, 2026.\n"
        "Driver R. Verma handed over 50 sealed crates for Batch #W-402 at Loading Bay B.\n"
        "I locked Loading Bay B at 9:10 PM, and only after that did the warehouse motion alarm trigger.\n"
        "I finished checking the paperwork around 9:30 PM before closing the shift desk."
    ),
    "02_delivery_receipt.csv": (
        "record_id,batch_id,vehicle_id,delivery_date,signed_time,driver_name,quantity_received,unit,condition,notes\n"
        'REC-01,W-402,VAN-19,12/11/2026,21:24,R. Verma,38,crates,sealed,"Unloaded at Loading Bay B; signed by shift desk"\n'
        'REC-02,W-403,VAN-07,12/11/2026,18:25,S. Rao,20,boxes,intact,"Office stationery delivery — separate trip"\n'
    ),
    "03_gate_access_log.json": (
        '{\n'
        '  "log_id": "LOG-03",\n'
        '  "facility": "Central Warehouse",\n'
        '  "timezone": "IST (+05:30)",\n'
        '  "entries": [\n'
        '    {\n'
        '      "entry_id": "LOG-E1",\n'
        '      "timestamp": "2026-11-12T18:10:00+05:30",\n'
        '      "vehicle_id": "VAN-07",\n'
        '      "location": "North Gate",\n'
        '      "event": "ARRIVAL_GATE_OPEN"\n'
        '    },\n'
        '    {\n'
        '      "entry_id": "LOG-E2",\n'
        '      "timestamp": "2026-11-12T20:15:00+05:30",\n'
        '      "vehicle_id": "VAN-19",\n'
        '      "location": "South Gate",\n'
        '      "event": "ARRIVAL_GATE_OPEN"\n'
        '    },\n'
        '    {\n'
        '      "entry_id": "LOG-E3",\n'
        '      "timestamp": "2026-11-12T20:42:00+05:30",\n'
        '      "vehicle_id": null,\n'
        '      "location": "Loading Bay B",\n'
        '      "event": "MOTION_ALARM_TRIGGERED"\n'
        '    },\n'
        '    {\n'
        '      "entry_id": "LOG-E4",\n'
        '      "timestamp": "2026-11-12T21:10:00+05:30",\n'
        '      "vehicle_id": null,\n'
        '      "location": "Loading Bay B",\n'
        '      "event": "BAY_DOOR_LOCKED"\n'
        '    }\n'
        '  ]\n'
        '}\n'
    ),
}

_INSURANCE_DOCS: list[tuple[str, str]] = [
    (
        "01_driver_statement.txt",
        (
            "Document ID: DOC-INS-01\n"
            "Title: Driver Collision Statement — Claim #CLM-902\n"
            "Author: K. Patel\n"
            "Role: Policyholder Driver\n"
            "Claim: #CLM-902\n"
            "Date Filed: 2026-11-18\n\n"
            "On November 17, 2026, I reported an incident involving vehicle CAR-44 under Claim #CLM-902.\n"
            "Vehicle CAR-44 arrived at Main Street at 4:30 PM on November 17, 2026.\n"
            "The repair quote for Claim #CLM-902 listed 1800 USD for bumper replacement.\n"
            "I locked the vehicle door at 4:35 PM, and only after that did the motion alarm trigger.\n"
            "I spoke with the tow coordinator around 4:50 PM before leaving the intersection."
        ),
    ),
    (
        "02_bystander_note.txt",
        (
            "Document ID: DOC-INS-02\n"
            "Title: Bystander Witness Note — Claim #CLM-902\n"
            "Author: A. Gomez\n"
            "Role: Bystander Witness\n"
            "Claim: #CLM-902\n"
            "Date Filed: 2026-11-18\n\n"
            "I saw vehicle CAR-44 pull over at Highway 4 at 3:45 PM on November 17, 2026.\n"
            "The security motion alarm sounded before the driver locked the vehicle door."
        ),
    ),
    (
        "03_repair_estimate.csv",
        (
            "record_id,claim_id,vehicle_id,delivery_date,signed_time,inspector_name,quantity_received,unit,condition,notes\n"
            'EST-01,CLM-902,CAR-44,17/11/2026,16:48,M. Singh,4200,USD,damaged,"Bumper and frame repair estimate for Claim #CLM-902"\n'
            'EST-02,CLM-999,CAR-88,17/11/2026,11:15,M. Singh,650,USD,minor,"Unrelated windshield chip repair — separate claim"\n'
        ),
    ),
    (
        "04_tow_dispatch_log.json",
        (
            '{\n'
            '  "log_id": "TOW-04",\n'
            '  "facility": "Metro Roadside Dispatch",\n'
            '  "timezone": "IST (+05:30)",\n'
            '  "entries": [\n'
            '    {\n'
            '      "entry_id": "TOW-E1",\n'
            '      "timestamp": "2026-11-17T11:10:00+05:30",\n'
            '      "vehicle_id": "CAR-88",\n'
            '      "location": "Sector B",\n'
            '      "event": "ARRIVAL_GATE_OPEN"\n'
            '    },\n'
            '    {\n'
            '      "entry_id": "TOW-E2",\n'
            '      "timestamp": "2026-11-17T15:45:00+05:30",\n'
            '      "vehicle_id": "CAR-44",\n'
            '      "location": "Highway 4",\n'
            '      "event": "ARRIVAL_GATE_OPEN"\n'
            '    },\n'
            '    {\n'
            '      "entry_id": "TOW-E3",\n'
            '      "timestamp": "2026-11-17T16:12:00+05:30",\n'
            '      "vehicle_id": null,\n'
            '      "location": "Bay B",\n'
            '      "event": "MOTION_ALARM_TRIGGERED"\n'
            '    },\n'
            '    {\n'
            '      "entry_id": "TOW-E4",\n'
            '      "timestamp": "2026-11-17T16:35:00+05:30",\n'
            '      "vehicle_id": null,\n'
            '      "location": "Bay B",\n'
            '      "event": "BAY_DOOR_LOCKED"\n'
            '    }\n'
            '  ]\n'
            '}\n'
        ),
    ),
]

_CLEAN_DOCS: list[tuple[str, str]] = [
    (
        "01_delivery_note.txt",
        (
            "Document ID: DOC-CLN-01\n"
            "Title: Morning Supply Note — Batch #B-108\n"
            "Author: S. Kapoor\n"
            "Role: Receiving Clerk\n"
            "Batch: #B-108\n"
            "Date Filed: 2026-11-14\n\n"
            "On November 14, 2026, I received the morning supply shipment for Batch #B-108.\n"
            "Delivery van VAN-12 arrived at Gate A at 8:15 AM on November 14, 2026.\n"
            "Driver T. Das handed over 24 crates for Batch #B-108 at Bay B.\n"
            "I locked Bay B at 8:25 AM before starting the morning inventory count."
        ),
    ),
    (
        "02_manifest.csv",
        (
            "record_id,batch_id,vehicle_id,delivery_date,signed_time,driver_name,quantity_received,unit,condition,notes\n"
            'MAN-01,B-108,VAN-12,14/11/2026,08:25,T. Das,24,crates,intact,"Unloaded at Bay B; verified by S. Kapoor"\n'
        ),
    ),
    (
        "03_gate_log.json",
        (
            '{\n'
            '  "log_id": "LOG-CLN-03",\n'
            '  "facility": "Northside Depot",\n'
            '  "timezone": "IST (+05:30)",\n'
            '  "entries": [\n'
            '    {\n'
            '      "entry_id": "CLN-E1",\n'
            '      "timestamp": "2026-11-14T08:15:00+05:30",\n'
            '      "vehicle_id": "VAN-12",\n'
            '      "location": "Gate A",\n'
            '      "event": "ARRIVAL_GATE_OPEN"\n'
            '    },\n'
            '    {\n'
            '      "entry_id": "CLN-E2",\n'
            '      "timestamp": "2026-11-14T08:25:00+05:30",\n'
            '      "vehicle_id": null,\n'
            '      "location": "Bay B",\n'
            '      "event": "BAY_DOOR_LOCKED"\n'
            '    }\n'
            '  ]\n'
            '}\n'
        ),
    ),
]


def get_sample_file_payloads(sample_key: str) -> tuple[str, str, str, list[tuple[str, bytes]]]:
    """Return (title, subtitle, difficulty, [(filename, bytes), ...]) for a built-in sample case."""
    key = (sample_key or "").strip().lower()

    if key == "warehouse":
        files: list[tuple[str, bytes]] = []
        for fname, fallback_text in _WAREHOUSE_FALLBACKS.items():
            disk_path = _WAREHOUSE_DIR / fname
            if disk_path.exists():
                files.append((fname, disk_path.read_bytes()))
            else:
                files.append((fname, fallback_text.encode("utf-8")))
        return (
            "Central Warehouse Shipment Audit",
            "Shift manager statement, delivery receipt CSV, and gate access log for Batch #W-402",
            "Beginner",
            files,
        )

    if key == "insurance":
        return (
            "Metro Auto Claim #CLM-902",
            "4-source auto claim audit: driver statement, bystander note, repair CSV, and tow dispatch log",
            "Intermediate",
            [(fname, text.encode("utf-8")) for fname, text in _INSURANCE_DOCS],
        )

    if key == "clean":
        return (
            "Morning Supply Control Audit",
            "3-source consistent control case verifying zero false-positive alerts",
            "Beginner",
            [(fname, text.encode("utf-8")) for fname, text in _CLEAN_DOCS],
        )

    raise ValueError(f"Unsupported sample_key: {sample_key!r}")


_SAMPLE_CASE_SPECS: list[tuple[str, str]] = [
    ("sample-warehouse", "warehouse"),
    ("sample-insurance", "insurance"),
    ("sample-clean", "clean"),
]


async def seed_preloaded_cases() -> None:
    """Populate SQLite with preloaded sample cases via the real analysis pipeline if missing."""
    storage_db.init_db()
    updated_briefings = storage_db.normalize_briefing_xp()
    if updated_briefings:
        logger.info("Normalized briefing xp_reward=0 on %d existing case(s)", updated_briefings)

    for case_id, sample_key in _SAMPLE_CASE_SPECS:
        existing = storage_db.get_case(case_id)
        if existing is not None and existing.status == "completed":
            continue

        started = time.perf_counter()
        title, subtitle, difficulty, file_payloads = get_sample_file_payloads(sample_key)

        documents = [
            parsers.parse_file_bytes(
                filename=fname,
                data=raw_bytes,
                doc_id=f"{case_id}-doc-{idx + 1}",
            )
            for idx, (fname, raw_bytes) in enumerate(file_payloads)
        ]

        facts, engine_mode = await groq_engine.extract_facts_parallel(documents)
        detection = detector.detect_conflicts(documents, facts)

        conflicts = detection["conflicts"]
        benign_notes = detection["benign_notes"]
        timeline = detection["timeline"]
        unchecked_claims = detection["unchecked_claims"]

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

        case_detail = CaseDetail(
            case_id=case_id,
            title=title,
            subtitle=subtitle,
            difficulty=difficulty,  # type: ignore[arg-type]
            is_sample=True,
            status="completed",
            job_id=None,
            created_at=datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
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
        storage_db.save_case(case_detail, user_id="demo-investigator")
        logger.info(
            "Seeded %s (%s): %d docs, %d facts, %d conflicts, %d mission steps",
            case_id,
            engine_mode,
            len(documents),
            len(facts),
            len(conflicts),
            len(mission_steps),
        )
