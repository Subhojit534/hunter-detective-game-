import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Check,
  ChevronRight,
  Files,
  Flame,
  GraduationCap,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCircle2,
} from 'lucide-react';
import { CaseSummaryItem, UserProfile } from '../types';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  ProgressBar,
  TactileButton,
  TactileCard,
} from '../components/ui';

const STUDY_LESSONS_TOTAL = 5;
const XP_PER_LEVEL = 250;

const FORMAT_DOT_COLORS: Record<string, string> = {
  TXT: 'bg-sky-500',
  CSV: 'bg-emerald-500',
  JSON: 'bg-violet-500',
  PDF: 'bg-rose-500',
  MD: 'bg-indigo-500',
  EML: 'bg-amber-500',
  LOG: 'bg-slate-500',
  IMG: 'bg-pink-500',
  OCR: 'bg-orange-500',
};

function formatDocTypeTag(raw: string): string {
  const cleaned = raw.trim().replace(/^\./, '').toUpperCase();
  if (!cleaned) return 'DOC';
  const aliasMap: Record<string, string> = {
    NARRATIVE: 'TXT',
    TABULAR: 'CSV',
    SYSTEM_LOG: 'LOG',
    PDF_REPORT: 'PDF',
    IMAGE_OCR: 'OCR',
    EMAIL: 'EML',
    MARKDOWN: 'MD',
    TEXT: 'TXT',
  };
  return aliasMap[cleaned] || cleaned.slice(0, 4);
}

