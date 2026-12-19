"""Dynamic Duolingo-style Detective Mission builder and agreement scoring."""

from __future__ import annotations

import hashlib
from typing import Iterable

from .models import (
    BenignNote,
    ConflictFlag,
    MissionStep,
    MissionStepExcerpt,
    MissionStepOption,
    ParsedDocument,
)

ETHICAL_REMINDER = "A flag is a lead for review, not proof of wrongdoing."


def _speaker_label(doc: ParsedDocument) -> str:
    if doc.author and doc.character_role:
        return f"{doc.author} ({doc.character_role})"
    if doc.author:
        return doc.author
    if doc.character_role:
        return doc.character_role
    return doc.title or doc.filename


def _deterministic_shuffle(items: list[tuple[str, str, bool]], seed_text: str) -> list[MissionStepOption]:
    """Order options deterministically by hash so the right answer isn't always first."""
    keyed = []
    for idx, (label, sublabel, is_correct) in enumerate(items):
        digest = hashlib.sha256(f"{seed_text}:{idx}:{label}".encode("utf-8")).hexdigest()
        keyed.append((digest, label, sublabel, is_correct))
    keyed.sort(key=lambda row: row[0])

    option_ids = ["opt_a", "opt_b", "opt_c", "opt_d"]
    options: list[MissionStepOption] = []
    for idx, (_, label, sublabel, is_correct) in enumerate(keyed):
        opt_id = option_ids[idx] if idx < len(option_ids) else f"opt_{idx + 1}"
        options.append(
            MissionStepOption(
                option_id=opt_id,
                label=label,
                sublabel=sublabel,
                is_correct=is_correct,
            )
        )
    return options


def _build_briefing_step(case_title: str, documents: list[ParsedDocument]) -> MissionStep:
    file_summaries = []
    excerpts: list[MissionStepExcerpt] = []
    for doc in documents:
        role = doc.character_role or doc.author or doc.doc_kind
        file_summaries.append(f"{doc.filename} ({doc.doc_type.upper()}, {role})")
        if doc.segments and len(excerpts) < 3:
            seg = doc.segments[0]
            excerpts.append(
                MissionStepExcerpt(
                    doc_id=doc.doc_id,
                    filename=doc.filename,
                    ref=seg.ref,
                    speaker=_speaker_label(doc),
                    quote=seg.text,
                )
            )

    files_line = ", ".join(file_summaries) if file_summaries else "the uploaded case documents"
    return MissionStep(
        step_order=1,
        node_type="briefing",
        title=f"Case Briefing: {case_title}",
        subtitle=f"{len(documents)} source file(s) parsed • Ready to investigate",
        prompt="Review the dossier roster and start your cross-document investigation.",
        story_narration=(
            f"Welcome, Investigator! For '{case_title}', we parsed {len(documents)} file(s): "
            f"{files_line}. Your mission is to compare dates, locations, quantities, and event order "
            f"across every source—while avoiding false alarms on unrelated trips or rough estimates."
        ),
        excerpts=excerpts,
        options=[
            MissionStepOption(
                option_id="start",
                label="Start Investigation",
                sublabel=f"Inspect {len(documents)} parsed evidence file(s)",
                is_correct=True,
            )
        ],
        linked_conflict_id=None,
        xp_reward=0,
        explanation=(
            f"Dossier loaded with {len(documents)} source document(s). "
            f"Remember as you inspect each clue: {ETHICAL_REMINDER}"
        ),
    )


