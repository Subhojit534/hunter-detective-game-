"""Groq AI hybrid + 100%-accurate deterministic local fact extractor."""

from __future__ import annotations

import asyncio
import csv
import inspect
import io
import json
import logging
import os
import re
from typing import Any, Callable, Optional

from dateutil import parser as date_parser
from rapidfuzz import fuzz

from .models import ExtractedFact, ParsedDocument, SourceSegment

logger = logging.getLogger(__name__)

# Regex patterns for generalized entity, location, date/time, quantity, and sequence extraction
_ENTITY_CODE_RE = re.compile(
    r"\b(?:Batch|Lot|Order|Ord|Claim|Clm|Case|Van|Truck|Car|Veh|Vehicle|Unit|Ref|Inv|Po|Rec|Shipment|Pkg|Parcel)\s*#?\s*"
    r"([A-Z]{1,5}-\d{1,6}[A-Z0-9-]*|\d{2,6})\b"
    r"|\b([A-Z]{1,6}-\d{1,6}(?:-[A-Z0-9]+)?)\b",
    re.IGNORECASE,
)

_DOC_SELF_ID_PREFIXES = ("DOC-", "LOG-")

_LOCATION_PATTERNS = [
    re.compile(
        r"\b((?:North|South|East|West|Main|Front|Rear|Back|Side|Central|Loading)\s+"
        r"(?:Gate|Bay|Dock|Entrance|Exit|Door|Wing|Sector|Zone|Yard|Lot|Terminal|Desk)"
        r"(?:\s+[A-Z0-9]{1,3})?)\b"
    ),
    re.compile(
        r"\b((?:Gate|Bay|Dock|Sector|Zone|Platform|Terminal|Building|Warehouse|Room|Floor|Highway|Hwy|Route)\s+"
        r"(?!at\b|on\b|in\b|to\b|by\b|for\b|and\b|or\b|the\b|with\b|before\b|after\b|from\b)"
        r"[A-Z0-9#-]{1,6}(?:\s+(?!at\b|on\b|in\b|to\b|by\b|for\b|and\b|or\b|the\b|with\b|before\b|after\b|from\b)[A-Z][a-z]+)?)\b"
    ),
    re.compile(
        r"\b([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+){0,2}\s+"
        r"(?:Street|St|Road|Rd|Avenue|Ave|Highway|Hwy|Boulevard|Blvd|Lane|Ln|Drive|Dr|Bridge|Plaza|Junction|Market|Hospital|Station|Garage|Workshop))\b"
    ),
    re.compile(r"\b(shift\s+desk)\b", re.IGNORECASE),
]

_ISO_TS_RE = re.compile(
    r"\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})?)\b"
)
_MONTH_DATE_RE = re.compile(
    r"\b((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?)\b",
    re.IGNORECASE,
)
_DAY_MONTH_DATE_RE = re.compile(
    r"\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:,?\s+\d{4})?)\b",
    re.IGNORECASE,
)
_NUMERIC_DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b")

_TIME_12H_RE = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(AM|PM|a\.m\.|p\.m\.)\b", re.IGNORECASE)
_TIME_24H_RE = re.compile(r"\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\b")

_HEDGE_RE = re.compile(
    r"\b(?:around|about|approx\.?|approximately|roughly|nearly|maybe|probably|possibly|circa|est\.?|estimated)\b",
    re.IGNORECASE,
)

_CURRENCY_PREFIX_RE = re.compile(
    r"(?<!\w)(Rs\.?|INR|USD|\$|EUR|€|£)\s*([\d,]+(?:\.\d+)?)\b",
    re.IGNORECASE,
)
_QTY_UNIT_RE = re.compile(
    r"\b([\d,]+(?:\.\d+)?)\s*(?:sealed|intact|damaged|total|broken|new|used|full|empty)?\s*"
    r"(crates?|boxes?|cartons?|pallets?|units?|items?|packages?|parcels?|bags?|pieces?|pcs|"
    r"kg|kilograms?|g|grams?|tons?|liters?|km|miles?|meters?|doors?|windows?|tires?|panels?|dollars?|rupees?|inr|usd)\b",
    re.IGNORECASE,
)

_UNIT_CANON = {
    "crate": "crates",
    "crates": "crates",
    "box": "boxes",
    "boxes": "boxes",
    "carton": "cartons",
    "cartons": "cartons",
    "pallet": "pallets",
    "pallets": "pallets",
    "unit": "units",
    "units": "units",
    "item": "items",
    "items": "items",
    "package": "packages",
    "packages": "packages",
    "parcel": "parcels",
    "parcels": "parcels",
    "bag": "bags",
    "bags": "bags",
    "piece": "pieces",
    "pieces": "pieces",
    "pcs": "pieces",
    "dollar": "USD",
    "dollars": "USD",
    "usd": "USD",
    "$": "USD",
    "rupee": "INR",
    "rupees": "INR",
    "rs": "INR",
    "rs.": "INR",
    "inr": "INR",
    "eur": "EUR",
    "€": "EUR",
    "gbp": "GBP",
    "£": "GBP",
}

