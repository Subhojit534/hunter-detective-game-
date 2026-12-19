"""Deterministic cross-document conflict verification engine for Contradiction Hunter."""

from __future__ import annotations

from datetime import datetime, timezone, timedelta
import re
from typing import Optional

from dateutil import parser as date_parser
from rapidfuzz import fuzz

from .models import (
    BenignNote,
    ConflictFlag,
    ConflictSide,
    ExtractedFact,
    ParsedDocument,
    TimelineEntry,
    UncheckedClaim,
)

ETHICAL_DISCLAIMER = "Potential discrepancy — requires human review, not proof of wrongdoing."
_ACCUSATORY_RE = re.compile(
    r"\b(?:liar|lying|lied|guilty|fraudster|fraudulent|fraud|criminal|perpetrator|culprit|deceived|falsified)\b",
    re.IGNORECASE,
)

_STRONG_ID_RE = re.compile(r"^[A-Z]{1,6}-\d+[A-Z0-9-]*$")
_DEFAULT_TZ = timezone(timedelta(hours=5, minutes=30))

_UNIT_NORM = {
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
    "usd": "USD",
    "$": "USD",
    "dollar": "USD",
    "dollars": "USD",
    "inr": "INR",
    "rs": "INR",
    "rs.": "INR",
    "rupee": "INR",
    "rupees": "INR",
}

_DIRECTIONAL_OR_INDEX_TOKENS = {
    "north",
    "south",
    "east",
    "west",
    "front",
    "rear",
    "back",
    "a",
    "b",
    "c",
    "d",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
}


def _sanitize_text(text: str) -> str:
    return _ACCUSATORY_RE.sub("discrepant", text)


def _norm_loc(loc: str) -> str:
    cleaned = re.sub(r"[^a-z0-9\s]", " ", loc.lower())
    cleaned = re.sub(r"^(?:the|at)\s+", "", cleaned.strip())
    return re.sub(r"\s+", " ", cleaned).strip()


def _locations_compatible(loc_a: str, loc_b: str) -> bool:
    na = _norm_loc(loc_a)
    nb = _norm_loc(loc_b)
    if not na or not nb:
        return True
    if na == nb:
        return True
    ta = set(na.split())
    tb = set(nb.split())
    # If either has a directional/index token missing from the other, treat as distinct (e.g. North Gate vs South Gate, Bay A vs Bay B)
    diff_tokens = (ta ^ tb) & _DIRECTIONAL_OR_INDEX_TOKENS
    if diff_tokens:
        return False
    if ta.issubset(tb) or tb.issubset(ta):
        return True
    return False


def _norm_unit(unit: Optional[str]) -> str:
    if not unit:
        return ""
    u = unit.strip().lower()
    return _UNIT_NORM.get(u, u)


def _is_strong_entity_id(token: str, fact_location: Optional[str]) -> bool:
    if fact_location and _norm_loc(token) == _norm_loc(fact_location):
        return False
    return bool(_STRONG_ID_RE.match(token.strip().upper()))


def _parse_dt(fact: ExtractedFact) -> Optional[datetime]:
    raw = fact.timestamp_iso
    if not raw and fact.date_iso and fact.time_24h:
        raw = f"{fact.date_iso}T{fact.time_24h}:00"
    if not raw:
        return None
    try:
        dt = date_parser.isoparse(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=_DEFAULT_TZ)
        return dt
    except Exception:
        return None


def _format_duration(minutes: float) -> str:
    mins = int(round(minutes))
    if mins < 60:
        return f"{mins} minutes"
    hours, rem = divmod(mins, 60)
    if rem == 0:
        return f"{hours} hr" if hours == 1 else f"{hours} hrs"
    return f"{hours} hr {rem} min"


def _format_qty(qty: float, unit: str) -> str:
    num_str = str(int(qty)) if qty.is_integer() else f"{qty:,.2f}".rstrip("0").rstrip(".")
    return f"{num_str} {unit}".strip()


def _verify_quote(
    doc_map: dict[str, ParsedDocument], doc_id: str, segment_id: str, quote: str
) -> bool:
    doc = doc_map.get(doc_id)
    if not doc or not quote.strip():
        return False
    q_norm = re.sub(r"\s+", " ", quote.strip().lower())
    for seg in doc.segments:
        if seg.segment_id == segment_id:
            s_norm = re.sub(r"\s+", " ", seg.text.strip().lower())
            if q_norm in s_norm or s_norm in q_norm:
                return True
            if fuzz.partial_ratio(q_norm, s_norm) >= 90:
                return True
    raw_norm = re.sub(r"\s+", " ", doc.raw_text.strip().lower())
    if q_norm in raw_norm:
        return True
    return fuzz.partial_ratio(q_norm, raw_norm) >= 90


