import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  FileCode,
  FileSpreadsheet,
  FileText,
  Hash,
  Image,
  Layers,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { CaseDetail, MissionStep, ParsedDocument } from '../types';
import { api } from '../lib/api';
import { playFeedbackChime } from '../lib/audio';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  ProgressBar,
  SimDisclaimerBanner,
  StatusPill,
  TactileButton,
  TactileCard,
  XpPill,
} from '../components/ui';
import { JsonViewer, isJsonLike } from '../components/JsonViewer';

const ROW_HEIGHT = 176;
const NODE_CENTER_Y_OFFSET = 56;
const X_ANCHORS_PCT = [50, 27, 50, 73];

function getNodeVisuals(nodeType: MissionStep['node_type']) {
  switch (nodeType) {
    case 'briefing':
      return {
        Icon: BookOpen,
        label: 'Case Briefing',
        circleClass:
          'bg-indigo-600 border-indigo-800 hover:bg-indigo-500 text-white shadow-indigo-900/15',
        pillBadgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        haloClass: 'ring-indigo-500/25',
      };
    case 'clue':
      return {
        Icon: Search,
        label: 'Evidence Clue',
        circleClass:
          'bg-gradient-to-br from-amber-500 to-rose-500 border-rose-800 hover:from-amber-400 hover:to-rose-400 text-white shadow-rose-900/15',
        pillBadgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        haloClass: 'ring-amber-500/25',
      };
    case 'trap':
      return {
        Icon: ShieldAlert,
        label: 'Control Check',
        circleClass:
          'bg-violet-600 border-violet-800 hover:bg-violet-500 text-white shadow-violet-900/15',
        pillBadgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
        haloClass: 'ring-violet-500/25',
      };
    case 'verdict':
      return {
        Icon: Award,
        label: 'Final Verdict',
        circleClass:
          'bg-emerald-600 border-emerald-800 hover:bg-emerald-500 text-white shadow-emerald-900/15',
        pillBadgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        haloClass: 'ring-emerald-500/25',
      };
  }
}