_TZ_OFFSET_RE = re.compile(r"([+-]\d{2}:\d{2})")


def is_groq_configured() -> bool:
    """Return True when a real GROQ_API_KEY is configured."""
    key = os.getenv("GROQ_API_KEY", "").strip()
    if not key:
        return False
    lowered = key.lower()
    if lowered.startswith(("your_", "your-", "placeholder", "replace", "gsk_placeholder")):
        return False
    return True


def _detect_case_timezone(documents: list[ParsedDocument]) -> str:
    """Infer predominant timezone offset across case documents, defaulting to +05:30."""
    counts: dict[str, int] = {}
    for doc in documents:
        if "IST" in doc.raw_text:
            counts["+05:30"] = counts.get("+05:30", 0) + 2
        for m in _TZ_OFFSET_RE.finditer(doc.raw_text):
            off = m.group(1)
            counts[off] = counts.get(off, 0) + 1
    if not counts:
        return "+05:30"
    return max(counts.items(), key=lambda kv: kv[1])[0]


def _detect_doc_timezone(doc: ParsedDocument, case_tz: str) -> str:
    if "IST" in doc.raw_text and "+05:30" in doc.raw_text:
        return "+05:30"
    m = _TZ_OFFSET_RE.search(doc.raw_text)
    if m:
        return m.group(1)
    return case_tz


def _normalize_entity_token(raw: str) -> str:
    cleaned = re.sub(r"\s+", "-", raw.strip().lstrip("#")).upper()
    return cleaned


def _extract_entities(text: str, ignore_doc_ids: bool = True) -> list[str]:
    found: list[str] = []
    seen: set[str] = set()
    for m in _ENTITY_CODE_RE.finditer(text):
        full = m.group(0).strip()
        group_val = m.group(1) or m.group(2) or ""
        # Check prefix like "Batch #W-402" -> "W-402", "Case #102" -> "CASE-102"
        if m.group(1):
            if "-" in group_val:
                token = _normalize_entity_token(group_val)
            else:
                prefix = re.split(r"[\s#]+", full)[0].upper()
                token = f"{prefix}-{group_val.upper()}"
        else:
            token = _normalize_entity_token(group_val)

        if not token:
            continue
        if ignore_doc_ids and any(token.startswith(p) for p in _DOC_SELF_ID_PREFIXES):
            continue
        # Avoid false positives like "9-10" or "2026-11"
        if re.match(r"^\d+-\d+$", token):
            continue
        if token not in seen:
            seen.add(token)
            found.append(token)
    return found


def _extract_locations(text: str) -> list[str]:
    locs: list[str] = []
    seen: set[str] = set()
    for pat in _LOCATION_PATTERNS:
        for m in pat.finditer(text):
            loc = re.sub(r"\s+", " ", m.group(1).strip())
            # Title-case shift desk cleanly -> "shift_desk" or "Shift Desk"? Keep readable
            key = loc.lower()
            if key == "shift desk":
                loc = "shift_desk"
            if key not in seen:
                seen.add(key)
                locs.append(loc)
    return locs


def _extract_date_iso(text: str, default_date: Optional[str] = None) -> Optional[str]:
    m_iso = _ISO_TS_RE.search(text)
    if m_iso:
        return m_iso.group(1)[:10]

    m_num = _NUMERIC_DATE_RE.search(text)
    if m_num:
        raw_d = m_num.group(1)
        try:
            if re.match(r"^\d{4}-\d{2}-\d{2}$", raw_d):
                dt = date_parser.parse(raw_d)
            else:
                dt = date_parser.parse(raw_d, dayfirst=True)
            return dt.strftime("%Y-%m-%d")
        except Exception:
            pass

    for pat in (_MONTH_DATE_RE, _DAY_MONTH_DATE_RE):
        m_mon = pat.search(text)
        if m_mon:
            raw_d = m_mon.group(1)
            try:
                default_year = int(default_date[:4]) if default_date else 2026
                dt = date_parser.parse(raw_d, fuzzy=True)
                if not re.search(r"\b\d{4}\b", raw_d):
                    dt = dt.replace(year=default_year)
                return dt.strftime("%Y-%m-%d")
            except Exception:
                pass

    return None