def _clue_prompt_and_options(
    conflict: ConflictFlag,
    step_idx: int,
    case_title: str,
) -> tuple[str, str, str, list[MissionStepOption]]:
    """Build varied, case-specific prompt, narration, and 4 options for a ConflictFlag."""
    sa = conflict.source_a
    sb = conflict.source_b
    entity = conflict.entity_label or "this record"
    delta_txt = f" ({conflict.delta})" if conflict.delta else ""

    if conflict.type == "DATE_TIME":
        title = f"Clock Check: {entity}"
        subtitle = f"DATE_TIME lead • {sa.filename} vs {sb.filename}"
        if step_idx % 2 == 0:
            prompt = (
                f"Compare the time/date logged for {entity}. Which statement accurately identifies "
                f"the concrete discrepancy?"
            )
        else:
            prompt = (
                f"Two sources report different times for {entity}. What exact mismatch needs verification?"
            )
        narration = (
            f"Hold on—check the clock on {entity}! {sa.filename} ({sa.source_ref}) records "
            f"'{sa.value}', while {sb.filename} ({sb.source_ref}) shows '{sb.value}'."
        )
        raw_options = [
            (
                f"{sa.filename} reports '{sa.value}' while {sb.filename} logs '{sb.value}'{delta_txt}",
                f"Verified mismatch between {sa.source_ref} and {sb.source_ref}",
                True,
            ),
            (
                "Both timestamps match once converted between 12-hour and 24-hour clocks",
                "Only a formatting difference, zero real gap",
                False,
            ),
            (
                "The difference comes from an unrelated vehicle or separate claim row",
                "Different entity entirely — no overlap",
                False,
            ),
            (
                "Both records use rough hedged estimates like 'around' so the gap should be ignored",
                "Vague approximation within normal rounding",
                False,
            ),
        ]

    elif conflict.type == "LOCATION":
        title = f"Place Check: {entity}"
        subtitle = f"LOCATION lead • {sa.filename} vs {sb.filename}"
        if step_idx % 2 == 0:
            prompt = f"Where did {entity} actually occur? Spot the location mismatch between these two records."
        else:
            prompt = f"Pinpoint what needs physical verification for {entity} across these excerpts."
        narration = (
            f"Check the map for {entity}. One source places it at '{sa.value}', "
            f"but the other logs '{sb.value}'."
        )
        raw_options = [
            (
                f"Conflicting locations: {sa.filename} states '{sa.value}' whereas {sb.filename} logs '{sb.value}'",
                f"Same event/entity placed at two distinct locations",
                True,
            ),
            (
                "Both documents name the exact same gate or street address",
                "Location records are fully consistent",
                False,
            ),
            (
                "This is a quantity/count mismatch rather than a location discrepancy",
                "Numbers disagree, locations match",
                False,
            ),
            (
                "The second location belongs to a completely different entity ID",
                "Unrelated record with no shared entity",
                False,
            ),
        ]

    elif conflict.type == "QUANTITY":
        title = f"Count Audit: {entity}"
        subtitle = f"QUANTITY lead • {sa.filename} vs {sb.filename}"
        if step_idx % 2 == 0:
            prompt = f"Audit the numbers for {entity}! What exact quantity discrepancy appears across the files?"
        else:
            prompt = f"Which numerical gap between {sa.filename} and {sb.filename} requires verification?"
        narration = (
            f"Time to check the math on {entity}. {sa.filename} lists '{sa.value}', "
            f"while {sb.filename} records '{sb.value}'{delta_txt}."
        )
        raw_options = [
            (
                f"Quantity mismatch on {entity}: '{sa.value}' in {sa.filename} vs '{sb.value}' in {sb.filename}{delta_txt}",
                "Same item/batch with different recorded amounts",
                True,
            ),
            (
                "The units are incompatible, so the numbers cannot be compared",
                "Unit mismatch (e.g., crates vs unrelated boxes)",
                False,
            ),
            (
                "The missing amount is simply listed on a separate batch row in the same table",
                "Counts add up cleanly across rows",
                False,
            ),
            (
                "Both documents report identical totals after rounding",
                "No numerical difference exists",
                False,
            ),
        ]

    else:  # SEQUENCE
        title = f"Timeline Order: {entity}"
        subtitle = f"SEQUENCE lead • {sa.filename} vs {sb.filename}"
        if step_idx % 2 == 0:
            prompt = (
                f"Compare the claimed order of events for {entity}. How do the narrative and "
                f"chronological log disagree?"
            )
        else:
            prompt = (
                f"Which sequence reversal appears when comparing {sa.filename} against {sb.filename}?"
            )
        narration = (
            f"Watch the cause-and-effect order for {entity}! {sa.filename} asserts '{sa.value}', "
            f"yet {sb.filename} records '{sb.value}'."
        )
        raw_options = [
            (
                f"Event order is reversed: {sa.filename} claims '{sa.value}' while {sb.filename} logs '{sb.value}'",
                "Chronological log flips the stated before/after order",
                True,
            ),
            (
                "Both events occurred at the exact same minute, so order cannot be tested",
                "Simultaneous timestamps",
                False,
            ),
            (
                "The timestamps actually confirm the statement's before/after order",
                "Log order matches narrative claim",
                False,
            ),
            (
                "The two events occurred on completely different dates",
                "Separate days with no sequence overlap",
                False,
            ),
        ]

    options = _deterministic_shuffle(raw_options, f"{case_title}:{conflict.conflict_id}")
    return title, subtitle, prompt, options


