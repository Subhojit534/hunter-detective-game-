import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Compass,
  Cpu,
  FileText,
  Lightbulb,
  Play,
  Quote,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { CaseDetail, JobProgressEvent } from '../types';
import { api } from '../lib/api';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  ProgressBar,
  SimDisclaimerBanner,
  StatusPill,
  TactileButton,
  TactileCard,
} from '../components/ui';

type PipelineStageKey =
  | 'parsing'
  | 'extracting'
  | 'detecting'
  | 'verifying'
  | 'building_mission';

type OverallStage = 'queued' | PipelineStageKey | 'completed' | 'error';

interface StageDefinition {
  key: PipelineStageKey;
  stepNumber: number;
  title: string;
  description: string;
  defaultProgress: number;
}

interface FeedLogEntry {
  id: string;
  stage: string;
  message: string;
  file?: string | null;
  timeLabel: string;
}

interface VerifiedFileItem {
  filename: string;
  docType?: string;
  sha256Short?: string;
}

const PIPELINE_STAGES: StageDefinition[] = [
  {
    key: 'parsing',
    stepNumber: 1,
    title: 'Multi-Format Parsing & SHA-256 Fingerprints',
    description:
      'Normalizing TXT, CSV, JSON, PDF, DOCX & image segments with cryptographic hashes',
    defaultProgress: 18,
  },
  {
    key: 'extracting',
    stepNumber: 2,
    title: 'Groq AI Parallel Fact Extraction',
    description:
      'Extracting structured dates, 24h timestamps, locations, quantities & sequence claims',
    defaultProgress: 42,
  },
  {
    key: 'detecting',
    stepNumber: 3,
    title: 'Entity Bucketing & Conflict Checking',
    description:
      'Grouping matching vehicles/batches while isolating unrelated entities & hedged estimates',
    defaultProgress: 66,
  },
  {
    key: 'verifying',
    stepNumber: 4,
    title: 'RapidFuzz Verbatim Quote Verification',
    description:
      'Anchoring every lead to verified verbatim quotes directly from your source documents',
    defaultProgress: 84,
  },
  {
    key: 'building_mission',
    stepNumber: 5,
    title: 'Building Your Custom Detective Path',
    description:
      'Crafting interactive briefing, clue comparisons, false-alarm traps & verdict steps',
    defaultProgress: 95,
  },
];

const DETECTIVE_TIPS: { title: string; body: string }[] = [
  {
    title: 'Hedged Estimates vs. Hard Timestamps',
    body: 'Phrases like "around 9:30 PM" carry natural human estimation leeway — comparing them to a 21:24 log is noted as benign rather than hard-flagged!',
  },
  {
    title: 'Check Regional Date Formats',
    body: 'On many shipping receipts, "12/11/2026" means 12 November 2026 (DD/MM/YYYY), not December 11. Always verify date conventions before calling a clash.',
  },
  {
    title: 'Entity Hygiene Prevents False Alarms',
    body: 'Two deliveries on the same night (like VAN-07 for Batch #W-403 vs. VAN-19 for Batch #W-402) belong to separate buckets and should never be conflated.',
  },
  {
    title: 'Verbatim Quotes Only',
    body: 'Every conflict card in Contradiction Hunter verifies its source snippet with RapidFuzz against the exact parsed segment and SHA-256 file fingerprint.',
  },
  {
    title: 'Leads Require Human Judgment',
    body: 'A discrepancy between two records can come from clock drift, gate rerouting, or clerical typos — treat every flag as an investigative lead, never proof of guilt.',
  },
];

const AUTO_REDIRECT_MS = 1200;

function formatNowTime(): string {
  const now = new Date();
  return now.toTimeString().slice(0, 8);
}

function isPipelineStageKey(val: string): val is PipelineStageKey {
  return PIPELINE_STAGES.some((s) => s.key === val);
}

function getStageIndex(stage: OverallStage, lastPipelineStage: PipelineStageKey): number {
  if (stage === 'completed') return PIPELINE_STAGES.length;
  if (stage === 'queued') return 0;
  const key = isPipelineStageKey(stage) ? stage : lastPipelineStage;
  const idx = PIPELINE_STAGES.findIndex((s) => s.key === key);
  return idx === -1 ? 0 : idx;
}