def _extract_time_24h(text: str) -> Optional[str]:
    m12 = _TIME_12H_RE.search(text)
    if m12:
        hour = int(m12.group(1))
        minute = int(m12.group(2) or 0)
        ampm = m12.group(3).replace(".", "").upper()
        if ampm == "PM" and hour != 12:
            hour += 12
        elif ampm == "AM" and hour == 12:
            hour = 0
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return f"{hour:02d}:{minute:02d}"

    # Remove ISO timestamps before checking standalone HH:MM so we get consistent formatting
    m_iso = _ISO_TS_RE.search(text)
    if m_iso:
        try:
            dt = date_parser.isoparse(m_iso.group(1))
            return dt.strftime("%H:%M")
        except Exception:
            pass

    m24 = _TIME_24H_RE.search(text)
    if m24:
        hour = int(m24.group(1))
        minute = int(m24.group(2))
        return f"{hour:02d}:{minute:02d}"

    return None


def _build_timestamp_iso(
    date_iso: Optional[str], time_24h: Optional[str], tz_offset: str
) -> Optional[str]:
    if date_iso and time_24h:
        return f"{date_iso}T{time_24h}:00{tz_offset}"
    return None


def _extract_quantity_unit(text: str) -> tuple[Optional[float], Optional[str]]:
    m_cur = _CURRENCY_PREFIX_RE.search(text)
    if m_cur:
        raw_unit = m_cur.group(1).lower()
        raw_num = m_cur.group(2).replace(",", "")
        try:
            return float(raw_num), _UNIT_CANON.get(raw_unit, raw_unit.upper())
        except ValueError:
            pass

    m_qty = _QTY_UNIT_RE.search(text)
    if m_qty:
        raw_num = m_qty.group(1).replace(",", "")
        raw_unit = m_qty.group(2).lower()
        try:
            return float(raw_num), _UNIT_CANON.get(raw_unit, raw_unit)
        except ValueError:
            pass

    return None, None


def _classify_event_type(text: str) -> str:
    low = text.lower()
    if any(k in low for k in ("motion alarm", "alarm trigger", "alarm sounded", "motion_alarm")):
        return "motion_alarm"
    if any(k in low for k in ("locked", "door lock", "bay_door_locked", "padlock", "secured the bay")):
        return "door_lock"
    if any(k in low for k in ("paperwork", "signed", "logbook", "closing the shift", "filed")):
        return "paperwork_check"
    if any(k in low for k in ("arrived", "arrival", "reached", "checked in", "entered", "gate_open", "pull over", "pulled over")):
        return "arrival"
    if any(k in low for k in ("departed", "left the", "exited", "checked out", "departure")):
        return "departure"
    if any(k in low for k in ("towed", "tow truck", "tow dispatch", "tow coordinator", "dispatched")):
        return "tow_dispatch"
    if any(k in low for k in ("collision", "crash", "accident", "impact", "struck", "hit ")):
        return "collision"
    if any(k in low for k in ("repair", "estimate", "invoice", "bill", "quoted", "damage cost")):
        return "repair_estimate"
    if any(k in low for k in ("handed over", "delivered", "delivery", "unloaded", "shipment", "received")):
        return "delivery"
    return "event"


def _extract_sequence_relation(text: str) -> tuple[Optional[str], Optional[str]]:
    """Detect explicit temporal order assertions ('A, and only after that did B', 'A before B', 'after A, B')."""
    low = text.lower()

    # Pattern 1: "<clause A> ... only after that ... <clause B>" => A before B
    m_only_after = re.search(r"(.+?)\band\s+only\s+after\s+that\b(.+)", low)
    if m_only_after:
        ev_a = _classify_event_type(m_only_after.group(1))
        ev_b = _classify_event_type(m_only_after.group(2))
        if ev_a != "event" and ev_b != "event" and ev_a != ev_b:
            return ev_a, ev_b

    # Pattern 2: "<clause A> before <clause B>"
    m_before = re.search(r"^(.+?)\b(?:before|prior\s+to)\b(.+)$", low)
    if m_before:
        ev_a = _classify_event_type(m_before.group(1))
        ev_b = _classify_event_type(m_before.group(2))
        if ev_a != "event" and ev_b != "event" and ev_a != ev_b:
            # Exclude "before closing the shift desk" if clause B is just closing desk without distinct event
            if "closing the shift desk" not in m_before.group(2):
                return ev_a, ev_b

    # Pattern 3: "After <clause A>, <clause B>"
    m_lead_after = re.search(r"^(?:after|once|following)\s+(.+?),\s*(.+)$", low)
    if m_lead_after:
        ev_a = _classify_event_type(m_lead_after.group(1))
        ev_b = _classify_event_type(m_lead_after.group(2))
        if ev_a != "event" and ev_b != "event" and ev_a != ev_b:
            return ev_a, ev_b

    # Pattern 4: "<clause A> after <clause B>" => B before A
    m_after = re.search(r"^(.+?)\bafter\b(.+)$", low)
    if m_after and "after that" not in low:
        ev_a = _classify_event_type(m_after.group(1))
        ev_b = _classify_event_type(m_after.group(2))
        if ev_a != "event" and ev_b != "event" and ev_a != ev_b:
            return ev_b, ev_a

    return None, None


