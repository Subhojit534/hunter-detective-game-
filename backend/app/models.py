"""Shared Pydantic v2 schemas and constants for Contradiction Hunter."""

from typing import Literal, Optional
from pydantic import BaseModel, Field

ConflictType = Literal["DATE_TIME", "LOCATION", "QUANTITY", "SEQUENCE"]
VerdictStatus = Literal["pending", "confirmed", "dismissed"]
DocKind = Literal["narrative", "tabular", "system_log", "pdf_report", "image_ocr"]

DEFAULT_DISCLAIMER = "Potential discrepancy — requires human review, not proof of wrongdoing."
SAMPLE_CASE_IDS = ("sample-warehouse", "sample-insurance", "sample-clean")
CONFLICT_TYPES: tuple[ConflictType, ...] = ("DATE_TIME", "LOCATION", "QUANTITY", "SEQUENCE")
DOC_KIND_LABELS: dict[str, str] = {
    "narrative": "Witness / Narrative Statement",
    "tabular": "Tabular Receipt / Manifest",
    "system_log": "Automated System Log",
    "pdf_report": "PDF Report",
    "image_ocr": "Image / Scan",
}


class SourceSegment(BaseModel):
    """Single traceable segment inside a parsed document."""

    segment_id: str
    doc_id: str
    ref: str
    text: str
    audio_url: Optional[str] = None


class ParsedDocument(BaseModel):
    """Normalized representation of an uploaded or pasted document."""

    doc_id: str
    filename: str
    doc_type: str
    doc_kind: DocKind
    title: str
    author: Optional[str] = None
    sha256: str
    raw_text: str
    segments: list[SourceSegment]
    parse_warnings: list[str] = Field(default_factory=list)
    character_role: Optional[str] = None


class ExtractedFact(BaseModel):
    """Structured fact anchored to a verbatim source quote."""

    fact_id: str
    doc_id: str
    filename: str
    segment_id: str
    source_ref: str
    exact_quote: str
    bucket_key: str
    entity_ids: list[str] = Field(default_factory=list)
    event_type: str
    date_iso: Optional[str] = None
    time_24h: Optional[str] = None
    timestamp_iso: Optional[str] = None
    location: Optional[str] = None
    quantity: Optional[float] = None
    unit: Optional[str] = None
    sequence_before: Optional[str] = None
    sequence_after: Optional[str] = None
    certainty: Literal["exact", "estimated"] = "exact"


class ConflictSide(BaseModel):
    """One side of a detected cross-document discrepancy."""

    doc_id: str
    filename: str
    segment_id: str
    source_ref: str
    exact_quote: str
    value: str
    quote_verified: bool = True
    supporting_docs: list[str] = Field(default_factory=list)


class ConflictFlag(BaseModel):
    """Flagged potential discrepancy between two independent documents."""

    conflict_id: str
    type: ConflictType
    entity_label: str
    bucket_key: str
    summary: str
    delta: Optional[str] = None
    confidence: int
    confidence_label: Literal["High", "Medium", "Low"]
    disclaimer: str = DEFAULT_DISCLAIMER
    benign_explanations: list[str] = Field(default_factory=list)
    source_a: ConflictSide
    source_b: ConflictSide
    verdict: VerdictStatus = "pending"
    reviewer_note: str = ""
    reviewed_at: Optional[str] = None


class BenignNote(BaseModel):
    """Explains why a benign difference or separate entity was not hard-flagged."""

    note_id: str
    kind: Literal["SEPARATE_ENTITY", "HEDGED_ESTIMATE", "OCR_WARNING", "INFO"]
    title: str
    description: str
    related_refs: list[str] = Field(default_factory=list)


class TimelineEntry(BaseModel):
    """Chronological event row built from extracted timestamps."""

    timestamp_iso: str
    display_time: str
    doc_id: str
    filename: str
    source_ref: str
    segment_id: str
    event_label: str
    event_type: str
    entity: str
    location: Optional[str] = None
    certainty: Literal["exact", "estimated"] = "exact"
    flagged_conflict_ids: list[str] = Field(default_factory=list)
    exact_quote: str


class UncheckedClaim(BaseModel):
    """Fact that appeared in only one document with no peer verification."""

    fact_id: str
    doc_id: str
    filename: str
    source_ref: str
    exact_quote: str
    reason: str


class MissionStepExcerpt(BaseModel):
    """Short verbatim evidence card displayed in a detective mission step."""

    doc_id: str
    filename: str
    ref: str
    speaker: str
    quote: str


class MissionStepOption(BaseModel):
    """Interactive choice for a mission step."""

    option_id: str
    label: str
    sublabel: Optional[str] = None
    is_correct: Optional[bool] = None


class MissionStep(BaseModel):
    """Single Duolingo-style interactive step in a case investigation."""

    step_order: int
    node_type: Literal["briefing", "clue", "trap", "verdict"]
    title: str
    subtitle: str
    prompt: str
    story_narration: str
    excerpts: list[MissionStepExcerpt] = Field(default_factory=list)
    options: list[MissionStepOption] = Field(default_factory=list)
    linked_conflict_id: Optional[str] = None
    xp_reward: int = 50
    is_completed: bool = False
    selected_option_id: Optional[str] = None
    was_correct: Optional[bool] = None
    explanation: str = ""


class UserCaseVerdict(BaseModel):
    """Investigator's final submission for a case."""

    submitted: bool = False
    flagged_conflict_ids: list[str] = Field(default_factory=list)
    investigator_note: str = ""
    agreement_score: int = 0
    submitted_at: Optional[str] = None