class _UnionFind:
    def __init__(self) -> None:
        self.parent: dict[str, str] = {}

    def find(self, x: str) -> str:
        if x not in self.parent:
            self.parent[x] = x
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: str, b: str) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            # Prefer shorter/sorted canonical root deterministically
            if ra < rb:
                self.parent[rb] = ra
            else:
                self.parent[ra] = rb


def _build_entity_clusters(
    facts: list[ExtractedFact],
) -> tuple[dict[str, str], dict[str, str], bool]:
    """Return (fact_id -> cluster_key, cluster_key -> display_label, has_strong_entities)."""
    uf = _UnionFind()
    fact_strong_ids: dict[str, list[str]] = {}

    for f in facts:
        strong = [
            e.upper()
            for e in f.entity_ids
            if _is_strong_entity_id(e, f.location)
        ]
        if strong:
            fact_strong_ids[f.fact_id] = strong
            first = strong[0]
            uf.find(first)
            for other in strong[1:]:
                uf.union(first, other)

    has_strong = bool(fact_strong_ids)

    # Collect readable labels per strong cluster
    cluster_members: dict[str, list[str]] = {}
    for strong_list in fact_strong_ids.values():
        for sid in strong_list:
            root = uf.find(sid)
            lst = cluster_members.setdefault(root, [])
            if sid not in lst:
                lst.append(sid)

    fact_cluster: dict[str, str] = {}
    cluster_labels: dict[str, str] = {}

    for f in facts:
        strong = fact_strong_ids.get(f.fact_id)
        if strong:
            root = uf.find(strong[0])
            ckey = f"entity::{root}"
            members = sorted(cluster_members.get(root, [root]))
            cluster_labels[ckey] = " / ".join(members)
            fact_cluster[f.fact_id] = ckey
        elif f.event_type in ("motion_alarm", "door_lock", "sequence_assertion") and f.location:
            loc_slug = _norm_loc(f.location)
            ckey = f"loc::{loc_slug}"
            cluster_labels[ckey] = f.location
            fact_cluster[f.fact_id] = ckey
        elif not has_strong:
            ckey = "primary_subject"
            cluster_labels[ckey] = f.entity_ids[0] if f.entity_ids else (f.location or "Primary Subject")
            fact_cluster[f.fact_id] = ckey
        elif f.location:
            loc_slug = _norm_loc(f.location)
            ckey = f"loc::{loc_slug}"
            cluster_labels[ckey] = f.location
            fact_cluster[f.fact_id] = ckey
        else:
            ckey = "general"
            cluster_labels[ckey] = "General Record"
            fact_cluster[f.fact_id] = ckey

    return fact_cluster, cluster_labels, has_strong


def _canon_event(event_type: str) -> str:
    ev = event_type.strip().lower()
    if ev in ("gate_open", "arrival_gate_open", "arrived"):
        return "arrival"
    if ev in ("bay_door_locked", "locked"):
        return "door_lock"
    if ev in ("motion_alarm_triggered", "alarm"):
        return "motion_alarm"
    return ev


def _find_supporting_refs(
    target_fact: ExtractedFact,
    all_facts: list[ExtractedFact],
    fact_cluster: dict[str, str],
    match_kind: str,
) -> list[str]:
    """Find other documents that corroborate target_fact's value."""
    refs: list[str] = []
    t_cluster = fact_cluster[target_fact.fact_id]
    t_dt = _parse_dt(target_fact)

    for other in all_facts:
        if other.doc_id == target_fact.doc_id:
            continue
        if fact_cluster[other.fact_id] != t_cluster:
            continue
        if _canon_event(other.event_type) != _canon_event(target_fact.event_type):
            continue

        matched = False
        if match_kind == "DATE_TIME" and t_dt:
            o_dt = _parse_dt(other)
            if o_dt and abs((t_dt - o_dt).total_seconds()) < 600:
                matched = True
        elif match_kind == "LOCATION" and target_fact.location and other.location:
            if _locations_compatible(target_fact.location, other.location):
                matched = True
        elif match_kind == "QUANTITY" and target_fact.quantity is not None and other.quantity is not None:
            if (
                _norm_unit(target_fact.unit) == _norm_unit(other.unit)
                and abs(target_fact.quantity - other.quantity) <= 1e-6
            ):
                matched = True

        if matched:
            ref_str = f"{other.filename} · {other.source_ref}"
            if ref_str not in refs:
                refs.append(ref_str)
    return refs