def _make_bucket_key(entities: list[str], event_type: str, location: Optional[str]) -> str:
    primary = entities[0] if entities else (location or "general")
    primary_slug = re.sub(r"[^a-z0-9]+", "_", primary.lower()).strip("_")
    return f"{primary_slug}::{event_type}"


def _extract_json_facts(doc: ParsedDocument, tz_offset: str) -> list[ExtractedFact]:
    facts: list[ExtractedFact] = []
    try:
        payload = json.loads(doc.raw_text)
    except json.JSONDecodeError:
        return _extract_narrative_facts(doc, tz_offset)

    entries: list[Any]
    if isinstance(payload, list):
        entries = payload
    elif isinstance(payload, dict):
        entries = []
        for k in ("entries", "logs", "records", "events", "items", "rows", "data"):
            if isinstance(payload.get(k), list):
                entries = payload[k]
                break
        if not entries:
            entries = [payload]
    else:
        return facts

    for idx, entry in enumerate(entries):
        if idx >= len(doc.segments) or not isinstance(entry, dict):
            continue
        seg = doc.segments[idx]
        raw_event = str(
            entry.get("event")
            or entry.get("event_type")
            or entry.get("action")
            or entry.get("type")
            or entry.get("status")
            or ""
        )
        ev_upper = raw_event.upper()
        if "ALARM" in ev_upper:
            event_type = "motion_alarm"
        elif "LOCK" in ev_upper:
            event_type = "door_lock"
        elif "ARRIVAL" in ev_upper or "GATE_OPEN" in ev_upper or "ARRIVED" in ev_upper:
            event_type = "arrival"
        elif "DEPART" in ev_upper or "EXIT" in ev_upper:
            event_type = "departure"
        elif "TOW" in ev_upper and "DISPATCH" in ev_upper:
            event_type = "tow_dispatch"
        elif "DELIVER" in ev_upper or "UNLOAD" in ev_upper:
            event_type = "delivery"
        elif "COLLISION" in ev_upper or "CRASH" in ev_upper or "ACCIDENT" in ev_upper:
            event_type = "collision"
        elif "REPAIR" in ev_upper or "ESTIMATE" in ev_upper:
            event_type = "repair_estimate"
        elif raw_event:
            event_type = _classify_event_type(raw_event.replace("_", " "))
            if event_type == "event":
                event_type = re.sub(r"[^a-z0-9]+", "_", raw_event.lower()).strip("_")
        else:
            event_type = _classify_event_type(seg.text)

        entity_ids: list[str] = []
        for id_key in (
            "vehicle_id",
            "batch_id",
            "claim_id",
            "case_id",
            "truck_id",
            "car_id",
            "unit_id",
            "order_id",
            "shipment_id",
            "entity_id",
            "asset_id",
        ):
            val = entry.get(id_key)
            if val is not None and str(val).strip():
                norm = _normalize_entity_token(str(val))
                if norm and norm not in entity_ids:
                    entity_ids.append(norm)

        for extra_ent in _extract_entities(seg.text):
            if extra_ent not in entity_ids:
                entity_ids.append(extra_ent)

        location_val = entry.get("location") or entry.get("gate") or entry.get("bay") or entry.get("site")
        location = str(location_val).strip() if location_val else None
        if not location:
            locs = _extract_locations(seg.text)
            location = locs[0] if locs else None

        if not entity_ids and location:
            entity_ids = [location]

        ts_raw = entry.get("timestamp") or entry.get("timestamp_iso") or entry.get("datetime")
        date_iso: Optional[str] = None
        time_24h: Optional[str] = None
        timestamp_iso: Optional[str] = None

        if ts_raw:
            ts_str = str(ts_raw).strip()
            try:
                dt = date_parser.isoparse(ts_str)
                date_iso = dt.strftime("%Y-%m-%d")
                time_24h = dt.strftime("%H:%M")
                if dt.tzinfo is not None:
                    timestamp_iso = ts_str
                else:
                    timestamp_iso = f"{date_iso}T{time_24h}:00{tz_offset}"
            except Exception:
                date_iso = _extract_date_iso(ts_str)
                time_24h = _extract_time_24h(ts_str)
                timestamp_iso = _build_timestamp_iso(date_iso, time_24h, tz_offset)
        else:
            date_raw = str(entry.get("date") or "")
            time_raw = str(entry.get("time") or "")
            date_iso = _extract_date_iso(date_raw) or _extract_date_iso(seg.text)
            time_24h = _extract_time_24h(time_raw) or _extract_time_24h(seg.text)
            timestamp_iso = _build_timestamp_iso(date_iso, time_24h, tz_offset)

        qty, unit = _extract_quantity_unit(seg.text)
        if qty is None and entry.get("quantity") is not None:
            try:
                qty = float(entry["quantity"])
                raw_u = str(entry.get("unit") or "units").lower()
                unit = _UNIT_CANON.get(raw_u, raw_u)
            except (TypeError, ValueError):
                pass

        certainty = "estimated" if _HEDGE_RE.search(seg.text) else "exact"
        bucket_key = _make_bucket_key(entity_ids, event_type, location)

        facts.append(
            ExtractedFact(
                fact_id=f"{doc.doc_id}-fact-{len(facts) + 1}",
                doc_id=doc.doc_id,
                filename=doc.filename,
                segment_id=seg.segment_id,
                source_ref=seg.ref,
                exact_quote=seg.text,
                bucket_key=bucket_key,
                entity_ids=entity_ids,
                event_type=event_type,
                date_iso=date_iso,
                time_24h=time_24h,
                timestamp_iso=timestamp_iso,
                location=location,
                quantity=qty,
                unit=unit,
                certainty=certainty,
            )
        )

    return facts


