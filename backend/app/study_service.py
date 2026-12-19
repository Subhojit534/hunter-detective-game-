"""Study Mode Academy: 5 bite-sized detective lessons for ages 13–22+."""

from __future__ import annotations

from typing import Optional

from .models import StudyLessonDetail, StudyLessonSummary, StudyQuestion, StudyQuestionOption


_LESSONS: list[dict] = [
    {
        "lesson_id": "fact-vs-opinion",
        "unit_number": 1,
        "title": "Facts vs. Opinions",
        "subtitle": "Separate verifiable records from guesses and vibes",
        "category": "Evidence Literacy",
        "duration_min": 3,
        "xp_reward": 80,
        "story_intro": (
            "Imagine two classmates texting you about why the school robotics lab locked late. "
            "One says, 'I saw Coach Lin lock Door B at 6:05 PM.' The other says, 'Coach Lin "
            "seemed super stressed and probably stayed till 7.' Both sound confident—but only "
            "one gives you a checkable fact! Real investigators separate hard observations from "
            "guesses and opinions before comparing documents."
        ),
        "key_takeaways": [
            "Checkable facts include exact times, IDs, counts, locations, and direct observations.",
            "Hedge words like 'around', 'probably', 'seemed', and 'roughly' signal an estimate, not a hard timestamp.",
            "Opinions or feelings ('acted suspiciously') cannot create a factual contradiction on their own.",
        ],
        "questions": [
            StudyQuestion(
                question_id="fvo-q1",
                prompt="Which statement is a concrete, checkable fact rather than an opinion or rough guess?",
                snippet_a="Note A: 'The delivery van seemed late and looked rushed near the back road.'",
                snippet_b="Note B: 'Gate scanner logged VAN-14 entering South Gate at 14:18.'",
                options=[
                    StudyQuestionOption(option_id="a", label="Note A — it explains the driver's mood"),
                    StudyQuestionOption(option_id="b", label="Note B — it gives an exact ID, place, and timestamp"),
                    StudyQuestionOption(option_id="c", label="Both are equally verifiable hard facts"),
                ],
                correct_option_id="b",
                explanation=(
                    "Note B names a specific vehicle (VAN-14), location (South Gate), and exact time (14:18) "
                    "that can be cross-checked against other logs. 'Seemed late' and 'looked rushed' are subjective impressions."
                ),
                hint="Look for exact numbers, IDs, or timestamps you could verify on a camera or receipt.",
            ),
            StudyQuestion(
                question_id="fvo-q2",
                prompt="A witness writes: 'I finished locking up around 9:30 PM.' A receipt says 21:24. Should you flag this as a contradiction?",
                snippet_a="Statement: 'I finished checking paperwork around 9:30 PM.'",
                snippet_b="Receipt CSV: 'signed_time: 21:24'",
                options=[
                    StudyQuestionOption(option_id="a", label="Yes — 9:30 PM and 21:24 are 6 minutes apart, so someone lied"),
                    StudyQuestionOption(option_id="b", label="No — 'around 9:30 PM' is a hedged estimate within normal human rounding of 21:24"),
                    StudyQuestionOption(option_id="c", label="Yes — PM and 24-hour time never match"),
                ],
                correct_option_id="b",
                explanation=(
                    "9:30 PM equals 21:30, which is only 6 minutes from 21:24—and the word 'around' tells you "
                    "the writer is estimating from memory. Good investigators suppress tiny hedged differences as benign!"
                ),
                hint="Notice the hedge word 'around' and convert 9:30 PM to 24-hour format (21:30).",
            ),
            StudyQuestion(
                question_id="fvo-q3",
                prompt="Why should an investigator keep exact verbatim quotes instead of paraphrasing?",
                options=[
                    StudyQuestionOption(option_id="a", label="Because paraphrasing can accidentally drop hedge words or change numbers"),
                    StudyQuestionOption(option_id="b", label="Because paraphrasing makes the report shorter"),
                    StudyQuestionOption(option_id="c", label="Because quotes automatically prove someone committed a crime"),
                ],
                correct_option_id="a",
                explanation=(
                    "Dropping a single word like 'around' or changing '50 boxes' to '50 crates' distorts the evidence. "
                    "Verbatim quotes keep every flag auditable and fair."
                ),
                hint="Think about what gets lost if you rewrite 'around 9:30 PM' as 'at 9:30 PM'.",
            ),
        ],
    },
    {
        "lesson_id": "time-and-timezones",
        "unit_number": 2,
        "title": "Time, Dates & Timezones",
        "subtitle": "Decode 12h/24h clocks, DD/MM vs MM/DD dates, and UTC offsets",
        "category": "Timeline Analysis",
        "duration_min": 4,
        "xp_reward": 90,
        "story_intro": (
            "Ever joined an online gaming tournament and showed up an hour early because of Daylight Saving Time? "
            "In real records, time mismatches happen all the time! One spreadsheet might write '12/11/2026' meaning "
            "12 November (DD/MM/YYYY), while a phone app logs '2026-11-12T20:15:00+05:30'. Before calling something "
            "a contradiction, convert every timestamp into the exact same calendar format and timezone."
        ),
        "key_takeaways": [
            "Always check whether dates use DD/MM/YYYY (day first) or MM/DD/YYYY (month first) before comparing.",
            "Convert 12-hour AM/PM times to 24-hour format (e.g., 8:15 PM = 20:15, 9:00 PM = 21:00).",
            "Compare timezone offsets (+05:30 vs UTC/+00:00) so an offset difference isn't mistaken for a lie.",
        ],
        "questions": [
            StudyQuestion(
                question_id="ttz-q1",
                prompt="A statement says a van arrived at 9:00 PM IST. The gate sensor logs '2026-11-12T20:15:00+05:30'. What is the real gap?",
                snippet_a="Statement: 'Arrived at 9:00 PM on November 12, 2026.'",
                snippet_b="Gate Log (+05:30): '2026-11-12T20:15:00+05:30'",
                options=[
                    StudyQuestionOption(option_id="a", label="No gap — 9:00 PM and 20:15 are the exact same time"),
                    StudyQuestionOption(option_id="b", label="45 minutes — 9:00 PM is 21:00, which is 45 min after 20:15"),
                    StudyQuestionOption(option_id="c", label="11 hours — because AM and PM are flipped"),
                ],
                correct_option_id="b",
                explanation=(
                    "9:00 PM converts to 21:00 in 24-hour time. Since both records are in IST (+05:30), "
                    "21:00 vs 20:15 is a concrete 45-minute discrepancy worth reviewing."
                ),
                hint="Convert 9:00 PM to 24-hour time (add 12 hours), then subtract 20:15.",
            ),
            StudyQuestion(
                question_id="ttz-q2",
                prompt="A warehouse CSV lists '12/11/2026' alongside a statement saying 'November 12, 2026'. Are these different dates?",
                snippet_a="CSV column (DD/MM/YYYY): '12/11/2026'",
                snippet_b="Statement: 'On the evening of November 12, 2026...'",
                options=[
                    StudyQuestionOption(option_id="a", label="Yes — 12/11 is December 11, almost a month later"),
                    StudyQuestionOption(option_id="b", label="No — in DD/MM/YYYY format, 12/11/2026 is November 12, 2026"),
                    StudyQuestionOption(option_id="c", label="Impossible to tell without deleting the CSV"),
                ],
                correct_option_id="b",
                explanation=(
                    "In India, the UK, and much of the world, DD/MM/YYYY puts the day first. "
                    "Checking the regional format saves you from flagging a fake one-month mismatch!"
                ),
                hint="If 12 is the day and 11 is the month, which month is month 11?",
            ),
            StudyQuestion(
                question_id="ttz-q3",
                prompt="Doc 1 says an email was sent at 10:00 AM UTC (+00:00). Doc 2 says 3:30 PM IST (+05:30). What do you conclude?",
                options=[
                    StudyQuestionOption(option_id="a", label="They match — 10:00 UTC + 5h30m = 15:30 (3:30 PM IST)"),
                    StudyQuestionOption(option_id="b", label="Conflict — 10:00 and 15:30 are 5.5 hours apart"),
                    StudyQuestionOption(option_id="c", label="Conflict — UTC is always one day behind"),
                ],
                correct_option_id="a",
                explanation=(
                    "Once normalized to the same timezone, 10:00 +00:00 and 15:30 +05:30 represent the exact same instant in time."
                ),
                hint="Add 5 hours and 30 minutes to 10:00 AM.",
            ),
        ],
    },
    {
        "lesson_id": "numbers-and-receipts",
        "unit_number": 3,
        "title": "Quantities & Receipts",
        "subtitle": "Match units, spot missing counts, and never mix up separate batches",
        "category": "Numerical Auditing",
        "duration_min": 3,
        "xp_reward": 90,
        "story_intro": (
            "Suppose you organize a school bake sale. You bake 50 brownies, but the cashbox tally only "
            "records 38 brownies sold—and another table sold 20 boxes of cookies. Do you immediately combine "
            "the cookies and brownies? Of course not! In document verification, you must match the exact batch, "
            "item, and unit before comparing numbers."
        ),
        "key_takeaways": [
            "Only compare quantities that belong to the same entity, batch ID, or claim number.",
            "Check units carefully: 50 crates vs 38 crates is a real mismatch; 20 boxes for another batch is unrelated.",
            "A quantity gap could be a typo, split shipment, or damaged goods—always list benign explanations first.",
        ],
        "questions": [
            StudyQuestion(
                question_id="nar-q1",
                prompt="Statement: '50 sealed crates for Batch #W-402'. Receipt REC-01: 'W-402, 38 crates'. Receipt REC-02: 'W-403, 20 boxes'. Which pair is a real quantity clash?",
                snippet_a="Statement: '50 sealed crates for Batch #W-402'",
                snippet_b="REC-01: 'W-402 | 38 | crates'  •  REC-02: 'W-403 | 20 | boxes'",
                options=[
                    StudyQuestionOption(option_id="a", label="W-402 (50 crates vs 38 crates) — same batch, same unit, 12-crate difference"),
                    StudyQuestionOption(option_id="b", label="W-402 (50 crates) vs W-403 (20 boxes) — 30-item difference"),
                    StudyQuestionOption(option_id="c", label="No clash — 38 + 20 equals 58"),
                ],
                correct_option_id="a",
                explanation=(
                    "Only Batch #W-402 appears in both records with the unit 'crates' (50 vs 38, delta = 12). "
                    "REC-02 belongs to Batch #W-403 and counts 'boxes', so mixing it in would be an entity-bleed error."
                ),
                hint="Match the Batch ID (#W-402) and unit ('crates') on both sides.",
            ),
            StudyQuestion(
                question_id="nar-q2",
                prompt="If a repair invoice says $4,200 and a driver's statement says $1,800 for the same claim CLM-902, what is your first responsible step?",
                options=[
                    StudyQuestionOption(option_id="a", label="Flag the $2,400 gap for review and note benign possibilities like supplemental hidden damage"),
                    StudyQuestionOption(option_id="b", label="Label the driver a fraudster immediately"),
                    StudyQuestionOption(option_id="c", label="Ignore it because dollar amounts always vary"),
                ],
                correct_option_id="a",
                explanation=(
                    "A $2,400 gap on the same claim definitely deserves a review flag, while staying neutral: "
                    "hidden internal damage, updated labor rates, or parts availability often explain estimate changes."
                ),
                hint="Flags trigger human verification without jumping to accusations.",
            ),
            StudyQuestion(
                question_id="nar-q3",
                prompt="Doc A says '2 pallets'. Doc B says '24 boxes'. Should a detector call this a contradiction without knowing how many boxes fit on a pallet?",
                options=[
                    StudyQuestionOption(option_id="a", label="Yes — 2 does not equal 24"),
                    StudyQuestionOption(option_id="b", label="No — different units (pallets vs boxes) cannot be directly compared without a conversion factor"),
                    StudyQuestionOption(option_id="c", label="Yes — pallets are always 10 boxes"),
                ],
                correct_option_id="b",
                explanation=(
                    "Never compare incompatible units! If 1 pallet holds 12 boxes, then 2 pallets and 24 boxes actually agree."
                ),
                hint="Think about comparing '2 dozen eggs' to '24 eggs'.",
            ),
        ],
    },
    {
        "lesson_id": "sequence-and-timelines",
        "unit_number": 4,
        "title": "What Happened First?",
        "subtitle": "Catch impossible event orders using 'before', 'after', and system logs",
        "category": "Sequence & Causality",
        "duration_min": 4,
        "xp_reward": 100,
        "story_intro": (
            "Suppose a friend says, 'I submitted my science quiz first, and only after that did the Wi-Fi crash.' "
            "Then you check the classroom router log: Wi-Fi crashed at 10:12 AM, and the quiz server logged the "
            "upload at 10:25 AM. Even if both timestamps look normal on their own, the ORDER of events flipped! "
            "Sequence checking tests whether cause-and-effect claims match the chronological timeline."
        ),
        "key_takeaways": [
            "Look for sequence cue words: 'before', 'after', 'only after that', 'prior to', and 'then'.",
            "Build one merged chronological timeline from all sources so out-of-order events jump right out.",
            "Clock drift on one device can reverse apparent order—always list clock sync as a benign check.",
        ],
        "questions": [
            StudyQuestion(
                question_id="sat-q1",
                prompt="Statement: 'I locked Bay B at 9:10 PM, and only after that did the motion alarm trigger.' Log: alarm at 20:42, door lock at 21:10. What is the clash?",
                snippet_a="Statement: 'locked Loading Bay B at 9:10 PM, and only after that did the motion alarm trigger'",
                snippet_b="Log: '20:42 MOTION_ALARM_TRIGGERED' • '21:10 BAY_DOOR_LOCKED'",
                options=[
                    StudyQuestionOption(option_id="a", label="The door lock timestamp (9:10 PM vs 21:10) disagrees"),
                    StudyQuestionOption(option_id="b", label="The sequence is reversed: the log shows the alarm fired 28 minutes BEFORE the door was locked"),
                    StudyQuestionOption(option_id="c", label="There is no conflict because both happened on the same evening"),
                ],
                correct_option_id="b",
                explanation=(
                    "9:10 PM and 21:10 match! The real contradiction is the order: the statement claims lock -> alarm, "
                    "whereas the system log records alarm (20:42) -> lock (21:10)."
                ),
                hint="Compare the order claimed ('locked ... only after that ... alarm') with 20:42 vs 21:10.",
            ),
            StudyQuestion(
                question_id="sat-q2",
                prompt="What is a plausible benign explanation when a sensor log shows Event B before Event A?",
                options=[
                    StudyQuestionOption(option_id="a", label="The motion sensor clock drifted behind network time, or the witness misremembered the order"),
                    StudyQuestionOption(option_id="b", label="Time traveled backward in Loading Bay B"),
                    StudyQuestionOption(option_id="c", label="System logs are always wrong and should be deleted"),
                ],
                correct_option_id="a",
                explanation=(
                    "Unsynchronized IoT/sensor clocks, delayed log buffering, or normal human memory swap after a busy shift "
                    "are classic benign reasons to check before drawing conclusions."
                ),
                hint="Think of technical clock sync or normal human recall errors.",
            ),
            StudyQuestion(
                question_id="sat-q3",
                prompt="When a statement claims 'Event X happened before Event Y', how do you test it?",
                options=[
                    StudyQuestionOption(option_id="a", label="Check whether timestamp(X) is strictly earlier than timestamp(Y) for the same location/case"),
                    StudyQuestionOption(option_id="b", label="Only check if Event X has a large quantity"),
                    StudyQuestionOption(option_id="c", label="Assume the longer document is always right"),
                ],
                correct_option_id="a",
                explanation=(
                    "If the verified log shows timestamp(Y) < timestamp(X) at the same location, you have an objective "
                    "sequence discrepancy ready for human review."
                ),
                hint="Translate 'X before Y' into a timestamp comparison: T(X) < T(Y).",
            ),
        ],
    },
    {
        "lesson_id": "ethics-and-benign-errors",
        "unit_number": 5,
        "title": "Mistakes vs. Real Red Flags",
        "subtitle": "Avoid false alarms, entity mix-ups, and biased accusations",
        "category": "Investigative Ethics",
        "duration_min": 4,
        "xp_reward": 100,
        "story_intro": (
            "Imagine being accused of cheating on a group project just because someone confused your file with "
            "another student's, or because your laptop clock was set to the wrong zone! Automated tools are great "
            "at spotting mismatches, but humans must decide what they mean. An ethical detective knows: a flag is "
            "a question to check—never a guilty verdict."
        ),
        "key_takeaways": [
            "A discrepancy is a lead for human review, NOT proof of lying or wrongdoing.",
            "Keep separate entities apart (e.g., VAN-07 vs VAN-19) so unrelated trips never trigger false alarms.",
            "Always look for benign explanations (typos, clock drift, OCR blur, rounding) before escalating.",
        ],
        "questions": [
            StudyQuestion(
                question_id="ebe-q1",
                prompt="You spot two conflicting delivery logs: VAN-19 arrived at North Gate (statement) vs South Gate (log). Meanwhile, VAN-07 arrived at North Gate at 18:10. What should you do with VAN-07?",
                snippet_a="Log Entry 1: '18:10 | VAN-07 | North Gate | ARRIVAL'",
                snippet_b="Log Entry 2: '20:15 | VAN-19 | South Gate | ARRIVAL'",
                options=[
                    StudyQuestionOption(option_id="a", label="Flag VAN-07 as contradicting VAN-19's arrival time"),
                    StudyQuestionOption(option_id="b", label="Keep VAN-07 separate — it is a completely different vehicle and trip"),
                    StudyQuestionOption(option_id="c", label="Delete VAN-07 from the evidence log"),
                ],
                correct_option_id="b",
                explanation=(
                    "VAN-07 is a separate vehicle on an earlier stationery trip. Keeping entities isolated prevents "
                    "false accusations while preserving the full audit trail."
                ),
                hint="Are VAN-07 and VAN-19 the same vehicle?",
            ),
            StudyQuestion(
                question_id="ebe-q2",
                prompt="Which phrasing belongs in a professional, unbiased investigation report?",
                options=[
                    StudyQuestionOption(option_id="a", label="'The manager is clearly lying about the 50 crates to cover up theft.'"),
                    StudyQuestionOption(option_id="b", label="'Potential quantity discrepancy (50 vs 38 crates on Batch #W-402); requires human review to check split delivery or counting error.'"),
                    StudyQuestionOption(option_id="c", label="'Suspect #1 committed fraud at Loading Bay B.'"),
                ],
                correct_option_id="b",
                explanation=(
                    "Neutral, evidence-first wording states the exact discrepancy, names the records, and suggests "
                    "benign checks without assigning guilt."
                ),
                hint="Pick the option with neutral language and no accusatory labels.",
            ),
            StudyQuestion(
                question_id="ebe-q3",
                prompt="You run an audit on a clean set of 3 documents and get 0 conflicts. Is your investigation a failure?",
                options=[
                    StudyQuestionOption(option_id="a", label="No! Confirming consistent records with zero false alarms is a huge win for accuracy and fairness"),
                    StudyQuestionOption(option_id="b", label="Yes — you should invent at least one minor conflict so the report looks thorough"),
                    StudyQuestionOption(option_id="c", label="Yes — every case must have at least two red flags"),
                ],
                correct_option_id="a",
                explanation=(
                    "Verifying that clean records truly agree protects innocent people from false alarms and proves "
                    "your detector doesn't hallucinate contradictions."
                ),
                hint="Think about precision and fairness when records actually match.",
            ),
        ],
    },
]