function getDifficultyStyle(difficulty: CaseSummaryItem['difficulty']): {
  stripe: string;
  badge: string;
} {
  if (difficulty === 'Beginner') {
    return {
      stripe: 'border-l-4 border-l-emerald-400',
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  if (difficulty === 'Intermediate') {
    return {
      stripe: 'border-l-4 border-l-indigo-500',
      badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    };
  }
  return {
    stripe: 'border-l-4 border-l-violet-500',
    badge: 'bg-violet-50 text-violet-700 border-violet-200',
  };
}

function getCaseRoute(item: CaseSummaryItem): string {
  const isScanning = item.status === 'queued' || item.status === 'processing';
  const isDone =
    item.status === 'completed' &&
    item.steps_total > 0 &&
    item.steps_completed >= item.steps_total;

  if (isScanning) {
    const q = item.job_id ? `?job=${encodeURIComponent(item.job_id)}` : '';
    return `/processing/${item.case_id}${q}`;
  }
  if (isDone) {
    return `/mission/${item.case_id}/results`;
  }
  return `/mission/${item.case_id}`;
}

function StudyProgressRing({
  completed,
  total,
}: {
  completed: number;
  total: number;
}) {
  const safeTotal = Math.max(1, total);
  const clamped = Math.min(safeTotal, Math.max(0, completed));
  const size = 84;
  const strokeWidth = 9;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const progressRatio = clamped / safeTotal;
  const offset = circumference * (1 - progressRatio);

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      aria-label={`Study progress ${clamped} of ${safeTotal} lessons`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#f59e0b"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-display font-black text-lg text-slate-900">
          {clamped}/{safeTotal}
        </span>
        <span className="text-[10px] font-bold text-slate-400 mt-0.5">
          lessons
        </span>
      </div>
    </div>
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [cases, setCases] = useState<CaseSummaryItem[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);

  const loadHubData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);

      const [casesData, profileData] = await Promise.all([
        api.listCases(),
        api.getProfile(),
      ]);

      setCases(Array.isArray(casesData) ? casesData : []);
      setProfile(profileData);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not reach the backend server.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadHubData(false);
  }, [loadHubData]);

  const handleLoadStarterCase = async () => {
    try {
      setLoadingSample(true);
      setErrorMsg(null);
      const res = await api.loadSampleCase('warehouse');
      const query = res.job_id ? `?job=${encodeURIComponent(res.job_id)}` : '';
      navigate(`/processing/${res.case_id}${query}`);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to launch sample mission.';
      setErrorMsg(msg);
      setLoadingSample(false);
    }
  };

  const xp = profile?.xp ?? 0;
  const level = profile?.level ?? Math.max(1, 1 + Math.floor(xp / XP_PER_LEVEL));
  const xpInLevel = xp % XP_PER_LEVEL;
  const xpToNextLevel = XP_PER_LEVEL - xpInLevel;
  const levelPercent = Math.min(100, Math.round((xpInLevel / XP_PER_LEVEL) * 100));
  const rankTitle = profile?.rank_title ?? 'Junior Sleuth';
  const streakCount = profile?.streak_count ?? 1;
  const displayName = profile?.display_name || user?.name || 'Investigator';
  const firstName = displayName.split(' ')[0] || displayName;
  const studyCompleted = Math.min(
    STUDY_LESSONS_TOTAL,
    Math.max(0, profile?.study_completed ?? 0)
  );
  const studyRemaining = Math.max(0, STUDY_LESSONS_TOTAL - studyCompleted);
  const accuracyRate = Math.round(profile?.accuracy_rate ?? 0);

  const { totalConflicts, completedCount, upNextCase } = useMemo(() => {
    let conflicts = 0;
    let done = 0;
    let nextActive: CaseSummaryItem | null = null;
    let nextScanning: CaseSummaryItem | null = null;

    for (const item of cases) {
      conflicts += item.conflicts_count || 0;
      const isScanning = item.status === 'queued' || item.status === 'processing';
      const isDone =
        item.status === 'completed' &&
        item.steps_total > 0 &&
        item.steps_completed >= item.steps_total;

      if (isDone) {
        done += 1;
      } else if (isScanning && !nextScanning) {
        nextScanning = item;
      } else if (!isScanning && item.status !== 'error' && !nextActive) {
        nextActive = item;
      }
    }

    return {
      totalConflicts: conflicts,
      completedCount: done,
      upNextCase: nextActive || nextScanning,
    };
  }, [cases]);

  const isUpNextScanning =
    upNextCase?.status === 'queued' || upNextCase?.status === 'processing';

  return (
    <AppShell>
      <div className="max-w-5xl mx-auto lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
        {/* Main Column */}
        <div className="lg:col-span-8 space-y-4 sm:space-y-5 min-w-0">
          {/* Vibrant Tactile Hero Player Banner */}
          <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 to-indigo-700 text-white p-5 sm:p-6 shadow-lg shadow-indigo-600/20 border border-indigo-500/30 border-b-4 border-b-indigo-800">
            {/* Decorative backdrop orbs & subtle dot pattern */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-14 -right-12 w-48 h-48 rounded-full bg-indigo-400/25 blur-2xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-16 -left-10 w-44 h-44 rounded-full bg-white/10 blur-2xl"
            />
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.14]"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <pattern
                  id="heroDotPattern"
                  x="0"
                  y="0"
                  width="22"
                  height="22"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="2" cy="2" r="1.4" fill="white" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#heroDotPattern)" />
            </svg>
            <svg
              aria-hidden="true"
              className="pointer-events-none hidden sm:block absolute right-6 top-5 w-28 h-28 text-white/10"
              viewBox="0 0 120 120"
              fill="none"
            >
              <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="2" strokeDasharray="6 6" />
              <circle cx="60" cy="60" r="30" stroke="currentColor" strokeWidth="2" />
            </svg>

            <div className="relative z-10 space-y-4">
              {/* Top Badge + Frosted Metric Pills */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 backdrop-blur-sm border border-white/25 text-[11px] font-display font-extrabold tracking-tight text-white shadow-sm">
                  <Award className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span className="truncate">
                    Level {level} · {rankTitle}
                  </span>
                </span>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/15 backdrop-blur-sm border border-white/25 font-display font-extrabold text-xs text-white whitespace-nowrap">
                    <Flame className="w-3.5 h-3.5 text-orange-300 fill-orange-400" />
                    <span>{streakCount}d</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/15 backdrop-blur-sm border border-white/25 font-display font-extrabold text-xs text-white whitespace-nowrap">
                    <Sparkles className="w-3.5 h-3.5 text-amber-200 fill-amber-300" />
                    <span>{xp.toLocaleString()}</span>
                    <span className="hidden sm:inline text-indigo-100 font-bold">
                      XP
                    </span>
                  </span>
                </div>
              </div>

              {/* Greeting */}
              <div className="min-w-0">
                <h1 className="font-display font-black text-2xl sm:text-3xl leading-tight tracking-tight text-white truncate">
                  Hey, {firstName}!
                </h1>
                <p className="text-xs sm:text-sm font-medium text-indigo-100/95 mt-0.5">
                  Pick a case or scan new documents.
                </p>
              </div>

              {/* Level Progress Bar */}
              <div className="rounded-2xl bg-indigo-800/40 border border-white/15 px-3.5 py-2.5 space-y-1.5 backdrop-blur-sm">
                <div className="flex items-center justify-between gap-2 text-[11px] font-display font-bold">
                  <span className="text-indigo-100 truncate">
                    Level {level} Progress
                  </span>
                  <span className="font-mono text-indigo-100 shrink-0">
                    {xpToNextLevel} XP to Level {level + 1}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={levelPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="w-full h-2.5 rounded-full bg-indigo-950/35 p-0.5 overflow-hidden"
                >
                  <div
                    className="h-full rounded-full bg-emerald-400 transition-all duration-500 ease-out"
                    style={{ width: `${Math.max(4, levelPercent)}%` }}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 2-Up Tactile Action Tiles */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() => navigate('/upload')}
              className="group relative overflow-hidden flex items-center gap-2.5 sm:gap-3.5 p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 border-b-4 border-b-emerald-400/90 shadow-sm hover:-translate-y-0.5 hover:shadow-md hover:border-emerald-200 hover:border-b-emerald-500 active:translate-y-0.5 active:border-b-2 transition-all text-left w-full min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-br from-emerald-50/35 via-transparent to-transparent"
              />
              <div className="relative z-10 w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-emerald-600 border-b-[3px] border-b-emerald-700 text-white flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                <Plus className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.75]" />
              </div>
              <div className="relative z-10 min-w-0 flex-1">
                <div className="font-display font-black text-sm sm:text-base text-slate-900 leading-tight truncate">
                  New Case
                </div>
                <span className="inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-[10px] font-display font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200/90 whitespace-nowrap">
                  Multi-format
                </span>
              </div>
              <ChevronRight className="relative z-10 hidden sm:block w-4 h-4 text-slate-400 group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => navigate('/study')}
              className="group relative overflow-hidden flex items-center gap-2.5 sm:gap-3.5 p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 border-b-4 border-b-amber-400/90 shadow-sm hover:-translate-y-0.5 hover:shadow-md hover:border-amber-200 hover:border-b-amber-500 active:translate-y-0.5 active:border-b-2 transition-all text-left w-full min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-br from-amber-50/35 via-transparent to-transparent"
              />
              <div className="relative z-10 w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 border-b-[3px] border-b-amber-600 text-white flex items-center justify-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                <GraduationCap className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="relative z-10 min-w-0 flex-1">
                <div className="font-display font-black text-sm sm:text-base text-slate-900 leading-tight truncate">
                  Study Mode
                </div>
                <span className="inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-[10px] font-display font-extrabold bg-amber-50 text-amber-800 border border-amber-200/90 whitespace-nowrap">
                  5 Lessons
                </span>
              </div>
              <ChevronRight className="relative z-10 hidden sm:block w-4 h-4 text-slate-400 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </button>
          </div>

          {/* Optional "Up Next" Resume Spotlight */}
          {!loading && upNextCase && (
            <div
              className={[
                'relative overflow-hidden rounded-2xl p-4 shadow-sm border-2 border-b-4',
                isUpNextScanning
                  ? 'bg-amber-50/70 text-slate-900 border-amber-200 border-b-amber-400'
                  : 'bg-white text-slate-900 border-indigo-200 border-b-indigo-400',
              ].join(' ')}
            >
              <div
                aria-hidden="true"
                className={[
                  'absolute inset-y-0 left-0 w-1.5',
                  isUpNextScanning ? 'bg-amber-500' : 'bg-indigo-600',
                ].join(' ')}
              />
              <div
                aria-hidden="true"
                className={[
                  'pointer-events-none absolute -right-10 -top-10 w-36 h-36 rounded-full blur-2xl opacity-40',
                  isUpNextScanning ? 'bg-amber-200' : 'bg-indigo-100',
                ].join(' ')}
              />
              <div className="relative z-10 pl-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={[
                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-display font-extrabold uppercase tracking-wider',
                        isUpNextScanning
                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                          : 'bg-indigo-100 text-indigo-700 border border-indigo-200',
                      ].join(' ')}
                    >
                      {isUpNextScanning ? (
                        <>
                          <Loader2 className="w-2.5 h-2.5 animate-spin" />
                          Scanning
                        </>
                      ) : (
                        'Up Next'
                      )}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {isUpNextScanning
                        ? 'Pipeline running'
                        : `${upNextCase.steps_completed}/${upNextCase.steps_total} steps`}
                    </span>
                  </div>
                  <h2 className="font-display font-black text-sm sm:text-base text-slate-900 truncate">
                    {upNextCase.title}
                  </h2>
                  <div
                    className={[
                      'w-full max-w-xs h-1.5 rounded-full overflow-hidden',
                      isUpNextScanning ? 'bg-amber-200/70' : 'bg-indigo-100',
                    ].join(' ')}
                  >
                    <div
                      className={[
                        'h-full rounded-full transition-all duration-500',
                        isUpNextScanning ? 'bg-amber-500' : 'bg-indigo-600',
                      ].join(' ')}
                      style={{
                        width: isUpNextScanning
                          ? '42%'
                          : `${Math.max(
                              8,
                              Math.min(
                                100,
                                Math.round(
                                  (upNextCase.steps_completed /
                                    Math.max(1, upNextCase.steps_total)) *
                                    100
                                )
                              )
                            )}%`,
                      }}
                    />
                  </div>
                </div>

                <TactileButton
                  variant={isUpNextScanning ? 'amber' : 'primary'}
                  size="sm"
                  onClick={() => navigate(getCaseRoute(upNextCase))}
                  className="shrink-0 w-full sm:w-auto"
                >
                  <span>{isUpNextScanning ? 'Track Scan' : 'Resume Mission'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </TactileButton>
              </div>
            </div>
          )}

          {/* Error Notice */}
          {errorMsg && (
            <TactileCard
              accent="crimson"
              className="p-3.5 flex items-center justify-between gap-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 min-w-0">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span className="truncate">{errorMsg}</span>
              </div>
              <TactileButton
                variant="secondary"
                size="sm"
                onClick={() => loadHubData(true)}
              >
                Retry
              </TactileButton>
            </TactileCard>
          )}

          {/* Stepped Mission Path */}
          <section className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-display font-black text-base sm:text-lg text-slate-900 truncate">
                  Your Missions
                </h2>
                {!loading && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200/80 shrink-0">
                    {cases.length}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => loadHubData(true)}
                  disabled={refreshing || loading}
                  aria-label="Refresh missions"
                  title="Refresh missions"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-white border border-slate-200 border-b-2 border-b-slate-300 text-slate-500 hover:text-indigo-600 hover:border-indigo-200 active:translate-y-0.5 disabled:opacity-50 transition-all"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                  />
                </button>
                <Link
                  to="/dashboard"
                  className="inline-flex items-center gap-0.5 text-xs font-display font-extrabold text-indigo-600 hover:text-indigo-700 transition-colors"
                >
                  <span>All</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>

            {loading ? (
              <TactileCard className="p-8">
                <LoadingSpinner label="Loading missions..." />
              </TactileCard>
            ) : cases.length === 0 ? (
              <TactileCard className="p-6 sm:p-8 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center mx-auto shadow-sm">
                  <Files className="w-7 h-7" />
                </div>
                <div className="space-y-1 max-w-xs mx-auto">
                  <h3 className="font-display font-black text-base text-slate-900">
                    No cases yet
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Upload your files or launch a starter bundle to start hunting contradictions.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2.5 max-w-xs mx-auto pt-1">
                  <TactileButton
                    variant="primary"
                    size="sm"
                    fullWidth
                    onClick={() => navigate('/upload')}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Case</span>
                  </TactileButton>
                  <TactileButton
                    variant="emerald"
                    size="sm"
                    fullWidth
                    disabled={loadingSample}
                    onClick={handleLoadStarterCase}
                  >
                    {loadingSample ? 'Starting...' : 'Load Sample'}
                  </TactileButton>
                </div>
              </TactileCard>
            ) : (
              <div className="relative space-y-3">
                {/* Vertical Mission Path Connector Line */}
                {cases.length > 1 && (
                  <div
                    aria-hidden="true"
                    className="absolute left-[17px] sm:left-[19px] top-8 bottom-8 w-1 rounded-full bg-gradient-to-b from-emerald-200 via-indigo-200 to-slate-200"
                  />
                )}

                {cases.map((item) => {
                  const isScanning =
                    item.status === 'queued' || item.status === 'processing';
                  const isDone =
                    item.status === 'completed' &&
                    item.steps_total > 0 &&
                    item.steps_completed >= item.steps_total;
                  const isUpNext = upNextCase?.case_id === item.case_id;
                  const diffStyle = getDifficultyStyle(item.difficulty);
                  const visibleFormats = Array.from(
                    new Set((item.doc_types || []).map(formatDocTypeTag))
                  );
                  const shownFormats = visibleFormats.slice(0, 3);
                  const extraFormats = Math.max(0, visibleFormats.length - 3);

                  const handleOpen = () => navigate(getCaseRoute(item));

                  return (
                    <div
                      key={item.case_id}
                      className="relative flex items-center gap-2.5 sm:gap-3.5"
                    >
                      {/* Glossy Circular Path Medallion */}
                      <button
                        type="button"
                        onClick={handleOpen}
                        aria-label={`Open ${item.title}`}
                        className={[
                          'relative z-10 w-9 h-9 sm:w-10 sm:h-10 rounded-full border-2 border-b-[3px] flex items-center justify-center shrink-0 shadow-sm transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                          isDone
                            ? 'bg-gradient-to-b from-emerald-400 to-emerald-500 border-emerald-200 border-b-emerald-700 text-white'
                            : isScanning
                            ? 'bg-amber-500 border-amber-200 border-b-amber-700 text-white'
                            : 'bg-gradient-to-b from-indigo-500 to-indigo-600 border-indigo-200 border-b-indigo-800 text-white',
                          isUpNext && !isDone
                            ? 'ring-4 ring-indigo-200/80'
                            : 'ring-2 ring-[#F5F7FB]',
                        ].join(' ')}
                      >
                        <span
                          aria-hidden="true"
                          className="absolute top-0.5 inset-x-2 h-1.5 rounded-full bg-white/35"
                        />
                        {isDone ? (
                          <Check className="w-4 h-4 sm:w-5 sm:h-5 stroke-[3]" />
                        ) : isScanning ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-current ml-0.5" />
                        )}
                      </button>

                      {/* Tactile Mission Card */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={handleOpen}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleOpen();
                          }
                        }}
                        className={[
                          'group flex-1 min-w-0 bg-white rounded-2xl border border-slate-200/90 border-b-4 border-b-slate-300/70 p-3.5 sm:p-4 shadow-sm',
                          'hover:-translate-y-0.5 hover:shadow-md hover:border-indigo-200 active:translate-y-0.5 active:border-b-2 transition-all duration-150 cursor-pointer',
                          'focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                          diffStyle.stripe,
                          isUpNext && !isDone ? 'ring-1 ring-indigo-100' : '',
                        ].join(' ')}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                          <div className="min-w-0 flex-1 space-y-2">
                            {/* Title + Difficulty Tag */}
                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                              <h3 className="font-display font-extrabold text-sm sm:text-base text-slate-900 truncate max-w-full">
                                {item.title}
                              </h3>
                              <span
                                className={[
                                  'inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-display font-extrabold border leading-none shrink-0',
                                  diffStyle.badge,
                                ].join(' ')}
                              >
                                {item.difficulty}
                              </span>
                            </div>

                            {/* Metadata Chips Row */}
                            <div className="flex items-center flex-wrap gap-1.5 text-[11px] font-bold text-slate-500">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 shrink-0">
                                <Files className="w-3 h-3 text-slate-400" />
                                {item.files_count}{' '}
                                {item.files_count === 1 ? 'doc' : 'docs'}
                              </span>

                              {shownFormats.map((fmt) => (
                                <span
                                  key={fmt}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-mono font-bold text-slate-600 shrink-0"
                                >
                                  <span
                                    className={[
                                      'w-1.5 h-1.5 rounded-full',
                                      FORMAT_DOT_COLORS[fmt] || 'bg-slate-400',
                                    ].join(' ')}
                                  />
                                  {fmt}
                                </span>
                              ))}
                              {extraFormats > 0 && (
                                <span className="text-[10px] font-mono font-bold text-slate-400">
                                  +{extraFormats}
                                </span>
                              )}

                              {!isScanning && (
                                <span
                                  className={[
                                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-extrabold leading-none shrink-0',
                                    item.conflicts_count > 0
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-emerald-50 text-emerald-700 border-emerald-200',
                                  ].join(' ')}
                                >
                                  {item.conflicts_count > 0 ? (
                                    <>
                                      <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                                      {item.conflicts_count}{' '}
                                      {item.conflicts_count === 1
                                        ? 'conflict'
                                        : 'conflicts'}
                                    </>
                                  ) : (
                                    <>
                                      <ShieldCheck className="w-2.5 h-2.5 text-emerald-600" />
                                      Clean
                                    </>
                                  )}
                                </span>
                              )}
                            </div>

                            {/* Slim Progress Bar + Compact Count */}
                            <div className="flex items-center gap-2.5">
                              <ProgressBar
                                value={isScanning ? 38 : item.steps_completed}
                                max={
                                  isScanning ? 100 : Math.max(item.steps_total, 1)
                                }
                                color={
                                  isDone
                                    ? 'emerald'
                                    : isScanning
                                    ? 'amber'
                                    : 'indigo'
                                }
                                className="flex-1 [&_[role=progressbar]]:h-2"
                              />
                              <span className="font-mono text-[11px] font-bold text-slate-500 shrink-0 tabular-nums">
                                {isScanning
                                  ? 'Live'
                                  : `${item.steps_completed}/${item.steps_total}`}
                              </span>
                            </div>
                          </div>

                          {/* Bold Crisp CTA Button */}
                          <div className="flex sm:justify-end shrink-0">
                            <span
                              className={[
                                'inline-flex items-center justify-center gap-1.5 w-full sm:w-auto px-3.5 py-2 rounded-xl text-xs font-display font-extrabold border-b-[3px] transition-all',
                                isDone
                                  ? 'bg-emerald-500 group-hover:bg-emerald-400 border-emerald-700 text-white'
                                  : isScanning
                                  ? 'bg-amber-500 group-hover:bg-amber-400 border-amber-700 text-white'
                                  : 'bg-indigo-600 group-hover:bg-indigo-500 border-indigo-800 text-white',
                              ].join(' ')}
                            >
                              {isScanning ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Track</span>
                                </>
                              ) : isDone ? (
                                <>
                                  <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                                  <span>Results</span>
                                </>
                              ) : (
                                <>
                                  <Play className="w-3 h-3 fill-current" />
                                  <span>Play</span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Companion Rail (flows cleanly below mission path on mobile) */}
        <aside className="lg:col-span-4 lg:sticky lg:top-20 space-y-4 mt-5 lg:mt-0 min-w-0">
          {/* Investigator Snapshot Card */}
          <div className="rounded-2xl bg-white border border-slate-200/90 border-b-4 border-b-slate-300/70 p-4 sm:p-5 shadow-sm space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-black text-sm text-slate-900">
                Investigator Snapshot
              </h2>
              <Link
                to="/profile"
                aria-label="Open profile"
                className="inline-flex items-center gap-1 text-[11px] font-display font-extrabold text-slate-500 hover:text-indigo-600 transition-colors"
              >
                <UserCircle2 className="w-3.5 h-3.5" />
                <span>Profile</span>
              </Link>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-indigo-50/75 border border-indigo-100 px-2.5 py-2.5 text-center">
                <div className="font-display font-black text-lg text-indigo-700 leading-none tabular-nums">
                  {loading ? '–' : cases.length}
                </div>
                <div className="text-[10px] font-display font-bold text-indigo-600/80 mt-1">
                  Cases
                </div>
              </div>
              <div className="rounded-xl bg-amber-50/75 border border-amber-100 px-2.5 py-2.5 text-center">
                <div className="font-display font-black text-lg text-amber-700 leading-none tabular-nums">
                  {loading ? '–' : totalConflicts}
                </div>
                <div className="text-[10px] font-display font-bold text-amber-700/80 mt-1">
                  Conflicts
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50/75 border border-emerald-100 px-2.5 py-2.5 text-center">
                <div className="font-display font-black text-lg text-emerald-700 leading-none tabular-nums">
                  {loading ? '–' : completedCount}
                </div>
                <div className="text-[10px] font-display font-bold text-emerald-700/80 mt-1">
                  Done
                </div>
              </div>
            </div>

            <Link
              to="/analytics"
              className="group flex items-center justify-between pt-2 border-t border-slate-100 text-xs font-display font-extrabold text-indigo-600 hover:text-indigo-700 transition-colors"
            >
              <span>View Analytics</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </div>

          {/* Daily Goal / Study Ring Card */}
          <div className="rounded-2xl bg-white border border-slate-200/90 border-b-4 border-b-slate-300/70 p-4 sm:p-5 shadow-sm space-y-4">
            <div className="flex items-center gap-3.5">
              <StudyProgressRing
                completed={studyCompleted}
                total={STUDY_LESSONS_TOTAL}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <h2 className="font-display font-black text-sm text-slate-900">
                  Daily Goal
                </h2>
                <p className="text-xs text-slate-500 leading-snug">
                  {studyRemaining === 0
                    ? 'All Study Academy lessons completed!'
                    : `${studyRemaining} ${
                        studyRemaining === 1 ? 'lesson' : 'lessons'
                      } left in Study Mode.`}
                </p>
                {accuracyRate > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-display font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {accuracyRate}% accuracy
                  </span>
                )}
              </div>
            </div>

            <TactileButton
              variant="amber"
              size="sm"
              fullWidth
              onClick={() => navigate('/study')}
            >
              <GraduationCap className="w-4 h-4" />
              <span>
                {studyRemaining === 0 ? 'Review Study Mode' : 'Continue Study'}
              </span>
            </TactileButton>
          </div>

          {/* Mini Legend / Ethical Reminder */}
          <div className="rounded-2xl bg-slate-100/90 border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2 text-[11px] font-semibold text-slate-500">
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="leading-snug">
              Fictional demo data · flags require human review
            </span>
          </div>
        </aside>
      </div>
    </AppShell>
  );
}