def detect_conflicts(
    documents: list[ParsedDocument], facts: list[ExtractedFact]
) -> dict:
    """Run deterministic cross-document conflict verification and build timeline + benign notes."""
    doc_map = {d.doc_id: d for d in documents}
    conflicts: list[ConflictFlag] = []
    benign_notes: list[BenignNote] = []
    benign_suppressed = 0

    # 1. Surface any OCR/parse warnings as BenignNotes
    for doc in documents:
        for w in doc.parse_warnings:
            benign_notes.append(
                BenignNote(
                    note_id=f"note-ocr-{len(benign_notes) + 1}",
                    kind="OCR_WARNING",
                    title=f"Visual Verification Note: {doc.filename}",
                    description=w,
                    related_refs=[doc.filename],
                )
            )

    fact_cluster, cluster_labels, has_strong = _build_entity_clusters(facts)
    buckets_formed = len(set(fact_cluster.values())) if facts else 0

    seen_conflict_keys: set[tuple[str, ...]] = set()
    seen_hedge_keys: set[tuple[str, str]] = set()
    flagged_fact_ids: set[str] = set()
    fact_to_conflicts: dict[str, list[str]] = {}

    def _register_conflict(flag: ConflictFlag, fact_a: ExtractedFact, fact_b: ExtractedFact) -> None:
        conflicts.append(flag)
        flagged_fact_ids.add(fact_a.fact_id)
        flagged_fact_ids.add(fact_b.fact_id)
        fact_to_conflicts.setdefault(fact_a.fact_id, []).append(flag.conflict_id)
        fact_to_conflicts.setdefault(fact_b.fact_id, []).append(flag.conflict_id)

    # Group by (cluster_key, canon_event) for DATE_TIME and LOCATION
    event_groups: dict[tuple[str, str], list[ExtractedFact]] = {}
    for f in facts:
        ev = _canon_event(f.event_type)
        if ev in ("sequence_assertion", "event"):
            continue
        event_groups.setdefault((fact_cluster[f.fact_id], ev), []).append(f)

    # 2. DATE_TIME & LOCATION checks across distinct documents
    for (ckey, ev), group in event_groups.items():
        entity_label = cluster_labels.get(ckey, ckey)
        for i in range(len(group)):
            for j in range(i + 1, len(group)):
                fa, fb = group[i], group[j]
                if fa.doc_id == fb.doc_id:
                    continue

                pair_docs = tuple(sorted([fa.doc_id, fb.doc_id]))

                # DATE_TIME check (with fallback to time_24h comparison if one/both omit date_iso)
                dt_a = _parse_dt(fa)
                dt_b = _parse_dt(fb)
                if (dt_a is None or dt_b is None) and fa.time_24h and fb.time_24h:
                    if fa.date_iso is None or fb.date_iso is None or fa.date_iso == fb.date_iso:
                        ref_date = fa.date_iso or fb.date_iso or "2000-01-01"
                        try:
                            dt_a = date_parser.isoparse(f"{ref_date}T{fa.time_24h}:00").replace(tzinfo=_DEFAULT_TZ)
                            dt_b = date_parser.isoparse(f"{ref_date}T{fb.time_24h}:00").replace(tzinfo=_DEFAULT_TZ)
                        except Exception:
                            pass
                if dt_a and dt_b:
                    delta_min = abs((dt_a - dt_b).total_seconds()) / 60.0
                    if (fa.certainty == "estimated" or fb.certainty == "estimated") and 0.0 < delta_min <= 20.0:
                        hedge_key = (ckey, ev)
                        if hedge_key not in seen_hedge_keys:
                            seen_hedge_keys.add(hedge_key)
                            benign_suppressed += 1
                            benign_notes.append(
                                BenignNote(
                                    note_id=f"note-hedge-{len(benign_notes) + 1}",
                                    kind="HEDGED_ESTIMATE",
                                    title=f"Hedged Estimate Within Tolerance ({int(round(delta_min))} min)",
                                    description=(
                                        f"{fa.filename} ({fa.source_ref}) uses approximate wording "
                                        f"while {fb.filename} ({fb.source_ref}) logs {fb.time_24h or dt_b.strftime('%H:%M')}. "
                                        f"A {int(round(delta_min))}-minute difference is within human estimation tolerance and was not hard-flagged."
                                    ),
                                    related_refs=[
                                        f"{fa.filename} · {fa.source_ref}",
                                        f"{fb.filename} · {fb.source_ref}",
                                    ],
                                )
                            )
                    elif delta_min >= 10.0:
                        dedup = ("DATE_TIME", ckey, ev, *pair_docs)
                        if dedup not in seen_conflict_keys:
                            seen_conflict_keys.add(dedup)
                            cid = f"CONF-{len(conflicts) + 1:02d}"
                            val_a = fa.time_24h or dt_a.strftime("%H:%M")
                            val_b = fb.time_24h or dt_b.strftime("%H:%M")
                            if dt_a.date() != dt_b.date():
                                val_a = dt_a.strftime("%Y-%m-%d %H:%M")
                                val_b = dt_b.strftime("%Y-%m-%d %H:%M")
                            conf_score = 95 if (fa.certainty == "exact" and fb.certainty == "exact") else 82
                            conf_label = "High" if conf_score >= 90 else "Medium"
                            delta_str = _format_duration(delta_min)

                            side_a = ConflictSide(
                                doc_id=fa.doc_id,
                                filename=fa.filename,
                                segment_id=fa.segment_id,
                                source_ref=fa.source_ref,
                                exact_quote=fa.exact_quote,
                                value=val_a,
                                quote_verified=_verify_quote(doc_map, fa.doc_id, fa.segment_id, fa.exact_quote),
                                supporting_docs=_find_supporting_refs(fa, facts, fact_cluster, "DATE_TIME"),
                            )
                            side_b = ConflictSide(
                                doc_id=fb.doc_id,
                                filename=fb.filename,
                                segment_id=fb.segment_id,
                                source_ref=fb.source_ref,
                                exact_quote=fb.exact_quote,
                                value=val_b,
                                quote_verified=_verify_quote(doc_map, fb.doc_id, fb.segment_id, fb.exact_quote),
                                supporting_docs=_find_supporting_refs(fb, facts, fact_cluster, "DATE_TIME"),
                            )
                            summary = _sanitize_text(
                                f"Time discrepancy for {entity_label} ({ev.replace('_', ' ')}): "
                                f"{fa.filename} reports {val_a} while {fb.filename} records {val_b}."
                            )
                            _register_conflict(
                                ConflictFlag(
                                    conflict_id=cid,
                                    type="DATE_TIME",
                                    entity_label=entity_label,
                                    bucket_key=fa.bucket_key,
                                    summary=summary,
                                    delta=delta_str,
                                    confidence=conf_score,
                                    confidence_label=conf_label,
                                    disclaimer=ETHICAL_DISCLAIMER,
                                    benign_explanations=[
                                        _sanitize_text(
                                            "Unsynchronized device clocks, timezone offset differences, or delayed manual logging."
                                        ),
                                        _sanitize_text(
                                            "One source recorded initial gate queue arrival while the other logged bay check-in or handoff."
                                        ),
                                    ],
                                    source_a=side_a,
                                    source_b=side_b,
                                ),
                                fa,
                                fb,
                            )
                elif fa.date_iso and fb.date_iso and fa.date_iso != fb.date_iso:
                    dedup = ("DATE_TIME", ckey, ev, *pair_docs)
                    if dedup not in seen_conflict_keys:
                        seen_conflict_keys.add(dedup)
                        cid = f"CONF-{len(conflicts) + 1:02d}"
                        d_a = date_parser.parse(fa.date_iso)
                        d_b = date_parser.parse(fb.date_iso)
                        days_diff = abs((d_a - d_b).days)
                        side_a = ConflictSide(
                            doc_id=fa.doc_id,
                            filename=fa.filename,
                            segment_id=fa.segment_id,
                            source_ref=fa.source_ref,
                            exact_quote=fa.exact_quote,
                            value=fa.date_iso,
                            quote_verified=_verify_quote(doc_map, fa.doc_id, fa.segment_id, fa.exact_quote),
                            supporting_docs=[],
                        )
                        side_b = ConflictSide(
                            doc_id=fb.doc_id,
                            filename=fb.filename,
                            segment_id=fb.segment_id,
                            source_ref=fb.source_ref,
                            exact_quote=fb.exact_quote,
                            value=fb.date_iso,
                            quote_verified=_verify_quote(doc_map, fb.doc_id, fb.segment_id, fb.exact_quote),
                            supporting_docs=[],
                        )
                        _register_conflict(
                            ConflictFlag(
                                conflict_id=cid,
                                type="DATE_TIME",
                                entity_label=entity_label,
                                bucket_key=fa.bucket_key,
                                summary=_sanitize_text(
                                    f"Date mismatch for {entity_label} ({ev.replace('_', ' ')}): "
                                    f"{fa.filename} states {fa.date_iso} while {fb.filename} states {fb.date_iso}."
                                ),
                                delta=f"{days_diff} day(s)",
                                confidence=93,
                                confidence_label="High",
                                disclaimer=ETHICAL_DISCLAIMER,
                                benign_explanations=[
                                    "DD/MM/YYYY vs MM/DD/YYYY date formatting confusion during manual entry.",
                                    "Difference between event occurrence date and paperwork filing date.",
                                ],
                                source_a=side_a,
                                source_b=side_b,
                            ),
                            fa,
                            fb,
                        )

                # LOCATION check
                if fa.location and fb.location and not _locations_compatible(fa.location, fb.location):
                    dedup = ("LOCATION", ckey, ev, *pair_docs)
                    if dedup not in seen_conflict_keys:
                        seen_conflict_keys.add(dedup)
                        cid = f"CONF-{len(conflicts) + 1:02d}"
                        side_a = ConflictSide(
                            doc_id=fa.doc_id,
                            filename=fa.filename,
                            segment_id=fa.segment_id,
                            source_ref=fa.source_ref,
                            exact_quote=fa.exact_quote,
                            value=fa.location,
                            quote_verified=_verify_quote(doc_map, fa.doc_id, fa.segment_id, fa.exact_quote),
                            supporting_docs=_find_supporting_refs(fa, facts, fact_cluster, "LOCATION"),
                        )
                        side_b = ConflictSide(
                            doc_id=fb.doc_id,
                            filename=fb.filename,
                            segment_id=fb.segment_id,
                            source_ref=fb.source_ref,
                            exact_quote=fb.exact_quote,
                            value=fb.location,
                            quote_verified=_verify_quote(doc_map, fb.doc_id, fb.segment_id, fb.exact_quote),
                            supporting_docs=_find_supporting_refs(fb, facts, fact_cluster, "LOCATION"),
                        )
                        _register_conflict(
                            ConflictFlag(
                                conflict_id=cid,
                                type="LOCATION",
                                entity_label=entity_label,
                                bucket_key=fa.bucket_key,
                                summary=_sanitize_text(
                                    f"Location mismatch for {entity_label} ({ev.replace('_', ' ')}): "
                                    f"{fa.filename} names {fa.location} while {fb.filename} logs {fb.location}."
                                ),
                                delta=f"{fa.location} vs {fb.location}",
                                confidence=92,
                                confidence_label="High",
                                disclaimer=ETHICAL_DISCLAIMER,
                                benign_explanations=[
                                    "Vehicle or personnel may have been redirected to an alternate gate or bay.",
                                    "Witness recall or dispatcher note mixed up adjacent access points.",
                                ],
                                source_a=side_a,
                                source_b=side_b,
                            ),
                            fa,
                            fb,
                        )

    # 3. QUANTITY check per entity cluster across distinct documents
    cluster_qty_groups: dict[str, list[ExtractedFact]] = {}
    for f in facts:
        if f.quantity is not None and f.unit:
            cluster_qty_groups.setdefault(fact_cluster[f.fact_id], []).append(f)

    for ckey, group in cluster_qty_groups.items():
        entity_label = cluster_labels.get(ckey, ckey)
        for i in range(len(group)):
            for j in range(i + 1, len(group)):
                fa, fb = group[i], group[j]
                if fa.doc_id == fb.doc_id:
                    continue
                unit_a = _norm_unit(fa.unit)
                unit_b = _norm_unit(fb.unit)
                if not unit_a or unit_a != unit_b:
                    continue
                if fa.quantity is None or fb.quantity is None:
                    continue
                diff = abs(fa.quantity - fb.quantity)
                if diff <= 1e-6:
                    continue

                pair_docs = tuple(sorted([fa.doc_id, fb.doc_id]))
                dedup = ("QUANTITY", ckey, unit_a, *pair_docs)
                if dedup in seen_conflict_keys:
                    continue
                seen_conflict_keys.add(dedup)

                cid = f"CONF-{len(conflicts) + 1:02d}"
                val_a = _format_qty(fa.quantity, unit_a)
                val_b = _format_qty(fb.quantity, unit_b)
                delta_str = _format_qty(diff, unit_a)

                side_a = ConflictSide(
                    doc_id=fa.doc_id,
                    filename=fa.filename,
                    segment_id=fa.segment_id,
                    source_ref=fa.source_ref,
                    exact_quote=fa.exact_quote,
                    value=val_a,
                    quote_verified=_verify_quote(doc_map, fa.doc_id, fa.segment_id, fa.exact_quote),
                    supporting_docs=_find_supporting_refs(fa, facts, fact_cluster, "QUANTITY"),
                )
                side_b = ConflictSide(
                    doc_id=fb.doc_id,
                    filename=fb.filename,
                    segment_id=fb.segment_id,
                    source_ref=fb.source_ref,
                    exact_quote=fb.exact_quote,
                    value=val_b,
                    quote_verified=_verify_quote(doc_map, fb.doc_id, fb.segment_id, fb.exact_quote),
                    supporting_docs=_find_supporting_refs(fb, facts, fact_cluster, "QUANTITY"),
                )
                _register_conflict(
                    ConflictFlag(
                        conflict_id=cid,
                        type="QUANTITY",
                        entity_label=entity_label,
                        bucket_key=fa.bucket_key,
                        summary=_sanitize_text(
                            f"Quantity mismatch for {entity_label}: "
                            f"{fa.filename} states {val_a} while {fb.filename} records {val_b}."
                        ),
                        delta=delta_str,
                        confidence=96,
                        confidence_label="High",
                        disclaimer=ETHICAL_DISCLAIMER,
                        benign_explanations=[
                            "Shipment or estimate may have been split across multiple batches, pallets, or revisions.",
                            "Counting discrepancy or clerical typo between verbal handoff and signed receipt.",
                        ],
                        source_a=side_a,
                        source_b=side_b,
                    ),
                    fa,
                    fb,
                )

    # 4. SEQUENCE check: explicit sequence_before -> sequence_after vs chronological logs or opposing assertions
    seq_facts = [f for f in facts if f.sequence_before and f.sequence_after]
    for fs in seq_facts:
        ev_before = _canon_event(fs.sequence_before or "")
        ev_after = _canon_event(fs.sequence_after or "")

        # 4a. Check against chronological timestamps in other documents
        before_candidates = [
            f
            for f in facts
            if f.doc_id != fs.doc_id
            and _canon_event(f.event_type) == ev_before
            and _parse_dt(f) is not None
            and _locations_compatible(fs.location or "", f.location or "")
        ]
        after_candidates = [
            f
            for f in facts
            if f.doc_id != fs.doc_id
            and _canon_event(f.event_type) == ev_after
            and _parse_dt(f) is not None
            and _locations_compatible(fs.location or "", f.location or "")
        ]

        matched_seq = False
        for fb in before_candidates:
            for fa in after_candidates:
                dt_before = _parse_dt(fb)
                dt_after = _parse_dt(fa)
                if not dt_before or not dt_after:
                    continue
                if dt_after < dt_before:
                    dedup = ("SEQUENCE", fact_cluster[fs.fact_id], ev_before, ev_after, fs.doc_id, fa.doc_id)
                    if dedup in seen_conflict_keys:
                        continue
                    seen_conflict_keys.add(dedup)
                    matched_seq = True

                    delta_min = (dt_before - dt_after).total_seconds() / 60.0
                    entity_label = fs.location or cluster_labels.get(fact_cluster[fs.fact_id], "Sequence")
                    cid = f"CONF-{len(conflicts) + 1:02d}"

                    val_a = f"{ev_before} -> {ev_after}"
                    val_b = (
                        f"{dt_after.strftime('%H:%M')} {ev_after} -> "
                        f"{dt_before.strftime('%H:%M')} {ev_before}"
                    )
                    side_a = ConflictSide(
                        doc_id=fs.doc_id,
                        filename=fs.filename,
                        segment_id=fs.segment_id,
                        source_ref=fs.source_ref,
                        exact_quote=fs.exact_quote,
                        value=val_a,
                        quote_verified=_verify_quote(doc_map, fs.doc_id, fs.segment_id, fs.exact_quote),
                        supporting_docs=[],
                    )
                    side_b = ConflictSide(
                        doc_id=fa.doc_id,
                        filename=fa.filename,
                        segment_id=fa.segment_id,
                        source_ref=fa.source_ref,
                        exact_quote=fa.exact_quote,
                        value=val_b,
                        quote_verified=_verify_quote(doc_map, fa.doc_id, fa.segment_id, fa.exact_quote),
                        supporting_docs=[f"{fb.filename} · {fb.source_ref}"],
                    )
                    _register_conflict(
                        ConflictFlag(
                            conflict_id=cid,
                            type="SEQUENCE",
                            entity_label=entity_label,
                            bucket_key=fs.bucket_key,
                            summary=_sanitize_text(
                                f"Event order discrepancy at {entity_label}: {fs.filename} states "
                                f"{ev_before.replace('_', ' ')} occurred before {ev_after.replace('_', ' ')}, "
                                f"whereas {fa.filename} logs {ev_after.replace('_', ' ')} at {dt_after.strftime('%H:%M')} "
                                f"before {ev_before.replace('_', ' ')} at {dt_before.strftime('%H:%M')}."
                            ),
                            delta=f"{_format_duration(delta_min)} reversed",
                            confidence=94,
                            confidence_label="High",
                            disclaimer=ETHICAL_DISCLAIMER,
                            benign_explanations=[
                                "Sensor or alarm panel clock may not be synchronized with the witness's watch.",
                                "Witness may have recalled the sequence of closely timed closing steps in reverse order.",
                            ],
                            source_a=side_a,
                            source_b=side_b,
                        ),
                        fs,
                        fa,
                    )
                    # Mark fb as linked to this conflict for timeline highlighting
                    flagged_fact_ids.add(fb.fact_id)
                    fact_to_conflicts.setdefault(fb.fact_id, []).append(cid)
                    break
            if matched_seq:
                break

        # 4b. Opposing sequence assertions across two prose docs
        for fs2 in seq_facts:
            if fs2.doc_id == fs.doc_id:
                continue
            if (
                _canon_event(fs2.sequence_before or "") == ev_after
                and _canon_event(fs2.sequence_after or "") == ev_before
            ):
                pair_docs = tuple(sorted([fs.doc_id, fs2.doc_id]))
                ev_pair = tuple(sorted([ev_before, ev_after]))
                dedup = ("SEQUENCE_OPP", *ev_pair, *pair_docs)
                if dedup in seen_conflict_keys:
                    continue
                seen_conflict_keys.add(dedup)
                cid = f"CONF-{len(conflicts) + 1:02d}"
                entity_label = fs.location or fs2.location or "Timeline Order"
                side_a = ConflictSide(
                    doc_id=fs.doc_id,
                    filename=fs.filename,
                    segment_id=fs.segment_id,
                    source_ref=fs.source_ref,
                    exact_quote=fs.exact_quote,
                    value=f"{ev_before} -> {ev_after}",
                    quote_verified=_verify_quote(doc_map, fs.doc_id, fs.segment_id, fs.exact_quote),
                    supporting_docs=[],
                )
                side_b = ConflictSide(
                    doc_id=fs2.doc_id,
                    filename=fs2.filename,
                    segment_id=fs2.segment_id,
                    source_ref=fs2.source_ref,
                    exact_quote=fs2.exact_quote,
                    value=f"{ev_after} -> {ev_before}",
                    quote_verified=_verify_quote(doc_map, fs2.doc_id, fs2.segment_id, fs2.exact_quote),
                    supporting_docs=[],
                )
                _register_conflict(
                    ConflictFlag(
                        conflict_id=cid,
                        type="SEQUENCE",
                        entity_label=entity_label,
                        bucket_key=fs.bucket_key,
                        summary=_sanitize_text(
                            f"Opposing event sequence for {entity_label}: {fs.filename} states "
                            f"{ev_before} -> {ev_after} while {fs2.filename} states {ev_after} -> {ev_before}."
                        ),
                        delta="Reversed order",
                        confidence=90,
                        confidence_label="High",
                        disclaimer=ETHICAL_DISCLAIMER,
                        benign_explanations=[
                            "Different vantage points or memory recall of fast-moving events.",
                            "Ambiguity around when an event began versus when it was officially noticed.",
                        ],
                        source_a=side_a,
                        source_b=side_b,
                    ),
                    fs,
                    fs2,
                )

    # 5. Emit SEPARATE_ENTITY BenignNotes for clean secondary entity clusters
    if has_strong:
        strong_clusters = sorted(
            ck for ck in set(fact_cluster.values()) if ck.startswith("entity::")
        )
        if len(strong_clusters) > 1:
            conflicted_clusters = {
                fact_cluster[f.fact_id] for f in facts if f.fact_id in flagged_fact_ids
            }
            for ck in strong_clusters:
                if ck not in conflicted_clusters:
                    label = cluster_labels.get(ck, ck)
                    cluster_facts = [f for f in facts if fact_cluster[f.fact_id] == ck]
                    refs = []
                    for cf in cluster_facts:
                        r = f"{cf.filename} · {cf.source_ref}"
                        if r not in refs:
                            refs.append(r)
                    benign_suppressed += 1
                    benign_notes.append(
                        BenignNote(
                            note_id=f"note-entity-{len(benign_notes) + 1}",
                            kind="SEPARATE_ENTITY",
                            title=f"Separate Entity Kept Isolated: {label}",
                            description=(
                                f"Records for {label} belong to an independent entity/trip and were "
                                f"cleanly separated so they are never cross-flagged against other shipments."
                            ),
                            related_refs=refs,
                        )
                    )

    # 6. Build chronological TimelineEntry list
    timeline_items: list[tuple[datetime, TimelineEntry]] = []
    for f in facts:
        dt = _parse_dt(f)
        if not dt:
            continue
        ckey = fact_cluster[f.fact_id]
        ent_display = cluster_labels.get(ckey, f.entity_ids[0] if f.entity_ids else "Record")
        ev_pretty = f.event_type.replace("_", " ").title()
        qty_suffix = f" ({_format_qty(f.quantity, _norm_unit(f.unit))})" if (f.quantity is not None and f.unit) else ""
        label = f"{ent_display}: {ev_pretty}{qty_suffix}"
        entry = TimelineEntry(
            timestamp_iso=f.timestamp_iso or dt.isoformat(),
            display_time=dt.strftime("%b %d, %H:%M"),
            doc_id=f.doc_id,
            filename=f.filename,
            source_ref=f.source_ref,
            segment_id=f.segment_id,
            event_label=label,
            event_type=f.event_type,
            entity=ent_display,
            location=f.location,
            certainty=f.certainty,
            flagged_conflict_ids=list(dict.fromkeys(fact_to_conflicts.get(f.fact_id, []))),
            exact_quote=f.exact_quote,
        )
        timeline_items.append((dt, entry))

    timeline_items.sort(key=lambda pair: (pair[0], pair[1].filename, pair[1].source_ref))
    timeline = [entry for _, entry in timeline_items]

    # 7. Build UncheckedClaims for facts mentioned in only one document without peer match
    unchecked_claims: list[UncheckedClaim] = []
    for f in facts:
        if f.fact_id in flagged_fact_ids:
            continue
        ckey = fact_cluster[f.fact_id]
        ev = _canon_event(f.event_type)
        has_peer = any(
            g.doc_id != f.doc_id
            and fact_cluster[g.fact_id] == ckey
            and (
                _canon_event(g.event_type) == ev
                or (f.quantity is not None and g.quantity is not None and _norm_unit(f.unit) == _norm_unit(g.unit))
                or (f.event_type == "paperwork_check" and g.event_type == "paperwork_check")
            )
            for g in facts
        )
        if not has_peer:
            # Also check if a sequence_assertion corroborated it or if it's a hedged note that was benign-matched
            ent_label = cluster_labels.get(ckey, f.entity_ids[0] if f.entity_ids else "this claim")
            unchecked_claims.append(
                UncheckedClaim(
                    fact_id=f.fact_id,
                    doc_id=f.doc_id,
                    filename=f.filename,
                    source_ref=f.source_ref,
                    exact_quote=f.exact_quote,
                    reason=(
                        f"Reported only in {f.filename} ({f.source_ref}) for {ent_label} "
                        f"with no independent corroborating record in another source."
                    ),
                )
            )

    return {
        "conflicts": conflicts,
        "benign_notes": benign_notes,
        "timeline": timeline,
        "unchecked_claims": unchecked_claims,
        "buckets_formed": buckets_formed,
        "benign_suppressed": benign_suppressed,
    }