def _format_summary(lesson: dict, progress_map: dict[str, dict]) -> StudyLessonSummary:
    prog = progress_map.get(lesson["lesson_id"], {}) if progress_map else {}
    completed = bool(prog.get("completed", False))
    best_score = int(prog.get("best_score", prog.get("score", 0)) or 0)
    return StudyLessonSummary(
        lesson_id=lesson["lesson_id"],
        unit_number=lesson["unit_number"],
        title=lesson["title"],
        subtitle=lesson["subtitle"],
        category=lesson["category"],
        duration_min=lesson["duration_min"],
        xp_reward=lesson["xp_reward"],
        completed=completed,
        best_score=best_score,
    )


def list_lessons(progress_map: dict[str, dict] | None = None) -> list[StudyLessonSummary]:
    """Return ordered summaries for all 5 Study Mode lessons merged with user progress."""
    pmap = progress_map or {}
    return [_format_summary(lesson, pmap) for lesson in _LESSONS]


def get_lesson(lesson_id: str, progress_map: dict[str, dict] | None = None) -> Optional[StudyLessonDetail]:
    """Return full detail + questions for a specific Study Mode lesson, or None if not found."""
    pmap = progress_map or {}
    for lesson in _LESSONS:
        if lesson["lesson_id"] == lesson_id:
            summary = _format_summary(lesson, pmap)
            return StudyLessonDetail(
                **summary.model_dump(),
                story_intro=lesson["story_intro"],
                key_takeaways=list(lesson["key_takeaways"]),
                questions=list(lesson["questions"]),
            )
    return None
