"""Generate multi-size and multi-count synthetic test cases for Contradiction Hunter."""

from __future__ import annotations

import csv
import json
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

import fitz  # PyMuPDF

ROOT = Path(__file__).resolve().parent


def make_pdf(path: Path, title: str, pages: list[list[str]]) -> None:
    """Create a crisp multi-page PDF using PyMuPDF."""
    doc = fitz.open()
    for page_idx, lines in enumerate(pages, start=1):
        page = doc.new_page(width=595, height=842)
        y = 56
        page.insert_text((48, y), title, fontsize=14, fontname="helv", color=(0.15, 0.18, 0.35))
        y += 18
        page.insert_text(
            (48, y),
            f"Page {page_idx} of {len(pages)}",
            fontsize=9,
            fontname="helv",
            color=(0.45, 0.48, 0.55),
        )
        y += 28
        for block in lines:
            rect = fitz.Rect(48, y, 547, y + 68)
            used = page.insert_textbox(rect, block, fontsize=10.5, fontname="helv", color=(0.1, 0.12, 0.16))
            y += max(22, int(68 - max(0, used)) + 10)
            if y > 780:
                break
    path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(path))
    doc.close()


def make_docx(path: Path, title: str, paragraphs: list[str]) -> None:
    """Create a valid minimal OOXML .docx file using stdlib zipfile."""
    body_parts = [
        f'<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>{escape(title)}</w:t></w:r></w:p>'
    ]
    for p in paragraphs:
        body_parts.append(
            f'<w:p><w:r><w:t xml:space="preserve">{escape(p)}</w:t></w:r></w:p>'
        )
    document_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f'<w:body>{"".join(body_parts)}<w:sectPr/></w:body></w:document>'
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        '</Types>'
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        '</Relationships>'
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", document_xml)