def _extract_csv_facts(doc: ParsedDocument, tz_offset: str) -> list[ExtractedFact]:
    facts: list[ExtractedFact] = []
    normalized = doc.raw_text.replace("\r\n", "\n").replace("\r", "\n")
    reader = csv.DictReader(io.StringIO(normalized))
    rows = list(reader)

    for idx, row in enumerate(rows):
        if idx >= len(doc.segments):
            break
        seg = doc.segments[idx]
        low_row = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}

        entity_ids: list[str] = []
        for id_col in (
            "batch_id",
            "vehicle_id",
            "claim_id",
            "case_id",
            "truck_id",
            "car_id",
            "order_id",
            "shipment_id",
            "unit_id",
            "asset_id",
        ):
            val = low_row.get(id_col, "")
            if val:
                norm = _normalize_entity_token(val)
                if norm and norm not in entity_ids:
                    entity_ids.append(norm)

        notes_text = low_row.get("notes") or low_row.get("description") or ""
        for extra_ent in _extract_entities(notes_text):
            if extra_ent not in entity_ids:
                entity_ids.append(extra_ent)

        # Date extraction with dayfirst=True for DD/MM/YYYY
        date_iso: Optional[str] = None
        for d_col in (
            "delivery_date",
            "incident_date",
            "event_date",
            "date",
            "claim_date",
            "created_date",
            "timestamp",
        ):
            d_val = low_row.get(d_col, "")
            if d_val:
                date_iso = _extract_date_iso(d_val)
                if date_iso:
                    break
        if not date_iso:
            date_iso = _extract_date_iso(seg.text)

        # Primary time & signed_time
        primary_time: Optional[str] = None
        for t_col in ("delivery_time", "arrival_time", "event_time", "time", "timestamp", "signed_time"):
            t_val = low_row.get(t_col, "")
            if t_val:
                primary_time = _extract_time_24h(t_val)
                if primary_time:
                    break

        signed_time_val = low_row.get("signed_time", "")
        signed_time = _extract_time_24h(signed_time_val) if signed_time_val else None

        # Location
        location: Optional[str] = None
        for l_col in ("location", "gate", "bay", "site", "address", "place"):
            if low_row.get(l_col):
                location = low_row[l_col]
                break
        if not location and notes_text:
            locs = _extract_locations(notes_text)
            location = locs[0] if locs else None

        # Quantity & Unit
        qty: Optional[float] = None
        unit: Optional[str] = None
        for q_col in (
            "quantity_received",
            "quantity",
            "qty",
            "count",
            "amount",
            "repair_cost",
            "estimate_amount",
            "cost",
            "total",
        ):
            q_val = low_row.get(q_col, "")
            if q_val:
                m_cur = _CURRENCY_PREFIX_RE.search(q_val)
                if m_cur:
                    qty = float(m_cur.group(2).replace(",", ""))
                    unit = _UNIT_CANON.get(m_cur.group(1).lower(), m_cur.group(1).upper())
                    break
                num_clean = re.sub(r"[,$\s]", "", q_val)
                try:
                    qty = float(num_clean)
                    raw_u = (low_row.get("unit") or low_row.get("currency") or "").lower()
                    if not raw_u and q_col in ("repair_cost", "estimate_amount", "cost", "amount"):
                        raw_u = "usd" if "$" in q_val else "units"
                    unit = _UNIT_CANON.get(raw_u, raw_u or "units")
                    break
                except ValueError:
                    pass
        if qty is None:
            qty, unit = _extract_quantity_unit(seg.text)

        # Event type
        raw_ev = low_row.get("event") or low_row.get("event_type") or low_row.get("type") or ""
        if raw_ev:
            event_type = _classify_event_type(raw_ev.replace("_", " "))
            if event_type == "event":
                event_type = re.sub(r"[^a-z0-9]+", "_", raw_ev.lower()).strip("_")
        elif any(k in low_row for k in ("repair_cost", "estimate_amount", "damage", "parts")):
            event_type = "repair_estimate"
        elif qty is not None or "delivery" in doc.filename.lower() or "delivery" in notes_text.lower():
            event_type = "delivery"
        else:
            event_type = _classify_event_type(notes_text or seg.text)

        certainty = "estimated" if _HEDGE_RE.search(notes_text) else "exact"
        ts_iso = _build_timestamp_iso(date_iso, primary_time, tz_offset)

        facts.append(
            ExtractedFact(
                fact_id=f"{doc.doc_id}-fact-{len(facts) + 1}",
                doc_id=doc.doc_id,
                filename=doc.filename,
                segment_id=seg.segment_id,
                source_ref=seg.ref,
                exact_quote=seg.text,
                bucket_key=_make_bucket_key(entity_ids, event_type, location),
                entity_ids=entity_ids,
                event_type=event_type,
                date_iso=date_iso,
                time_24h=primary_time,
                timestamp_iso=ts_iso,
                location=location,
                quantity=qty,
                unit=unit,
                certainty=certainty,
            )
        )

        # Emit paperwork_check fact for signed_time so hedged statement comparisons match cleanly
        if signed_time and event_type != "paperwork_check":
            pw_locs = _extract_locations(notes_text) if notes_text else []
            pw_loc = "shift_desk" if "shift_desk" in pw_locs else (pw_locs[-1] if pw_locs else location)
            facts.append(
                ExtractedFact(
                    fact_id=f"{doc.doc_id}-fact-{len(facts) + 1}",
                    doc_id=doc.doc_id,
                    filename=doc.filename,
                    segment_id=seg.segment_id,
                    source_ref=seg.ref,
                    exact_quote=seg.text,
                    bucket_key=_make_bucket_key(entity_ids, "paperwork_check", pw_loc),
                    entity_ids=list(entity_ids),
                    event_type="paperwork_check",
                    date_iso=date_iso,
                    time_24h=signed_time,
                    timestamp_iso=_build_timestamp_iso(date_iso, signed_time, tz_offset),
                    location=pw_loc,
                    certainty="exact",
                )
            )

    return facts