def _build_clue_step(
    conflict: ConflictFlag,
    step_order: int,
    case_title: str,
    doc_map: dict[str, ParsedDocument],
) -> MissionStep:
    sa = conflict.source_a
    sb = conflict.source_b

    doc_a = doc_map.get(sa.doc_id)
    doc_b = doc_map.get(sb.doc_id)
    speaker_a = _speaker_label(doc_a) if doc_a else sa.filename
    speaker_b = _speaker_label(doc_b) if doc_b else sb.filename

    excerpts = [
        MissionStepExcerpt(
            doc_id=sa.doc_id,
            filename=sa.filename,
            ref=sa.source_ref,
            speaker=speaker_a,
            quote=sa.exact_quote,
        ),
        MissionStepExcerpt(
            doc_id=sb.doc_id,
            filename=sb.filename,
            ref=sb.source_ref,
            speaker=speaker_b,
            quote=sb.exact_quote,
        ),
    ]

    title, subtitle, prompt, options = _clue_prompt_and_options(conflict, step_order, case_title)

    narration = (
        f"Clue {step_order - 1}: Compare {sa.filename} ({sa.source_ref}) and {sb.filename} ({sb.source_ref}) "
        f"for {conflict.entity_label}. {conflict.summary}"
    )

    benign_list = conflict.benign_explanations[:2] if conflict.benign_explanations else [
        "Clerical entry or transcription typo",
        "Device clock drift or unrecorded operational update",
    ]
    benign_text = " | ".join(benign_list)
    explanation = (
        f"{conflict.summary} Possible benign reasons to check: {benign_text}. "
        f"Ethical note: {ETHICAL_REMINDER}"
    )

    return MissionStep(
        step_order=step_order,
        node_type="clue",
        title=title,
        subtitle=subtitle,
        prompt=prompt,
        story_narration=narration,
        excerpts=excerpts,
        options=options,
        linked_conflict_id=conflict.conflict_id,
        xp_reward=60,
        explanation=explanation,
    )


def _find_note_excerpts(
    note: BenignNote,
    documents: list[ParsedDocument],
    fallback_keywords: Iterable[str] = (),
) -> list[MissionStepExcerpt]:
    """Pull up to 2 real verbatim segments matching a BenignNote's related_refs or keywords."""
    excerpts: list[MissionStepExcerpt] = []
    seen_seg_ids: set[str] = set()
    refs_lower = [r.lower() for r in note.related_refs]
    kw_lower = [k.lower() for k in fallback_keywords if k]

    for doc in documents:
        for seg in doc.segments:
            if seg.segment_id in seen_seg_ids:
                continue
            ref_l = seg.ref.lower()
            fn_l = doc.filename.lower()
            txt_l = seg.text.lower()
            matched = any(
                r in ref_l or ref_l in r or f"{fn_l}:{ref_l}" == r or (fn_l in r and ref_l in r) or r in txt_l
                for r in refs_lower
            )
            if not matched and kw_lower:
                matched = any(kw in txt_l for kw in kw_lower)
            if matched:
                seen_seg_ids.add(seg.segment_id)
                excerpts.append(
                    MissionStepExcerpt(
                        doc_id=doc.doc_id,
                        filename=doc.filename,
                        ref=seg.ref,
                        speaker=_speaker_label(doc),
                        quote=seg.text,
                    )
                )
                if len(excerpts) >= 2:
                    return excerpts
    return excerpts


