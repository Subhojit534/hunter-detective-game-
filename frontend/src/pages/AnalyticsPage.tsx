import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  FileText,
  GraduationCap,
  PieChart,
  RefreshCw,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { AnalyticsPayload, ConflictType } from '../types';
import { api } from '../lib/api';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  ProgressBar,
  SimDisclaimerBanner,
  TactileButton,
  TactileCard,
} from '../components/ui';

const ALL_CONFLICT_TYPES: ConflictType[] = [
  'DATE_TIME',
  'LOCATION',
  'QUANTITY',
  'SEQUENCE',
];

const CONFLICT_SHORT_LABEL: Record<ConflictType, string> = {
  DATE_TIME: 'Date',
  LOCATION: 'Location',
  QUANTITY: 'Quantity',
  SEQUENCE: 'Sequence',
};

const CONFLICT_DOT_COLOR: Record<ConflictType, string> = {
  DATE_TIME: '#f43f5e',
  LOCATION: '#f59e0b',
  QUANTITY: '#8b5cf6',
  SEQUENCE: '#14b8a6',
};

const FORMAT_PALETTE: Array<{
  match: string[];
  color: string;
  pillBg: string;
  pillText: string;
}> = [
  {
    match: ['.txt', '.md'],
    color: '#6366f1',
    pillBg: 'bg-indigo-50 border-indigo-200',
    pillText: 'text-indigo-700',
  },
  {
    match: ['.csv'],
    color: '#10b981',
    pillBg: 'bg-emerald-50 border-emerald-200',
    pillText: 'text-emerald-700',
  },
  {
    match: ['.json'],
    color: '#f59e0b',
    pillBg: 'bg-amber-50 border-amber-200',
    pillText: 'text-amber-700',
  },
  {
    match: ['.pdf'],
    color: '#f43f5e',
    pillBg: 'bg-rose-50 border-rose-200',
    pillText: 'text-rose-700',
  },
  {
    match: ['.docx'],
    color: '#8b5cf6',
    pillBg: 'bg-violet-50 border-violet-200',
    pillText: 'text-violet-700',
  },
];

const FALLBACK_FORMAT_STYLE = {
  color: '#14b8a6',
  pillBg: 'bg-teal-50 border-teal-200',
  pillText: 'text-teal-700',
};