function getDocFormatVisuals(doc: ParsedDocument) {
  const ext = (doc.doc_type || doc.filename.split('.').pop() || 'txt')
    .replace(/^\./, '')
    .toLowerCase();

  if (ext === 'csv' || doc.doc_kind === 'tabular') {
    return {
      Icon: FileSpreadsheet,
      extLabel: `.${ext}`,
      badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
      iconWrapClass: 'bg-teal-50 text-teal-600 border-teal-200',
      kindLabel: 'Tabular Record',
    };
  }
  if (ext === 'json' || doc.doc_kind === 'system_log') {
    return {
      Icon: FileCode,
      extLabel: `.${ext}`,
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
      iconWrapClass: 'bg-slate-100 text-slate-700 border-slate-200',
      kindLabel: 'System Log',
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || doc.doc_kind === 'image_ocr') {
    return {
      Icon: Image,
      extLabel: `.${ext}`,
      badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
      iconWrapClass: 'bg-violet-50 text-violet-600 border-violet-200',
      kindLabel: 'Scanned Image',
    };
  }
  return {
    Icon: FileText,
    extLabel: `.${ext}`,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    iconWrapClass: 'bg-amber-50 text-amber-600 border-amber-200',
    kindLabel: doc.doc_kind === 'pdf_report' ? 'PDF Report' : 'Narrative Statement',
  };
}

export default function MissionMapPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();

  const [caseData, setCaseData] = useState<CaseDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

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
              : 'Unable to load this case mission. Please check your connection and try again.'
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

  const isStepDone = (step: MissionStep): boolean => {
    if (step.is_completed) return true;
    if (step.node_type === 'verdict' && caseData?.user_verdict?.submitted) return true;
    return false;
  };

  const completedCount = useMemo(
    () => sortedSteps.filter((step) => isStepDone(step)).length,
    [sortedSteps, caseData?.user_verdict?.submitted]
  );

  const activeStepIndex = useMemo(() => {
    const idx = sortedSteps.findIndex((step) => !isStepDone(step));
    return idx;
  }, [sortedSteps, caseData?.user_verdict?.submitted]);

  const earnedXp = useMemo(
    () =>
      sortedSteps.reduce(
        (sum, step) => sum + (isStepDone(step) ? step.xp_reward : 0),
        0
      ),
    [sortedSteps, caseData?.user_verdict?.submitted]
  );

  const totalMissionXp = useMemo(
    () => sortedSteps.reduce((sum, step) => sum + step.xp_reward, 0),
    [sortedSteps]
  );

  const handleOpenStep = (step: MissionStep) => {
    if (!caseId) return;
    playFeedbackChime('click');
    if (step.node_type === 'verdict') {
      navigate(`/mission/${caseId}/verdict`);
    } else {
      navigate(`/mission/${caseId}/step/${step.step_order}`);
    }
  };

  const handleSkipToResults = () => {
    if (!caseId) return;
    playFeedbackChime('click');
    navigate(`/mission/${caseId}/results`);
  };

  if (loading) {
    return (
      <AppShell
        title="Detective Mission Map"
        subtitle="Preparing your interactive evidence trail..."
      >
        <div className="py-20 flex justify-center">
          <LoadingSpinner label="Mapping clues and evidence files..." />
        </div>
      </AppShell>
    );
  }

  if (error || !caseData) {
    return (
      <AppShell title="Case Not Found" subtitle="We couldn't open this mission trail">
        <TactileCard accent="crimson" className="max-w-xl mx-auto p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            {error || 'Mission data is unavailable'}
          </h2>
          <p className="text-sm text-slate-600">
            Return to your Case Dashboard or upload a fresh evidence pack to generate a new
            detective trail.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <TactileButton variant="secondary" onClick={() => navigate('/dashboard')}>
              Back to Dashboard
            </TactileButton>
            <TactileButton variant="primary" onClick={() => navigate('/upload')}>
              Upload Evidence
            </TactileButton>
          </div>
        </TactileCard>
      </AppShell>
    );
  }

  const activeStep = activeStepIndex >= 0 ? sortedSteps[activeStepIndex] : null;
  const totalPathHeight = Math.max(220, sortedSteps.length * ROW_HEIGHT + 24);

  return (
    <AppShell
      title={caseData.title}
      subtitle={
        caseData.subtitle ||
        'Inspect each clue along the trail, test benign explanations, and lock in your verdict.'
      }
      rightSlot={
        <TactileButton variant="ghost" size="sm" onClick={handleSkipToResults}>
          <span className="inline-flex items-center gap-1.5">
            <span>Skip to AI Results</span>
            <ArrowRight className="w-4 h-4" />
          </span>
        </TactileButton>
      }
    >
      <div className="space-y-6">
        {/* Top Mission Summary Header Card */}
        <TactileCard accent="indigo" className="p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  <Compass className="w-3.5 h-3.5" />
                  <span>{caseData.difficulty} Mission</span>
                </span>
                <StatusPill status={caseData.status} />
                <XpPill xp={earnedXp} />
                <span className="text-xs font-semibold text-slate-500">
                  of {totalMissionXp} XP available
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                {caseData.title}
              </h2>

              {/* Dynamic Counts Pill Bar */}
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 text-slate-700 border border-slate-200">
                  <FileText className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{caseData.documents.length} files</span>
                </span>
                <span className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 text-slate-700 border border-slate-200">
                  <Search className="w-3.5 h-3.5 text-amber-600" />
                  <span>{sortedSteps.length} clues</span>
                </span>
                <span className="text-slate-300">·</span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 text-slate-700 border border-slate-200">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{caseData.facts.length} facts extracted</span>
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {activeStep ? (
                <TactileButton
                  variant={activeStep.node_type === 'verdict' ? 'emerald' : 'primary'}
                  size="md"
                  onClick={() => handleOpenStep(activeStep)}
                >
                  <span className="inline-flex items-center gap-2">
                    <span>
                      {completedCount === 0
                        ? 'Start Investigation'
                        : activeStep.node_type === 'verdict'
                        ? 'Lock In Verdict'
                        : `Continue Step ${activeStep.step_order}`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </TactileButton>
              ) : (
                <TactileButton variant="emerald" size="md" onClick={handleSkipToResults}>
                  <span className="inline-flex items-center gap-2">
                    <span>View AI Comparison</span>
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </TactileButton>
              )}

              <TactileButton variant="ghost" size="md" onClick={handleSkipToResults}>
                Skip to AI Results
              </TactileButton>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100">
            <ProgressBar
              value={completedCount}
              max={Math.max(1, sortedSteps.length)}
              color="emerald"
              label={`Investigation Completion (${completedCount} / ${sortedSteps.length} steps)`}
              showPercent
            />
          </div>
        </TactileCard>

        {/* Main 2-Column Layout: Winding Duolingo Node Path + Side/Bottom Evidence Dossier Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Winding Node Path Column */}
          <div className="lg:col-span-7 xl:col-span-8">
            <TactileCard className="p-5 sm:p-8 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-100">
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                    Evidence Trail
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500">
                    Tap any unlocked station along the trail to inspect source quotes and test your
                    instincts.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                    <span className="w-2 h-2 rounded-full bg-indigo-600" /> Briefing
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">
                    <span className="w-2 h-2 rounded-full bg-amber-500" /> Clue
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">
                    <span className="w-2 h-2 rounded-full bg-violet-600" /> Trap
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" /> Verdict
                  </span>
                </div>
              </div>

              {sortedSteps.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-600">
                    No interactive steps were generated for this case.
                  </p>
                  <TactileButton variant="primary" size="sm" onClick={handleSkipToResults}>
                    Open Full AI Audit Results
                  </TactileButton>
                </div>
              ) : (
                <div
                  className="relative mx-auto w-full max-w-[310px] sm:max-w-[390px] select-none my-4"
                  style={{ height: `${totalPathHeight}px` }}
                >
                  {/* Connecting Winding SVG Curve */}
                  <svg
                    viewBox={`0 0 400 ${totalPathHeight}`}
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    {sortedSteps.slice(0, -1).map((step, idx) => {
                      const pct1 = X_ANCHORS_PCT[idx % X_ANCHORS_PCT.length];
                      const pct2 = X_ANCHORS_PCT[(idx + 1) % X_ANCHORS_PCT.length];
                      const x1 = pct1 * 4;
                      const x2 = pct2 * 4;
                      const y1 = idx * ROW_HEIGHT + NODE_CENTER_Y_OFFSET;
                      const y2 = (idx + 1) * ROW_HEIGHT + NODE_CENTER_Y_OFFSET;
                      const midY = (y1 + y2) / 2;
                      const completed = isStepDone(step);

                      return (
                        <g key={`edge-${step.step_order}`}>
                          {/* Soft track shadow */}
                          <path
                            d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                            fill="none"
                            stroke="#E2E8F0"
                            strokeWidth="12"
                            strokeLinecap="round"
                          />
                          {/* Foreground solid emerald (completed) or dashed slate-indigo (upcoming) */}
                          <path
                            d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
                            fill="none"
                            stroke={completed ? '#10B981' : '#94A3B8'}
                            strokeWidth={completed ? '7' : '5'}
                            strokeDasharray={completed ? undefined : '9 9'}
                            strokeLinecap="round"
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Interactive Duolingo Winding Nodes */}
                  {sortedSteps.map((step, idx) => {
                    const pctX = X_ANCHORS_PCT[idx % X_ANCHORS_PCT.length];
                    const topY = idx * ROW_HEIGHT;
                    const completed = isStepDone(step);
                    const isActive = idx === activeStepIndex;
                    const visuals = getNodeVisuals(step.node_type);
                    const NodeIcon = visuals.Icon;

                    return (
                      <div
                        key={step.step_order}
                        style={{
                          top: `${topY}px`,
                          left: `${pctX}%`,
                        }}
                        className="absolute -translate-x-1/2 flex flex-col items-center z-10"
                      >
                        {/* Floating START badge on Active/Next node */}
                        {isActive && (
                          <div className=" -mt-6 mb-1.5 animate-bounce">
                            <div className="relative bg-white text-indigo-700 font-extrabold text-[11px] tracking-wider uppercase px-3 py-1 rounded-xl border-2 border-indigo-300 shadow-md whitespace-nowrap">
                              START
                              <span className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 w-2.5 h-2.5 bg-white border-r-2 border-b-2 border-indigo-300 rotate-45" />
                            </div>
                          </div>
                        )}

                        {/* Node Button + Pulsing Halo */}
                        <div className="relative flex items-center justify-center">
                          {isActive && (
                            <>
                              <span className="absolute inset-0 -m-2.5 rounded-full bg-indigo-400/25 animate-ping pointer-events-none" />
                              <span className="absolute inset-0 -m-2 rounded-full ring-4 ring-indigo-500/30 pointer-events-none" />
                            </>
                          )}
                          {completed && !isActive && (
                            <span className="absolute inset-0 -m-1.5 rounded-full ring-4 ring-emerald-200/80 pointer-events-none" />
                          )}

                          <button
                            type="button"
                            onClick={() => handleOpenStep(step)}
                            aria-label={`Step ${step.step_order}: ${step.title} (${visuals.label})`}
                            className={`relative w-20 h-20 rounded-full border-2 border-b-[6px] active:border-b-2 active:translate-y-1 transition-all duration-150 flex flex-col items-center justify-center shadow-lg cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-indigo-400 ${visuals.circleClass}`}
                          >
                            <NodeIcon className="w-8 h-8 stroke-[2.3]" />
                            <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-95 mt-0.5">
                              #{step.step_order}
                            </span>

                            {/* Completed Emerald Check Badge */}
                            {completed && (
                              <span
                                title="Step Completed"
                                className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-emerald-500 border-2 border-white text-white flex items-center justify-center shadow-md"
                              >
                                <Check className="w-4 h-4 stroke-[3]" />
                              </span>
                            )}
                          </button>
                        </div>

                        {/* Tactile Label Pill underneath node */}
                        <button
                          type="button"
                          onClick={() => handleOpenStep(step)}
                          className="mt-2 group max-w-[185px] sm:max-w-[205px] bg-white/95 hover:bg-white border border-slate-200 border-b-2 border-b-slate-300 rounded-xl px-2.5 py-1.5 shadow-sm text-center transition-all cursor-pointer"
                        >
                          <div className="flex items-center justify-center gap-1.5 mb-0.5">
                            <span
                              className={`text-[10px] font-extrabold uppercase tracking-wide px-1.5 py-0.5 rounded border ${visuals.pillBadgeClass}`}
                            >
                              {visuals.label}
                            </span>
                            {step.node_type === 'briefing' ? (
                              <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 rounded">
                                Intro
                              </span>
                            ) : completed ? (
                              <span className="text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 rounded">
                                +{step.xp_reward} XP
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-slate-500">
                                {step.xp_reward} XP
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-bold text-slate-800 group-hover:text-indigo-700 line-clamp-1">
                            {step.title}
                          </p>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </TactileCard>
          </div>

          {/* Side / Bottom Evidence Dossier Strip */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-4 lg:sticky lg:top-6">
            <TactileCard accent="amber" className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center">
                    <Layers className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      Evidence Dossier
                    </h3>
                    <p className="text-xs text-slate-500">
                      Peek at parsed source files & SHA-256 hashes anytime
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-slate-100 text-slate-700 border border-slate-200">
                  {caseData.documents.length}
                </span>
              </div>

              <div className="space-y-3">
                {caseData.documents.map((doc) => {
                  const fmt = getDocFormatVisuals(doc);
                  const DocIcon = fmt.Icon;
                  const isExpanded = expandedDocId === doc.doc_id;
                  const roleDisplay =
                    doc.author && doc.character_role
                      ? `${doc.author} · ${doc.character_role}`
                      : doc.author || doc.character_role || fmt.kindLabel;
                  const shortHash = doc.sha256 ? doc.sha256.slice(0, 10) : 'verified';

                  return (
                    <div
                      key={doc.doc_id}
                      className="rounded-2xl border border-slate-200 border-b-4 border-b-slate-300/70 bg-slate-50/70 overflow-hidden transition-all min-w-0"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playFeedbackChime('click');
                          setExpandedDocId(isExpanded ? null : doc.doc_id);
                        }}
                        className="w-full p-3.5 text-left hover:bg-white/80 transition-colors cursor-pointer"
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${fmt.iconWrapClass}`}
                          >
                            <DocIcon className="w-5 h-5" />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-extrabold text-slate-900 truncate">
                                {doc.filename}
                              </p>
                              <span
                                className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md border shrink-0 ${fmt.badgeClass}`}
                              >
                                {fmt.extLabel}
                              </span>
                            </div>

                            <p className="text-xs font-semibold text-slate-600 truncate">
                              {roleDisplay}
                            </p>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-white px-2 py-0.5 rounded-md border border-slate-200">
                                  {doc.segments.length}{' '}
                                  {doc.segments.length === 1 ? 'segment' : 'segments'}
                                </span>
                                <span
                                  title={`SHA-256: ${doc.sha256}`}
                                  className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 bg-white px-2 py-0.5 rounded-md border border-slate-200"
                                >
                                  <Hash className="w-3 h-3 text-slate-400" />
                                  {shortHash}
                                </span>
                              </div>

                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600">
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isExpanded ? 'Hide' : 'Peek'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </span>
                            </div>
                          </div>
                        </div>
                      </button>

                      {/* Expandable Parsed Segments / Full Pretty JSON Preview */}
                      {isExpanded && (() => {
                        const docExt = (doc.doc_type || doc.filename.split('.').pop() || '')
                          .replace(/^\./, '')
                          .toLowerCase();
                        const isJsonDoc =
                          docExt === 'json' || isJsonLike(doc.raw_text, doc.filename);

                        return (
                          <div className="border-t border-slate-200 bg-white p-3.5 space-y-2.5 min-w-0">
                            {doc.parse_warnings && doc.parse_warnings.length > 0 && (
                              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                                {doc.parse_warnings.map((warn, wIdx) => (
                                  <p key={wIdx} className="font-medium">
                                    ⚠️ {warn}
                                  </p>
                                ))}
                              </div>
                            )}

                            {isJsonDoc ? (
                              <JsonViewer
                                content={
                                  doc.raw_text || doc.segments.map((s) => s.text).join('\n')
                                }
                                filename={doc.filename}
                                maxHeightClass="max-h-64"
                              />
                            ) : (
                              <div className="space-y-2.5 max-h-72 overflow-y-auto">
                                {doc.segments.map((seg) => (
                                  <div
                                    key={seg.segment_id}
                                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded">
                                        {seg.ref}
                                      </span>
                                    </div>
                                    <p
                                      className={`text-xs leading-relaxed text-slate-700 break-words ${
                                        doc.doc_kind === 'tabular' || doc.doc_kind === 'system_log'
                                          ? 'font-mono text-[11px]'
                                          : ''
                                      }`}
                                    >
                                      {seg.text}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            </TactileCard>

            <SimDisclaimerBanner compact />
          </div>
        </div>
      </div>
    </AppShell>
  );
}