def _build_trap_step(
    benign_notes: list[BenignNote],
    documents: list[ParsedDocument],
    step_order: int,
    case_title: str,
) -> MissionStep | None:
    """Create a false-alarm trap step from SEPARATE_ENTITY or HEDGED_ESTIMATE notes."""
    separate_note = next((n for n in benign_notes if n.kind == "SEPARATE_ENTITY"), None)
    hedged_note = next((n for n in benign_notes if n.kind == "HEDGED_ESTIMATE"), None)
    chosen = separate_note or hedged_note
    if chosen is None:
        return None

    if chosen.kind == "SEPARATE_ENTITY":
        excerpts = _find_note_excerpts(chosen, documents, fallback_keywords=["VAN-07", "W-403", "separate", "CLM-999"])
        title = "Trap Check: Separate Record Alert!"
        subtitle = "Avoid false alarms • Entity isolation test"
        prompt = (
            f"{chosen.title}: Another entry appears in the logs ({chosen.description}). "
            f"Should you flag it as contradicting the main case subject?"
        )
        narration = (
            f"Watch out—this could be a false alarm! Before flagging everything in sight, inspect this "
            f"record closely: {chosen.description}"
        )
        raw_options = [
            (
                "Do NOT flag — it belongs to a separate entity/trip and is not a contradiction",
                "Keep entities isolated to avoid false accusations",
                True,
            ),
            (
                "Flag it as a DATE_TIME conflict against the primary subject",
                "Combine both records into one timeline clash",
                False,
            ),
            (
                "Flag it as a QUANTITY mismatch because the numbers differ",
                "Treat the separate record's count as missing stock",
                False,
            ),
            (
                "Delete the row from the audit trail so it stops distracting reviewers",
                "Remove valid unrelated records",
                False,
            ),
        ]
        explanation = (
            f"Smart restraint! {chosen.description} Mixing separate vehicles, claims, or batches creates "
            f"false positives. {ETHICAL_REMINDER}"
        )
    else:
        excerpts = _find_note_excerpts(chosen, documents, fallback_keywords=["around", "about", "approx", "roughly", "9:30"])
        title = "Trap Check: Rough Estimate vs. Exact Clock"
        subtitle = "Avoid false alarms • Hedged language test"
        prompt = (
            f"{chosen.title}: One statement uses approximate wording ({chosen.description}). "
            f"How should an unbiased investigator treat this?"
        )
        narration = (
            f"Careful! Not every small time difference is a red flag. Check the wording on this estimate: "
            f"{chosen.description}"
        )
        raw_options = [
            (
                "Do NOT hard-flag — hedged words like 'around' mark an estimate within normal rounding",
                "Record as a benign note instead of a hard conflict",
                True,
            ),
            (
                "Hard-flag it as a High-confidence DATE_TIME contradiction",
                "Treat any minute difference as a serious conflict",
                False,
            ),
            (
                "Classify it as a SEQUENCE reversal",
                "Assume the events happened out of order",
                False,
            ),
            (
                "Rewrite the quote to remove the word 'around' so it looks exact",
                "Alter the verbatim source text",
                False,
            ),
        ]
        explanation = (
            f"Spot-on judgment! {chosen.description} Preserving hedge words prevents false alarms over "
            f"normal human memory rounding. {ETHICAL_REMINDER}"
        )

    options = _deterministic_shuffle(raw_options, f"{case_title}:trap:{chosen.note_id}")
    return MissionStep(
        step_order=step_order,
        node_type="trap",
        title=title,
        subtitle=subtitle,
        prompt=prompt,
        story_narration=narration,
        excerpts=excerpts,
        options=options,
        linked_conflict_id=None,
        xp_reward=75,
        explanation=explanation,
    )


def _build_clean_audit_step(documents: list[ParsedDocument], step_order: int, case_title: str) -> MissionStep:
    """Build the Consistency Audit Clue step when zero conflicts are detected."""
    excerpts: list[MissionStepExcerpt] = []
    for doc in documents[:3]:
        if doc.segments:
            seg = doc.segments[min(1, len(doc.segments) - 1)]
            excerpts.append(
                MissionStepExcerpt(
                    doc_id=doc.doc_id,
                    filename=doc.filename,
                    ref=seg.ref,
                    speaker=_speaker_label(doc),
                    quote=seg.text,
                )
            )

    raw_options = [
        (
            "All records appear consistent — no discrepancy",
            "Timestamps, locations, quantities, and event order all align",
            True,
        ),
        (
            "Flag a DATE_TIME conflict between the statement and gate log",
            "Report a major arrival time mismatch",
            False,
        ),
        (
            "Flag a QUANTITY discrepancy across the manifest and delivery note",
            "Report missing or extra units",
            False,
        ),
        (
            "Flag a LOCATION conflict because formats look different",
            "Treat TXT vs JSON formatting as a place clash",
            False,
        ),
    ]
    options = _deterministic_shuffle(raw_options, f"{case_title}:clean_audit")
    return MissionStep(
        step_order=step_order,
        node_type="clue",
        title="Consistency Audit: Cross-Check All Records",
        subtitle="Zero-false-alarm verification • Compare all sources",
        prompt=(
            "Inspect the excerpts across every document in this case. Did any real cross-document "
            "discrepancy appear?"
        ),
        story_narration=(
            "Not every case hides a contradiction! A skilled detective verifies clean files carefully "
            "and resists inventing red flags when the records actually agree."
        ),
        excerpts=excerpts,
        options=options,
        linked_conflict_id=None,
        xp_reward=60,
        explanation=(
            "Excellent audit! Every timestamp, location, quantity, and sequence aligns across all "
            f"sources—confirming zero discrepancies protects people from false alarms. {ETHICAL_REMINDER}"
        ),
    )