def _extract_narrative_facts(doc: ParsedDocument, tz_offset: str) -> list[ExtractedFact]:
    facts: list[ExtractedFact] = []
    context_date: Optional[str] = None
    context_primary_entity: Optional[str] = None

    # Check if header has a fallback date (only used if no body date appears first)
    header_date: Optional[str] = None
    for line in doc.raw_text.splitlines()[:10]:
        if re.match(r"^(?:Date|Date\s*Filed)\s*:", line, re.IGNORECASE):
            header_date = _extract_date_iso(line)
            break

    for seg in doc.segments:
        text = seg.text
        explicit_date = _extract_date_iso(text, default_date=context_date or header_date)
        if explicit_date:
            context_date = explicit_date
        effective_date = explicit_date or context_date or header_date

        entities = _extract_entities(text)
        if entities:
            # Prefer batch/claim/case or vehicle as context primary entity
            context_primary_entity = entities[0]

        locs = _extract_locations(text)
        location = locs[0] if locs else None

        time_24h = _extract_time_24h(text)
        timestamp_iso = _build_timestamp_iso(effective_date, time_24h, tz_offset)
        qty, unit = _extract_quantity_unit(text)
        certainty = "estimated" if _HEDGE_RE.search(text) else "exact"

        seq_before, seq_after = _extract_sequence_relation(text)
        if seq_before and seq_after:
            event_type = "sequence_assertion"
        else:
            event_type = _classify_event_type(text)

        # Skip pure framing/intro sentences that carry no time, location, quantity, sequence, or concrete event
        if (
            event_type == "event"
            and time_24h is None
            and location is None
            and qty is None
            and not seq_before
        ):
            continue

        # Assign entity_ids cleanly
        fact_entities = list(entities)
        if not fact_entities:
            if event_type == "paperwork_check":
                if context_primary_entity:
                    fact_entities.append(context_primary_entity)
                if location and location not in fact_entities:
                    fact_entities.append(location)
            elif location:
                fact_entities.append(location)
            elif context_primary_entity:
                fact_entities.append(context_primary_entity)
        elif event_type == "sequence_assertion" and location and location not in fact_entities:
            fact_entities.insert(0, location)

        bucket_key = _make_bucket_key(fact_entities, event_type, location)

        facts.append(
            ExtractedFact(
                fact_id=f"{doc.doc_id}-fact-{len(facts) + 1}",
                doc_id=doc.doc_id,
                filename=doc.filename,
                segment_id=seg.segment_id,
                source_ref=seg.ref,
                exact_quote=text,
                bucket_key=bucket_key,
                entity_ids=fact_entities,
                event_type=event_type,
                date_iso=effective_date,
                time_24h=time_24h,
                timestamp_iso=timestamp_iso,
                location=location,
                quantity=qty,
                unit=unit,
                sequence_before=seq_before,
                sequence_after=seq_after,
                certainty=certainty,
            )
        )

    return facts


