import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  FileCode,
  FileSpreadsheet,
  FileText,
  Layers,
  MessageSquareQuote,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CaseDetail,
  MissionStep,
  MissionStepExcerpt,
  ParsedDocument,
} from '../types';
import { api } from '../lib/api';
import { playFeedbackChime, playNarration, stopNarration } from '../lib/audio';
import {
  ConflictBadge,
  LoadingSpinner,
  ProgressBar,
  TactileButton,
  TactileCard,
  XpPill,
} from '../components/ui';
import { JsonViewer, isJsonLike } from '../components/JsonViewer';

interface StepFeedbackState {
  correct: boolean;
  xp_awarded: number;
  explanation: string;
}

function getStepTypeBadge(nodeType: MissionStep['node_type']) {
  switch (nodeType) {
    case 'briefing':
      return {
        Icon: BookOpen,
        label: 'Briefing',
        className: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      };
    case 'clue':
      return {
        Icon: Search,
        label: 'Evidence Clue',
        className: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'trap':
      return {
        Icon: ShieldAlert,
        label: 'Control Check',
        className: 'bg-violet-50 text-violet-700 border-violet-200',
      };
    case 'verdict':
      return {
        Icon: Award,
        label: 'Final Verdict',
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
  }
}

function isSystemOrTabularExcerpt(
  excerpt: MissionStepExcerpt,
  matchedDoc?: ParsedDocument
): boolean {
  if (
    matchedDoc &&
    (matchedDoc.doc_kind === 'tabular' || matchedDoc.doc_kind === 'system_log')
  ) {
    return true;
  }
  if (/\.(csv|json|log|tsv|xml)$/i.test(excerpt.filename)) {
    return true;
  }
  if (
    /(^row\s*\d|entry_id|record_id|system\s*log|gate\s*log|sensor|automated)/i.test(
      `${excerpt.ref} ${excerpt.speaker}`
    )
  ) {
    return true;
  }
  return false;
}

export default function MissionStepPage() {
  const { caseId, stepOrder } = useParams<{ caseId: string; stepOrder: string }>();
  const navigate = useNavigate();

  const numericStepOrder = Number(stepOrder || '1');

  const [caseData, setCaseData] = useState<CaseDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [startingBriefing, setStartingBriefing] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<StepFeedbackState | null>(null);

  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const speechTokenRef = useRef<number>(0);
  const pollTimerRef = useRef<number | null>(null);

  const clearSpeechPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const haltAudio = useCallback(() => {
    speechTokenRef.current += 1;
    clearSpeechPolling();
    stopNarration();
    setSpeakingId(null);
  }, [clearSpeechPolling]);

  // Stop narration on unmount and whenever step changes
  useEffect(() => {
    return () => {
      speechTokenRef.current += 1;
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      stopNarration();
    };
  }, [caseId, stepOrder]);

  // Reset interactive lesson state when stepOrder changes
  useEffect(() => {
    setSelectedOptionId(null);
    setSubmitting(false);
    setStartingBriefing(false);
    setSubmitError(null);
    setFeedback(null);
    setSpeakingId(null);
  }, [caseId, stepOrder]);

  // Load case payload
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
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load this mission clue. Please try again.'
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

  const sortedSteps = useMemo(() => {
    if (!caseData?.mission_steps) return [];
    return [...caseData.mission_steps].sort((a, b) => a.step_order - b.step_order);
  }, [caseData]);

  const currentStep = useMemo(
    () => sortedSteps.find((s) => s.step_order === numericStepOrder) || null,
    [sortedSteps, numericStepOrder]
  );

  const currentIndex = useMemo(
    () => sortedSteps.findIndex((s) => s.step_order === numericStepOrder),
    [sortedSteps, numericStepOrder]
  );

  // If a user navigates directly to a verdict step with no options or node_type === 'verdict', route cleanly to /verdict
  useEffect(() => {
    if (!loading && caseId && currentStep && currentStep.node_type === 'verdict') {
      navigate(`/mission/${caseId}/verdict`, { replace: true });
    }
  }, [loading, caseId, currentStep, navigate]);

  const linkedConflict = useMemo(() => {
    if (!caseData || !currentStep?.linked_conflict_id) return null;
    return (
      caseData.conflicts.find((c) => c.conflict_id === currentStep.linked_conflict_id) ||
      null
    );
  }, [caseData, currentStep]);

  const handleToggleNarration = useCallback(
    async (id: string, text: string, role?: string) => {
      if (!text.trim()) return;
      if (speakingId === id) {
        haltAudio();
        return;
      }

      haltAudio();
      const token = speechTokenRef.current + 1;
      speechTokenRef.current = token;
      setSpeakingId(id);

      try {
        await playNarration(text, role);
        if (speechTokenRef.current !== token) return;

        // If browser speechSynthesis is still actively speaking after promise returned, track until complete
        if (
          typeof window !== 'undefined' &&
          'speechSynthesis' in window &&
          window.speechSynthesis.speaking
        ) {
          let ticks = 0;
          pollTimerRef.current = window.setInterval(() => {
            ticks += 1;
            if (
              speechTokenRef.current !== token ||
              !window.speechSynthesis.speaking ||
              ticks > 120
            ) {
              clearSpeechPolling();
              if (speechTokenRef.current === token) {
                setSpeakingId(null);
              }
            }
          }, 250);
        } else {
          setSpeakingId(null);
        }
      } catch {
        if (speechTokenRef.current === token) {
          setSpeakingId(null);
        }
      }
    },
    [speakingId, haltAudio, clearSpeechPolling]
  );

  const handleSelectOption = useCallback(
    (optionId: string) => {
      if (submitting || feedback) return;
      playFeedbackChime('click');
      setSelectedOptionId(optionId);
      setSubmitError(null);
    },
    [submitting, feedback]
  );

  const handleCheckAnswer = useCallback(async () => {
    if (!caseId || !currentStep || !selectedOptionId || submitting || feedback) return;

    setSubmitting(true);
    setSubmitError(null);
    haltAudio();

    try {
      const res = await api.submitStepAnswer(
        caseId,
        currentStep.step_order,
        selectedOptionId
      );

      playFeedbackChime(res.correct ? 'success' : 'warn');
      setFeedback({
        correct: res.correct,
        xp_awarded: res.xp_awarded,
        explanation: res.explanation || currentStep.explanation,
      });

      // Keep local caseData step synchronized
      setCaseData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          mission_steps: prev.mission_steps.map((s) =>
            s.step_order === res.step.step_order ? res.step : s
          ),
        };
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Could not check your answer right now. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }, [caseId, currentStep, selectedOptionId, submitting, feedback, haltAudio]);

  const handleContinue = useCallback(() => {
    if (!caseId || !currentStep) return;
    haltAudio();
    playFeedbackChime('click');

    const nextStep = sortedSteps.find((s) => s.step_order > currentStep.step_order);
    if (nextStep && nextStep.node_type !== 'verdict') {
      navigate(`/mission/${caseId}/step/${nextStep.step_order}`);
    } else {
      navigate(`/mission/${caseId}/verdict`);
    }
  }, [caseId, currentStep, sortedSteps, haltAudio, navigate]);

  const handleStartInvestigation = useCallback(async () => {
    if (!caseId || !currentStep || startingBriefing) return;
    setStartingBriefing(true);
    haltAudio();
    playFeedbackChime('click');

    const startOptionId = currentStep.options[0]?.option_id ?? 'start';
    try {
      await api.submitStepAnswer(caseId, currentStep.step_order, startOptionId);
    } catch {
      // Silently proceed even if briefing was already recorded or network hiccuped
    }

    const nextStep = sortedSteps.find((s) => s.step_order > currentStep.step_order);
    if (nextStep && nextStep.node_type !== 'verdict') {
      navigate(`/mission/${caseId}/step/${nextStep.step_order}`);
    } else if (nextStep && nextStep.node_type === 'verdict') {
      navigate(`/mission/${caseId}/verdict`);
    } else {
      navigate(`/mission/${caseId}`);
    }
  }, [caseId, currentStep, startingBriefing, haltAudio, sortedSteps, navigate]);

  const handleCloseToMap = useCallback(() => {
    haltAudio();
    playFeedbackChime('click');
    if (caseId) {
      navigate(`/mission/${caseId}`);
    } else {
      navigate('/dashboard');
    }
  }, [caseId, haltAudio, navigate]);

  // Keyboard shortcuts: 1..9 or A..D to pick option; Enter to Check Answer or Continue
  useEffect(() => {
    if (!currentStep) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        handleCloseToMap();
        return;
      }

      if (currentStep.node_type === 'briefing') {
        if (e.key === 'Enter' && !startingBriefing) {
          e.preventDefault();
          void handleStartInvestigation();
        }
        return;
      }

      if (!feedback && !submitting) {
        const num = Number(e.key);
        if (num >= 1 && num <= currentStep.options.length) {
          e.preventDefault();
          handleSelectOption(currentStep.options[num - 1].option_id);
          return;
        }
        const upper = e.key.toUpperCase();
        const letterIdx = ['A', 'B', 'C', 'D'].indexOf(upper);
        if (letterIdx >= 0 && letterIdx < currentStep.options.length) {
          e.preventDefault();
          handleSelectOption(currentStep.options[letterIdx].option_id);
          return;
        }
        if (e.key === 'Enter' && selectedOptionId) {
          e.preventDefault();
          void handleCheckAnswer();
          return;
        }
      } else if (feedback && e.key === 'Enter') {
        e.preventDefault();
        handleContinue();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentStep,
    feedback,
    submitting,
    selectedOptionId,
    handleSelectOption,
    handleCheckAnswer,
    handleContinue,
    handleStartInvestigation,
    startingBriefing,
    handleCloseToMap,
  ]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F7FB] flex items-center justify-center p-6">
        <LoadingSpinner label="Opening clue dossier..." />
      </div>
    );
  }

  if (error || !caseData || !currentStep) {
    return (
      <div className="min-h-screen bg-[#F5F7FB] flex items-center justify-center p-4">
        <TactileCard accent="crimson" className="max-w-md w-full p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">
            {error || 'Mission step not found'}
          </h1>
          <p className="text-sm text-slate-600">
            We couldn&apos;t locate Step #{stepOrder} for this case. Jump back to the Mission
            Map to pick an active clue.
          </p>
          <TactileButton variant="primary" fullWidth onClick={handleCloseToMap}>
            Back to Mission Map
          </TactileButton>
        </TactileCard>
      </div>
    );
  }

  const totalSteps = Math.max(1, sortedSteps.length);
  const displayStepNumber = currentIndex >= 0 ? currentIndex + 1 : currentStep.step_order;
  const typeBadge = getStepTypeBadge(currentStep.node_type);
  const TypeIcon = typeBadge.Icon;
  const isBriefing = currentStep.node_type === 'briefing';
  const isStorySpeaking = speakingId === 'story';
  const nextStepObj = sortedSteps.find((s) => s.step_order > currentStep.step_order);
  const continueLabel =
    nextStepObj && nextStepObj.node_type !== 'verdict'
      ? `Continue to Step ${nextStepObj.step_order}`
      : 'Continue to Final Verdict';

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex flex-col">
      {/* Focused Duolingo Lesson Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={handleCloseToMap}
            aria-label="Close and return to Mission Map"
            title="Return to Mission Map (Esc)"
            className="w-10 h-10 rounded-xl border-2 border-slate-200 border-b-4 hover:bg-slate-50 active:border-b-2 active:translate-y-0.5 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-all shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5 stroke-[2.5]" />
          </button>

          <div className="flex-1 min-w-0">
            <ProgressBar
              value={displayStepNumber}
              max={totalSteps}
              color="emerald"
            />
          </div>

          <span className="text-xs font-extrabold text-slate-500 tabular-nums shrink-0">
            {displayStepNumber} / {totalSteps}
          </span>

          <span
            className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold border shrink-0 ${typeBadge.className}`}
          >
            <TypeIcon className="w-3.5 h-3.5" />
            <span>{typeBadge.label}</span>
          </span>

          {!isBriefing ? (
            <div className="shrink-0">
              <XpPill xp={currentStep.xp_reward} />
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
              Intro
            </span>
          )}
        </div>
      </header>

      {/* Main Centered Lesson Content */}
      <main
        className={`flex-1 w-full max-w-3xl mx-auto px-4 pt-6 ${
          isBriefing ? 'pb-12' : 'pb-48'
        } space-y-6`}
      >
        {/* Mobile Node Type Pill + Previously Completed Indicator */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex sm:hidden items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold border ${typeBadge.className}`}
            >
              <TypeIcon className="w-3.5 h-3.5" />
              <span>{typeBadge.label}</span>
            </span>
            <span className="text-xs font-bold text-slate-500">
              {caseData.title}
            </span>
          </div>

          {!isBriefing && currentStep.is_completed && !feedback && (
            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Completed previously</span>
            </span>
          )}
        </div>

        {isBriefing ? (
          /* Clean, Welcoming Case Briefing View (No Quiz Options / No XP Drawer) */
          <div className="space-y-6">
            <TactileCard accent="indigo" className="p-5 sm:p-7 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-600 border-b-4 border-indigo-800 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">
                      Case Briefing
                    </p>
                    <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 leading-snug">
                      {currentStep.title}
                    </h1>
                    {currentStep.subtitle && (
                      <p className="text-xs sm:text-sm font-medium text-slate-500">
                        {currentStep.subtitle}
                      </p>
                    )}
                  </div>
                </div>

                {/* Listen / Stop Voice Narration Button */}
                <button
                  type="button"
                  onClick={() =>
                    void handleToggleNarration(
                      'story',
                      currentStep.story_narration || currentStep.prompt,
                      'narrator'
                    )
                  }
                  className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border-2 border-b-4 active:border-b-2 active:translate-y-0.5 text-xs font-extrabold transition-all shrink-0 cursor-pointer ${
                    isStorySpeaking
                      ? 'bg-indigo-600 border-indigo-800 text-white'
                      : 'bg-indigo-50 border-indigo-200 hover:bg-indigo-100 text-indigo-700'
                  }`}
                >
                  {isStorySpeaking ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop</span>
                      <span className="inline-flex items-end gap-0.5 h-3.5 ml-0.5" aria-hidden="true">
                        <span className="w-1 h-2 bg-white rounded-full animate-bounce" />
                        <span
                          className="w-1 h-3.5 bg-white rounded-full animate-pulse"
                          style={{ animationDelay: '120ms' }}
                        />
                        <span
                          className="w-1 h-2.5 bg-white rounded-full animate-bounce"
                          style={{ animationDelay: '240ms' }}
                        />
                      </span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4" />
                      <span>Listen</span>
                    </>
                  )}
                </button>
              </div>

              {(currentStep.story_narration || currentStep.prompt) && (
                <div className="rounded-2xl bg-indigo-50/50 border border-indigo-100 p-4 sm:p-5 text-sm sm:text-base text-slate-700 leading-relaxed space-y-2">
                  {isStorySpeaking && (
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-600 uppercase tracking-wider">
                      <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                      <span>Voice Narration Active</span>
                    </div>
                  )}
                  <p>{currentStep.story_narration || currentStep.prompt}</p>
                </div>
              )}

              {/* Quick Case Stats Row */}
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 border border-slate-200">
                  <Layers className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    {caseData.documents.length}{' '}
                    {caseData.documents.length === 1 ? 'document' : 'documents'} uploaded
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200">
                  <Search className="w-3.5 h-3.5 text-amber-600" />
                  <span>
                    {Math.max(0, sortedSteps.filter((s) => s.node_type !== 'briefing').length)}{' '}
                    investigation steps ahead
                  </span>
                </span>
              </div>

              {/* Uploaded Documents Summary */}
              <section className="space-y-3 pt-2 border-t border-slate-100" aria-label="Case Evidence Files">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Evidence Files in This Case
                </h2>

                <div className="space-y-3">
                  {caseData.documents.map((doc) => {
                    const ext = (doc.doc_type || doc.filename.split('.').pop() || 'txt')
                      .replace(/^\./, '')
                      .toLowerCase();
                    const isJsonDoc =
                      ext === 'json' || isJsonLike(doc.raw_text, doc.filename);
                    const isCsvDoc = ext === 'csv' || doc.doc_kind === 'tabular';
                    const roleText =
                      doc.author && doc.character_role
                        ? `${doc.author} · ${doc.character_role}`
                        : doc.author || doc.character_role || 'Source Record';

                    return (
                      <div
                        key={doc.doc_id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5 min-w-0"
                      >
                        <div className="flex items-start justify-between gap-2.5 min-w-0">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                                isJsonDoc
                                  ? 'bg-slate-900 border-slate-700 text-sky-300'
                                  : isCsvDoc
                                  ? 'bg-teal-50 border-teal-200 text-teal-600'
                                  : 'bg-amber-50 border-amber-200 text-amber-600'
                              }`}
                            >
                              {isJsonDoc ? (
                                <FileCode className="w-4 h-4" />
                              ) : isCsvDoc ? (
                                <FileSpreadsheet className="w-4 h-4" />
                              ) : (
                                <FileText className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-extrabold text-slate-900 truncate">
                                {doc.filename}
                              </p>
                              <p className="text-xs font-medium text-slate-500 truncate">
                                {roleText} · {doc.segments.length}{' '}
                                {doc.segments.length === 1 ? 'excerpt' : 'excerpts'}
                              </p>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 shrink-0">
                            .{ext}
                          </span>
                        </div>

                        {isJsonDoc && (
                          <JsonViewer
                            content={
                              doc.raw_text || doc.segments.map((s) => s.text).join('\n')
                            }
                            filename={doc.filename}
                            maxHeightClass="max-h-48"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Highlighted Briefing Excerpts (if any non-JSON excerpts exist) */}
              {currentStep.excerpts &&
                currentStep.excerpts.some(
                  (ex) => !isJsonLike(ex.quote, ex.filename)
                ) && (
                  <section className="space-y-2.5 pt-2 border-t border-slate-100">
                    <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Key Opening Excerpts
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {currentStep.excerpts
                        .filter((ex) => !isJsonLike(ex.quote, ex.filename))
                        .map((ex, idx) => (
                          <div
                            key={`${ex.doc_id}-${ex.ref}-${idx}`}
                            className="rounded-xl border border-slate-200 bg-white p-3 space-y-1.5 min-w-0"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-bold text-slate-700 truncate">
                                {ex.filename}
                              </span>
                              <span className="font-mono font-semibold text-slate-500 shrink-0">
                                {ex.ref}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed line-clamp-3 break-words">
                              {ex.quote}
                            </p>
                          </div>
                        ))}
                    </div>
                  </section>
                )}

              <div className="pt-2">
                <TactileButton
                  variant="emerald"
                  size="lg"
                  fullWidth
                  disabled={startingBriefing}
                  onClick={() => void handleStartInvestigation()}
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <span>
                      {startingBriefing ? 'Opening First Clue...' : 'Start Investigation →'}
                    </span>
                  </span>
                </TactileButton>
              </div>
            </TactileCard>
          </div>
        ) : (
          <>
            {/* Character / Story Prompt Card with Voice Narration */}
            <TactileCard accent="indigo" className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              {/* Detective Character Mascot Badge */}
              <div className="w-12 h-12 rounded-2xl bg-indigo-600 border-b-4 border-indigo-800 text-white flex items-center justify-center shrink-0 shadow-sm">
                <TypeIcon className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-extrabold uppercase tracking-wider text-indigo-600">
                  {currentStep.subtitle || `Station #${currentStep.step_order}`}
                </p>
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 leading-snug">
                  {currentStep.title}
                </h1>
              </div>
            </div>

            {/* Listen / Stop Voice Narration Button + Animated Speaking Indicator */}
            <button
              type="button"
              onClick={() =>
                void handleToggleNarration(
                  'story',
                  currentStep.story_narration || currentStep.prompt,
                  'narrator'
                )
              }
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border-2 border-b-4 active:border-b-2 active:translate-y-0.5 text-xs font-extrabold transition-all shrink-0 cursor-pointer ${
                isStorySpeaking
                  ? 'bg-indigo-600 border-indigo-800 text-white'
                  : 'bg-indigo-50 border-indigo-200 hover:bg-indigo-100 text-indigo-700'
              }`}
            >
              {isStorySpeaking ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                  {/* Animated speaking waveform bars */}
                  <span className="inline-flex items-end gap-0.5 h-3.5 ml-0.5" aria-hidden="true">
                    <span className="w-1 h-2 bg-white rounded-full animate-bounce" />
                    <span
                      className="w-1 h-3.5 bg-white rounded-full animate-pulse"
                      style={{ animationDelay: '120ms' }}
                    />
                    <span
                      className="w-1 h-2.5 bg-white rounded-full animate-bounce"
                      style={{ animationDelay: '240ms' }}
                    />
                  </span>
                </>
              ) : (
                <>
                  <Volume2 className="w-4 h-4" />
                  <span>Listen</span>
                </>
              )}
            </button>
          </div>

          {/* Story Narration Bubble */}
          {currentStep.story_narration && (
            <div className="relative rounded-2xl bg-slate-50 border border-slate-200/90 p-4 text-sm text-slate-700 leading-relaxed">
              {isStorySpeaking && (
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-600 uppercase tracking-wider mb-1.5">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                  <span>Voice Narration Active</span>
                </div>
              )}
              <p>{currentStep.story_narration}</p>
            </div>
          )}

          {/* Core Question Prompt */}
          <div className="pt-1">
            <p className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
              {currentStep.prompt}
            </p>
          </div>
        </TactileCard>

        {/* Side-by-Side (desktop) / Stacked (mobile) Evidence Excerpt Cards */}
        {currentStep.excerpts && currentStep.excerpts.length > 0 && (
          <section className="space-y-3" aria-label="Source Evidence Excerpts">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Verbatim Source Excerpts ({currentStep.excerpts.length})
              </h2>
              <span className="text-[11px] font-semibold text-slate-400">
                Compare exact citations side-by-side
              </span>
            </div>

            <div
              className={`grid grid-cols-1 ${
                currentStep.excerpts.length > 1 ? 'md:grid-cols-2' : ''
              } gap-4`}
            >
              {currentStep.excerpts.map((excerpt, idx) => {
                const matchedDoc = caseData.documents.find(
                  (d) =>
                    d.doc_id === excerpt.doc_id || d.filename === excerpt.filename
                );
                const isSystemRecord = isSystemOrTabularExcerpt(excerpt, matchedDoc);
                const isJsonExcerpt = isJsonLike(excerpt.quote, excerpt.filename);
                const excerptAudioId = `excerpt-${idx}`;
                const isQuoteSpeaking = speakingId === excerptAudioId;

                return (
                  <div
                    key={`${excerpt.doc_id}-${excerpt.ref}-${idx}`}
                    className={`rounded-2xl border-2 border-b-4 overflow-hidden flex flex-col shadow-sm min-w-0 ${
                      isSystemRecord || isJsonExcerpt
                        ? 'bg-white border-slate-300 border-b-slate-400/80'
                        : 'bg-white border-amber-200 border-b-amber-300/90'
                    }`}
                  >
                    {/* Distinct Header: Warm Amber/Cream for Human Statements vs Cool Slate for System/CSV/Log */}
                    <div
                      className={`px-4 py-3 border-b flex items-start justify-between gap-2 ${
                        isSystemRecord
                          ? 'bg-slate-100/90 border-slate-200'
                          : 'bg-amber-50/90 border-amber-200/80'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          {isSystemRecord ? (
                            <Terminal className="w-4 h-4 text-slate-600 shrink-0" />
                          ) : (
                            <MessageSquareQuote className="w-4 h-4 text-amber-700 shrink-0" />
                          )}
                          <span
                            className={`text-xs font-extrabold truncate ${
                              isSystemRecord ? 'text-slate-800' : 'text-amber-950'
                            }`}
                          >
                            {excerpt.speaker ||
                              (isSystemRecord ? 'System Record' : 'Witness Statement')}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-600 truncate max-w-[190px]">
                            { isSystemRecord ? (
                              <FileCode className="w-3 h-3 text-slate-500 shrink-0" />
                            ) : (
                              <FileText className="w-3 h-3 text-amber-600 shrink-0" />
                            )}
                            <span className="truncate">{excerpt.filename}</span>
                          </span>
                          <span
                            className={`font-mono font-bold px-2 py-0.5 rounded-md border ${
                              isSystemRecord
                                ? 'bg-white text-slate-700 border-slate-300'
                                : 'bg-white text-amber-800 border-amber-200'
                            }`}
                          >
                            {excerpt.ref}
                          </span>
                        </div>
                      </div>

                      {/* Subtle Play Quote Icon Button */}
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggleNarration(
                            excerptAudioId,
                            excerpt.quote,
                            isSystemRecord ? 'system' : excerpt.speaker
                          )
                        }
                        title={isQuoteSpeaking ? 'Stop quote audio' : 'Play verbatim quote'}
                        aria-label={
                          isQuoteSpeaking
                            ? `Stop reading quote from ${excerpt.filename}`
                            : `Play quote from ${excerpt.filename}`
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition-all shrink-0 cursor-pointer ${
                          isQuoteSpeaking
                            ? 'bg-indigo-600 border-indigo-700 text-white'
                            : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700 shadow-sm'
                        }`}
                      >
                        {isQuoteSpeaking ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Play Quote</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Verbatim Quote Body */}
                    <div className="p-4 flex-1 flex flex-col justify-between gap-2 min-w-0">
                      {isJsonExcerpt ? (
                        <JsonViewer
                          content={excerpt.quote}
                          filename={excerpt.filename}
                          maxHeightClass="max-h-48"
                        />
                      ) : isSystemRecord ? (
                        <div className="rounded-xl bg-slate-900/[0.04] border border-slate-200/90 p-3.5 font-mono text-xs sm:text-[13px] text-slate-800 leading-relaxed break-words">
                          {excerpt.quote}
                        </div>
                      ) : (
                        <blockquote className="rounded-r-xl bg-amber-50/45 border-l-4 border-amber-400 p-3.5 text-sm text-slate-800 italic leading-relaxed">
                          &ldquo;{excerpt.quote}&rdquo;
                        </blockquote>
                      )}

                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 pt-1">
                        <span>
                          {isJsonExcerpt
                            ? 'JSON System Log'
                            : isSystemRecord
                            ? 'Structured Log / CSV Record'
                            : 'Human Narrative Statement'}
                        </span>
                        <span>Verbatim Citation</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Tactile Multiple-Choice Cards */}
        <section className="space-y-3" aria-label="Answer Choices">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Choose Your Assessment
            </h2>
            <span className="hidden sm:inline text-[11px] font-semibold text-slate-400">
              Tip: Press 1–{currentStep.options.length} to select, Enter to submit
            </span>
          </div>

          <div className="space-y-3">
            {currentStep.options.map((option, idx) => {
              const isSelected = selectedOptionId === option.option_id;
              const isLocked = Boolean(feedback);
              const keyLetter = String.fromCharCode(65 + idx);

              // Post-submission visual state
              let cardStyle =
                'bg-white border-slate-200 border-b-slate-300 hover:border-indigo-300 hover:bg-indigo-50/20 text-slate-800';
              let badgeStyle = 'bg-slate-100 text-slate-600 border-slate-200';

              if (!isLocked && isSelected) {
                cardStyle =
                  'bg-indigo-50/80 border-indigo-500 border-b-indigo-600 text-indigo-950 ring-2 ring-indigo-500/20';
                badgeStyle = 'bg-indigo-600 text-white border-indigo-700';
              } else if (isLocked && isSelected && feedback?.correct) {
                cardStyle =
                  'bg-emerald-50 border-emerald-500 border-b-emerald-600 text-emerald-950 ring-2 ring-emerald-500/20';
                badgeStyle = 'bg-emerald-600 text-white border-emerald-700';
              } else if (isLocked && isSelected && !feedback?.correct) {
                cardStyle =
                  'bg-amber-50 border-amber-500 border-b-amber-600 text-amber-950 ring-2 ring-amber-500/20';
                badgeStyle = 'bg-amber-500 text-white border-amber-600';
              } else if (isLocked && !isSelected && option.is_correct) {
                cardStyle =
                  'bg-emerald-50/50 border-emerald-300 border-b-emerald-400 text-emerald-900';
                badgeStyle = 'bg-emerald-100 text-emerald-800 border-emerald-300';
              } else if (isLocked) {
                cardStyle = 'bg-white/70 border-slate-200 text-slate-500 opacity-75';
              }

              return (
                <button
                  key={option.option_id}
                  type="button"
                  disabled={isLocked || submitting}
                  onClick={() => handleSelectOption(option.option_id)}
                  className={`w-full text-left rounded-2xl border-2 border-b-4 p-4 sm:p-5 transition-all duration-150 flex items-start gap-3.5 ${
                    !isLocked
                      ? 'active:border-b-2 active:translate-y-0.5 cursor-pointer'
                      : 'cursor-default'
                  } ${cardStyle}`}
                >
                  <span
                    className={`w-8 h-8 rounded-xl border text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 transition-colors ${badgeStyle}`}
                  >
                    {isLocked && isSelected && feedback?.correct ? (
                      <Check className="w-4 h-4 stroke-[3]" />
                    ) : (
                      keyLetter
                    )}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm sm:text-base font-bold leading-snug">
                      {option.label}
                    </p>
                    {option.sublabel && (
                      <p className="text-xs sm:text-sm text-slate-500 font-medium leading-relaxed">
                        {option.sublabel}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {submitError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}
        </section>
          </>
        )}
      </main>

      {/* Bottom Sticky Action Bar OR Duolingo Slide-Up Feedback Drawer (quiz steps only) */}
      {isBriefing ? null : !feedback ? (
        <footer className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t-2 border-slate-200">
          <div className="max-w-3xl mx-auto px-4 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs font-semibold text-slate-500 hidden sm:block">
              {selectedOptionId
                ? 'Ready to verify against the parsed evidence citations.'
                : 'Select an option above to check your finding.'}
            </p>
            <div className="w-full sm:w-auto sm:min-w-[220px]">
              <TactileButton
                variant="primary"
                size="lg"
                fullWidth
                disabled={!selectedOptionId || submitting}
                onClick={() => void handleCheckAnswer()}
              >
                {submitting ? 'Checking Clue...' : 'Check Answer'}
              </TactileButton>
            </div>
          </div>
        </footer>
      ) : (
        <aside
          aria-live="polite"
          className={`fixed bottom-0 inset-x-0 z-40 border-t-4 shadow-2xl transition-all duration-200 ${
            feedback.correct
              ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
              : 'bg-amber-50 border-amber-500 text-amber-950'
          }`}
        >
          <div className="max-w-3xl mx-auto px-4 py-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border-2 ${
                    feedback.correct
                      ? 'bg-emerald-500 border-emerald-600 text-white'
                      : 'bg-amber-500 border-amber-600 text-white'
                  }`}
                >
                  {feedback.correct ? (
                    <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
                  ) : (
                    <AlertTriangle className="w-6 h-6 stroke-[2.5]" />
                  )}
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base sm:text-lg font-extrabold">
                      {feedback.correct
                        ? 'Spot-On Detective Work!'
                        : 'Let’s Review the Evidence Citations'}
                    </h3>
                    {linkedConflict && (
                      <ConflictBadge type={linkedConflict.type} size="sm" />
                    )}
                  </div>
                  <p className="text-xs font-semibold opacity-80">
                    Flag = lead for human review, never automatic proof of wrongdoing.
                  </p>
                </div>
              </div>

              {/* Earned +XP Badge */}
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border shadow-sm ${
                  feedback.correct
                    ? 'bg-white text-emerald-700 border-emerald-300'
                    : 'bg-white text-amber-800 border-amber-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {feedback.xp_awarded > 0
                    ? `+${feedback.xp_awarded} XP Earned!`
                    : `Reviewed · ${currentStep.xp_reward} XP`}
                </span>
              </div>
            </div>

            {/* Explanation (including benign possibilities & ethical reminder) */}
            {feedback.explanation && (
              <div
                className={`rounded-2xl p-3.5 text-xs sm:text-sm leading-relaxed border ${
                  feedback.correct
                    ? 'bg-white/85 border-emerald-200 text-slate-800'
                    : 'bg-white/85 border-amber-200 text-slate-800'
                }`}
              >
                {feedback.explanation}
              </div>
            )}

            <div className="flex justify-end">
              <div className="w-full sm:w-auto sm:min-w-[250px]">
                <TactileButton
                  variant={feedback.correct ? 'emerald' : 'amber'}
                  size="lg"
                  fullWidth
                  onClick={handleContinue}
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <span>{continueLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </TactileButton>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