def _build_verdict_step(
    step_order: int,
    conflicts: list[ConflictFlag],
    benign_notes: list[BenignNote],
) -> MissionStep:
    if conflicts:
        summary_line = (
            f"You reviewed {len(conflicts)} flagged lead(s) and {len(benign_notes)} benign note(s). "
            "Select which leads you confirm in your official verdict and add your investigator note."
        )
    else:
        summary_line = (
            "All source records checked out clean with 0 contradictions. Lock in your verdict "
            "confirming that no discrepancies require escalation."
        )

    return MissionStep(
        step_order=step_order,
        node_type="verdict",
        title="Final Investigator Verdict",
        subtitle="Lock in your case decision and earn your completion bonus",
        prompt="Ready to submit your independent case verdict and review summary?",
        story_narration=summary_line + f" Remember: {ETHICAL_REMINDER}",
        excerpts=[],
        options=[
            MissionStepOption(
                option_id="lock_verdict",
                label="Lock In Case Verdict",
                sublabel="Open Verdict Desk to confirm leads and record your note",
                is_correct=True,
            )
        ],
        linked_conflict_id=None,
        xp_reward=100,
        explanation=(
            "Great investigation! Submit your verdict on the Verdict Desk to compare your findings "
            f"and log human-in-the-loop review notes. {ETHICAL_REMINDER}"
        ),
    )


async def build_mission_steps(
    case_title: str,
    documents: list[ParsedDocument],
    conflicts: list[ConflictFlag],
    benign_notes: list[BenignNote],
) -> list[MissionStep]:
    """Generate a dynamic Duolingo-style detective mission path from case documents and findings."""
    doc_map = {doc.doc_id: doc for doc in documents}
    steps: list[MissionStep] = [_build_briefing_step(case_title, documents)]

    if not conflicts:
        steps.append(_build_clean_audit_step(documents, step_order=len(steps) + 1, case_title=case_title))
    else:
        for conflict in conflicts:
            steps.append(
                _build_clue_step(
                    conflict=conflict,
                    step_order=len(steps) + 1,
                    case_title=case_title,
                    doc_map=doc_map,
                )
            )
        trap_step = _build_trap_step(
            benign_notes=benign_notes,
            documents=documents,
            step_order=len(steps) + 1,
            case_title=case_title,
        )
        if trap_step is not None:
            steps.append(trap_step)

    steps.append(_build_verdict_step(step_order=len(steps) + 1, conflicts=conflicts, benign_notes=benign_notes))
    return steps


def compute_agreement_score(conflicts: list[ConflictFlag], flagged_conflict_ids: list[str]) -> int:
    """Compute a fair 0-100 agreement score between detector conflicts and user-flagged IDs."""
    truth_ids = {c.conflict_id for c in conflicts if c.conflict_id}
    user_ids = {cid for cid in (flagged_conflict_ids or []) if cid}

    if not truth_ids:
        return 100 if not user_ids else 0

    if not user_ids:
        return 0

    intersection = len(truth_ids & user_ids)
    if intersection == 0:
        return 0

    # F1-style balance between recall of true leads and precision (no stray unknown IDs)
    precision = intersection / len(user_ids)
    recall = intersection / len(truth_ids)
    f1 = (2.0 * precision * recall) / (precision + recall)
    return max(0, min(100, int(round(f1 * 100))))