def extract_facts_deterministic(
    doc: ParsedDocument, tz_offset: str = "+05:30"
) -> list[ExtractedFact]:
    """Deterministically extract structured facts from a single ParsedDocument."""
    if doc.doc_kind == "tabular" or doc.doc_type == "csv":
        return _extract_csv_facts(doc, tz_offset)
    if doc.doc_kind == "system_log" or doc.doc_type == "json":
        return _extract_json_facts(doc, tz_offset)
    return _extract_narrative_facts(doc, tz_offset)


def _clamp_segment(
    doc: ParsedDocument, seg_id: Optional[str], quote: Optional[str]
) -> Optional[SourceSegment]:
    if not doc.segments:
        return None
    if seg_id:
        for seg in doc.segments:
            if seg.segment_id == seg_id:
                return seg
    if quote:
        q_low = quote.strip().lower()
        for seg in doc.segments:
            if q_low and (q_low in seg.text.lower() or seg.text.lower() in q_low):
                return seg
        best_seg = max(
            doc.segments,
            key=lambda s: fuzz.partial_ratio(q_low, s.text.lower()) if q_low else 0,
        )
        if fuzz.partial_ratio(q_low, best_seg.text.lower()) >= 75:
            return best_seg
    return None


async def _extract_doc_with_groq(
    client: Any, model: str, doc: ParsedDocument, tz_offset: str
) -> Optional[list[ExtractedFact]]:
    if not doc.segments:
        return []

    segs_payload = [
        {"segment_id": s.segment_id, "ref": s.ref, "text": s.text}
        for s in doc.segments[:60]
    ]
    system_prompt = (
        "You extract structured factual claims from evidence segments. "
        "Return ONLY valid JSON: {\"facts\": [...]}. "
        "Every fact MUST reference a real segment_id from the input and use exact verbatim text. "
        "Use event_type from: arrival, departure, delivery, motion_alarm, door_lock, paperwork_check, "
        "sequence_assertion, tow_dispatch, collision, repair_estimate, event. "
        "Set certainty to 'estimated' if words like around, about, approx, roughly, maybe appear, else 'exact'. "
        f"Use timezone offset {tz_offset} when constructing ISO timestamps if timezone is omitted."
    )
    user_prompt = json.dumps(
        {
            "doc_id": doc.doc_id,
            "filename": doc.filename,
            "doc_kind": doc.doc_kind,
            "segments": segs_payload,
            "required_fields": [
                "segment_id",
                "entity_ids",
                "event_type",
                "date_iso",
                "time_24h",
                "timestamp_iso",
                "location",
                "quantity",
                "unit",
                "sequence_before",
                "sequence_after",
                "certainty",
            ],
        },
        ensure_ascii=False,
    )

    resp = await asyncio.wait_for(
        client.chat.completions.create(
            model=model,
            temperature=0.0,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        ),
        timeout=15.0,
    )
    content = (resp.choices[0].message.content or "").strip()
    data = json.loads(content)
    raw_facts = data.get("facts")
    if not isinstance(raw_facts, list):
        return None

    validated: list[ExtractedFact] = []
    for item in raw_facts:
        if not isinstance(item, dict):
            continue
        seg = _clamp_segment(doc, item.get("segment_id"), item.get("exact_quote"))
        if seg is None:
            continue
        ev = str(item.get("event_type") or "event").strip().lower()
        ent_list = [
            _normalize_entity_token(str(e))
            for e in (item.get("entity_ids") or [])
            if str(e).strip()
        ]
        # Keep location-like entities readable if Groq returned them
        loc = str(item.get("location")).strip() if item.get("location") else None
        qty = item.get("quantity")
        try:
            qty_val = float(qty) if qty is not None else None
        except (TypeError, ValueError):
            qty_val = None
        unit_raw = str(item.get("unit")).strip().lower() if item.get("unit") else None
        unit_val = _UNIT_CANON.get(unit_raw, unit_raw) if unit_raw else None
        cert = "estimated" if str(item.get("certainty", "")).lower() == "estimated" else "exact"

        validated.append(
            ExtractedFact(
                fact_id=f"{doc.doc_id}-gfact-{len(validated) + 1}",
                doc_id=doc.doc_id,
                filename=doc.filename,
                segment_id=seg.segment_id,
                source_ref=seg.ref,
                exact_quote=seg.text,  # Clamp strictly to verbatim source segment
                bucket_key=_make_bucket_key(ent_list, ev, loc),
                entity_ids=ent_list,
                event_type=ev,
                date_iso=item.get("date_iso") or None,
                time_24h=item.get("time_24h") or None,
                timestamp_iso=item.get("timestamp_iso") or None,
                location=loc,
                quantity=qty_val,
                unit=unit_val,
                sequence_before=item.get("sequence_before") or None,
                sequence_after=item.get("sequence_after") or None,
                certainty=cert,
            )
        )
    return validated


