export type ConflictType = 'DATE_TIME' | 'LOCATION' | 'QUANTITY' | 'SEQUENCE';

export type VerdictStatus = 'pending' | 'confirmed' | 'dismissed';

export type DocKind = 'narrative' | 'tabular' | 'system_log' | 'pdf_report' | 'image_ocr';

export interface SourceSegment {
  segment_id: string;
  doc_id: string;
  ref: string;
  text: string;
  audio_url?: string | null;
}

export interface ParsedDocument {
  doc_id: string;
  filename: string;
  doc_type: string;
  doc_kind: DocKind | string;
  title: string;
  author?: string | null;
  sha256: string;
  raw_text: string;
  segments: SourceSegment[];
  parse_warnings: string[];
  character_role?: string | null;
}

export interface ExtractedFact {
  fact_id: string;
  doc_id: string;
  filename: string;
  segment_id: string;
  source_ref: string;
  exact_quote: string;
  bucket_key: string;
  entity_ids: string[];
  event_type: string;
  date_iso?: string | null;
  time_24h?: string | null;
  timestamp_iso?: string | null;
  location?: string | null;
  quantity?: number | null;
  unit?: string | null;
  sequence_before?: string | null;
  sequence_after?: string | null;
  certainty: 'exact' | 'estimated';
}

export interface ConflictSide {
  doc_id: string;
  filename: string;
  segment_id: string;
  source_ref: string;
  exact_quote: string;
  value: string;
  quote_verified: boolean;
  supporting_docs: string[];
}

export interface ConflictFlag {
  conflict_id: string;
  type: ConflictType;
  entity_label: string;
  bucket_key: string;
  summary: string;
  delta?: string | null;
  confidence: number;
  confidence_label: 'High' | 'Medium' | 'Low';
  disclaimer: string;
  benign_explanations: string[];
  source_a: ConflictSide;
  source_b: ConflictSide;
  verdict: VerdictStatus;
  reviewer_note: string;
  reviewed_at?: string | null;
}

export interface BenignNote {
  note_id: string;
  kind: 'SEPARATE_ENTITY' | 'HEDGED_ESTIMATE' | 'OCR_WARNING' | 'INFO';
  title: string;
  description: string;
  related_refs: string[];
}

export interface TimelineEntry {
  timestamp_iso: string;
  display_time: string;
  doc_id: string;
  filename: string;
  source_ref: string;
  segment_id: string;
  event_label: string;
  event_type: string;
  entity: string;
  location?: string | null;
  certainty: 'exact' | 'estimated';
  flagged_conflict_ids: string[];
  exact_quote: string;
}

export interface UncheckedClaim {
  fact_id: string;
  doc_id: string;
  filename: string;
  source_ref: string;
  exact_quote: string;
  reason: string;
}

export interface MissionStepExcerpt {
  doc_id: string;
  filename: string;
  ref: string;
  speaker: string;
  quote: string;
}

export interface MissionStepOption {
  option_id: string;
  label: string;
  sublabel?: string | null;
  is_correct?: boolean | null;
}

export interface MissionStep {
  step_order: number;
  node_type: 'briefing' | 'clue' | 'trap' | 'verdict';
  title: string;
  subtitle: string;
  prompt: string;
  story_narration: string;
  excerpts: MissionStepExcerpt[];
  options: MissionStepOption[];
  linked_conflict_id?: string | null;
  xp_reward: number;
  is_completed: boolean;
  selected_option_id?: string | null;
  was_correct?: boolean | null;
  explanation: string;
}

export interface UserCaseVerdict {
  submitted: boolean;
  flagged_conflict_ids: string[];
  investigator_note: string;
  agreement_score: number;
  submitted_at?: string | null;
}

export interface AnalysisSummary {
  files_total: number;
  files_parsed: number;
  doc_types: string[];
  facts_extracted: number;
  buckets_formed: number;
  conflicts_found: number;
  benign_suppressed: number;
  unchecked_claims: number;
  engine_mode: string;
  processing_ms: number;
  disclaimer: string;
}