class AnalysisSummary(BaseModel):
    """Pipeline execution telemetry and counts for a case."""

    files_total: int
    files_parsed: int
    doc_types: list[str]
    facts_extracted: int
    buckets_formed: int
    conflicts_found: int
    benign_suppressed: int
    unchecked_claims: int
    engine_mode: str
    processing_ms: int
    disclaimer: str = DEFAULT_DISCLAIMER


class CaseSummaryItem(BaseModel):
    """Lightweight summary card for the case library."""

    case_id: str
    title: str
    subtitle: str
    difficulty: Literal["Beginner", "Intermediate", "Custom"]
    is_sample: bool
    status: Literal["queued", "processing", "completed", "error"]
    job_id: Optional[str] = None
    created_at: str
    files_count: int
    doc_types: list[str]
    conflicts_count: int
    steps_completed: int
    steps_total: int
    reviewed_count: int


class CaseDetail(BaseModel):
    """Complete case payload including documents, facts, conflicts, timeline, and mission."""

    case_id: str
    title: str
    subtitle: str
    difficulty: Literal["Beginner", "Intermediate", "Custom"]
    is_sample: bool
    status: Literal["queued", "processing", "completed", "error"]
    job_id: Optional[str] = None
    created_at: str
    documents: list[ParsedDocument] = Field(default_factory=list)
    facts: list[ExtractedFact] = Field(default_factory=list)
    conflicts: list[ConflictFlag] = Field(default_factory=list)
    benign_notes: list[BenignNote] = Field(default_factory=list)
    timeline: list[TimelineEntry] = Field(default_factory=list)
    unchecked_claims: list[UncheckedClaim] = Field(default_factory=list)
    mission_steps: list[MissionStep] = Field(default_factory=list)
    user_verdict: Optional[UserCaseVerdict] = None
    summary: Optional[AnalysisSummary] = None
    error_message: Optional[str] = None


class StudyQuestionOption(BaseModel):
    """Choice inside a Study Mode Academy question."""

    option_id: str
    label: str


class StudyQuestion(BaseModel):
    """Interactive training question in Study Mode."""

    question_id: str
    prompt: str
    snippet_a: Optional[str] = None
    snippet_b: Optional[str] = None
    options: list[StudyQuestionOption]
    correct_option_id: str
    explanation: str
    hint: str


class StudyLessonSummary(BaseModel):
    """Summary metadata for a Study Mode lesson card."""

    lesson_id: str
    unit_number: int
    title: str
    subtitle: str
    category: str
    duration_min: int
    xp_reward: int
    completed: bool = False
    best_score: int = 0


class StudyLessonDetail(StudyLessonSummary):
    """Full Study Mode lesson with story intro, takeaways, and quiz questions."""

    story_intro: str
    key_takeaways: list[str]
    questions: list[StudyQuestion]


class BadgeItem(BaseModel):
    """Achievement badge earned by the investigator."""

    badge_code: str
    title: str
    description: str
    icon: str
    unlocked: bool = False
    unlocked_at: Optional[str] = None


class UserSettings(BaseModel):
    """Accessibility, audio, and UI preferences."""

    voice_mode: Literal["auto", "browser", "muted"] = "auto"
    voice_rate: float = 1.0
    sfx_enabled: bool = True
    comfort_font: bool = False
    reduced_motion: bool = False


class UserProfile(BaseModel):
    """Investigator profile, XP progress, badges, and settings."""

    user_id: str
    display_name: str
    email: str
    avatar_url: Optional[str] = None
    is_demo: bool = True
    xp: int = 0
    level: int = 1
    rank_title: str = "Junior Sleuth"
    streak_count: int = 1
    cases_completed: int = 0
    study_completed: int = 0
    accuracy_rate: int = 0
    badges: list[BadgeItem] = Field(default_factory=list)
    settings: UserSettings = Field(default_factory=UserSettings)


class ConflictTypeMetric(BaseModel):
    """Conflict detection vs. investigator match count per category."""

    type: ConflictType
    detected: int
    user_matched: int


class DocTypeMetric(BaseModel):
    """Document count grouped by format."""

    doc_type: str
    count: int


class WeeklyActivityItem(BaseModel):
    """Daily XP and action metric for analytics chart."""

    day: str
    xp: int
    actions: int


class AnalyticsPayload(BaseModel):
    """Aggregated analytics payload for the investigator dashboard."""

    total_cases: int
    total_documents: int
    total_conflicts_detected: int
    confirmed_discrepancies: int
    dismissed_benign: int
    avg_agreement_score: int
    study_lessons_completed: int
    study_lessons_total: int
    by_conflict_type: list[ConflictTypeMetric]
    by_doc_type: list[DocTypeMetric]
    weekly_activity: list[WeeklyActivityItem]


# --- Request models ---


class StepAnswerRequest(BaseModel):
    selected_option_id: Optional[str] = ""


class VerdictSubmitRequest(BaseModel):
    flagged_conflict_ids: list[str] = Field(default_factory=list)
    investigator_note: str = ""


class ConflictReviewRequest(BaseModel):
    verdict: VerdictStatus
    reviewer_note: str = ""


class TextDocInput(BaseModel):
    filename: str = "statement.txt"
    content: str
    role: Optional[str] = None


class AnalyzeTextRequest(BaseModel):
    title: str = "Custom Case"
    subtitle: str = "Pasted evidence analysis"
    documents: list[TextDocInput]


class StudyCompleteRequest(BaseModel):
    score: int
    total: int


class VoiceSynthesizeRequest(BaseModel):
    text: str
    role: str = "narrator"


class SettingsUpdateRequest(BaseModel):
    voice_mode: Optional[Literal["auto", "browser", "muted"]] = None
    voice_rate: Optional[float] = None
    sfx_enabled: Optional[bool] = None
    comfort_font: Optional[bool] = None
    reduced_motion: Optional[bool] = None
    display_name: Optional[str] = None