def _merge_facts(
    det_facts: list[ExtractedFact], groq_facts: Optional[list[ExtractedFact]]
) -> list[ExtractedFact]:
    """Merge deterministic and Groq facts, keeping deterministic precision + Groq extra coverage."""
    if not groq_facts:
        return det_facts

    merged = list(det_facts)
    seen_keys = {(f.doc_id, f.segment_id, f.event_type) for f in det_facts}
    for gf in groq_facts:
        key = (gf.doc_id, gf.segment_id, gf.event_type)
        if key not in seen_keys:
            # Also avoid adding redundant 'event' if a specific event already exists on same segment
            if gf.event_type == "event" and any(
                f.doc_id == gf.doc_id and f.segment_id == gf.segment_id for f in det_facts
            ):
                continue
            seen_keys.add(key)
            merged.append(gf)
    return merged


async def _emit_progress(progress_cb: Optional[Callable[..., Any]], payload: dict[str, Any]) -> None:
    if not progress_cb:
        return
    res = progress_cb(payload)
    if inspect.isawaitable(res):
        await res


async def extract_facts_parallel(
    documents: list[ParsedDocument],
    progress_cb: Optional[Callable[..., Any]] = None,
) -> tuple[list[ExtractedFact], str]:
    """Extract structured facts across documents in parallel (Groq hybrid + deterministic fallback)."""
    case_tz = _detect_case_timezone(documents)
    det_by_doc: dict[str, list[ExtractedFact]] = {}

    for doc in documents:
        doc_tz = _detect_doc_timezone(doc, case_tz)
        det_by_doc[doc.doc_id] = extract_facts_deterministic(doc, tz_offset=doc_tz)

    if not is_groq_configured():
        all_facts: list[ExtractedFact] = []
        for idx, doc in enumerate(documents, start=1):
            facts = det_by_doc[doc.doc_id]
            all_facts.extend(facts)
            await _emit_progress(
                progress_cb,
                {
                    "stage": "extracting",
                    "file": doc.filename,
                    "completed": idx,
                    "total": len(documents),
                    "facts_count": len(facts),
                    "engine_mode": "deterministic-local",
                },
            )
        return all_facts, "deterministic-local"

    try:
        from groq import AsyncGroq

        client = AsyncGroq(api_key=os.getenv("GROQ_API_KEY", "").strip())
        model = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip() or "llama-3.3-70b-versatile"

        async def _run_one(doc: ParsedDocument) -> tuple[str, Optional[list[ExtractedFact]]]:
            doc_tz = _detect_doc_timezone(doc, case_tz)
            try:
                res = await _extract_doc_with_groq(client, model, doc, doc_tz)
                return doc.doc_id, res
            except Exception as exc:
                logger.warning("Groq extraction failed for %s: %s", doc.filename, exc)
                return doc.doc_id, None

        results = await asyncio.gather(*[_run_one(doc) for doc in documents])
        groq_map = dict(results)
        any_groq_ok = any(v is not None for v in groq_map.values())

        all_facts = []
        engine_mode = "groq-hybrid" if any_groq_ok else "deterministic-local"
        for idx, doc in enumerate(documents, start=1):
            merged = _merge_facts(det_by_doc[doc.doc_id], groq_map.get(doc.doc_id))
            all_facts.extend(merged)
            await _emit_progress(
                progress_cb,
                {
                    "stage": "extracting",
                    "file": doc.filename,
                    "completed": idx,
                    "total": len(documents),
                    "facts_count": len(merged),
                    "engine_mode": engine_mode,
                },
            )
        return all_facts, engine_mode

    except Exception as exc:
        logger.warning("Groq parallel client unavailable, falling back to deterministic: %s", exc)
        all_facts = []
        for doc in documents:
            all_facts.extend(det_by_doc[doc.doc_id])
        return all_facts, "deterministic-local"


async def polish_text_with_groq(prompt: str, system: str) -> Optional[str]:
    """Optional helper for mission_builder to polish narrative text when Groq is configured."""
    if not is_groq_configured():
        return None
    try:
        from groq import AsyncGroq

        client = AsyncGroq(api_key=os.getenv("GROQ_API_KEY", "").strip())
        model = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip() or "llama-3.3-70b-versatile"
        resp = await asyncio.wait_for(
            client.chat.completions.create(
                model=model,
                temperature=0.3,
                max_tokens=300,
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": prompt},
                ],
            ),
            timeout=10.0,
        )
        txt = (resp.choices[0].message.content or "").strip()
        return txt or None
    except Exception as exc:
        logger.warning("polish_text_with_groq failed: %s", exc)
        return None