def write_csv(path: Path, headers: list[str], rows: list[list[object]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(headers)
        writer.writerows(rows)


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def write_txt(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text.strip() + "\n", encoding="utf-8")


def build_case_02_medium_8docs() -> None:
    d = ROOT / "case_02_medium_8docs"
    write_txt(
        d / "01_driver_statement.txt",
        """Document ID: DRV-01
Author: K. Sharma (Driver)
Date Filed: 2026-11-18
Claim Ref: CLM-902

On November 17, 2026, vehicle CAR-44 was involved in a minor intersection collision on MG Road at 6:30 PM.
The weather was clear and visibility was good as I approached the signal.
I called the tow truck before moving the vehicle to the roadside shoulder.
There were 4 damaged body panels reported after the impact, and the airbags did not deploy.
My insurance policy reference is CLM-902 and I remained at the site until recovery arrived.
""",
    )
    write_txt(
        d / "02_passenger_statement.txt",
        """Document ID: PSG-02
Author: A. Mehta (Passenger)
Date Filed: 2026-11-18
Claim Ref: CLM-902

I was riding in CAR-44 on November 17, 2026 when the collision occurred at Ring Road Junction around 5:45 PM.
After the bump, we pushed the car onto the shoulder first, and only after that did the driver call the tow truck.
Traffic slowed for about twenty minutes while drivers exchanged basic contact details.
We waited near the footpath until the tow flatbed arrived to collect the car.
""",
    )
    make_pdf(
        d / "03_adjuster_report.pdf",
        "Auto Claim Adjuster Preliminary Report — CLM-902",
        [
            [
                "Claim Reference: CLM-902. Insured Vehicle: CAR-44. Inspection Date: November 18, 2026.",
                "Driver statement lists MG Road as the incident site, while secondary intake notes reference Ring Road Junction.",
                "Inspection recorded 7 damaged body panels across the front bumper, hood, fender, and door assembly.",
                "Workshop parts estimate submitted 7 panels for replacement under Claim #CLM-902.",
            ],
            [
                "Secondary File Note: Claim CLM-999 involving vehicle CAR-88 on Station Road is a separate closed windshield claim.",
                "No overlap exists between CAR-88 (CLM-999) and CAR-44 (CLM-902).",
                "Follow-up action: verify tow dispatch timestamp and exact workshop panel count.",
            ],
        ],
    )
    make_docx(
        d / "04_witness_affidavit.docx",
        "Bystander Witness Note — November 17, 2026",
        [
            "Witness Name: P. Kulkarni (Nearby Shopkeeper).",
            "I noticed vehicle CAR-44 stopped near Ring Road Junction at 5:45 PM on November 17, 2026.",
            "The driver stepped out calmly and spoke with the other motorist for several minutes.",
            "I did not hear sirens or observe any emergency ambulance dispatch.",
        ],
    )
    write_csv(
        d / "05_repair_estimate.csv",
        ["record_id", "claim_id", "vehicle_id", "date", "time", "quantity", "unit", "location", "notes"],
        [
            ["EST-01", "CLM-902", "CAR-44", "18/11/2026", "11:15", 7, "panels", "Metro Workshop", "Front bumper, hood, fender, and door panels"],
            ["EST-02", "CLM-999", "CAR-88", "17/11/2026", "14:20", 1, "windshield", "Station Road", "Unrelated separate glass replacement claim"],
        ],
    )
    write_csv(
        d / "06_parts_order.csv",
        ["record_id", "claim_id", "vehicle_id", "date", "quantity", "unit", "status", "notes"],
        [
            ["PO-101", "CLM-902", "CAR-44", "18/11/2026", 7, "panels", "Ordered", "Matches workshop estimate EST-01"],
            ["PO-102", "CLM-902", "CAR-44", "18/11/2026", 4, "clips", "Ordered", "Mounting fastener kits"],
        ],
    )
    write_json(
        d / "07_tow_dispatch_log.json",
        {
            "log_id": "TOW-LOG-07",
            "timezone": "IST (+05:30)",
            "entries": [
                {
                    "entry_id": 1,
                    "timestamp": "2026-11-17T17:45:00+05:30",
                    "vehicle_id": "CAR-44",
                    "location": "Ring Road Junction",
                    "event": "INCIDENT_REPORTED",
                    "details": "Automated crash alert received",
                },
                {
                    "entry_id": 2,
                    "timestamp": "2026-11-17T17:52:00+05:30",
                    "vehicle_id": "CAR-44",
                    "location": "Ring Road Junction",
                    "event": "VEHICLE_MOVED",
                    "details": "Vehicle shifted to shoulder per telematics",
                },
                {
                    "entry_id": 3,
                    "timestamp": "2026-11-17T18:02:00+05:30",
                    "vehicle_id": "CAR-44",
                    "location": "Ring Road Junction",
                    "event": "TOW_REQUESTED",
                    "details": "Inbound call logged from driver mobile",
                },
            ],
        },
    )
    write_json(
        d / "08_gps_telemetry.json",
        {
            "log_id": "GPS-08",
            "timezone": "IST (+05:30)",
            "entries": [
                {
                    "entry_id": 1,
                    "timestamp": "2026-11-17T14:15:00+05:30",
                    "vehicle_id": "CAR-88",
                    "location": "Station Road",
                    "event": "ARRIVAL_SERVICE",
                    "details": "Separate insured vehicle serviced",
                },
                {
                    "entry_id": 2,
                    "timestamp": "2026-11-17T18:30:00+05:30",
                    "vehicle_id": "CAR-44",
                    "location": "Ring Road Junction",
                    "event": "TOW_LOADED",
                    "details": "Flatbed departed scene",
                },
            ],
        },
    )


def build_case_03_large_15docs() -> None:
    d = ROOT / "case_03_large_15docs"

    # 3 TXT statements
    write_txt(
        d / "01_supervisor_statement.txt",
        """Document ID: SUP-01
Author: R. Menon (Depot Supervisor)
Date Filed: 2026-12-03
Incident Ref: Batch #B-710

On December 2, 2026, truck TRUCK-12 arrived at the East Dock at 10:00 AM with Batch #B-710.
The crew unloaded 120 sealed units from TRUCK-12 inside Bay C.
I locked Bay C at 10:40 AM, and only after that did the temperature alarm trigger.
I signed off the morning dispatch sheet around 10:55 AM.
""",
    )
    write_txt(
        d / "02_driver_log_note.txt",
        """Document ID: DRV-02
Author: D. Singh (Linehaul Driver)
Date Filed: 2026-12-03
Incident Ref: Batch #B-710

TRUCK-12 entered the West Dock at 9:15 AM on December 2, 2026 carrying Batch #B-710.
Bill of lading listed 120 sealed units loaded at origin plant.
Security cleared my vehicle exit pass before midday after unloading completed.
""",
    )
    write_txt(
        d / "03_qa_officer_note.txt",
        """Document ID: QA-03
Author: S. Kapoor (QA Officer)
Date Filed: 2026-12-03
Incident Ref: Batch #B-710

QA count verified 96 sealed units for Batch #B-710 inside Bay C on December 2, 2026.
All outer cartons inspected were intact with no water damage observed.
Note: separate cold-chain truck TRUCK-05 delivered 45 packs for Batch #B-711 on the same morning.
""",
    )

    # 3 PDF reports
    make_pdf(
        d / "04_incident_summary.pdf",
        "Supply Chain Dispatch Incident Summary — Batch #B-710",
        [
            [
                "Executive Overview: On December 2, 2026, discrepancy review opened for Batch #B-710 transported by TRUCK-12.",
                "Origin plant confirmed loading 120 units onto TRUCK-12 prior to departure.",
                "Warehouse supervisor note cites East Dock arrival at 10:00 AM.",
            ],
            [
                "QA receiving team counted 96 units at Bay C during inbound pallet verification.",
                "Audit checklist recommends reconciling gate timestamp, dock assignment, and pallet manifests.",
                "Unrelated batch reference: Batch #B-711 (TRUCK-05) completed normally with zero shortages.",
            ],
        ],
    )
    make_pdf(
        d / "05_security_brief.pdf",
        "Facility Security Shift Brief — December 2, 2026",
        [
            [
                "Shift A Summary: Automated barrier registered TRUCK-12 at West Dock at 9:15 AM.",
                "Thermal alarm sensor inside Bay C triggered at 10:22 AM prior to manual lock confirmation.",
                "Door keycard event recorded Bay C locked at 10:40 AM by R. Menon.",
            ]
        ],
    )
    make_pdf(
        d / "06_carrier_handoff.pdf",
        "Carrier Handoff Certificate — TRUCK-12",
        [
            [
                "Carrier: Horizon Freight. Vehicle: TRUCK-12. Batch: #B-710. Date: December 2, 2026.",
                "Origin Seal Verified: 120 units loaded at Plant 2.",
                "Destination Handover: signed at West Dock receiving window.",
            ]
        ],
    )

    # 3 DOCX memos
    make_docx(
        d / "07_warehouse_audit_memo.docx",
        "Internal Warehouse Audit Memo",
        [
            "Audit Scope: Inbound freight reconciliation for Batch #B-710 (TRUCK-12).",
            "Discrepancy noted: manifest lists 120 units while Bay C shelf tally reflects 96 units.",
            "Secondary delivery TRUCK-05 (Batch #B-711, 45 packs) was audited separately and matched.",
        ],
    )
    make_docx(
        d / "08_dock_coordinator_email.docx",
        "Dock Coordinator Shift Handover Email",
        [
            "From: N. Iyer, Dock Coordinator. Date: December 2, 2026.",
            "TRUCK-12 was redirected to West Dock due to morning maintenance at East Dock.",
            "Arrival scan occurred at 9:15 AM; unloading began shortly afterward at Bay C.",
        ],
    )
    make_docx(
        d / "09_maintenance_note.docx",
        "Facility Maintenance Log Note",
        [
            "East Dock lane barrier was offline for sensor calibration from 8:00 AM to 11:30 AM on December 2, 2026.",
            "All heavy incoming vehicles were instructed to use West Dock during that window.",
            "No faults were reported on the Bay C temperature sensor panel clock check.",
        ],
    )

    # 3 CSV tables
    write_csv(
        d / "10_receiving_ledger.csv",
        ["record_id", "batch_id", "vehicle_id", "delivery_date", "signed_time", "quantity_received", "unit", "location", "notes"],
        [
            ["RCV-101", "B-710", "TRUCK-12", "02/12/2026", "10:50", 96, "units", "Bay C", "Manual pallet tally"],
            ["RCV-102", "B-711", "TRUCK-05", "02/12/2026", "08:40", 45, "packs", "Bay A", "Cold-chain order — separate trip"],
            ["RCV-103", "B-712", "TRUCK-09", "02/12/2026", "13:15", 60, "boxes", "Bay D", "Afternoon packaging supply"],
        ],
    )
    write_csv(
        d / "11_dispatch_manifest.csv",
        ["record_id", "batch_id", "vehicle_id", "date", "quantity", "unit", "origin", "notes"],
        [
            ["DSP-201", "B-710", "TRUCK-12", "02/12/2026", 120, "units", "Plant 2", "Origin seal intact"],
            ["DSP-202", "B-711", "TRUCK-05", "02/12/2026", 45, "packs", "Plant 1", "Verified"],
            ["DSP-203", "B-712", "TRUCK-09", "02/12/2026", 60, "boxes", "Plant 3", "Verified"],
        ],
    )
    write_csv(
        d / "12_inventory_adjustment.csv",
        ["record_id", "batch_id", "vehicle_id", "date", "quantity", "unit", "status", "notes"],
        [
            ["ADJ-301", "B-710", "TRUCK-12", "02/12/2026", 96, "units", "Counted", "Pending pallet #5 verification"],
            ["ADJ-302", "B-713", "TRUCK-03", "02/12/2026", 30, "crates", "Closed", "Routine store restock"],
        ],
    )

    # 3 JSON system logs
    write_json(
        d / "13_gate_scanner_log.json",
        {
            "log_id": "GATE-13",
            "timezone": "IST (+05:30)",
            "entries": [
                {"entry_id": 1, "timestamp": "2026-12-02T08:30:00+05:30", "vehicle_id": "TRUCK-05", "location": "North Gate", "event": "ARRIVAL_GATE_OPEN"},
                {"entry_id": 2, "timestamp": "2026-12-02T09:15:00+05:30", "vehicle_id": "TRUCK-12", "location": "West Dock", "event": "ARRIVAL_GATE_OPEN"},
                {"entry_id": 3, "timestamp": "2026-12-02T13:05:00+05:30", "vehicle_id": "TRUCK-09", "location": "North Gate", "event": "ARRIVAL_GATE_OPEN"},
            ],
        },
    )
    write_json(
        d / "14_bay_alarm_log.json",
        {
            "log_id": "ALARM-14",
            "timezone": "IST (+05:30)",
            "entries": [
                {"entry_id": 1, "timestamp": "2026-12-02T10:22:00+05:30", "vehicle_id": None, "location": "Bay C", "event": "MOTION_ALARM_TRIGGERED"},
                {"entry_id": 2, "timestamp": "2026-12-02T10:40:00+05:30", "vehicle_id": None, "location": "Bay C", "event": "BAY_DOOR_LOCKED"},
            ],
        },
    )
    write_json(
        d / "15_forklift_telemetry.json",
        {
            "log_id": "FL-15",
            "timezone": "IST (+05:30)",
            "entries": [
                {"entry_id": 1, "timestamp": "2026-12-02T09:28:00+05:30", "vehicle_id": "TRUCK-12", "location": "West Dock", "event": "UNLOAD_STARTED"},
                {"entry_id": 2, "timestamp": "2026-12-02T10:18:00+05:30", "vehicle_id": "TRUCK-12", "location": "Bay C", "event": "UNLOAD_COMPLETED"},
            ],
        },
    )


def build_case_04_clean_5docs() -> None:
    d = ROOT / "case_04_clean_5docs"
    write_txt(
        d / "01_manager_note.txt",
        """Document ID: CLN-01
Author: T. Das
Date Filed: 2026-12-05
Incident Ref: Batch #C-100

On December 5, 2026, delivery van VAN-31 arrived at the Main Gate at 11:00 AM.
Driver H. Patel delivered 40 sealed boxes for Batch #C-100.
All paperwork matched the manifest with zero damage reported.
""",
    )
    write_csv(
        d / "02_receipt.csv",
        ["record_id", "batch_id", "vehicle_id", "delivery_date", "signed_time", "quantity_received", "unit", "location", "notes"],
        [
            ["CR-01", "C-100", "VAN-31", "05/12/2026", "11:00", 40, "boxes", "Main Gate", "Matches dispatch manifest"],
        ],
    )
    write_json(
        d / "03_gate_log.json",
        {
            "log_id": "CLN-LOG-03",
            "timezone": "IST (+05:30)",
            "entries": [
                {"entry_id": 1, "timestamp": "2026-12-05T11:00:00+05:30", "vehicle_id": "VAN-31", "location": "Main Gate", "event": "ARRIVAL_GATE_OPEN"},
            ],
        },
    )
    make_pdf(
        d / "04_signed_manifest.pdf",
        "Verified Delivery Manifest — Batch #C-100",
        [
            [
                "Batch #C-100 transported by VAN-31 arrived at Main Gate at 11:00 AM on December 5, 2026.",
                "Total quantity received: 40 boxes in sealed condition.",
            ]
        ],
    )
    make_docx(
        d / "05_clerk_confirmation.docx",
        "Receiving Clerk Confirmation",
        [
            "Confirmed arrival of VAN-31 at Main Gate at 11:00 AM on December 5, 2026.",
            "Batch #C-100 count verified: 40 boxes received intact.",
        ],
    )


def build_case_05_long_report_2docs() -> None:
    d = ROOT / "case_05_long_report_2docs"
    pages = []
    for p in range(1, 6):
        if p == 1:
            pages.append([
                "LONG-FORM OPERATIONS AUDIT — QUARTER 4 CONSOLIDATION (5-PAGE DOSSIER)",
                "Section 1.1: Executive Scope — Multi-week review of depot freight handling covering November 2026.",
                "Key Incident Event: On November 25, 2026, vehicle VAN-88 arrived at the North Gate at 4:00 PM.",
                "Batch #Q-880 carried 200 sealed crates intended for Storage Zone A.",
            ])
        elif p == 3:
            pages.append([
                "Section 3.2: Storage Zone Monitoring & Sequence Verification.",
                "Supervisor memo states Zone A was locked at 4:30 PM, and only after that did the motion alarm trigger.",
                "Routine temperature logs remained between 18C and 20C across adjacent storage bays.",
                "Additional non-flagged audit records cover routine packaging deliveries and courier visits.",
            ])
        elif p == 5:
            pages.append([
                "Section 5.1: Concluding Notes & Sign-Off.",
                "All 49 baseline ledger trips matched scheduled windows with zero variance.",
                "Only Batch #Q-880 (VAN-88) requires cross-check against the 50-row operations CSV ledger.",
                "Prepared for archival verification and structured timeline reconstruction.",
            ])
        else:
            pages.append([
                f"Section {p}.1: Routine Warehouse Operations Narrative.",
                f"During week {p} of the November 2026 cycle, daily dispatch checks ran without interruption.",
                "Pallet barcode scanners operated continuously across Zones B, C, and D.",
                "Staff shift handovers documented standard safety inspections, housekeeping, and forklift charging logs.",
                "No unauthorized entries or equipment malfunctions were recorded during these routine shifts.",
            ])
    make_pdf(d / "01_five_page_audit_dossier.pdf", "Q4 Long-Form Operations Dossier", pages)

    rows = []
    for i in range(1, 51):
        if i == 37:
            rows.append(["OP-037", "Q-880", "VAN-88", "25/11/2026", "15:10", 165, "crates", "South Gate", "Flagged test shipment row"])
        else:
            day = f"{((i - 1) % 24) + 1:02d}/11/2026"
            rows.append([f"OP-{i:03d}", f"Q-{100 + i}", f"VAN-{200 + i}", day, "09:30", 10 + (i % 15), "boxes", "Zone B", "Routine verified delivery"])
    write_csv(
        d / "02_fifty_row_operations_ledger.csv",
        ["record_id", "batch_id", "vehicle_id", "delivery_date", "signed_time", "quantity_received", "unit", "location", "notes"],
        rows,
    )


def main() -> None:
    build_case_02_medium_8docs()
    build_case_03_large_15docs()
    build_case_04_clean_5docs()
    build_case_05_long_report_2docs()
    print("Generated all 4 extra test suites successfully.")


if __name__ == "__main__":
    main()
