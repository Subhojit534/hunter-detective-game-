import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  History,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CaseDetail, ConflictFlag, MissionStep } from '../types';
import { api } from '../lib/api';
import { playFeedbackChime } from '../lib/audio';
import { AppShell } from '../components/AppShell';
import {
  ConflictBadge,
  LoadingSpinner,
  SimDisclaimerBanner,
  TactileButton,
  TactileCard,
  XpPill,
} from '../components/ui';
import { JsonViewer, isJsonLike } from '../components/JsonViewer';

const QUICK_NOTE_SUGGESTIONS = [
  'Recommend checking alarm panel clock sync before drawing conclusions.',
  'Verify physical inventory count against signed loading dock tally.',
  'Confirm gate sensor ID mapping and timezone offset with operations.',
];

export default function MissionVerdictPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();

  const [caseData, setCaseData] = useState<CaseDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [flaggedIds, setFlaggedIds] = useState<string[]>([]);
  const [investigatorNote, setInvestigatorNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!caseId) return;
    let cancelled = false;

    async function loadCase() {
      setLoading(true);
      setError(null);
      try {
        const data = await api.getCase(caseId!);
        if (cancelled) return;
        if (data.status === 'processing' || data.status === 'queued') {
          navigate(`/processing/${caseId}`, { replace: true });
          return;
        }
        setCaseData(data);
        if (data.user_verdict?.submitted) {
          setFlaggedIds(data.user_verdict.flagged_conflict_ids || []);
          setInvestigatorNote(data.user_verdict.investigator_note || '');
        } else {
          // Pre-select conflicts where the user answered the corresponding clue step correctly
          const correctConflictIds = new Set<string>();
          for (const step of data.mission_steps || []) {
            if (
              step.linked_conflict_id &&
              step.is_completed &&
              step.was_correct === true
            ) {
              correctConflictIds.add(step.linked_conflict_id);
            }
          }
          if (correctConflictIds.size > 0) {
            setFlaggedIds(
              (data.conflicts || [])
                .filter((c) => correctConflictIds.has(c.conflict_id))
                .map((c) => c.conflict_id)
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load case findings for your verdict.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadCase();
    return () => {
      cancelled = true;
    };
  }, [caseId, navigate]);

  const verdictStepXp = useMemo(() => {
    const step = caseData?.mission_steps.find((s) => s.node_type === 'verdict');
    return step?.xp_reward ?? 100;
  }, [caseData]);

  // Map each conflict_id to the corresponding mission step for status badges
  const stepByConflictId = useMemo(() => {
    const map = new Map<string, MissionStep>();
    for (const step of caseData?.mission_steps || []) {
      if (step.linked_conflict_id && !map.has(step.linked_conflict_id)) {
        map.set(step.linked_conflict_id, step);
      }
    }
    return map;
  }, [caseData]);

  const toggleConflictFlag = (conflictId: string) => {
    if (submitting) return;
    playFeedbackChime('click');
    setFlaggedIds((prev) =>
      prev.includes(conflictId)
        ? prev.filter((id) => id !== conflictId)
        : [...prev, conflictId]
    );
  };

  const handleSelectAll = () => {
    if (!caseData || submitting) return;
    playFeedbackChime('click');
    setFlaggedIds(caseData.conflicts.map((c) => c.conflict_id));
  };

  const handleClearAll = () => {
    if (!caseData || submitting) return;
    playFeedbackChime('click');
    setFlaggedIds([]);
  };

  const handleAppendSuggestion = (snippet: string) => {
    if (submitting) return;
    playFeedbackChime('click');
    setInvestigatorNote((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return snippet;
      if (trimmed.includes(snippet)) return trimmed;
      return `${trimmed} ${snippet}`;
    });
  };

  const handleSubmitVerdict = async () => {
    if (!caseId || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      await api.submitUserVerdict(caseId, flaggedIds, investigatorNote.trim());
      playFeedbackChime('complete');
      navigate(`/mission/${caseId}/results`);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Could not submit your verdict right now. Please try again.'
      );
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppShell
        title="Final Investigator Verdict"
        subtitle="Preparing candidate comparisons for your review..."
      >
        <div className="py-20 flex justify-center">
          <LoadingSpinner label="Assembling candidate cross-document comparisons..." />
        </div>
      </AppShell>
    );
  }

  if (error || !caseData) {
    return (
      <AppShell title="Verdict Unavailable" subtitle="Could not open this case dossier">
        <TactileCard accent="crimson" className="max-w-xl mx-auto p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">
            {error || 'Case data unavailable'}
          </h2>
          <TactileButton variant="primary" onClick={() => navigate('/dashboard')}>
            Back to Dashboard
          </TactileButton>
        </TactileCard>
      </AppShell>
    );
  }

  const candidateConflicts: ConflictFlag[] = caseData.conflicts || [];
  const isCleanCase = candidateConflicts.length === 0;

  return (
    <AppShell
      title="Lock In Your Verdict"
      subtitle={`${caseData.title} · Final Investigator Assessment`}
      rightSlot={
        <TactileButton
          variant="ghost"
          size="sm"
          onClick={() => {
            playFeedbackChime('click');
            navigate(`/mission/${caseId}`);
          }}
        >
          <span className="inline-flex items-center gap-1.5">
            <ArrowLeft className="w-4 h-4" />
            <span>Mission Map</span>
          </span>
        </TactileButton>
      }
    >
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Hero Climax Briefing Card */}
        <TactileCard accent="emerald" className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-600 border-b-4 border-emerald-800 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Award className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Final Review Checklist</span>
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                  Final Case Review — Confirm Leads
                </h2>
              </div>
            </div>

            <XpPill xp={verdictStepXp} />
          </div>

          <p className="text-sm sm:text-base text-slate-700 font-medium leading-relaxed bg-emerald-50/60 border border-emerald-200/80 rounded-2xl p-4">
            Check each discrepancy you want included in your final report. Leave unchecked
            if it looks harmless or already explained.
          </p>

          {!isCleanCase && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold text-slate-700">
                <ClipboardCheck className="w-4 h-4 text-indigo-600" />
                <span>
                  {flaggedIds.length} of {candidateConflicts.length}{' '}
                  {candidateConflicts.length === 1 ? 'lead' : 'leads'} flagged for
                  follow-up
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting || flaggedIds.length === candidateConflicts.length}
                  onClick={handleSelectAll}
                  className="px-3 py-1 rounded-full text-xs font-extrabold border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  disabled={submitting || flaggedIds.length === 0}
                  onClick={handleClearAll}
                  className="px-3 py-1 rounded-full text-xs font-extrabold border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </TactileCard>

        {/* Candidate Conflict Cards (Spoiler-Free: NO AI Confidence / Verdict Revealed Yet) OR Clean Case Card */}
        {isCleanCase ? (
          <TactileCard accent="emerald" className="p-6 sm:p-8 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-emerald-50 border-2 border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
              <ShieldCheck className="w-9 h-9" />
            </div>
            <div className="space-y-2 max-w-lg mx-auto">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Zero Candidate Clashes</span>
              </span>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                All records appear consistent — submit Clean Case Verdict
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Across all {caseData.documents.length} parsed files and{' '}
                {caseData.facts.length} extracted facts, no cross-document factual clashes
                require escalation. Add an optional note below and lock in your Clean Case
                Verdict!
              </p>
            </div>
          </TactileCard>
        ) : (
          <section className="space-y-4" aria-label="Candidate Discrepancies">
            {candidateConflicts.map((conflict) => {
              const isFlagged = flaggedIds.includes(conflict.conflict_id);
              const linkedStep = stepByConflictId.get(conflict.conflict_id);
              const isSourceAJson = isJsonLike(
                conflict.source_a.exact_quote,
                conflict.source_a.filename
              );
              const isSourceBJson = isJsonLike(
                conflict.source_b.exact_quote,
                conflict.source_b.filename
              );
              const comparisonValues = `${conflict.source_a.value} vs ${conflict.source_b.value}`;

              return (
                <div
                  key={conflict.conflict_id}
                  role="checkbox"
                  aria-checked={isFlagged}
                  tabIndex={0}
                  onClick={() => toggleConflictFlag(conflict.conflict_id)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      toggleConflictFlag(conflict.conflict_id);
                    }
                  }}
                  className={`rounded-2xl border-2 border-b-4 p-4 sm:p-5 transition-all duration-150 cursor-pointer select-none focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-400 min-w-0 ${
                    isFlagged
                      ? 'bg-indigo-50/45 border-indigo-500 border-b-indigo-600 ring-2 ring-indigo-500/15 shadow-md'
                      : 'bg-white border-slate-200 border-b-slate-300 hover:border-indigo-300 shadow-sm'
                  }`}
                >
                  {/* Human-Readable Title + Comparison Values + Toggle Status */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3.5 mb-3.5 border-b border-slate-200/80">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-xl border-2 flex items-center justify-center transition-colors shrink-0 mt-0.5 ${
                          isFlagged
                            ? 'bg-indigo-600 border-indigo-700 text-white'
                            : 'bg-white border-slate-300 text-transparent'
                        }`}
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                      </span>

                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                            {conflict.entity_label}
                          </h3>
                          <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg break-words">
                            {comparisonValues}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <ConflictBadge type={conflict.type} size="sm" />

                          {linkedStep && linkedStep.is_completed && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                              <History className="w-3 h-3" />
                              <span>Reviewed in Step {linkedStep.step_order}</span>
                            </span>
                          )}

                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 min-w-0">
                            <span className="truncate max-w-[140px]">
                              {conflict.source_a.filename}
                            </span>
                            <ArrowLeftRight className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate max-w-[140px]">
                              {conflict.source_b.filename}
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-extrabold px-3 py-1 rounded-full border transition-colors shrink-0 self-start ${
                        isFlagged
                          ? 'bg-indigo-600 text-white border-indigo-700'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {isFlagged ? 'Flag for Follow-Up' : 'Looks Benign / Skip'}
                    </span>
                  </div>

                  {/* Neutral Source A ↔ Source B Comparison Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Source A */}
                    <div className="rounded-xl bg-amber-50/50 border border-amber-200/80 p-3.5 space-y-2 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
                        <span className="inline-flex items-center gap-1 font-extrabold text-amber-900 truncate min-w-0">
                          <FileText className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span className="truncate">{conflict.source_a.filename}</span>
                        </span>
                        <span className="font-mono font-bold text-amber-800 bg-white px-2 py-0.5 rounded border border-amber-200 shrink-0">
                          {conflict.source_a.source_ref}
                        </span>
                      </div>

                      <div className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-200/80">
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Source A Value
                        </p>
                        <p className="text-sm font-extrabold text-slate-900 break-words">
                          {conflict.source_a.value}
                        </p>
                      </div>

                      {isSourceAJson ? (
                        <div onClick={(e) => e.stopPropagation()}>
                          <JsonViewer
                            content={conflict.source_a.exact_quote}
                            filename={conflict.source_a.filename}
                            maxHeightClass="max-h-40"
                          />
                        </div>
                      ) : (
                        <p className="text-xs text-slate-700 italic leading-relaxed break-words">
                          &ldquo;{conflict.source_a.exact_quote}&rdquo;
                        </p>
                      )}
                    </div>

                    {/* Source B */}
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-2 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11px] min-w-0">
                        <span className="inline-flex items-center gap-1 font-extrabold text-slate-800 truncate min-w-0">
                          <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span className="truncate">{conflict.source_b.filename}</span>
                        </span>
                        <span className="font-mono font-bold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200 shrink-0">
                          {conflict.source_b.source_ref}
                        </span>
                      </div>

                      <div className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200">
                        <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Source B Value
                        </p>
                        <p className="text-sm font-extrabold text-slate-900 break-words">
                          {conflict.source_b.value}
                        </p>
                      </div>

                      {isSourceBJson ? (
                        <div onClick={(e) => e.stopPropagation()}>
                          <JsonViewer
                            content={conflict.source_b.exact_quote}
                            filename={conflict.source_b.filename}
                            maxHeightClass="max-h-40"
                          />
                        </div>
                      ) : (
                        <p className="text-xs text-slate-700 leading-relaxed break-words">
                          &ldquo;{conflict.source_b.exact_quote}&rdquo;
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {/* Optional Investigator Note Textarea */}
        <TactileCard className="p-5 sm:p-6 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="investigator-note"
              className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2"
            >
              <Scale className="w-4 h-4 text-indigo-600" />
              <span>Investigator Note (Optional)</span>
            </label>
            <span className="text-xs font-semibold text-slate-400">
              Saved with case audit report
            </span>
          </div>

          <p className="text-xs text-slate-500">
            Note any follow-up questions, benign explanations (such as clock drift, unit
            definitions, or separate trips), or verification steps you recommend.
          </p>

          <textarea
            id="investigator-note"
            rows={3}
            value={investigatorNote}
            onChange={(e) => setInvestigatorNote(e.target.value)}
            placeholder="Recommend checking alarm panel clock sync before drawing conclusions."
            className="w-full rounded-2xl border-2 border-slate-200 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 bg-slate-50/70 focus:bg-white p-3.5 text-sm text-slate-800 placeholder:text-slate-400 outline-none transition-all resize-y"
          />

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-bold text-slate-400">Quick add:</span>
            {QUICK_NOTE_SUGGESTIONS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => handleAppendSuggestion(chip)}
                className="text-[11px] font-bold text-slate-600 hover:text-indigo-700 bg-slate-100 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 px-2.5 py-1 rounded-full transition-colors cursor-pointer text-left"
              >
                + {chip}
              </button>
            ))}
          </div>
        </TactileCard>

        {/* Ethical Guardrail Disclaimer */}
        <div className="space-y-2">
          <SimDisclaimerBanner compact />
          <p className="text-center text-xs font-bold text-slate-500">
            Reminder: Flag = lead for human review, never proof of wrongdoing.
          </p>
        </div>

        {submitError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs sm:text-sm font-semibold text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Submit Verdict & Reveal AI Comparison CTA */}
        <div className="pb-6">
          <TactileButton
            variant="emerald"
            size="lg"
            fullWidth
            disabled={submitting}
            onClick={() => void handleSubmitVerdict()}
          >
            <span className="inline-flex items-center justify-center gap-2">
              <span>
                {submitting
                  ? 'Submitting Verdict & Computing Agreement...'
                  : 'Submit Verdict & Reveal AI Comparison'}
              </span>
              <ArrowRight className="w-5 h-5" />
            </span>
          </TactileButton>
        </div>
      </div>
    </AppShell>
  );
}