function safeCount(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function normalizeDocExt(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return '.txt';
  return cleaned.startsWith('.') ? cleaned : `.${cleaned}`;
}

function getFormatStyle(ext: string) {
  return (
    FORMAT_PALETTE.find((entry) => entry.match.includes(ext)) ??
    FALLBACK_FORMAT_STYLE
  );
}

interface Point {
  x: number;
  y: number;
}

function buildSmoothSplinePath(
  points: Point[],
  minY: number,
  maxY: number
): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clamp(p1.y + (p2.y - p0.y) / 6, minY, maxY);
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clamp(p2.y - (p3.y - p1.y) / 6, minY, maxY);

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

interface DonutDatum {
  key: string;
  label: string;
  count: number;
  pct: number;
  color: string;
  dashArray: string;
  dashOffset: number;
}

function computeDonutSegments(
  items: Array<{ key: string; label: string; count: number; color: string }>,
  radius: number
): { total: number; segments: DonutDatum[] } {
  const circumference = 2 * Math.PI * radius;
  const total = items.reduce((sum, item) => sum + safeCount(item.count), 0);
  if (total <= 0) {
    return {
      total: 0,
      segments: items.map((item) => ({
        ...item,
        count: 0,
        pct: 0,
        dashArray: `0 ${circumference.toFixed(2)}`,
        dashOffset: 0,
      })),
    };
  }

  let offset = 0;
  const segments = items.map((item) => {
    const count = safeCount(item.count);
    const rawLen = (count / total) * circumference;
    const drawLen = rawLen > 0 ? Math.max(0, rawLen) : 0;
    const seg: DonutDatum = {
      ...item,
      count,
      pct: Math.round((count / total) * 100),
      dashArray: `${drawLen.toFixed(2)} ${Math.max(0, circumference - drawLen).toFixed(2)}`,
      dashOffset: -offset,
    };
    offset += drawLen;
    return seg;
  });

  return { total, segments };
}

export default function AnalyticsPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [activeOutcome, setActiveOutcome] = useState<string | null>(null);
  const [activeFormat, setActiveFormat] = useState<string | null>(null);
  const [activeDayIdx, setActiveDayIdx] = useState<number | null>(null);

  const fetchAnalytics = useCallback(async (isManualRefresh = false) => {
    try {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      const res = await api.getAnalytics();
      setData(res);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load analytics right now.';
      setError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchAnalytics(false);
  }, [fetchAnalytics]);

  // 1. Review Outcomes Donut
  const outcomeRadius = 56;
  const outcomeChart = useMemo(() => {
    const confirmed = safeCount(data?.confirmed_discrepancies);
    const dismissed = safeCount(data?.dismissed_benign);
    const totalDetected = Math.max(
      confirmed + dismissed,
      safeCount(data?.total_conflicts_detected)
    );
    const pending = Math.max(0, totalDetected - confirmed - dismissed);

    const { total, segments } = computeDonutSegments(
      [
        { key: 'confirmed', label: 'Confirmed', count: confirmed, color: '#10b981' },
        { key: 'dismissed', label: 'Dismissed', count: dismissed, color: '#f59e0b' },
        { key: 'pending', label: 'Pending', count: pending, color: '#6366f1' },
      ],
      outcomeRadius
    );
    const reviewedPct =
      total > 0 ? Math.round(((confirmed + dismissed) / total) * 100) : 0;
    return { total, segments, reviewedPct };
  }, [data]);

  const focusedOutcome =
    outcomeChart.segments.find((s) => s.key === activeOutcome) ?? null;

  // 2. Document Formats Donut
  const formatRadius = 56;
  const formatChart = useMemo(() => {
    const counts = new Map<string, number>();
    if (data?.by_doc_type) {
      for (const item of data.by_doc_type) {
        const ext = normalizeDocExt(item.doc_type);
        const c = safeCount(item.count);
        if (c > 0) {
          counts.set(ext, (counts.get(ext) ?? 0) + c);
        }
      }
    }

    const sorted = Array.from(counts.entries())
      .map(([ext, count]) => ({
        key: ext,
        label: ext,
        count,
        color: getFormatStyle(ext).color,
        style: getFormatStyle(ext),
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

    const { total, segments } = computeDonutSegments(sorted, formatRadius);
    return {
      total,
      segments,
      styles: new Map(sorted.map((s) => [s.key, s.style])),
    };
  }, [data]);

  const focusedFormat =
    formatChart.segments.find((s) => s.key === activeFormat) ?? null;

  // 3. Discrepancy Types Grouped Bar Chart (SVG)
  const conflictChart = useMemo(() => {
    const map = new Map<ConflictType, { detected: number; matched: number }>();
    for (const t of ALL_CONFLICT_TYPES) {
      map.set(t, { detected: 0, matched: 0 });
    }
    if (data?.by_conflict_type) {
      for (const item of data.by_conflict_type) {
        if (map.has(item.type)) {
          map.set(item.type, {
            detected: safeCount(item.detected),
            matched: safeCount(item.user_matched),
          });
        }
      }
    }

    const rows = ALL_CONFLICT_TYPES.map((type) => ({
      type,
      label: CONFLICT_SHORT_LABEL[type],
      dotColor: CONFLICT_DOT_COLOR[type],
      ...(map.get(type) ?? { detected: 0, matched: 0 }),
    }));

    const rawMax = Math.max(
      0,
      ...rows.flatMap((r) => [r.detected, r.matched])
    );
    // Nice even ceiling for crisp grid ticks
    const maxVal = rawMax <= 0 ? 4 : Math.max(2, Math.ceil(rawMax / 2) * 2);
    const hasAny = rawMax > 0;

    return { rows, maxVal, hasAny };
  }, [data]);

  // 4. Weekly XP Smooth Area / Line Chart (SVG)
  const weeklyChart = useMemo(() => {
    const fallbackDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const rawItems =
      data?.weekly_activity && data.weekly_activity.length > 0
        ? data.weekly_activity.slice(-7)
        : fallbackDays.map((day) => ({ day, xp: 0, actions: 0 }));

    const items = rawItems.map((item) => ({
      day: item.day || '',
      xp: safeCount(item.xp),
      actions: safeCount(item.actions),
    }));

    const totalXp = items.reduce((sum, item) => sum + item.xp, 0);
    const totalActions = items.reduce((sum, item) => sum + item.actions, 0);
    const rawMax = Math.max(0, ...items.map((item) => item.xp));
    const maxXp = rawMax <= 0 ? 50 : Math.ceil(rawMax / 10) * 10;

    const svgW = 360;
    const svgH = 190;
    const padLeft = 36;
    const padRight = 16;
    const padTop = 20;
    const padBottom = 30;
    const plotW = svgW - padLeft - padRight;
    const plotH = svgH - padTop - padBottom;
    const baseY = padTop + plotH;

    const stepX = items.length > 1 ? plotW / (items.length - 1) : 0;
    const points: Point[] = items.map((item, idx) => {
      const x =
        items.length === 1 ? padLeft + plotW / 2 : padLeft + idx * stepX;
      const ratio = maxXp > 0 ? clamp(item.xp / maxXp, 0, 1) : 0;
      const y = baseY - ratio * plotH;
      return { x, y };
    });

    const linePath = buildSmoothSplinePath(points, padTop, baseY);
    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${baseY.toFixed(2)} L ${points[0].x.toFixed(2)} ${baseY.toFixed(2)} Z`
        : '';

    const peakVal = Math.max(0, ...items.map((i) => i.xp));
    const peakIdx =
      peakVal > 0 ? items.findIndex((i) => i.xp === peakVal) : -1;

    return {
      items,
      points,
      linePath,
      areaPath,
      maxXp,
      totalXp,
      totalActions,
      peakIdx,
      svgW,
      svgH,
      padLeft,
      padRight,
      padTop,
      plotW,
      plotH,
      baseY,
    };
  }, [data]);

  const focusedDayIdx =
    activeDayIdx !== null && weeklyChart.items[activeDayIdx]
      ? activeDayIdx
      : weeklyChart.peakIdx >= 0
      ? weeklyChart.peakIdx
      : weeklyChart.items.length - 1;
  const focusedDay = weeklyChart.items[focusedDayIdx] ?? null;

  // Bottom Mastery Row: Agreement Radial Gauge
  const agreementPct = Math.round(clamp(safeCount(data?.avg_agreement_score), 0, 100));
  const gaugeRadius = 42;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCircumference * (1 - agreementPct / 100);
  const gaugeColor =
    agreementPct >= 80
      ? '#10b981'
      : agreementPct >= 50
      ? '#6366f1'
      : agreementPct > 0
      ? '#f59e0b'
      : '#cbd5e1';
  const gaugeLabel =
    agreementPct >= 80
      ? 'Strong'
      : agreementPct >= 50
      ? 'Solid'
      : agreementPct > 0
      ? 'Calibrating'
      : 'Ready';

  const studyCompleted = safeCount(data?.study_lessons_completed);
  const studyTotal = Math.max(1, safeCount(data?.study_lessons_total) || 5);

  return (
    <AppShell
      title="Analytics"
      subtitle="Visual metrics across your cases & reviews"
      rightSlot={
        <div className="flex items-center gap-2">
          <TactileButton
            variant="secondary"
            size="sm"
            disabled={loading || refreshing}
            onClick={() => void fetchAnalytics(true)}
            className="inline-flex items-center gap-1.5"
            title="Refresh analytics"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </TactileButton>
          <TactileButton
            variant="primary"
            size="sm"
            onClick={() => navigate('/upload')}
            className="inline-flex items-center gap-1.5"
          >
            <span>New Scan</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </TactileButton>
        </div>
      }
    >
      <div className="space-y-4">
        {loading ? (
          <TactileCard className="py-16 flex flex-col items-center justify-center">
            <LoadingSpinner label="Loading analytics charts..." />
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
                    Could not load analytics
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">{error}</p>
                </div>
              </div>
              <TactileButton
                variant="primary"
                size="sm"
                onClick={() => void fetchAnalytics(false)}
              >
                Retry
              </TactileButton>
            </div>
          </TactileCard>
        ) : data ? (
          <>
            {/* Compact 2×2 KPI Strip */}
            <section
              aria-label="Key Metrics"
              className="grid grid-cols-2 lg:grid-cols-4 gap-3"
            >
              <TactileCard accent="indigo" className="p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Cases
                  </span>
                  <div className="h-8 w-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <Briefcase className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {safeCount(data.total_cases)}
                </p>
              </TactileCard>

              <TactileCard accent="teal" className="p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Docs
                  </span>
                  <div className="h-8 w-8 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                    <FileText className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {safeCount(data.total_documents)}
                </p>
              </TactileCard>

              <TactileCard accent="crimson" className="p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Flagged
                  </span>
                  <div className="h-8 w-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {safeCount(data.total_conflicts_detected)}
                </p>
              </TactileCard>

              <TactileCard accent="emerald" className="p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Agreement
                  </span>
                  <div className="h-8 w-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                    <Target className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                  {agreementPct}%
                </p>
              </TactileCard>
            </section>

            {/* Organized 2-Column Visual Chart Grid */}
            <section
              aria-label="Analytics Charts"
              className="grid grid-cols-1 lg:grid-cols-2 gap-4"
            >
              {/* 1. Review Outcomes Donut Chart (SVG) */}
              <TactileCard className="p-4 sm:p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Review Outcomes</span>
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {outcomeChart.reviewedPct}% Reviewed
                  </span>
                </div>

                <div className="flex-1 flex flex-col items-center justify-center py-2">
                  <div className="relative w-40 h-40 sm:w-44 sm:h-44">
                    <svg
                      viewBox="0 0 148 148"
                      className="w-full h-full -rotate-90"
                      role="img"
                      aria-label={`Review outcomes donut chart: ${outcomeChart.total} total flags`}
                    >
                      <circle
                        cx="74"
                        cy="74"
                        r={outcomeRadius}
                        fill="none"
                        stroke="#e2e8f0"
                        strokeWidth="18"
                      />
                      {outcomeChart.total > 0 &&
                        outcomeChart.segments.map((seg) =>
                          seg.count > 0 ? (
                            <circle
                              key={seg.key}
                              cx="74"
                              cy="74"
                              r={outcomeRadius}
                              fill="none"
                              stroke={seg.color}
                              strokeWidth={activeOutcome === seg.key ? 21 : 18}
                              strokeDasharray={seg.dashArray}
                              strokeDashoffset={seg.dashOffset}
                              strokeLinecap="butt"
                              className="transition-all duration-300 cursor-pointer"
                              onMouseEnter={() => setActiveOutcome(seg.key)}
                              onMouseLeave={() => setActiveOutcome(null)}
                              onClick={() =>
                                setActiveOutcome((prev) =>
                                  prev === seg.key ? null : seg.key
                                )
                              }
                            />
                          ) : null
                        )}
                    </svg>

                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                      {focusedOutcome ? (
                        <>
                          <span className="text-2xl font-extrabold text-slate-900 leading-none">
                            {focusedOutcome.count}
                          </span>
                          <span className="text-[11px] font-bold text-slate-600 mt-1">
                            {focusedOutcome.label}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-400">
                            {focusedOutcome.pct}%
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                            {outcomeChart.total}
                          </span>
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mt-1">
                            {outcomeChart.total > 0 ? 'Total Flags' : 'No Flags'}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Compact Horizontal Legend */}
                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100">
                  {outcomeChart.segments.map((seg) => {
                    const selected = activeOutcome === seg.key;
                    return (
                      <button
                        key={seg.key}
                        type="button"
                        onMouseEnter={() => setActiveOutcome(seg.key)}
                        onMouseLeave={() => setActiveOutcome(null)}
                        onClick={() =>
                          setActiveOutcome((prev) =>
                            prev === seg.key ? null : seg.key
                          )
                        }
                        className={`flex flex-col items-center rounded-xl py-2 px-1.5 border transition-all ${
                          selected
                            ? 'bg-slate-50 border-slate-300 shadow-xs'
                            : 'bg-transparent border-transparent hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: seg.color }}
                          />
                          <span className="text-[11px] font-bold text-slate-600 truncate">
                            {seg.label}
                          </span>
                        </div>
                        <span className="mt-0.5 text-sm font-extrabold font-mono text-slate-900">
                          {seg.count}
                          <span className="ml-1 text-[10px] font-semibold text-slate-400">
                            {seg.pct}%
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </TactileCard>

              {/* 2. Document Formats Donut Chart (SVG) */}
              <TactileCard className="p-4 sm:p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <PieChart className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span>Document Formats</span>
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {formatChart.total} {formatChart.total === 1 ? 'File' : 'Files'}
                  </span>
                </div>

                <div className="flex-1 flex flex-col items-center justify-center py-2">
                  <div className="relative w-40 h-40 sm:w-44 sm:h-44">
                    <svg
                      viewBox="0 0 148 148"
                      className="w-full h-full -rotate-90"
                      role="img"
                      aria-label={`Document formats donut chart: ${formatChart.total} total documents`}
                    >
                      <circle
                        cx="74"
                        cy="74"
                        r={formatRadius}
                        fill="none"
                        stroke="#e2e8f0"
                        strokeWidth="18"
                      />
                      {formatChart.total > 0 &&
                        formatChart.segments.map((seg) => (
                          <circle
                            key={seg.key}
                            cx="74"
                            cy="74"
                            r={formatRadius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth={activeFormat === seg.key ? 21 : 18}
                            strokeDasharray={seg.dashArray}
                            strokeDashoffset={seg.dashOffset}
                            strokeLinecap="butt"
                            className="transition-all duration-300 cursor-pointer"
                            onMouseEnter={() => setActiveFormat(seg.key)}
                            onMouseLeave={() => setActiveFormat(null)}
                            onClick={() =>
                              setActiveFormat((prev) =>
                                prev === seg.key ? null : seg.key
                              )
                            }
                          />
                        ))}
                    </svg>

                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                      {focusedFormat ? (
                        <>
                          <span className="text-2xl font-extrabold text-slate-900 leading-none">
                            {focusedFormat.pct}%
                          </span>
                          <span className="text-xs font-mono font-extrabold text-slate-700 mt-1">
                            {focusedFormat.label}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-400">
                            {focusedFormat.count} files
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 leading-none">
                            {formatChart.total}
                          </span>
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mt-1">
                            {formatChart.total > 0 ? 'Parsed' : 'No Docs'}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Percentage Pills */}
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-3 border-t border-slate-100 min-h-[52px]">
                  {formatChart.segments.length > 0 ? (
                    formatChart.segments.map((seg) => {
                      const style =
                        formatChart.styles.get(seg.key) ?? FALLBACK_FORMAT_STYLE;
                      const isActive = activeFormat === seg.key;
                      return (
                        <button
                          key={seg.key}
                          type="button"
                          onMouseEnter={() => setActiveFormat(seg.key)}
                          onMouseLeave={() => setActiveFormat(null)}
                          onClick={() =>
                            setActiveFormat((prev) =>
                              prev === seg.key ? null : seg.key
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold transition-all ${style.pillBg} ${style.pillText} ${
                            isActive ? 'ring-2 ring-slate-300 scale-105' : ''
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: seg.color }}
                          />
                          <span className="font-mono font-extrabold">
                            {seg.label}
                          </span>
                          <span className="opacity-80">{seg.pct}%</span>
                        </button>
                      );
                    })
                  ) : (
                    <span className="text-xs font-medium text-slate-400">
                      Upload documents to view format mix
                    </span>
                  )}
                </div>
              </TactileCard>

              {/* 3. Discrepancy Types Grouped Bar Chart (SVG) */}
              <TactileCard className="p-4 sm:p-5 flex flex-col">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-violet-600 shrink-0" />
                    <span>Discrepancy Types</span>
                  </h2>
                  <div className="flex items-center gap-3 text-[11px] font-bold text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-slate-300 inline-block" />
                      AI Detected
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500 inline-block" />
                      You Matched
                    </span>
                  </div>
                </div>

                <div className="flex-1 flex flex-col justify-center">
                  <svg
                    viewBox="0 0 360 200"
                    className="w-full h-auto overflow-visible"
                    role="img"
                    aria-label="Grouped bar chart comparing AI detected discrepancies and user matched flags across Date, Location, Quantity, and Sequence"
                  >
                    {/* Grid lines */}
                    {[0, 0.5, 1].map((tick) => {
                      const y = 22 + (1 - tick) * 136;
                      const val = Math.round(conflictChart.maxVal * tick);
                      return (
                        <g key={tick}>
                          <line
                            x1="30"
                            x2="348"
                            y1={y}
                            y2={y}
                            stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                            strokeDasharray={tick === 0 ? undefined : '4 4'}
                            strokeWidth="1"
                          />
                          <text
                            x="22"
                            y={y + 3.5}
                            textAnchor="end"
                            className="fill-slate-400 text-[10px] font-mono font-semibold"
                          >
                            {val}
                          </text>
                        </g>
                      );
                    })}

                    {/* Grouped Rounded Vertical Bars */}
                    {conflictChart.rows.map((row, idx) => {
                      const groupW = (348 - 30) / 4;
                      const cx = 30 + groupW * idx + groupW / 2;
                      const barW = 20;
                      const gap = 6;
                      const baseY = 158;
                      const plotH = 136;

                      const detH =
                        row.detected > 0
                          ? Math.max(8, (row.detected / conflictChart.maxVal) * plotH)
                          : 0;
                      const matH =
                        row.matched > 0
                          ? Math.max(8, (row.matched / conflictChart.maxVal) * plotH)
                          : 0;

                      const detX = cx - barW - gap / 2;
                      const matX = cx + gap / 2;

                      return (
                        <g key={row.type}>
                          {/* AI Detected Bar */}
                          {detH > 0 ? (
                            <rect
                              x={detX}
                              y={baseY - detH}
                              width={barW}
                              height={detH}
                              rx="6"
                              fill="#cbd5e1"
                              className="transition-all duration-300"
                            />
                          ) : (
                            <rect
                              x={detX}
                              y={baseY - 3}
                              width={barW}
                              height={3}
                              rx="1.5"
                              fill="#e2e8f0"
                            />
                          )}
                          <text
                            x={detX + barW / 2}
                            y={baseY - Math.max(detH, 3) - 5}
                            textAnchor="middle"
                            className="fill-slate-500 text-[10px] font-mono font-bold"
                          >
                            {row.detected}
                          </text>

                          {/* User Matched Bar */}
                          {matH > 0 ? (
                            <rect
                              x={matX}
                              y={baseY - matH}
                              width={barW}
                              height={matH}
                              rx="6"
                              fill="#6366f1"
                              className="transition-all duration-300"
                            />
                          ) : (
                            <rect
                              x={matX}
                              y={baseY - 3}
                              width={barW}
                              height={3}
                              rx="1.5"
                              fill="#e0e7ff"
                            />
                          )}
                          <text
                            x={matX + barW / 2}
                            y={baseY - Math.max(matH, 3) - 5}
                            textAnchor="middle"
                            className="fill-indigo-600 text-[10px] font-mono font-extrabold"
                          >
                            {row.matched}
                          </text>

                          {/* X-Axis dot + label */}
                          <circle cx={cx - 24} cy={179} r="3.5" fill={row.dotColor} />
                          <text
                            x={cx + 3}
                            y={182.5}
                            textAnchor="middle"
                            className="fill-slate-700 text-[11px] font-bold"
                          >
                            {row.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {!conflictChart.hasAny && (
                  <p className="text-center text-xs font-medium text-slate-400 mt-1">
                    No discrepancies recorded yet
                  </p>
                )}
              </TactileCard>

              {/* 4. Weekly XP Activity Smooth Area / Line Chart (SVG) */}
              <TactileCard className="p-4 sm:p-5 flex flex-col">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-amber-500 shrink-0" />
                    <span>Weekly XP</span>
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {focusedDay && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 font-mono">
                        {focusedDay.day}: +{focusedDay.xp}
                      </span>
                    )}
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
                      +{weeklyChart.totalXp} XP
                    </span>
                  </div>
                </div>

                <div className="flex-1 flex flex-col justify-center">
                  <svg
                    viewBox={`0 0 ${weeklyChart.svgW} ${weeklyChart.svgH}`}
                    className="w-full h-auto overflow-visible"
                    role="img"
                    aria-label={`Weekly XP area chart totaling ${weeklyChart.totalXp} XP`}
                  >
                    <defs>
                      <linearGradient id="weeklyXpFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#6366f1" stopOpacity="0.30" />
                        <stop offset="100%" stopColor="#6366f1" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {/* Grid lines */}
                    {[0, 0.5, 1].map((tick) => {
                      const y =
                        weeklyChart.padTop + (1 - tick) * weeklyChart.plotH;
                      const label = Math.round(weeklyChart.maxXp * tick);
                      return (
                        <g key={tick}>
                          <line
                            x1={weeklyChart.padLeft}
                            x2={weeklyChart.svgW - weeklyChart.padRight}
                            y1={y}
                            y2={y}
                            stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                            strokeDasharray={tick === 0 ? undefined : '4 4'}
                            strokeWidth="1"
                          />
                          <text
                            x={weeklyChart.padLeft - 8}
                            y={y + 3.5}
                            textAnchor="end"
                            className="fill-slate-400 text-[10px] font-mono font-semibold"
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })}

                    {/* Gradient area fill */}
                    {weeklyChart.areaPath && (
                      <path d={weeklyChart.areaPath} fill="url(#weeklyXpFill)" />
                    )}

                    {/* Smooth curved spline */}
                    {weeklyChart.linePath && (
                      <path
                        d={weeklyChart.linePath}
                        fill="none"
                        stroke="#6366f1"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Markers & Day labels */}
                    {weeklyChart.items.map((item, idx) => {
                      const pt = weeklyChart.points[idx];
                      if (!pt) return null;
                      const isActive = idx === focusedDayIdx;
                      const isPeak = idx === weeklyChart.peakIdx;
                      return (
                        <g
                          key={`${item.day}-${idx}`}
                          className="cursor-pointer"
                          onMouseEnter={() => setActiveDayIdx(idx)}
                          onMouseLeave={() => setActiveDayIdx(null)}
                          onClick={() => setActiveDayIdx(idx)}
                        >
                          {/* Generous invisible hit area */}
                          <rect
                            x={pt.x - 18}
                            y={weeklyChart.padTop - 8}
                            width={36}
                            height={weeklyChart.plotH + 34}
                            fill="transparent"
                          />

                          {isActive && (
                            <line
                              x1={pt.x}
                              x2={pt.x}
                              y1={pt.y}
                              y2={weeklyChart.baseY}
                              stroke="#6366f1"
                              strokeOpacity="0.25"
                              strokeDasharray="3 3"
                              strokeWidth="1.5"
                            />
                          )}

                          {isPeak && (
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r="9"
                              fill="#6366f1"
                              fillOpacity="0.16"
                            />
                          )}

                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isActive ? 5.5 : 4}
                            fill={item.xp > 0 ? '#6366f1' : '#ffffff'}
                            stroke={item.xp > 0 ? '#ffffff' : '#94a3b8'}
                            strokeWidth="2.5"
                          />

                          <text
                            x={pt.x}
                            y={pt.y - 10}
                            textAnchor="middle"
                            className={`text-[10px] font-mono ${
                              isActive
                                ? 'fill-indigo-700 font-extrabold'
                                : 'fill-slate-400 font-semibold'
                            }`}
                          >
                            {isActive || isPeak ? item.xp : ''}
                          </text>

                          <text
                            x={pt.x}
                            y={weeklyChart.svgH - 8}
                            textAnchor="middle"
                            className={`text-[11px] ${
                              isActive
                                ? 'fill-indigo-700 font-extrabold'
                                : 'fill-slate-500 font-semibold'
                            }`}
                          >
                            {item.day}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {weeklyChart.totalXp === 0 && (
                  <p className="text-center text-xs font-medium text-slate-400 mt-1">
                    Solve clues or lessons to build your XP curve
                  </p>
                )}
              </TactileCard>
            </section>

            {/* Compact Bottom Mastery Row */}
            <section
              aria-label="Mastery Summary"
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              {/* Agreement Radial Gauge */}
              <TactileCard accent="emerald" className="p-4 sm:p-5 flex items-center gap-4">
                <div className="relative h-24 w-24 shrink-0">
                  <svg
                    viewBox="0 0 100 100"
                    className="w-full h-full -rotate-90"
                    role="img"
                    aria-label={`Agreement radial gauge: ${agreementPct}%`}
                  >
                    <circle
                      cx="50"
                      cy="50"
                      r={gaugeRadius}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth="10"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={gaugeRadius}
                      fill="none"
                      stroke={gaugeColor}
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={gaugeCircumference}
                      strokeDashoffset={gaugeOffset}
                      className="transition-all duration-500"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-xl font-extrabold text-slate-900 leading-none">
                      {agreementPct}%
                    </span>
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                      Agreement Score
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {gaugeLabel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Alignment between your verdicts and verified flags
                  </p>
                </div>
              </TactileCard>

              {/* Study Academy Progress Card */}
              <TactileCard accent="violet" className="p-4 sm:p-5 flex items-center gap-4">
                <div className="h-12 w-12 rounded-2xl bg-violet-100 border border-violet-200 text-violet-700 flex items-center justify-center shrink-0">
                  <GraduationCap className="h-6 w-6" />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                      Study Academy
                    </h2>
                    <span className="text-xs font-mono font-extrabold text-violet-700 shrink-0">
                      {studyCompleted}/{studyTotal}
                    </span>
                  </div>

                  <ProgressBar
                    value={studyCompleted}
                    max={studyTotal}
                    color="violet"
                  />

                  <div className="pt-0.5">
                    <TactileButton
                      variant="primary"
                      size="sm"
                      onClick={() => navigate('/study')}
                      className="inline-flex items-center gap-1.5"
                    >
                      <span>Open Study</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </TactileButton>
                  </div>
                </div>
              </TactileCard>
            </section>

            <SimDisclaimerBanner compact />
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
