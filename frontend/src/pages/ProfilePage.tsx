import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clock,
  Compass,
  FileSpreadsheet,
  GraduationCap,
  Lock,
  RefreshCw,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import type { BadgeItem, UserProfile } from '../types';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  ProgressBar,
  SimDisclaimerBanner,
  StreakPill,
  TactileButton,
  TactileCard,
  XpPill,
} from '../components/ui';

const FALLBACK_BADGES: BadgeItem[] = [
  {
    badge_code: 'first_clue',
    title: 'First Clue Cracked',
    description: 'Solve your first clue step in Detective Mode.',
    icon: 'search',
    unlocked: false,
  },
  {
    badge_code: 'quote_sleuth',
    title: 'Quote Sleuth',
    description: 'Cross-verify exact quotes and finish a verdict.',
    icon: 'quote',
    unlocked: false,
  },
  {
    badge_code: 'timeline_tactician',
    title: 'Timeline Tactician',
    description: 'Spot date, time, or sequence clashes accurately.',
    icon: 'clock',
    unlocked: false,
  },
  {
    badge_code: 'zero_bias',
    title: 'Zero-Bias Reviewer',
    description: 'Stamp flagged leads Confirmed or Dismissed.',
    icon: 'scale',
    unlocked: false,
  },
  {
    badge_code: 'study_graduate',
    title: 'Academy Graduate',
    description: 'Complete all 5 Study Academy lessons.',
    icon: 'graduation',
    unlocked: false,
  },
  {
    badge_code: 'multi_format',
    title: 'Multi-Format Analyst',
    description: 'Investigate cases across 3+ file formats.',
    icon: 'files',
    unlocked: false,
  },
];

interface BadgeVisualMeta {
  Icon: React.ComponentType<{ className?: string }>;
  accent: 'indigo' | 'emerald' | 'amber' | 'violet' | 'teal' | 'crimson';
  medallionBg: string;
  medallionText: string;
  howToEarn: string;
}