function renderStageIcon(key: PipelineStageKey, className: string) {
  switch (key) {
    case 'parsing':
      return <FileText className={className} />;
    case 'extracting':
      return <Cpu className={className} />;
    case 'detecting':
      return <Search className={className} />;
    case 'verifying':
      return <Quote className={className} />;
    case 'building_mission':
      return <Compass className={className} />;
  }
}

function getExtensionPill(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return 'DOC';
  const ext = filename.slice(idx + 1).toUpperCase();
  if (ext === 'JPEG' || ext === 'JPG' || ext === 'PNG') return 'IMG';
  if (ext === 'MD') return 'TXT';
  return ext.slice(0, 4);
}

export default function ProcessingPage() {
  const { caseId = '' } = useParams<{ caseId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const jobFromQuery = (searchParams.get('job') || '').trim();

  const [stage, setStage] = useState<OverallStage>('parsing');
  const [lastPipelineStage, setLastPipelineStage] =
    useState<PipelineStageKey>('parsing');
  const [progress, setProgress] = useState<number>(8);
  const [headlineMessage, setHeadlineMessage] = useState<string>(
    'Initializing multi-format evidence scanner...'
  );
  const [caseDetail, setCaseDetail] = useState<CaseDetail | null>(null);
  const [verifiedFiles, setVerifiedFiles] = useState<VerifiedFileItem[]>([]);
  const [feedLogs, setFeedLogs] = useState<FeedLogEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState<number>(0);

  // Rotating detective tips while scanning
  const [tipIndex, setTipIndex] = useState<number>(0);

  // Auto-redirect countdown on completion (1.2s)
  const [countdownLeftMs, setCountdownLeftMs] = useState<number>(AUTO_REDIRECT_MS);
  const [autoRedirectPaused, setAutoRedirectPaused] = useState<boolean>(false);

  const stageRef = useRef<OverallStage>('parsing');
  const logSeqRef = useRef<number>(1);
  const seenLogKeysRef = useRef<Set<string>>(new Set());

  const updateStage = useCallback((next: OverallStage) => {
    stageRef.current = next;
    setStage(next);
    if (isPipelineStageKey(next)) {
      setLastPipelineStage(next);
    }
  }, []);

  const appendLog = useCallback(
    (entryStage: string, message: string, file?: string | null) => {
      const trimmed = message.trim();
      if (!trimmed) return;
      const dedupeKey = `${entryStage}::${file || ''}::${trimmed}`;
      if (seenLogKeysRef.current.has(dedupeKey)) return;
      seenLogKeysRef.current.add(dedupeKey);

      const nextEntry: FeedLogEntry = {
        id: `log-${logSeqRef.current++}`,
        stage: entryStage,
        message: trimmed,
        file: file || null,
        timeLabel: formatNowTime(),
      };
      setFeedLogs((prev) => [...prev.slice(-29), nextEntry]);
    },
    []
  );

  const registerVerifiedFile = useCallback(
    (filename: string, docType?: string, sha256?: string) => {
      const clean = filename.trim();
      if (!clean) return;
      setVerifiedFiles((prev) => {
        const existingIdx = prev.findIndex(
          (item) => item.filename.toLowerCase() === clean.toLowerCase()
        );
        const shaShort = sha256 ? sha256.slice(0, 10) : undefined;
        if (existingIdx !== -1) {
          const current = prev[existingIdx];
          if (
            (shaShort && !current.sha256Short) ||
            (docType && !current.docType)
          ) {
            const copy = [...prev];
            copy[existingIdx] = {
              filename: current.filename,
              docType: docType || current.docType,
              sha256Short: shaShort || current.sha256Short,
            };
            return copy;
          }
          return prev;
        }
        return [
          ...prev,
          {
            filename: clean,
            docType,
            sha256Short: shaShort,
          },
        ];
      });
    },
    []
  );

  const hydrateFromCompletedCase = useCallback(
    (detail: CaseDetail, pauseAutoRedirect: boolean) => {
      setCaseDetail(detail);
      setErrorMessage(null);
      for (const doc of detail.documents || []) {
        registerVerifiedFile(doc.filename, doc.doc_type, doc.sha256);
      }
      setProgress(100);
      setHeadlineMessage(
        'Evidence scan complete! Your custom detective mission is ready.'
      );
      if (pauseAutoRedirect) {
        setAutoRedirectPaused(true);
      }
      appendLog(
        'completed',
        `Verified ${detail.documents?.length || 0} documents and built ${
          detail.mission_steps?.length || 0
        } detective mission steps.`
      );
      updateStage('completed');
    },
    [appendLog, registerVerifiedFile, updateStage]
  );

  // Rotate detective tips every 3.5s while scanning
  useEffect(() => {
    if (stage === 'completed' || stage === 'error') return;
    const timer = window.setInterval(() => {
      setTipIndex((prev) => (prev + 1) % DETECTIVE_TIPS.length);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [stage]);

  // Main SSE & case status coordinator
  useEffect(() => {
    if (!caseId) {
      setErrorMessage('Missing case ID in URL.');
      updateStage('error');
      return;
    }

    let cancelled = false;
    let unsubscribeStream: (() => void) | null = null;

    const redirectVisitKey = `ch_autoredirected_${caseId}_${jobFromQuery || 'direct'}`;
    const alreadyAutoRedirected =
      typeof window !== 'undefined' &&
      window.sessionStorage.getItem(redirectVisitKey) === '1';

    setErrorMessage(null);

    const startStreamSubscription = (activeJobId: string) => {
      if (cancelled || unsubscribeStream) return;

      appendLog('queued', `Connected to live job stream (${activeJobId})`);

      unsubscribeStream = api.subscribeJobStream(
        activeJobId,
        (ev: JobProgressEvent) => {
          if (cancelled) return;

          const evStage = String(ev.stage || 'parsing');
          if (typeof ev.progress === 'number' && !Number.isNaN(ev.progress)) {
            setProgress((prev) => Math.max(prev, Math.min(100, Math.round(ev.progress))));
          } else if (isPipelineStageKey(evStage)) {
            const def = PIPELINE_STAGES.find((s) => s.key === evStage);
            if (def) {
              setProgress((prev) => Math.max(prev, def.defaultProgress));
            }
          }

          if (ev.file) {
            registerVerifiedFile(ev.file);
          }

          if (ev.message) {
            setHeadlineMessage(ev.message);
            appendLog(evStage, ev.message, ev.file);
          }

          if (evStage === 'error') {
            const errDetail =
              ev.error || ev.message || 'An error occurred while analyzing documents.';
            setErrorMessage(errDetail);
            updateStage('error');
            return;
          }

          if (evStage === 'completed') {
            setProgress(100);
            setHeadlineMessage(
              ev.message || 'Evidence scan complete! Building mission launchpad...'
            );
            if (alreadyAutoRedirected) {
              setAutoRedirectPaused(true);
            }
            updateStage('completed');

            // Fetch final case details to display verified SHA-256 hashes & summary counts
            api
              .getCase(caseId)
              .then((finalDetail) => {
                if (cancelled) return;
                setCaseDetail(finalDetail);
                for (const doc of finalDetail.documents || []) {
                  registerVerifiedFile(doc.filename, doc.doc_type, doc.sha256);
                }
              })
              .catch(() => {
                // Non-fatal: navigation to mission still works cleanly
              });
            return;
          }

          if (isPipelineStageKey(evStage)) {
            updateStage(evStage);
          } else if (evStage === 'queued') {
            updateStage('queued');
          }
        },
        () => {
          if (cancelled || stageRef.current === 'completed') return;
          // Before surfacing an SSE error, check if the case actually completed (e.g. refresh after job expired from RAM)
          api
            .getCase(caseId)
            .then((latestCase) => {
              if (cancelled) return;
              if (latestCase.status === 'completed') {
                hydrateFromCompletedCase(latestCase, alreadyAutoRedirected);
              } else if (latestCase.status === 'error') {
                setErrorMessage(
                  latestCase.error_message ||
                    'The analysis pipeline encountered an error on this case.'
                );
                updateStage('error');
              } else {
                setErrorMessage(
                  'Lost live connection to the scanning stream. Click Retry to reconnect.'
                );
                updateStage('error');
              }
            })
            .catch((err) => {
              if (cancelled || stageRef.current === 'completed') return;
              setErrorMessage(
                err instanceof Error
                  ? err.message
                  : 'Unable to reach scanning server. Make sure the backend is running.'
              );
              updateStage('error');
            });
        }
      );
    };

    // Subscribe immediately if ?job= is in URL
    if (jobFromQuery) {
      startStreamSubscription(jobFromQuery);
    }

    // Fetch case details in parallel to support refreshes, preloaded cases, or missing ?job=
    api
      .getCase(caseId)
      .then((detail) => {
        if (cancelled) return;
        setCaseDetail(detail);
        for (const doc of detail.documents || []) {
          registerVerifiedFile(doc.filename, doc.doc_type, doc.sha256);
        }

        if (detail.status === 'completed') {
          // If there was no ?job= query param (direct visit / refresh) or we already redirected once, jump straight to Ready state
          if (!jobFromQuery || alreadyAutoRedirected) {
            if (unsubscribeStream) {
              unsubscribeStream();
              unsubscribeStream = null;
            }
            hydrateFromCompletedCase(detail, true);
          } else if (stageRef.current !== 'completed') {
            // Even with ?job=, ensure we cleanly reach completed if stream already closed
            hydrateFromCompletedCase(detail, false);
          }
          return;
        }

        if (detail.status === 'error') {
          setErrorMessage(
            detail.error_message || 'Pipeline failed while scanning case documents.'
          );
          updateStage('error');
          return;
        }

        // Case is still queued/processing — if URL didn't have ?job=, subscribe using detail.job_id
        if (!jobFromQuery && detail.job_id) {
          startStreamSubscription(detail.job_id);
        } else if (!jobFromQuery && !detail.job_id) {
          setErrorMessage(
            'No active scan job ID was found for this case. Try re-uploading your files.'
          );
          updateStage('error');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        // If ?job= is active, the background worker may still be creating/saving the initial case record
        if (!jobFromQuery) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Could not find case record. Please return to Upload and try again.'
          );
          updateStage('error');
        }
      });

    return () => {
      cancelled = true;
      if (unsubscribeStream) {
        unsubscribeStream();
      }
    };
  }, [
    appendLog,
    caseId,
    hydrateFromCompletedCase,
    jobFromQuery,
    registerVerifiedFile,
    retryCount,
    updateStage,
  ]);

  // 1.2s Auto-redirect countdown once stage === 'completed'
  useEffect(() => {
    if (stage !== 'completed' || autoRedirectPaused || !caseId) return;

    setCountdownLeftMs(AUTO_REDIRECT_MS);
    const redirectVisitKey = `ch_autoredirected_${caseId}_${jobFromQuery || 'direct'}`;
    const startedAt = Date.now();

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const remaining = Math.max(0, AUTO_REDIRECT_MS - elapsed);
      setCountdownLeftMs(remaining);

      if (remaining <= 0) {
        window.clearInterval(interval);
        try {
          window.sessionStorage.setItem(redirectVisitKey, '1');
        } catch {
          // Ignore storage quota errors
        }
        navigate(`/mission/${encodeURIComponent(caseId)}`);
      }
    }, 80);

    return () => window.clearInterval(interval);
  }, [autoRedirectPaused, caseId, jobFromQuery, navigate, stage]);

  const handleRetry = () => {
    seenLogKeysRef.current.clear();
    setFeedLogs([]);
    setProgress(8);
    setHeadlineMessage('Reconnecting to evidence verification pipeline...');
    updateStage('parsing');
    setRetryCount((prev) => prev + 1);
  };

  const handleGoToMission = () => {
    setAutoRedirectPaused(true);
    try {
      const redirectVisitKey = `ch_autoredirected_${caseId}_${jobFromQuery || 'direct'}`;
      window.sessionStorage.setItem(redirectVisitKey, '1');
    } catch {
      // Ignore
    }
    navigate(`/mission/${encodeURIComponent(caseId)}`);
  };

  const handleJumpToResults = () => {
    setAutoRedirectPaused(true);
    try {
      const redirectVisitKey = `ch_autoredirected_${caseId}_${jobFromQuery || 'direct'}`;
      window.sessionStorage.setItem(redirectVisitKey, '1');
    } catch {
      // Ignore
    }
    navigate(`/mission/${encodeURIComponent(caseId)}/results`);
  };

  const activeStageIndex = useMemo(
    () => getStageIndex(stage, lastPipelineStage),
    [lastPipelineStage, stage]
  );

  const currentTip = DETECTIVE_TIPS[tipIndex] || DETECTIVE_TIPS[0];

  const statusPillLabel =
    stage === 'completed'
      ? 'completed'
      : stage === 'error'
      ? 'error'
      : 'processing';

  return (
    <AppShell
      title="Scanning Evidence..."
      subtitle="Groq AI & verification pipeline running in real time"
      rightSlot={<StatusPill status={statusPillLabel} />}
    >
      <div className="space-y-6">
        {/* CELEBRATORY GREEN READY STATE ON COMPLETED */}
        {stage === 'completed' && (
          <TactileCard
            accent="emerald"
            className="p-6 sm:p-7 bg-emerald-50/70 border-emerald-300 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500 text-white border-b-4 border-emerald-700 flex items-center justify-center shrink-0 shadow-sm">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div>
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 border border-emerald-300 px-3 py-0.5 text-xs font-display font-extrabold text-emerald-800">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Mission Ready!</span>
                  </div>
                  <h2 className="mt-1.5 font-display font-extrabold text-xl sm:text-2xl text-slate-900">
                    {caseDetail?.title || 'Detective Mission Built & Verified'}
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    {caseDetail
                      ? `${caseDetail.documents.length} source ${
                          caseDetail.documents.length === 1 ? 'document' : 'documents'
                        } fingerprinted • ${
                          caseDetail.mission_steps.length
                        } interactive mission steps ready`
                      : 'All evidence sources fingerprinted and verbatim quotes verified.'}
                  </p>
                </div>
              </div>

              {!autoRedirectPaused ? (
                <div className="flex items-center gap-2.5 self-start sm:self-center rounded-xl bg-white/90 border border-emerald-200 px-3.5 py-2 text-xs">
                  <span className="font-mono font-bold text-emerald-700">
                    Launching in {(countdownLeftMs / 1000).toFixed(1)}s...
                  </span>
                  <button
                    type="button"
                    onClick={() => setAutoRedirectPaused(true)}
                    className="font-display font-bold text-slate-500 hover:text-slate-800 underline"
                  >
                    Stay here
                  </button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-xl bg-white/90 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Ready when you are
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
              <TactileButton
                variant="emerald"
                size="lg"
                onClick={handleGoToMission}
                className="flex-1"
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <Play className="w-5 h-5" />
                  <span>Start Detective Mission</span>
                  <ArrowRight className="w-5 h-5" />
                </span>
              </TactileButton>

              <TactileButton
                variant="secondary"
                size="lg"
                onClick={handleJumpToResults}
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <BarChart3 className="w-5 h-5 text-indigo-600" />
                  <span>Jump to AI Results</span>
                </span>
              </TactileButton>
            </div>
          </TactileCard>
        )}

        {/* ERROR RETRY STATE */}
        {stage === 'error' && (
          <TactileCard
            accent="crimson"
            className="p-6 bg-rose-50/70 border-rose-200 space-y-4"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 border border-rose-200 flex items-center justify-center shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="flex-1">
                <h2 className="font-display font-extrabold text-lg text-rose-950">
                  Evidence Scan Interrupted
                </h2>
                <p className="text-sm text-rose-800 mt-1">
                  {errorMessage ||
                    'We could not complete the live evidence stream for this case.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <TactileButton variant="primary" size="md" onClick={handleRetry}>
                <span className="inline-flex items-center gap-2">
                  <RefreshCw className="w-4 h-4" />
                  <span>Retry Live Scan</span>
                </span>
              </TactileButton>

              <TactileButton
                variant="secondary"
                size="md"
                onClick={() => navigate('/upload')}
              >
                <span className="inline-flex items-center gap-2">
                  <Upload className="w-4 h-4" />
                  <span>Back to Upload</span>
                </span>
              </TactileButton>
            </div>
          </TactileCard>
        )}

        {/* OVERALL PROGRESS HEADER CARD */}
        <TactileCard accent="indigo" className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                {caseDetail?.title || 'Live Forensic Pipeline'}
              </p>
              <h2 className="font-display font-extrabold text-lg text-slate-900 mt-0.5">
                {headlineMessage}
              </h2>
            </div>
            {stage !== 'completed' && stage !== 'error' && (
              <div className="shrink-0">
                <LoadingSpinner label="Streaming SSE" />
              </div>
            )}
          </div>

          <ProgressBar
            value={progress}
            max={100}
            color={stage === 'completed' ? 'emerald' : 'indigo'}
            label={
              stage === 'completed'
                ? 'All 5 verification stages complete'
                : `Stage ${Math.min(5, activeStageIndex + 1)} of 5`
            }
            showPercent
          />
        </TactileCard>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* 5-STAGE DUOLINGO-STYLE ANIMATED STEPPER */}
          <TactileCard className="lg:col-span-7 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-extrabold text-base text-slate-800">
                Verification Pipeline Stages
              </h3>
              <span className="text-xs font-mono text-slate-400">
                {stage === 'completed'
                  ? '5 / 5 DONE'
                  : `${Math.min(5, activeStageIndex + 1)} / 5`}
              </span>
            </div>

            <div className="space-y-3">
              {PIPELINE_STAGES.map((item, idx) => {
                const isDone = stage === 'completed' || activeStageIndex > idx;
                const isCurrent =
                  stage !== 'completed' &&
                  stage !== 'error' &&
                  activeStageIndex === idx;
                const isErroredHere =
                  stage === 'error' && activeStageIndex === idx;

                return (
                  <div
                    key={item.key}
                    className={`relative flex items-start gap-3.5 rounded-2xl border-2 p-3.5 sm:p-4 transition-all ${
                      isDone
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : isCurrent
                        ? 'border-indigo-400 bg-indigo-50/70 shadow-sm ring-4 ring-indigo-500/10'
                        : isErroredHere
                        ? 'border-rose-300 bg-rose-50/60'
                        : 'border-slate-200/80 bg-slate-50/50 opacity-70'
                    }`}
                  >
                    {/* Step Node Icon */}
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border-b-4 transition-all ${
                        isDone
                          ? 'bg-emerald-500 text-white border-emerald-700'
                          : isCurrent
                          ? 'bg-indigo-600 text-white border-indigo-800 animate-pulse'
                          : isErroredHere
                          ? 'bg-rose-500 text-white border-rose-700'
                          : 'bg-white text-slate-400 border-slate-200 border'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-5 h-5 stroke-[3]" />
                      ) : isErroredHere ? (
                        <AlertCircle className="w-5 h-5" />
                      ) : (
                        renderStageIcon(item.key, 'w-5 h-5')
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`font-display font-extrabold text-sm sm:text-base ${
                            isDone
                              ? 'text-emerald-950'
                              : isCurrent
                              ? 'text-indigo-950'
                              : isErroredHere
                              ? 'text-rose-950'
                              : 'text-slate-600'
                          }`}
                        >
                          {item.stepNumber}. {item.title}
                        </p>

                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-display font-extrabold ${
                            isDone
                              ? 'bg-emerald-100 text-emerald-800'
                              : isCurrent
                              ? 'bg-indigo-100 text-indigo-700'
                              : isErroredHere
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-slate-200/70 text-slate-500'
                          }`}
                        >
                          {isDone
                            ? 'Verified'
                            : isCurrent
                            ? 'Active'
                            : isErroredHere
                            ? 'Stopped'
                            : 'Queued'}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </TactileCard>

          {/* RIGHT COLUMN: FILES LIGHTING UP + LIVE EVENT LOG + DETECTIVE TIP */}
          <div className="lg:col-span-5 space-y-5">
            {/* Evidence Files Lighting Up Checklist */}
            <TactileCard className="p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-sm text-slate-800">
                  Evidence Files Verified
                </h3>
                <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[11px] font-mono font-bold">
                  {verifiedFiles.length} lit
                </span>
              </div>

              {verifiedFiles.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3.5 py-4 text-xs text-slate-500 text-center">
                  Waiting for first document segment &amp; SHA-256 hash...
                </div>
              ) : (
                <ul className="space-y-2">
                  {verifiedFiles.map((file) => (
                    <li
                      key={file.filename}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs transition-all"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span className="rounded-md bg-white border border-emerald-200 px-1.5 py-0.5 text-[10px] font-mono font-bold text-emerald-800 shrink-0">
                          {getExtensionPill(file.filename)}
                        </span>
                        <span className="font-semibold text-slate-800 truncate">
                          {file.filename}
                        </span>
                      </div>
                      {file.sha256Short && (
                        <span
                          title="SHA-256 fingerprint prefix"
                          className="font-mono text-[10px] text-slate-500 bg-white/80 px-1.5 py-0.5 rounded border border-slate-200 shrink-0"
                        >
                          #{file.sha256Short}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {/* Live Event Stream Feed */}
              <div className="pt-2">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Live SSE Event Feed
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {feedLogs.length} events
                  </span>
                </div>
                <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-900 p-3 space-y-1.5 font-mono text-[11px] text-slate-200">
                  {feedLogs.length === 0 ? (
                    <p className="text-slate-400">
                      [stream] Connecting to FastAPI SSE broker...
                    </p>
                  ) : (
                    feedLogs.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-start gap-2 leading-relaxed"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="text-slate-500 mr-1.5">
                            {entry.timeLabel}
                          </span>
                          <span className="text-indigo-300 font-semibold mr-1.5">
                            [{entry.stage}]
                          </span>
                          {entry.file && (
                            <span className="text-emerald-300 mr-1.5">
                              ({entry.file})
                            </span>
                          )}
                          <span className="text-slate-100 break-words">
                            {entry.message}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </TactileCard>

            {/* Rotating Friendly Detective Tip Card */}
            <TactileCard
              accent="amber"
              className="p-5 bg-amber-50/50 border-amber-200 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-amber-800">
                  <div className="w-7 h-7 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center">
                    <Lightbulb className="w-4 h-4 text-amber-600" />
                  </div>
                  <span className="font-display font-extrabold text-xs uppercase tracking-wide">
                    Detective Field Tip #{tipIndex + 1}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setTipIndex((prev) => (prev + 1) % DETECTIVE_TIPS.length)
                  }
                  className="text-xs font-display font-bold text-amber-700 hover:text-amber-900"
                >
                  Next tip →
                </button>
              </div>

              <div>
                <h4 className="font-display font-extrabold text-sm text-slate-900">
                  {currentTip.title}
                </h4>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  {currentTip.body}
                </p>
              </div>

              <div className="flex items-center gap-1.5 pt-0.5">
                {DETECTIVE_TIPS.map((tip, idx) => (
                  <button
                    key={tip.title}
                    type="button"
                    aria-label={`Show detective tip ${idx + 1}`}
                    onClick={() => setTipIndex(idx)}
                    className={`h-1.5 rounded-full transition-all ${
                      idx === tipIndex
                        ? 'w-6 bg-amber-500'
                        : 'w-2 bg-amber-200 hover:bg-amber-300'
                    }`}
                  />
                ))}
              </div>
            </TactileCard>
          </div>
        </div>

        <SimDisclaimerBanner compact />
      </div>
    </AppShell>
  );
}