export interface CaseSummaryItem {
  case_id: string;
  title: string;
  subtitle: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Custom';
  is_sample: boolean;
  status: 'queued' | 'processing' | 'completed' | 'error';
  job_id?: string | null;
  created_at: string;
  files_count: number;
  doc_types: string[];
  conflicts_count: number;
  steps_completed: number;
  steps_total: number;
  reviewed_count: number;
}

export interface CaseDetail {
  case_id: string;
  title: string;
  subtitle: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Custom';
  is_sample: boolean;
  status: 'queued' | 'processing' | 'completed' | 'error';
  job_id?: string | null;
  created_at: string;
  documents: ParsedDocument[];
  facts: ExtractedFact[];
  conflicts: ConflictFlag[];
  benign_notes: BenignNote[];
  timeline: TimelineEntry[];
  unchecked_claims: UncheckedClaim[];
  mission_steps: MissionStep[];
  user_verdict?: UserCaseVerdict | null;
  summary?: AnalysisSummary | null;
  error_message?: string | null;
}

export interface StudyQuestionOption {
  option_id: string;
  label: string;
}

export interface StudyQuestion {
  question_id: string;
  prompt: string;
  snippet_a?: string | null;
  snippet_b?: string | null;
  options: StudyQuestionOption[];
  correct_option_id: string;
  explanation: string;
  hint: string;
}

export interface StudyLessonSummary {
  lesson_id: string;
  unit_number: number;
  title: string;
  subtitle: string;
  category: string;
  duration_min: number;
  xp_reward: number;
  completed: boolean;
  best_score: number;
}

export interface StudyLessonDetail extends StudyLessonSummary {
  story_intro: string;
  key_takeaways: string[];
  questions: StudyQuestion[];
}

export interface BadgeItem {
  badge_code: string;
  title: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlocked_at?: string | null;
}

export interface UserSettings {
  voice_mode: 'auto' | 'browser' | 'muted';
  voice_rate: number;
  sfx_enabled: boolean;
  comfort_font: boolean;
  reduced_motion: boolean;
}

export interface UserProfile {
  user_id: string;
  display_name: string;
  email: string;
  avatar_url?: string | null;
  is_demo: boolean;
  xp: number;
  level: number;
  rank_title: string;
  streak_count: number;
  cases_completed: number;
  study_completed: number;
  accuracy_rate: number;
  badges: BadgeItem[];
  settings: UserSettings;
}

export interface ConflictTypeMetric {
  type: ConflictType;
  detected: number;
  user_matched: number;
}

export interface DocTypeMetric {
  doc_type: string;
  count: number;
}

export interface WeeklyActivityItem {
  day: string;
  xp: number;
  actions: number;
}

export interface AnalyticsPayload {
  total_cases: number;
  total_documents: number;
  total_conflicts_detected: number;
  confirmed_discrepancies: number;
  dismissed_benign: number;
  avg_agreement_score: number;
  study_lessons_completed: number;
  study_lessons_total: number;
  by_conflict_type: ConflictTypeMetric[];
  by_doc_type: DocTypeMetric[];
  weekly_activity: WeeklyActivityItem[];
}

export type JobStage =
  | 'queued'
  | 'parsing'
  | 'extracting'
  | 'detecting'
  | 'verifying'
  | 'building_mission'
  | 'completed'
  | 'error';

export interface JobProgressEvent {
  job_id?: string;
  case_id?: string;
  stage: JobStage | string;
  progress: number;
  message: string;
  file?: string | null;
  timestamp?: string;
  conflicts_count?: number;
  error?: string | null;
}

export interface HealthStatus {
  status: string;
  groq_configured: boolean;
  supabase_configured: boolean;
  elevenlabs_configured: boolean;
  engine_mode: string;
}