function getBadgeVisualMeta(badge: BadgeItem, index: number): BadgeVisualMeta {
  const code = badge.badge_code.toLowerCase();
  const iconHint = (badge.icon || '').toLowerCase();

  if (code.includes('first_clue') || iconHint.includes('search')) {
    return {
      Icon: Search,
      accent: 'indigo',
      medallionBg: 'bg-indigo-100 border-indigo-200',
      medallionText: 'text-indigo-700',
      howToEarn: 'Solve a clue node in a mission',
    };
  }
  if (code.includes('quote') || iconHint.includes('compass')) {
    return {
      Icon: Compass,
      accent: 'emerald',
      medallionBg: 'bg-emerald-100 border-emerald-200',
      medallionText: 'text-emerald-700',
      howToEarn: 'Finish a verdict with verified quotes',
    };
  }
  if (code.includes('timeline') || iconHint.includes('clock')) {
    return {
      Icon: Clock,
      accent: 'amber',
      medallionBg: 'bg-amber-100 border-amber-200',
      medallionText: 'text-amber-700',
      howToEarn: 'Catch a time or sequence clash',
    };
  }
  if (code.includes('zero_bias') || code.includes('ethics') || iconHint.includes('scale')) {
    return {
      Icon: Scale,
      accent: 'teal',
      medallionBg: 'bg-teal-100 border-teal-200',
      medallionText: 'text-teal-700',
      howToEarn: 'Review a flagged lead neutrally',
    };
  }
  if (code.includes('study') || iconHint.includes('grad') || iconHint.includes('book')) {
    return {
      Icon: GraduationCap,
      accent: 'violet',
      medallionBg: 'bg-violet-100 border-violet-200',
      medallionText: 'text-violet-700',
      howToEarn: 'Complete all 5 Study lessons',
    };
  }
  if (code.includes('multi_format') || iconHint.includes('file')) {
    return {
      Icon: FileSpreadsheet,
      accent: 'crimson',
      medallionBg: 'bg-rose-100 border-rose-200',
      medallionText: 'text-rose-700',
      howToEarn: 'Analyze a 3+ format case',
    };
  }

  const palette: BadgeVisualMeta[] = [
    {
      Icon: Award,
      accent: 'indigo',
      medallionBg: 'bg-indigo-100 border-indigo-200',
      medallionText: 'text-indigo-700',
      howToEarn: badge.description || 'Complete missions and lessons',
    },
    {
      Icon: Sparkles,
      accent: 'emerald',
      medallionBg: 'bg-emerald-100 border-emerald-200',
      medallionText: 'text-emerald-700',
      howToEarn: badge.description || 'Keep high fact-checking accuracy',
    },
  ];
  return palette[index % palette.length];
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatUnlockedDate(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function looksLikeEmoji(iconStr: string): boolean {
  const trimmed = iconStr.trim();
  if (!trimmed) return false;
  return trimmed.length <= 4 && /[^\u0000-\u007F]/.test(trimmed);
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState<boolean>(false);

  const loadProfile = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      const data = await api.getProfile();
      setProfile(data);
      setAvatarFailed(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load profile details.';
      setError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile(false);
  }, [loadProfile]);

  const displayName =
    profile?.display_name || user?.name || 'Demo Investigator';
  const email =
    profile?.email || user?.email || 'demo@contradictionhunter.local';
  const avatarUrl = profile?.avatar_url || user?.avatar_url || null;
  const isDemo = profile ? profile.is_demo : user?.is_demo ?? true;
  const xp = Math.max(0, profile?.xp ?? 0);
  const level = Math.max(1, profile?.level ?? 1 + Math.floor(xp / 250));
  const rankTitle = profile?.rank_title || 'Junior Sleuth';
  const streakCount = Math.max(0, profile?.streak_count ?? 1);

  // Level progress math: xp % 250 / 250
  const xpInCurrentLevel = xp % 250;
  const xpRemaining = 250 - xpInCurrentLevel;
  const levelRatio = xpInCurrentLevel / 250;

  // Desktop milestone ring
  const ringRadius = 50;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - levelRatio);

  // Compact mobile avatar level ring
  const avatarRingRadius = 46;
  const avatarRingCircumference = 2 * Math.PI * avatarRingRadius;
  const avatarRingDashOffset = avatarRingCircumference * (1 - levelRatio);

  const badges = useMemo(() => {
    if (profile?.badges && profile.badges.length > 0) {
      return profile.badges;
    }
    return FALLBACK_BADGES;
  }, [profile]);

  const unlockedCount = useMemo(
    () => badges.filter((b) => b.unlocked).length,
    [badges]
  );

  return (
    <AppShell
      title="Profile"
      subtitle="Rank, streak, XP & badges"
      rightSlot={
        <div className="flex items-center gap-2">
          <TactileButton
            variant="secondary"
            size="sm"
            disabled={loading || refreshing}
            onClick={() => void loadProfile(true)}
            className="inline-flex items-center gap-1.5"
            title="Sync profile"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Sync</span>
          </TactileButton>
          <TactileButton
            variant="primary"
            size="sm"
            onClick={() => navigate('/settings')}
            className="inline-flex items-center gap-1.5"
            title="Open settings"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Settings</span>
          </TactileButton>
        </div>
      }
    >
      <div className="space-y-4 sm:space-y-6">
        {loading ? (
          <TactileCard className="py-16 flex flex-col items-center justify-center">
            <LoadingSpinner label="Loading investigator dossier & badges..." />
          </TactileCard>
        ) : error ? (
          <TactileCard accent="crimson" className="p-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    Could not load profile
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">{error}</p>
                </div>
              </div>
              <TactileButton
                variant="primary"
                size="sm"
                onClick={() => void loadProfile(false)}
              >
                Retry
              </TactileButton>
            </div>
          </TactileCard>
        ) : (
          <>
            {/* Hero Profile Card: Sleek centered app-style on mobile, spacious split on desktop */}
            <TactileCard accent="indigo" className="relative p-5 sm:p-6 lg:p-7 overflow-hidden">
              {/* Subtle Settings Icon Button on Mobile */}
              <Link
                to="/settings"
                aria-label="Edit settings"
                className="lg:hidden absolute top-3.5 right-3.5 h-9 w-9 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-600 border border-slate-200 flex items-center justify-center transition-colors"
              >
                <Settings className="h-4 w-4" />
              </Link>

              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 lg:gap-6">
                {/* Identity Cluster */}
                <div className="flex flex-col items-center text-center lg:flex-row lg:items-center lg:text-left gap-3.5 lg:gap-5 min-w-0">
                  {/* Avatar with Integrated Level Ring on mobile/tablet, crisp framed avatar on lg+ */}
                  <div className="relative h-24 w-24 shrink-0 flex items-center justify-center">
                    <svg
                      viewBox="0 0 100 100"
                      className="lg:hidden absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
                      aria-hidden="true"
                    >
                      <circle
                        cx="50"
                        cy="50"
                        r={avatarRingRadius}
                        fill="none"
                        stroke="#e0e7ff"
                        strokeWidth="5"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r={avatarRingRadius}
                        fill="none"
                        stroke="#6366f1"
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={avatarRingCircumference}
                        strokeDashoffset={avatarRingDashOffset}
                      />
                    </svg>

                    {avatarUrl && !avatarFailed ? (
                      <img
                        src={avatarUrl}
                        alt={`${displayName} avatar`}
                        onError={() => setAvatarFailed(true)}
                        className="h-20 w-20 lg:h-24 lg:w-24 rounded-full lg:rounded-3xl object-cover border-2 border-indigo-200 lg:border-b-4 lg:border-b-indigo-400 shadow-sm bg-white"
                      />
                    ) : (
                      <div
                        aria-label={`${displayName} monogram`}
                        className="h-20 w-20 lg:h-24 lg:w-24 rounded-full lg:rounded-3xl bg-gradient-to-br from-indigo-500 to-violet-600 border-2 border-indigo-600 lg:border-b-4 lg:border-b-indigo-800 flex items-center justify-center text-white text-2xl lg:text-3xl font-extrabold tracking-tight shadow-sm select-none"
                      >
                        {getInitials(displayName)}
                      </div>
                    )}

                    <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-extrabold tracking-wider uppercase shadow whitespace-nowrap">
                      LVL {level}
                    </span>
                  </div>

                  {/* Name, Email & Compact Pill Row */}
                  <div className="space-y-1.5 lg:space-y-2 min-w-0 max-w-full">
                    <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2">
                      <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 truncate max-w-[260px] sm:max-w-none">
                        {displayName}
                      </h2>
                      {isDemo ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
                          <Sparkles className="h-3 w-3" />
                          <span>Demo</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <ShieldCheck className="h-3 w-3" />
                          <span>Verified</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs sm:text-sm font-medium text-slate-500 truncate max-w-[280px] sm:max-w-none mx-auto lg:mx-0">
                      {email}
                    </p>

                    <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2 pt-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 border-b-2 text-xs font-extrabold">
                        <Award className="h-3.5 w-3.5" />
                        <span>{rankTitle}</span>
                      </span>
                      <StreakPill streak={streakCount} />
                      <XpPill xp={xp} className="hidden sm:inline-flex" />
                      <Link
                        to="/settings"
                        className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-700 border border-slate-200 border-b-2 text-xs font-bold transition-colors"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>Edit Settings</span>
                      </Link>
                    </div>

                    {/* Slim mobile level progress strip */}
                    <div className="lg:hidden pt-2 w-full max-w-[260px] mx-auto space-y-1">
                      <ProgressBar
                        value={xpInCurrentLevel}
                        max={250}
                        color="indigo"
                      />
                      <p className="text-[11px] font-bold text-slate-500 font-mono">
                        {xpInCurrentLevel}/250 XP &middot; {xpRemaining} to LVL {level + 1}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Desktop Right: Full SVG Level Progress Ring */}
                <div className="hidden lg:flex items-center gap-4 rounded-2xl bg-slate-50/90 border border-slate-200/90 p-4 shrink-0">
                  <div className="relative h-28 w-28 flex items-center justify-center shrink-0">
                    <svg
                      viewBox="0 0 120 120"
                      className="h-full w-full -rotate-90"
                      role="img"
                      aria-label={`Level ${level} progress: ${xpInCurrentLevel} out of 250 XP`}
                    >
                      <circle
                        cx="60"
                        cy="60"
                        r={ringRadius}
                        fill="none"
                        stroke="#e2e8f0"
                        strokeWidth="11"
                      />
                      <circle
                        cx="60"
                        cy="60"
                        r={ringRadius}
                        fill="none"
                        stroke="#6366f1"
                        strokeWidth="11"
                        strokeLinecap="round"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringDashOffset}
                        className="transition-all duration-500"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                        Level {level}
                      </span>
                      <span className="font-mono text-base font-extrabold text-slate-900 leading-tight mt-0.5">
                        {xpInCurrentLevel}
                        <span className="text-slate-400 text-xs">/250</span>
                      </span>
                      <span className="text-[10px] font-bold text-slate-500">
                        XP
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1 pr-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Next Milestone
                    </p>
                    <p className="text-base font-extrabold text-slate-900">
                      {xpRemaining} XP to Level {level + 1}
                    </p>
                    <p className="text-xs text-slate-500 max-w-[180px]">
                      Earn XP from clues, verdicts &amp; Study lessons.
                    </p>
                  </div>
                </div>
              </div>
            </TactileCard>

            {/* Clean 2×2 Stat Grid on Mobile / 4-col on Desktop */}
            <section
              aria-label="Investigator Statistics"
              className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
            >
              <TactileCard accent="amber" className="p-3.5 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-slate-500 truncate">
                    Total XP
                  </p>
                  <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl sm:rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 shrink-0">
                    <Zap className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {xp.toLocaleString()}
                </p>
                <p className="hidden sm:block mt-2 text-xs font-medium text-slate-500">
                  Level {level} &middot; {rankTitle}
                </p>
              </TactileCard>

              <TactileCard accent="indigo" className="p-3.5 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-slate-500 truncate">
                    Completed Cases
                  </p>
                  <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl sm:rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                    <Briefcase className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {profile?.cases_completed ?? 0}
                </p>
                <p className="hidden sm:block mt-2 text-xs font-medium text-slate-500">
                  Verdicts locked in
                </p>
              </TactileCard>

              <TactileCard accent="violet" className="p-3.5 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-slate-500 truncate">
                    Study Lessons
                  </p>
                  <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl sm:rounded-2xl bg-violet-50 border border-violet-100 flex items-center justify-center text-violet-600 shrink-0">
                    <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {profile?.study_completed ?? 0}
                </p>
                <p className="hidden sm:block mt-2 text-xs font-medium text-slate-500">
                  Academy units finished
                </p>
              </TactileCard>

              <TactileCard accent="emerald" className="p-3.5 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-slate-500 truncate">
                    Accuracy Rate
                  </p>
                  <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl sm:rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
                    <Target className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {Math.round(profile?.accuracy_rate ?? 0)}%
                </p>
                <p className="hidden sm:block mt-2 text-xs font-medium text-slate-500">
                  Verification precision
                </p>
              </TactileCard>
            </section>

            {/* Achievement Badges Grid: tidy 2-up on mobile, 3-up on sm+ */}
            <section aria-label="Achievement Badges" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base sm:text-xl font-extrabold text-slate-900 flex items-center gap-2">
                  <Award className="h-5 w-5 text-indigo-600 shrink-0" />
                  <span>Achievement Badges</span>
                </h2>
                <span className="px-2.5 py-0.5 sm:py-1 rounded-full text-[11px] sm:text-xs font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200 whitespace-nowrap">
                  {unlockedCount} / {badges.length} Unlocked
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                {badges.map((badge, index) => {
                  const meta = getBadgeVisualMeta(badge, index);
                  const BadgeIcon = meta.Icon;
                  const unlockedDate = formatUnlockedDate(badge.unlocked_at);
                  const isEmojiIcon = looksLikeEmoji(badge.icon);

                  if (badge.unlocked) {
                    return (
                      <TactileCard
                        key={badge.badge_code}
                        accent={meta.accent}
                        className="h-full p-3.5 sm:p-5 flex flex-col items-center text-center sm:items-stretch sm:text-left justify-between bg-white"
                      >
                        <div className="w-full flex flex-col items-center sm:items-start">
                          <div className="w-full flex items-center justify-center sm:justify-between gap-2">
                            <div
                              className={`relative h-12 w-12 sm:h-14 sm:w-14 rounded-2xl border-2 border-b-4 flex items-center justify-center shrink-0 ${meta.medallionBg} ${meta.medallionText}`}
                            >
                              {isEmojiIcon ? (
                                <span
                                  className="text-xl sm:text-2xl leading-none"
                                  aria-hidden="true"
                                >
                                  {badge.icon}
                                </span>
                              ) : (
                                <BadgeIcon className="h-6 w-6 sm:h-7 sm:w-7" />
                              )}
                              <span className="sm:hidden absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white">
                                <CheckCircle2 className="h-3 w-3" />
                              </span>
                            </div>
                            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Unlocked</span>
                            </span>
                          </div>

                          <h3 className="mt-3 text-xs sm:text-base font-extrabold text-slate-900 leading-snug line-clamp-2">
                            {badge.title}
                          </h3>
                          <p className="mt-1 text-[11px] sm:text-xs font-medium text-slate-500 leading-snug line-clamp-1 sm:line-clamp-2">
                            {badge.description}
                          </p>
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-slate-100 w-full flex items-center justify-center sm:justify-between text-[10px] sm:text-[11px] font-bold text-emerald-700">
                          <span className="hidden sm:inline">Earned</span>
                          <span className="font-mono text-slate-500 truncate">
                            {unlockedDate ?? 'Unlocked'}
                          </span>
                        </div>
                      </TactileCard>
                    );
                  }

                  // Locked Card — tidy uniform height with 1-line unlock hint
                  return (
                    <div
                      key={badge.badge_code}
                      className="h-full rounded-2xl border border-dashed border-slate-300 border-b-4 border-b-slate-300/80 bg-slate-100/70 p-3.5 sm:p-5 flex flex-col items-center text-center sm:items-stretch sm:text-left justify-between"
                    >
                      <div className="w-full flex flex-col items-center sm:items-start">
                        <div className="w-full flex items-center justify-center sm:justify-between gap-2">
                          <div className="relative h-12 w-12 sm:h-14 sm:w-14 rounded-2xl bg-slate-200/90 border border-slate-300 flex items-center justify-center text-slate-400 shrink-0">
                            <BadgeIcon className="h-6 w-6 sm:h-7 sm:w-7 opacity-55" />
                            <span className="absolute -bottom-1 -right-1 h-5 w-5 sm:h-6 sm:w-6 rounded-full bg-slate-600 text-white flex items-center justify-center ring-2 ring-slate-100">
                              <Lock className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
                            </span>
                          </div>
                          <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-200/80 text-slate-600 border border-slate-300">
                            <Lock className="h-3 w-3" />
                            <span>Locked</span>
                          </span>
                        </div>

                        <h3 className="mt-3 text-xs sm:text-base font-extrabold text-slate-700 leading-snug line-clamp-2">
                          {badge.title}
                        </h3>
                        <p className="mt-1 text-[11px] sm:text-xs text-slate-500 leading-snug line-clamp-1 sm:line-clamp-2">
                          {meta.howToEarn}
                        </p>
                      </div>

                      <div className="mt-2.5 pt-2 border-t border-slate-200/80 w-full text-[10px] sm:text-[11px] font-bold text-slate-400">
                        Locked
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <SimDisclaimerBanner compact />
          </>
        )}
      </div>
    </AppShell>
  );
}
