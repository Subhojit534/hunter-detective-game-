import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileCheck,
  FileCode2,
  FileDown,
  FileSpreadsheet,
  FileText,
  Filter,
  Info,
  Layers,
  Loader2,
  MapPin,
  Play,
  Printer,
  RotateCcw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Table2,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BenignNote,
  CaseDetail,
  ConflictFlag,
  ConflictSide,
  VerdictStatus,
} from '../types';
import { api, type ExportFormat } from '../lib/api';
import { playFeedbackChime, playNarration, stopNarration } from '../lib/audio';
import { AppShell } from '../components/AppShell';
import { formatPrettyJson, isJsonLike, JsonViewer } from '../components/JsonViewer';
import {
  ConflictBadge,
  LoadingSpinner,
  SimDisclaimerBanner,
  StatusPill,
  TactileButton,
  TactileCard,
} from '../components/ui';

type ResultsTab = 'conflicts' | 'timeline' | 'facts' | 'benign';

interface ExportOption {
  format: ExportFormat;
  label: string;
  extension: string;
  description: string;
  recommended?: boolean;
  icon: typeof FileText;
  iconBgClass: string;
  iconColorClass: string;
}

const EXPORT_OPTIONS: ExportOption[] = [
  {
    format: 'pdf',
    label: 'PDF Report',
    extension: '.pdf',
    description: 'Formatted executive report with charts & excerpts',
    recommended: true,
    icon: FileDown,
    iconBgClass: 'bg-rose-50 border-rose-200',
    iconColorClass: 'text-rose-600',
  },
  {
    format: 'docx',
    label: 'Word Document',
    extension: '.docx',
    description: 'Editable formal audit document',
    icon: FileText,
    iconBgClass: 'bg-sky-50 border-sky-200',
    iconColorClass: 'text-sky-600',
  },
  {
    format: 'xlsx',
    label: 'Excel Workbook',
    extension: '.xlsx',
    description: 'Multi-sheet Conflicts, Timeline & Facts',
    icon: FileSpreadsheet,
    iconBgClass: 'bg-emerald-50 border-emerald-200',
    iconColorClass: 'text-emerald-600',
  },
  {
    format: 'csv',
    label: 'CSV Spreadsheet',
    extension: '.csv',
    description: 'Flat table for quick sorting & filtering',
    icon: Table2,
    iconBgClass: 'bg-teal-50 border-teal-200',
    iconColorClass: 'text-teal-600',
  },
  {
    format: 'md',
    label: 'Markdown Report',
    extension: '.md',
    description: 'Clean text report for docs & sharing',
    icon: FileCode2,
    iconBgClass: 'bg-violet-50 border-violet-200',
    iconColorClass: 'text-violet-600',
  },
];

function getFormatLabel(filename: string): string {
  const parts = filename.split('.');
  if (parts.length < 2) return 'DOC';
  return (parts[parts.length - 1] || 'DOC').toUpperCase();
}

function getFormatChipClass(fmt: string): string {
  switch (fmt) {
    case 'CSV':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'JSON':
      return 'bg-violet-50 text-violet-700 border-violet-200';
    case 'PDF':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'DOCX':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'TXT':
    case 'MD':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function getConfidencePillClass(label: ConflictFlag['confidence_label']): string {
  switch (label) {
    case 'High':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'Medium':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'Low':
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function getBenignKindMeta(kind: BenignNote['kind']): { label: string; pillClass: string } {
  switch (kind) {
    case 'SEPARATE_ENTITY':
      return {
        label: 'Separate Entity / Trip',
        pillClass: 'bg-teal-50 text-teal-700 border-teal-200',
      };
    case 'HEDGED_ESTIMATE':
      return {
        label: 'Hedged Time Estimate',
        pillClass: 'bg-amber-50 text-amber-700 border-amber-200',
      };
    case 'OCR_WARNING':
      return {
        label: 'OCR / Parse Notice',
        pillClass: 'bg-violet-50 text-violet-700 border-violet-200',
      };
    case 'INFO':
    default:
      return {
        label: 'Audit Context Note',
        pillClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      };
  }
}

function safeNum(val: number | undefined | null): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

function clampPct(val: number): number {
  return Math.max(0, Math.min(100, Math.round(safeNum(val))));
}

function DiscrepancyTypeBarChart({
  conflicts,
  compact = false,
}: {
  conflicts: ConflictFlag[];
  compact?: boolean;
}) {
  const buckets = [
    { key: 'DATE_TIME', label: 'Date/Time', color: '#e11d48', bg: 'bg-rose-50', text: 'text-rose-700' },
    { key: 'LOCATION', label: 'Location', color: '#d97706', bg: 'bg-amber-50', text: 'text-amber-700' },
    { key: 'QUANTITY', label: 'Quantity', color: '#7c3aed', bg: 'bg-violet-50', text: 'text-violet-700' },
    { key: 'SEQUENCE', label: 'Sequence', color: '#0d9488', bg: 'bg-teal-50', text: 'text-teal-700' },
  ] as const;

  const counts = buckets.map((b) => ({
    ...b,
    count: conflicts.filter((c) => c.type === b.key).length,
  }));
  const total = conflicts.length;
  const maxVal = Math.max(1, ...counts.map((c) => c.count));

  const barAreaHeight = compact ? 76 : 92;
  const svgHeight = barAreaHeight + 38;
  const colWidth = 68;
  const svgWidth = colWidth * buckets.length;

  return (
    <div className="flex flex-col h-full justify-between">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
          Discrepancy Types
        </span>
        <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600">
          {total} total
        </span>
      </div>

      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        className="w-full h-auto max-h-[140px]"
        role="img"
        aria-label={`Discrepancy types bar chart: ${counts
          .map((c) => `${c.label} ${c.count}`)
          .join(', ')}`}
      >
        {/* Subtle horizontal baseline */}
        <line
          x1="8"
          y1={barAreaHeight + 16}
          x2={svgWidth - 8}
          y2={barAreaHeight + 16}
          stroke="#e2e8f0"
          strokeWidth="1.5"
        />

        {counts.map((item, idx) => {
          const xCenter = idx * colWidth + colWidth / 2;
          const barW = 30;
          const x = xCenter - barW / 2;
          const trackY = 16;
          const ratio = total > 0 ? item.count / maxVal : 0;
          const rawH = Math.round(ratio * barAreaHeight);
          const barH = item.count > 0 ? Math.max(8, rawH) : 0;
          const barY = trackY + barAreaHeight - barH;

          return (
            <g key={item.key}>
              {/* Background track */}
              <rect
                x={x}
                y={trackY}
                width={barW}
                height={barAreaHeight}
                rx="6"
                fill="#f1f5f9"
              />
              {/* Value bar */}
              {barH > 0 && (
                <rect
                  x={x}
                  y={barY}
                  width={barW}
                  height={barH}
                  rx="6"
                  fill={item.color}
                />
              )}
              {/* Count label */}
              <text
                x={xCenter}
                y={barH > 0 ? Math.max(11, barY - 4) : trackY + barAreaHeight - 5}
                textAnchor="middle"
                fontSize="11"
                fontWeight="800"
                fill={item.count > 0 ? '#0f172a' : '#94a3b8'}
              >
                {item.count}
              </text>
              {/* Category label */}
              <text
                x={xCenter}
                y={barAreaHeight + 31}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="#475569"
              >
                {item.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function ReviewStatusDonutChart({
  confirmed,
  dismissed,
  pending,
  compact = false,
}: {
  confirmed: number;
  dismissed: number;
  pending: number;
  compact?: boolean;
}) {
  const cVal = Math.max(0, safeNum(confirmed));
  const dVal = Math.max(0, safeNum(dismissed));
  const pVal = Math.max(0, safeNum(pending));
  const total = cVal + dVal + pVal;

  const r = 36;
  const circumference = 2 * Math.PI * r;
  const strokeW = compact ? 11 : 12;

  const segments = [
    { key: 'confirmed', label: 'Confirmed', value: cVal, color: '#d97706' },
    { key: 'dismissed', label: 'Dismissed', value: dVal, color: '#0d9488' },
    { key: 'pending', label: 'Pending', value: pVal, color: '#94a3b8' },
  ];

  let offsetAcc = 0;
  const arcs =
    total > 0
      ? segments
          .filter((s) => s.value > 0)
          .map((s) => {
            const len = (s.value / total) * circumference;
            const arc = { ...s, dashArray: `${len} ${circumference}`, dashOffset: -offsetAcc };
            offsetAcc += len;
            return arc;
          })
      : [];

  return (
    <div className="flex flex-col h-full justify-between">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
          Human Review Status
        </span>
        <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600">
          {cVal + dVal}/{total} done
        </span>
      </div>

      <div className="flex items-center gap-3 sm:gap-4">
        <svg
          viewBox="0 0 100 100"
          className={`${compact ? 'w-24 h-24' : 'w-28 h-28'} shrink-0`}
          role="img"
          aria-label={`Human review status donut: ${cVal} confirmed, ${dVal} dismissed, ${pVal} pending`}
        >
          {/* Base ring */}
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={strokeW}
          />
          {/* Segments */}
          <g transform="rotate(-90 50 50)">
            {arcs.map((arc) => (
              <circle
                key={arc.key}
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke={arc.color}
                strokeWidth={strokeW}
                strokeDasharray={arc.dashArray}
                strokeDashoffset={arc.dashOffset}
                strokeLinecap="butt"
              />
            ))}
          </g>
          {/* Center text */}
          <text
            x="50"
            y="48"
            textAnchor="middle"
            fontSize="20"
            fontWeight="900"
            fill="#0f172a"
          >
            {total}
          </text>
          <text
            x="50"
            y="61"
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="800"
            fill="#64748b"
          >
            {total === 1 ? 'FLAG' : 'FLAGS'}
          </text>
        </svg>

        <div className="flex-1 min-w-0 space-y-1.5">
          {segments.map((seg) => (
            <div key={seg.key} className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-700 truncate">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                />
                {seg.label}
              </span>
              <span className="font-mono font-extrabold text-slate-900">{seg.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AgreementScoreRing({
  score,
  submitted,
  userCount,
  aiCount,
  compact = false,
}: {
  score: number;
  submitted: boolean;
  userCount: number;
  aiCount: number;
  compact?: boolean;
}) {
  const pct = submitted ? clampPct(score) : 0;
  const r = 36;
  const circumference = 2 * Math.PI * r;
  const dashLen = (pct / 100) * circumference;
  const strokeW = compact ? 10 : 11;

  const ringColor = !submitted
    ? '#cbd5e1'
    : pct >= 80
    ? '#059669'
    : pct >= 50
    ? '#d97706'
    : '#e11d48';

  const textColor = !submitted
    ? '#4f46e5'
    : pct >= 80
    ? '#059669'
    : pct >= 50
    ? '#d97706'
    : '#e11d48';

  return (
    <div className="flex flex-col h-full justify-between">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
          Agreement Score
        </span>
        <span className="rounded-full bg-indigo-50 border border-indigo-100 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
          You vs. AI
        </span>
      </div>

      <div className="flex items-center gap-3 sm:gap-4">
        <svg
          viewBox="0 0 100 100"
          className={`${compact ? 'w-24 h-24' : 'w-28 h-28'} shrink-0`}
          role="img"
          aria-label={
            submitted ? `Agreement score ${pct} percent` : 'Verdict pending, agreement score not yet computed'
          }
        >
          <circle
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={strokeW}
            strokeDasharray={submitted ? undefined : '5 4'}
          />
          {submitted && (
            <circle
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={ringColor}
              strokeWidth={strokeW}
              strokeDasharray={`${dashLen} ${circumference}`}
              strokeLinecap="round"
              transform="rotate(-90 50 50)"
            />
          )}
          <text
            x="50"
            y={submitted ? '53' : '52'}
            textAnchor="middle"
            fontSize={submitted ? '21' : '11.5'}
            fontWeight="900"
            fill={textColor}
          >
            {submitted ? `${pct}%` : 'Pending'}
          </text>
          {submitted && (
            <text
              x="50"
              y="66"
              textAnchor="middle"
              fontSize="8"
              fontWeight="800"
              fill="#64748b"
            >
              MATCH
            </text>
          )}
        </svg>

        <div className="flex-1 min-w-0 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-600">You Flagged</span>
            <span className="font-mono font-extrabold text-indigo-700">
              {submitted ? userCount : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-600">AI Flagged</span>
            <span className="font-mono font-extrabold text-rose-600">{aiCount}</span>
          </div>
          <p className="pt-0.5 text-[10px] leading-snug text-slate-500">
            {submitted
              ? pct >= 80
                ? 'Strong alignment with grounded evidence.'
                : pct >= 50
                ? 'Partial overlap — review side-by-side citations.'
                : 'Low overlap — inspect missed or extra flags.'
              : 'Submit your case verdict to score alignment.'}
          </p>
        </div>
      </div>
    </div>
  );
}

function SourceComparisonPanel({
  sideLabel,
  accentClass,
  side,
}: {
  sideLabel: string;
  accentClass: string;
  side: ConflictSide;
}) {
  const fmt = getFormatLabel(side.filename);
  const supportCount = side.supporting_docs?.length ?? 0;
  const jsonExcerpt = isJsonLike(side.exact_quote, side.filename);

  return (
    <div className="flex min-w-0 max-w-full flex-col justify-between overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-50/80 p-3.5 sm:p-4">
      <div className="space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            <span
              className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider ${accentClass}`}
            >
              {sideLabel}
            </span>
            <span
              className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${getFormatChipClass(
                fmt
              )}`}
            >
              .{fmt.toLowerCase()}
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-800 break-all">
              {side.filename}
            </span>
          </div>
          <span className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2 py-0.5 sm:px-2.5 sm:py-1 font-mono text-[11px] sm:text-xs font-semibold text-slate-600">
            {side.source_ref}
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 sm:px-3.5 sm:py-2.5">
          <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Extracted Claim / Value
          </div>
          <div className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-slate-900 break-words">
            {side.value}
          </div>
        </div>

        {jsonExcerpt ? (
          <div className="space-y-1.5 min-w-0">
            <span className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-violet-700">
              Verbatim Grounded Excerpt (Formatted JSON)
            </span>
            <JsonViewer
              content={side.exact_quote}
              filename={side.filename}
              maxHeightClass="max-h-40"
            />
          </div>
        ) : (
          <blockquote className="rounded-xl border-l-4 border-amber-400 bg-amber-50/70 px-3 py-2.5 sm:px-3.5 sm:py-3 text-xs sm:text-sm leading-relaxed text-slate-800 break-words">
            <span className="mb-1 block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Verbatim Grounded Excerpt
            </span>
            <mark className="rounded bg-amber-200/60 px-1 py-0.5 text-slate-900 font-medium">
              “{side.exact_quote}”
            </mark>
          </blockquote>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2.5 sm:pt-3 text-[11px] sm:text-xs">
        {side.quote_verified ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 sm:py-1 font-bold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Quote Verified
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 sm:py-1 font-bold text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            Manual Quote Check Needed
          </span>
        )}

        <span
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 sm:py-1 font-semibold text-slate-600"
          title={
            supportCount > 0
              ? `Supporting documents: ${side.supporting_docs.join(', ')}`
              : 'Single source document on this side'
          }
        >
          <FileCheck className="h-3.5 w-3.5 text-indigo-500" />
          {supportCount} supporting {supportCount === 1 ? 'doc' : 'docs'}
        </span>
      </div>
    </div>
  );
}

export default function MissionResultsPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();

  const [caseData, setCaseData] = useState<CaseDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ResultsTab>('conflicts');

  // Audio pair playback state
  const [playingConflictId, setPlayingConflictId] = useState<string | null>(null);
  const playbackTokenRef = useRef<number>(0);

  // Benign explanations expand/collapse map (open by default so context is visible)
  const [collapsedBenignMap, setCollapsedBenignMap] = useState<Record<string, boolean>>({});

  // Human review note drafts & submitting map
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [reviewingMap, setReviewingMap] = useState<Record<string, boolean>>({});
  const [reviewToast, setReviewToast] = useState<string | null>(null);

  // Export modal state
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [selectedExportFormat, setSelectedExportFormat] = useState<ExportFormat>('pdf');
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<boolean>(false);
  const exportCloseTimerRef = useRef<number | null>(null);

  // Timeline filter
  const [timelineConflictOnly, setTimelineConflictOnly] = useState<boolean>(false);

  // Extracted Facts filters
  const [factSearch, setFactSearch] = useState<string>('');
  const [factDocFilter, setFactDocFilter] = useState<string>('ALL');
  const [factEntityFilter, setFactEntityFilter] = useState<string>('ALL');

  const fetchCaseDetail = async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getCase(id);
      setCaseData(data);
      const initialNotes: Record<string, string> = {};
      for (const c of data.conflicts) {
        initialNotes[c.conflict_id] = c.reviewer_note || '';
      }
      setNoteDrafts(initialNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load case results.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!caseId) {
      setError('Missing case ID.');
      setLoading(false);
      return;
    }
    void fetchCaseDetail(caseId);
    return () => {
      playbackTokenRef.current += 1;
      stopNarration();
      if (exportCloseTimerRef.current !== null) {
        window.clearTimeout(exportCloseTimerRef.current);
      }
    };
  }, [caseId]);

  // Escape-to-close for Export Format Modal
  useEffect(() => {
    if (!exportModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isExporting) {
        setExportModalOpen(false);
        setExportError(null);
        setExportSuccess(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportModalOpen, isExporting]);

  const handleOpenExportModal = () => {
    playFeedbackChime('click');
    if (exportCloseTimerRef.current !== null) {
      window.clearTimeout(exportCloseTimerRef.current);
      exportCloseTimerRef.current = null;
    }
    setExportError(null);
    setExportSuccess(false);
    setExportModalOpen(true);
  };

  const handleCloseExportModal = () => {
    if (isExporting) return;
    if (exportCloseTimerRef.current !== null) {
      window.clearTimeout(exportCloseTimerRef.current);
      exportCloseTimerRef.current = null;
    }
    setExportError(null);
    setExportSuccess(false);
    setExportModalOpen(false);
  };

  const handleConfirmExport = async () => {
    if (!caseData || isExporting) return;
    playFeedbackChime('click');
    setIsExporting(true);
    setExportError(null);
    setExportSuccess(false);
    try {
      await api.downloadCaseReport(caseData.case_id, selectedExportFormat);
      playFeedbackChime('success');
      setExportSuccess(true);
      exportCloseTimerRef.current = window.setTimeout(() => {
        setExportModalOpen(false);
        setExportSuccess(false);
        exportCloseTimerRef.current = null;
      }, 1100);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Export failed. Please try again.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handlePlayConflictPair = async (conflict: ConflictFlag) => {
    playFeedbackChime('click');
    if (playingConflictId === conflict.conflict_id) {
      playbackTokenRef.current += 1;
      stopNarration();
      setPlayingConflictId(null);
      return;
    }

    const token = playbackTokenRef.current + 1;
    playbackTokenRef.current = token;
    stopNarration();
    setPlayingConflictId(conflict.conflict_id);

    try {
      await playNarration(
        `Source A, ${conflict.source_a.filename}, ${conflict.source_a.source_ref}: ${conflict.source_a.exact_quote}`,
        'witness_a'
      );
      if (playbackTokenRef.current !== token) return;
      await playNarration(
        `Source B, ${conflict.source_b.filename}, ${conflict.source_b.source_ref}: ${conflict.source_b.exact_quote}`,
        'log'
      );
    } finally {
      if (playbackTokenRef.current === token) {
        setPlayingConflictId(null);
      }
    }
  };

  const handleReviewConflict = async (conflictId: string, verdict: VerdictStatus) => {
    if (!caseData) return;
    setReviewingMap((prev) => ({ ...prev, [conflictId]: true }));
    try {
      const reviewerNote = (noteDrafts[conflictId] ?? '').trim();
      const response = await api.reviewConflict(
        caseData.case_id,
        conflictId,
        verdict,
        reviewerNote
      );
      playFeedbackChime(verdict === 'confirmed' ? 'warn' : 'success');
      setCaseData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          conflicts: prev.conflicts.map((item) =>
            item.conflict_id === conflictId ? response.conflict : item
          ),
        };
      });
      setNoteDrafts((prev) => ({
        ...prev,
        [conflictId]: response.conflict.reviewer_note || reviewerNote,
      }));
      setReviewToast(
        verdict === 'confirmed'
          ? 'Stamped: Confirmed for Human Follow-Up'
          : 'Stamped: Dismissed as Benign Explanation'
      );
      window.setTimeout(() => {
        setReviewToast(null);
      }, 3200);
    } catch (err) {
      setReviewToast(err instanceof Error ? err.message : 'Could not save review verdict.');
    } finally {
      setReviewingMap((prev) => ({ ...prev, [conflictId]: false }));
    }
  };

  const conflictById = useMemo(() => {
    const map = new Map<string, ConflictFlag>();
    if (caseData) {
      for (const c of caseData.conflicts) {
        map.set(c.conflict_id, c);
      }
    }
    return map;
  }, [caseData]);

  const userFlaggedSet = useMemo(() => {
    return new Set<string>(caseData?.user_verdict?.flagged_conflict_ids ?? []);
  }, [caseData]);

  const uniqueFactDocs = useMemo(() => {
    if (!caseData) return [];
    const set = new Set<string>();
    for (const d of caseData.documents) set.add(d.filename);
    for (const f of caseData.facts) set.add(f.filename);
    return Array.from(set);
  }, [caseData]);

  const uniqueFactEntities = useMemo(() => {
    if (!caseData) return [];
    const set = new Set<string>();
    for (const f of caseData.facts) {
      for (const ent of f.entity_ids) {
        if (ent.trim()) set.add(ent);
      }
    }
    return Array.from(set).sort();
  }, [caseData]);

  const filteredFacts = useMemo(() => {
    if (!caseData) return [];
    const query = factSearch.trim().toLowerCase();
    return caseData.facts.filter((f) => {
      if (factDocFilter !== 'ALL' && f.filename !== factDocFilter) return false;
      if (factEntityFilter !== 'ALL' && !f.entity_ids.includes(factEntityFilter)) return false;
      if (!query) return true;
      const haystack = [
        f.bucket_key,
        f.event_type,
        f.filename,
        f.source_ref,
        f.exact_quote,
        f.location || '',
        f.time_24h || '',
        f.date_iso || '',
        ...f.entity_ids,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [caseData, factSearch, factDocFilter, factEntityFilter]);

  const filteredTimeline = useMemo(() => {
    if (!caseData) return [];
    if (!timelineConflictOnly) return caseData.timeline;
    return caseData.timeline.filter((entry) => entry.flagged_conflict_ids.length > 0);
  }, [caseData, timelineConflictOnly]);

  if (loading) {
    return (
      <AppShell
        title="Audit Report"
        subtitle="Grounded Fact-Check Audit & Comparison"
      >
        <div className="py-16">
          <LoadingSpinner label="Compiling grounded cross-document audit & timeline..." />
        </div>
      </AppShell>
    );
  }

  if (error || !caseData) {
    return (
      <AppShell
        title="Audit Report Unavailable"
        subtitle="Grounded Fact-Check Audit & Comparison"
      >
        <TactileCard accent="crimson" className="mx-auto max-w-xl p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Unable to Load Case Audit
          </h2>
          <p className="text-sm text-slate-600">{error || 'Case record could not be found.'}</p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            {caseId && (
              <TactileButton
                variant="primary"
                onClick={() => {
                  void fetchCaseDetail(caseId);
                }}
              >
                Retry Loading
              </TactileButton>
            )}
            <TactileButton variant="secondary" onClick={() => navigate('/dashboard')}>
              Back to Dashboard
            </TactileButton>
          </div>
        </TactileCard>
      </AppShell>
    );
  }

  const verdictSubmitted = Boolean(caseData.user_verdict?.submitted);
  const agreementScore = clampPct(caseData.user_verdict?.agreement_score ?? 0);
  const aiConflictsCount = caseData.conflicts.length;
  const userConflictsCount = caseData.user_verdict?.flagged_conflict_ids?.length ?? 0;
  const factsCount = caseData.summary?.facts_extracted ?? caseData.facts.length;
  const benignSuppressedCount =
    caseData.summary?.benign_suppressed ?? caseData.benign_notes.length;
  const docsParsedCount = caseData.summary?.files_parsed ?? caseData.documents.length;
  const engineMode = caseData.summary?.engine_mode || 'deterministic-local';
  const confirmedCount = caseData.conflicts.filter((c) => c.verdict === 'confirmed').length;
  const dismissedCount = caseData.conflicts.filter((c) => c.verdict === 'dismissed').length;
  const pendingCount = caseData.conflicts.filter((c) => c.verdict === 'pending').length;
  const reviewedCount = confirmedCount + dismissedCount;
  const benignAndUncheckedTotal =
    caseData.benign_notes.length + caseData.unchecked_claims.length;

  const docFormats = Array.from(
    new Set(
      (caseData.summary?.doc_types && caseData.summary.doc_types.length > 0
        ? caseData.summary.doc_types
        : caseData.documents.map((d) => d.doc_type || getFormatLabel(d.filename))
      ).map((t) => t.replace(/^\./, '').toUpperCase())
    )
  );

  const printDateLabel = new Date().toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const activeExportOption =
    EXPORT_OPTIONS.find((opt) => opt.format === selectedExportFormat) ?? EXPORT_OPTIONS[0];

  return (
    <AppShell
      title={caseData.title}
      subtitle="Grounded Fact-Check Audit & Comparison"
      rightSlot={
        <div className="hidden sm:flex flex-wrap items-center gap-2 no-print print:hidden">
          <TactileButton
            variant="secondary"
            size="sm"
            onClick={() => {
              playFeedbackChime('click');
              window.print();
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Printer className="h-4 w-4 text-slate-600" />
              Print
            </span>
          </TactileButton>
          <TactileButton
            variant="secondary"
            size="sm"
            onClick={handleOpenExportModal}
          >
            <span className="inline-flex items-center gap-1.5">
              <Download className="h-4 w-4 text-indigo-600" />
              Export
            </span>
          </TactileButton>
          <TactileButton
            variant="primary"
            size="sm"
            onClick={() => {
              playFeedbackChime('click');
              navigate(`/mission/${caseData.case_id}`);
            }}
          >
            <span className="inline-flex items-center gap-1.5">
              <RotateCcw className="h-4 w-4" />
              Replay Mission
            </span>
          </TactileButton>
        </div>
      }
    >
      {/* ===================================================================
          INTERACTIVE SCREEN VIEW (hidden when printing)
         =================================================================== */}
      <div className="space-y-5 sm:space-y-6 print:hidden">
        {/* Compact Mobile Action Strip */}
        <div className="flex sm:hidden flex-wrap items-center gap-2 no-print">
          <TactileButton
            variant="secondary"
            size="sm"
            className="flex-1"
            onClick={() => {
              playFeedbackChime('click');
              window.print();
            }}
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <Printer className="h-3.5 w-3.5 text-slate-600" />
              Print
            </span>
          </TactileButton>
          <TactileButton
            variant="secondary"
            size="sm"
            className="flex-1"
            onClick={handleOpenExportModal}
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <Download className="h-3.5 w-3.5 text-indigo-600" />
              Export
            </span>
          </TactileButton>
          <TactileButton
            variant="primary"
            size="sm"
            className="flex-1"
            onClick={() => {
              playFeedbackChime('click');
              navigate(`/mission/${caseData.case_id}`);
            }}
          >
            <span className="inline-flex items-center justify-center gap-1.5">
              <RotateCcw className="h-3.5 w-3.5" />
              Replay
            </span>
          </TactileButton>
        </div>

        {reviewToast && (
          <div className="flex items-center justify-between rounded-2xl border-2 border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800 shadow-sm no-print print:hidden">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {reviewToast}
            </span>
            <button
              type="button"
              onClick={() => setReviewToast(null)}
              className="text-xs font-extrabold text-emerald-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Head-to-Head Banner ("You vs. AI") */}
        <TactileCard accent="indigo" className="p-5 sm:p-6">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                  <Scale className="h-3.5 w-3.5" />
                  Head-to-Head · You vs. AI
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-bold ${
                    engineMode === 'groq-hybrid'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-teal-200 bg-teal-50 text-teal-700'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Engine: {engineMode}
                </span>
                <StatusPill status={caseData.status} />
                {aiConflictsCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                    <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                    {reviewedCount}/{aiConflictsCount} Human-Reviewed
                  </span>
                )}
              </div>

              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                {verdictSubmitted
                  ? `Your Investigation Matched ${agreementScore}% of Grounded Audit Findings`
                  : 'Compare Your Detective Instincts Against the Grounded Verifier'}
              </h2>

              {verdictSubmitted ? (
                <div className="space-y-1 text-sm text-slate-600">
                  <p>
                    You flagged{' '}
                    <span className="font-extrabold text-slate-900">
                      {userConflictsCount}{' '}
                      {userConflictsCount === 1 ? 'discrepancy' : 'discrepancies'}
                    </span>{' '}
                    compared to{' '}
                    <span className="font-extrabold text-indigo-700">
                      {aiConflictsCount} grounded AI{' '}
                      {aiConflictsCount === 1 ? 'flag' : 'flags'}
                    </span>
                    . Review each side-by-side citation below to confirm leads or dismiss benign
                    explanations.
                  </p>
                  {caseData.user_verdict?.investigator_note && (
                    <p className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-xs text-slate-700">
                      <span className="font-extrabold text-indigo-700">Your Verdict Note: </span>
                      “{caseData.user_verdict.investigator_note}”
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-600">
                  You haven&apos;t locked in your personal case verdict yet. Submit your own
                  verdict to compute your <span className="font-bold">You vs. AI</span> agreement
                  score, or inspect the full grounded audit directly below.
                </p>
              )}
            </div>

            {/* Agreement Score Ring or Verdict CTA */}
            <div className="flex shrink-0 flex-col items-start sm:items-center justify-center rounded-2xl border-2 border-indigo-100 bg-indigo-50/60 px-6 py-4">
              {verdictSubmitted ? (
                <div className="text-center">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600">
                    Agreement Score
                  </div>
                  <div
                    className={`mt-1 text-4xl font-black tracking-tight ${
                      agreementScore >= 80
                        ? 'text-emerald-600'
                        : agreementScore >= 50
                        ? 'text-amber-600'
                        : 'text-rose-600'
                    }`}
                  >
                    {agreementScore}%
                  </div>
                  <div className="mt-1 text-xs font-bold text-slate-600">
                    You: {userConflictsCount} · AI: {aiConflictsCount}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 text-left sm:text-center no-print print:hidden">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                    Verdict Pending
                  </div>
                  <TactileButton
                    variant="primary"
                    size="md"
                    onClick={() => {
                      playFeedbackChime('click');
                      navigate(`/mission/${caseData.case_id}/verdict`);
                    }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      Submit Your Verdict
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  </TactileButton>
                </div>
              )}
            </div>
          </div>

          {/* 5 Audit Metric Tiles */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                AI vs. You Flags
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-xl font-black text-rose-600">{aiConflictsCount}</span>
                <span className="text-xs font-bold text-slate-400">vs</span>
                <span className="text-lg font-extrabold text-indigo-700">
                  {verdictSubmitted ? userConflictsCount : '—'}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Potential discrepancies
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Facts Extracted
              </div>
              <div className="mt-1 text-xl font-black text-slate-900">{factsCount}</div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Normalized claims &amp; events
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Benign Suppressed
              </div>
              <div className="mt-1 text-xl font-black text-teal-700">
                {benignSuppressedCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                False alarms prevented
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Documents Parsed
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-xl font-black text-slate-900">{docsParsedCount}</span>
                <div className="flex flex-wrap gap-1">
                  {docFormats.slice(0, 4).map((fmt) => (
                    <span
                      key={fmt}
                      className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600"
                    >
                      {fmt}
                    </span>
                  ))}
                </div>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                SHA-256 integrity hashed
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200 bg-slate-50/90 p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Audit Engine
              </div>
              <div className="mt-1 truncate font-mono text-sm font-extrabold text-indigo-700">
                {engineMode}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {caseData.summary?.processing_ms
                  ? `Verified in ${caseData.summary.processing_ms} ms`
                  : 'Deterministic quote verification'}
              </div>
            </div>
          </div>
        </TactileCard>

        {/* Visual Summary Charts Row */}
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3 sm:gap-4">
          <TactileCard className="p-4 sm:p-5">
            <DiscrepancyTypeBarChart conflicts={caseData.conflicts} />
          </TactileCard>
          <TactileCard className="p-4 sm:p-5">
            <ReviewStatusDonutChart
              confirmed={confirmedCount}
              dismissed={dismissedCount}
              pending={pendingCount}
            />
          </TactileCard>
          <TactileCard className="p-4 sm:p-5">
            <AgreementScoreRing
              score={agreementScore}
              submitted={verdictSubmitted}
              userCount={userConflictsCount}
              aiCount={aiConflictsCount}
            />
          </TactileCard>
        </div>

        {/* Mandatory Ethics Strip */}
        <div className="space-y-2">
          <SimDisclaimerBanner />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-xs font-bold text-amber-900">
            <span className="inline-flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Mandatory Ethics Guardrail:{' '}
                <strong className="underline decoration-amber-400 underline-offset-2">
                  Model Flag ≠ Proof of Wrongdoing — Human Review Required
                </strong>
              </span>
            </span>
            <span className="text-[11px] font-semibold text-amber-800">
              Clerical delays, clock drift, and separate trips can explain apparent clashes.
            </span>
          </div>
        </div>

        {/* 4 Interactive Tabs */}
        <div className="flex gap-2 overflow-x-auto pb-1 no-print print:hidden" role="tablist">
          {(
            [
              {
                id: 'conflicts',
                label: `Conflicts Side-by-Side (${caseData.conflicts.length})`,
                icon: ShieldAlert,
              },
              {
                id: 'timeline',
                label: `Unified Timeline (${caseData.timeline.length})`,
                icon: Clock,
              },
              {
                id: 'facts',
                label: `Extracted Facts (${caseData.facts.length})`,
                icon: Layers,
              },
              {
                id: 'benign',
                label: `Benign & Unchecked (${benignAndUncheckedTotal})`,
                icon: ShieldCheck,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  playFeedbackChime('click');
                  setActiveTab(tab.id);
                }}
                className={`inline-flex shrink-0 items-center gap-2 rounded-2xl border-2 px-4 py-2.5 text-sm font-extrabold transition-all ${
                  isActive
                    ? 'border-indigo-600 border-b-4 border-b-indigo-800 bg-indigo-600 text-white shadow-sm'
                    : 'border-slate-200 border-b-4 border-b-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: Conflicts Side-by-Side */}
        {activeTab === 'conflicts' && (
          <div className="space-y-5">
            {caseData.conflicts.length === 0 ? (
              <TactileCard accent="emerald" className="p-8 text-center space-y-4">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl border-2 border-emerald-200 bg-emerald-100 text-emerald-600">
                  <ShieldCheck className="h-9 w-9" />
                </div>
                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                    Clean Consistency Audit
                  </span>
                  <h3 className="text-2xl font-black text-slate-900">
                    0 Potential Conflicts Detected — All records are consistent!
                  </h3>
                  <p className="mx-auto max-w-xl text-sm leading-relaxed text-slate-600">
                    Every cross-document date, timestamp, location, quantity, and event sequence
                    aligned across all {docsParsedCount} parsed files with zero false alarms.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-3 pt-2 no-print print:hidden">
                  <TactileButton
                    variant="emerald"
                    size="sm"
                    onClick={() => setActiveTab('timeline')}
                  >
                    Inspect Unified Timeline ({caseData.timeline.length})
                  </TactileButton>
                  <TactileButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setActiveTab('facts')}
                  >
                    Browse Extracted Facts ({caseData.facts.length})
                  </TactileButton>
                </div>
              </TactileCard>
            ) : (
              caseData.conflicts.map((conflict, idx) => {
                const isPlaying = playingConflictId === conflict.conflict_id;
                const benignCollapsed = Boolean(collapsedBenignMap[conflict.conflict_id]);
                const noteValue = noteDrafts[conflict.conflict_id] ?? conflict.reviewer_note ?? '';
                const isSavingReview = Boolean(reviewingMap[conflict.conflict_id]);
                const userMatched = userFlaggedSet.has(conflict.conflict_id);

                const accentByType =
                  conflict.type === 'DATE_TIME'
                    ? 'crimson'
                    : conflict.type === 'LOCATION'
                    ? 'amber'
                    : conflict.type === 'QUANTITY'
                    ? 'violet'
                    : 'teal';

                return (
                  <TactileCard
                    key={conflict.conflict_id}
                    accent={accentByType}
                    className="p-5 sm:p-6 space-y-5"
                  >
                    {/* Top badges & tilted stamp */}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-slate-900 px-2 py-0.5 font-mono text-xs font-extrabold text-white">
                            #{idx + 1}
                          </span>
                          <ConflictBadge type={conflict.type} />
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${getConfidencePillClass(
                              conflict.confidence_label
                            )}`}
                          >
                            {conflict.confidence_label} · {conflict.confidence}%
                          </span>
                          {conflict.delta && (
                            <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 font-mono text-xs font-extrabold text-rose-700">
                              Δ {conflict.delta}
                            </span>
                          )}
                          <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
                            {conflict.entity_label}
                          </span>
                          {verdictSubmitted && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                                userMatched
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-700'
                              }`}
                            >
                              {userMatched ? 'You Flagged This ✓' : 'AI Flagged Only'}
                            </span>
                          )}
                        </div>

                        <h3 className="text-lg font-extrabold text-slate-900">
                          {conflict.summary}
                        </h3>
                        <p className="text-xs font-medium text-slate-500">
                          {conflict.disclaimer}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 shrink-0">
                        {/* Tilted Human Review Stamp */}
                        {conflict.verdict === 'confirmed' && (
                          <div className="-rotate-3 rounded-xl border-2 border-amber-600 bg-amber-50 px-3 py-1.5 text-xs font-black uppercase tracking-widest text-amber-800 shadow-sm">
                            Confirmed for Follow-Up
                          </div>
                        )}
                        {conflict.verdict === 'dismissed' && (
                          <div className="rotate-2 rounded-xl border-2 border-slate-500 bg-slate-100 px-3 py-1.5 text-xs font-black uppercase tracking-widest text-slate-700 shadow-sm">
                            Dismissed as Benign
                          </div>
                        )}

                        <TactileButton
                          variant={isPlaying ? 'amber' : 'secondary'}
                          size="sm"
                          onClick={() => {
                            void handlePlayConflictPair(conflict);
                          }}
                          className="no-print print:hidden"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {isPlaying ? (
                              <>
                                <Square className="h-3.5 w-3.5 fill-current" />
                                Stop Audio
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-4 w-4 text-indigo-600" />
                                Play Conflict Pair
                              </>
                            )}
                          </span>
                        </TactileButton>
                      </div>
                    </div>

                    {/* Side-by-Side Comparison Grid */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      <SourceComparisonPanel
                        sideLabel="Source A"
                        accentClass="bg-indigo-100 text-indigo-800"
                        side={conflict.source_a}
                      />
                      <SourceComparisonPanel
                        sideLabel="Source B"
                        accentClass="bg-rose-100 text-rose-800"
                        side={conflict.source_b}
                      />
                    </div>

                    {/* Plausible Benign Explanations */}
                    {conflict.benign_explanations.length > 0 && (
                      <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedBenignMap((prev) => ({
                              ...prev,
                              [conflict.conflict_id]: !prev[conflict.conflict_id],
                            }))
                          }
                          className="flex w-full items-center justify-between text-left"
                        >
                          <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-900">
                            <Info className="h-4 w-4 text-amber-700" />
                            Plausible Benign Explanations ({conflict.benign_explanations.length})
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 no-print print:hidden">
                            {benignCollapsed ? (
                              <>
                                Show <ChevronDown className="h-4 w-4" />
                              </>
                            ) : (
                              <>
                                Hide <ChevronUp className="h-4 w-4" />
                              </>
                            )}
                          </span>
                        </button>

                        {!benignCollapsed && (
                          <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm text-slate-700">
                            {conflict.benign_explanations.map((reason, rIdx) => (
                              <li key={rIdx} className="leading-relaxed">
                                {reason}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {/* Human Review Verdict Controls */}
                    <div className="rounded-2xl border-2 border-slate-200 bg-slate-50/70 p-4 space-y-3 no-print print:hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor={`review-note-${conflict.conflict_id}`}
                          className="text-xs font-extrabold uppercase tracking-wider text-slate-700"
                        >
                          Human Reviewer Audit Stamp &amp; Note
                        </label>
                        {conflict.reviewed_at && (
                          <span className="font-mono text-[11px] text-slate-500">
                            Last stamped: {new Date(conflict.reviewed_at).toLocaleString()}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-3 md:flex-row md:items-center">
                        <input
                          id={`review-note-${conflict.conflict_id}`}
                          type="text"
                          value={noteValue}
                          onChange={(e) =>
                            setNoteDrafts((prev) => ({
                              ...prev,
                              [conflict.conflict_id]: e.target.value,
                            }))
                          }
                          placeholder="Add context before stamping (e.g., verify gate clock timezone or physical pallet tally)..."
                          className="w-full flex-1 rounded-xl border-2 border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                        />

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <TactileButton
                            variant={conflict.verdict === 'confirmed' ? 'amber' : 'emerald'}
                            size="sm"
                            disabled={isSavingReview}
                            onClick={() => {
                              void handleReviewConflict(conflict.conflict_id, 'confirmed');
                            }}
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="h-4 w-4" />
                              Confirm for Follow-Up
                            </span>
                          </TactileButton>

                          <TactileButton
                            variant="secondary"
                            size="sm"
                            disabled={isSavingReview}
                            onClick={() => {
                              void handleReviewConflict(conflict.conflict_id, 'dismissed');
                            }}
                          >
                            Dismiss as Benign
                          </TactileButton>
                        </div>
                      </div>
                    </div>
                  </TactileCard>
                );
              })
            )}
          </div>
        )}

        {/* TAB 2: Unified Timeline */}
        {activeTab === 'timeline' && (
          <TactileCard className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  Unified Cross-Format Chronological Timeline
                </h3>
                <p className="text-xs text-slate-500">
                  Merged events across all parsed documents (.txt, .csv, .json, .pdf, .docx) sorted
                  chronologically.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <TactileButton
                  variant={timelineConflictOnly ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    playFeedbackChime('click');
                    setTimelineConflictOnly((v) => !v);
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Filter className="h-3.5 w-3.5" />
                    {timelineConflictOnly ? 'Showing Discrepancies Only' : 'Filter Conflict Events'}
                  </span>
                </TactileButton>
              </div>
            </div>

            {filteredTimeline.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">
                {timelineConflictOnly
                  ? 'No conflict-linked timestamps match this filter.'
                  : 'No timestamped events were extracted for this timeline.'}
              </div>
            ) : (
              <div className="relative ml-3 border-l-2 border-slate-200 pl-6 space-y-5">
                {filteredTimeline.map((entry, idx) => {
                  const hasConflicts = entry.flagged_conflict_ids.length > 0;
                  const linkedConflicts = entry.flagged_conflict_ids
                    .map((cid) => conflictById.get(cid))
                    .filter((item): item is ConflictFlag => Boolean(item));
                  const isSequenceClash = linkedConflicts.some((c) => c.type === 'SEQUENCE');
                  const fmt = getFormatLabel(entry.filename);

                  const dotClass = hasConflicts
                    ? isSequenceClash
                      ? 'border-teal-600 bg-teal-500 ring-4 ring-teal-100'
                      : 'border-rose-600 bg-rose-500 ring-4 ring-rose-100'
                    : 'border-indigo-500 bg-white ring-4 ring-indigo-50';

                  const cardBorderClass = hasConflicts
                    ? isSequenceClash
                      ? 'border-teal-300 bg-teal-50/30'
                      : 'border-rose-300 bg-rose-50/30'
                    : 'border-slate-200 bg-slate-50/70';

                  return (
                    <div key={`${entry.segment_id}-${idx}`} className="relative min-w-0">
                      <span
                        className={`absolute -left-[33px] top-4 h-4 w-4 rounded-full border-2 ${dotClass}`}
                      />

                      <div className={`min-w-0 max-w-full overflow-hidden rounded-2xl border-2 p-4 space-y-2.5 ${cardBorderClass}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-extrabold text-white">
                              {entry.display_time}
                            </span>
                            {entry.certainty === 'estimated' && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-extrabold text-amber-800">
                                ~ estimated
                              </span>
                            )}
                            <span className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-bold text-indigo-700">
                              {entry.entity}
                            </span>
                            {entry.location && (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                                <MapPin className="h-3.5 w-3.5 text-amber-600" />
                                {entry.location}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${getFormatChipClass(
                                fmt
                              )}`}
                            >
                              {fmt}
                            </span>
                            <span className="text-xs font-bold text-slate-700">
                              {entry.filename}
                            </span>
                            <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-500">
                              {entry.source_ref}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-sm font-extrabold text-slate-900">
                            {entry.event_label}{' '}
                            <span className="font-mono text-xs font-semibold text-slate-500">
                              ({entry.event_type})
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-400">
                            {entry.timestamp_iso}
                          </span>
                        </div>

                        {isJsonLike(entry.exact_quote, entry.filename) ? (
                          <div className="min-w-0 max-w-full">
                            <JsonViewer
                              content={entry.exact_quote}
                              filename={entry.filename}
                              title={entry.source_ref}
                              maxHeightClass="max-h-36"
                            />
                          </div>
                        ) : (
                          <p className="rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs leading-relaxed text-slate-700 break-words">
                            “{entry.exact_quote}”
                          </p>
                        )}

                        {hasConflicts && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span
                              className={`text-xs font-extrabold ${
                                isSequenceClash ? 'text-teal-700' : 'text-rose-700'
                              }`}
                            >
                              Linked Discrepancy:
                            </span>
                            {entry.flagged_conflict_ids.map((cid) => {
                              const linked = conflictById.get(cid);
                              return (
                                <button
                                  key={cid}
                                  type="button"
                                  onClick={() => setActiveTab('conflicts')}
                                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-extrabold transition hover:opacity-90 ${
                                    linked?.type === 'SEQUENCE'
                                      ? 'border-teal-300 bg-teal-100 text-teal-800'
                                      : 'border-rose-300 bg-rose-100 text-rose-800'
                                  }`}
                                >
                                  {linked ? `${linked.type} · ${linked.entity_label}` : cid}
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TactileCard>
        )}

        {/* TAB 3: Extracted Facts */}
        {activeTab === 'facts' && (
          <TactileCard className="p-5 sm:p-6 space-y-4 min-w-0 max-w-full overflow-hidden">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between min-w-0">
              <div className="min-w-0">
                <h3 className="text-lg font-extrabold text-slate-900">
                  Structured Extracted Facts ({filteredFacts.length} of {caseData.facts.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Every atomic claim grounded to an exact source segment before cross-document
                  bucketing.
                </p>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center min-w-0">
                <div className="relative min-w-0 sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={factSearch}
                    onChange={(e) => setFactSearch(e.target.value)}
                    placeholder="Search bucket, quote, location..."
                    className="w-full rounded-xl border-2 border-slate-200 bg-slate-50 pl-9 pr-3 py-1.5 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter by document"
                  value={factDocFilter}
                  onChange={(e) => setFactDocFilter(e.target.value)}
                  className="min-w-0 max-w-full rounded-xl border-2 border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:bg-white focus:outline-none"
                >
                  <option value="ALL">All Documents ({uniqueFactDocs.length})</option>
                  {uniqueFactDocs.map((doc) => (
                    <option key={doc} value={doc}>
                      {doc}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by entity"
                  value={factEntityFilter}
                  onChange={(e) => setFactEntityFilter(e.target.value)}
                  className="min-w-0 max-w-full rounded-xl border-2 border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:bg-white focus:outline-none"
                >
                  <option value="ALL">All Entities ({uniqueFactEntities.length})</option>
                  {uniqueFactEntities.map((ent) => (
                    <option key={ent} value={ent}>
                      {ent}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredFacts.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">
                No extracted facts match your current search or filter selection.
              </div>
            ) : (
              <div className="space-y-3 min-w-0 max-w-full">
                {filteredFacts.map((fact) => {
                  const isJsonQuote = isJsonLike(fact.exact_quote, fact.filename);
                  const timePrimary = fact.time_24h || fact.timestamp_iso || fact.date_iso || '—';
                  const hasSeparateDate = Boolean(fact.time_24h && fact.date_iso);
                  const qtyValue =
                    fact.quantity !== null && fact.quantity !== undefined
                      ? `${fact.quantity}${fact.unit ? ` ${fact.unit}` : ''}`
                      : '—';
                  const hasSequence = Boolean(fact.sequence_before || fact.sequence_after);

                  return (
                    <article
                      key={fact.fact_id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3 min-w-0 max-w-full overflow-hidden hover:border-slate-300 transition-colors"
                    >
                      {/* Header Row */}
                      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
                          <span className="inline-flex max-w-full items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-bold text-indigo-700 break-all">
                            {fact.bucket_key}
                          </span>
                          <span className="inline-flex max-w-full items-center rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-bold text-slate-700 break-words">
                            {fact.event_type}
                          </span>
                          {fact.entity_ids.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 max-w-full">
                              {fact.entity_ids.map((ent) => (
                                <span
                                  key={ent}
                                  className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700 break-all"
                                >
                                  {ent}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
                          {fact.certainty === 'estimated' ? (
                            <span className="inline-flex shrink-0 items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700">
                              estimated
                            </span>
                          ) : (
                            <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                              exact
                            </span>
                          )}
                          <span className="inline-flex max-w-full items-center rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-xs text-slate-600 break-all">
                            {fact.filename} · {fact.source_ref}
                          </span>
                        </div>
                      </div>

                      {/* Structured Metadata Grid */}
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 min-w-0">
                        <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Time
                          </div>
                          <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 break-words">
                            {timePrimary}
                            {hasSeparateDate && (
                              <span className="ml-1.5 font-normal text-slate-500">
                                {fact.date_iso}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Location
                          </div>
                          <div className="mt-0.5 text-xs font-bold text-slate-900 break-words">
                            {fact.location || '—'}
                          </div>
                        </div>

                        <div className="col-span-2 sm:col-span-1 min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            Quantity
                          </div>
                          <div className="mt-0.5 font-mono text-xs font-bold text-slate-900 break-words">
                            {qtyValue}
                          </div>
                        </div>
                      </div>

                      {hasSequence && (
                        <div className="flex flex-wrap items-center">
                          <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 font-mono text-xs font-bold text-teal-700 break-words">
                            {fact.sequence_before || '…'} → {fact.sequence_after || '…'}
                          </span>
                        </div>
                      )}

                      {/* Full-Width Source Excerpt */}
                      <div className="w-full min-w-0">
                        {isJsonQuote ? (
                          <JsonViewer
                            content={fact.exact_quote}
                            filename={fact.filename}
                            title={fact.source_ref}
                            maxHeightClass="max-h-44"
                          />
                        ) : (
                          <blockquote className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm italic text-slate-700 break-words">
                            “{fact.exact_quote}”
                          </blockquote>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </TactileCard>
        )}

        {/* TAB 4: Benign & Unchecked */}
        {activeTab === 'benign' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Benign Notes Section */}
            <TactileCard accent="teal" className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-teal-800">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    False-Positive Suppression Proof
                  </span>
                  <h3 className="mt-1.5 text-lg font-extrabold text-slate-900">
                    Benign Noise &amp; Controls ({caseData.benign_notes.length})
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600">
                    Shows why separate entities/deliveries (e.g., distinct vehicles or batches) and
                    hedged human estimates (e.g., &ldquo;around 9:30 PM&rdquo;) were deliberately{' '}
                    <strong>NOT</strong> falsely flagged as contradictions.
                  </p>
                </div>
              </div>

              {caseData.benign_notes.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500">
                  No benign suppression notes recorded for this case.
                </div>
              ) : (
                <div className="space-y-3">
                  {caseData.benign_notes.map((note) => {
                    const meta = getBenignKindMeta(note.kind);
                    return (
                      <div
                        key={note.note_id}
                        className="rounded-2xl border-2 border-slate-200 bg-slate-50/80 p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${meta.pillClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="font-mono text-[11px] text-slate-400">
                            {note.note_id}
                          </span>
                        </div>
                        <h4 className="text-sm font-extrabold text-slate-900">{note.title}</h4>
                        <p className="text-xs leading-relaxed text-slate-700">
                          {note.description}
                        </p>
                        {note.related_refs.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[11px] font-bold text-slate-500">
                              Citations:
                            </span>
                            {note.related_refs.map((refStr, idx) => (
                              <span
                                key={`${note.note_id}-ref-${idx}`}
                                className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600"
                              >
                                {refStr}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </TactileCard>

            {/* Unchecked Single-Source Claims Section */}
            <TactileCard accent="amber" className="p-5 sm:p-6 space-y-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                  <FileText className="h-3.5 w-3.5" />
                  Corroboration Gap Log
                </span>
                <h3 className="mt-1.5 text-lg font-extrabold text-slate-900">
                  Unchecked Single-Source Claims ({caseData.unchecked_claims.length})
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Claims appearing in only a single document without a second independent record to
                  corroborate or contradict them.
                </p>
              </div>

              {caseData.unchecked_claims.length === 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 text-center text-xs font-semibold text-emerald-800">
                  Every extracted claim had cross-document coverage — 0 single-source gaps!
                </div>
              ) : (
                <div className="space-y-3">
                  {caseData.unchecked_claims.map((claim) => (
                    <div
                      key={claim.fact_id}
                      className="min-w-0 max-w-full overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-50/80 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-900 break-all">
                          {claim.filename}
                        </span>
                        <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                          {claim.source_ref}
                        </span>
                      </div>
                      {isJsonLike(claim.exact_quote, claim.filename) ? (
                        <div className="min-w-0 max-w-full">
                          <JsonViewer
                            content={claim.exact_quote}
                            filename={claim.filename}
                            maxHeightClass="max-h-32"
                          />
                        </div>
                      ) : (
                        <blockquote className="rounded-xl border-l-4 border-slate-300 bg-white px-3 py-2 text-xs leading-relaxed text-slate-700 break-words">
                          “{claim.exact_quote}”
                        </blockquote>
                      )}
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-800">
                        <Play className="h-3 w-3 fill-current" />
                        {claim.reason}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TactileCard>
          </div>
        )}
      </div>

      {/* ===================================================================
          DEDICATED EXECUTIVE PRINT REPORT (visible only when printing A4 PDF)
         =================================================================== */}
      <div className="hidden print:block executive-print-report space-y-5 text-slate-900">
        {/* 1. Formal Executive Header */}
        <header className="border-b-2 border-slate-900 pb-3.5 print-avoid-break">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="inline-flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-indigo-700">
                <span>Contradiction Hunter</span>
                <span className="text-slate-300">•</span>
                <span>Executive Audit Report</span>
              </div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900 leading-tight">
                {caseData.title}
              </h1>
              {caseData.subtitle && (
                <p className="text-xs font-medium text-slate-600">{caseData.subtitle}</p>
              )}
            </div>
            <div className="shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-right">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-amber-800">
                Fictional Data Notice
              </div>
              <div className="text-[10px] font-semibold text-amber-900">
                Simulation Only · Human Review
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[10px]">
            <div>
              <div className="font-bold uppercase tracking-wider text-slate-400">Case ID</div>
              <div className="mt-0.5 font-mono font-bold text-slate-800 break-all">
                {caseData.case_id}
              </div>
            </div>
            <div>
              <div className="font-bold uppercase tracking-wider text-slate-400">Printed Date</div>
              <div className="mt-0.5 font-semibold text-slate-800">{printDateLabel}</div>
            </div>
            <div>
              <div className="font-bold uppercase tracking-wider text-slate-400">Engine Mode</div>
              <div className="mt-0.5 font-mono font-bold text-indigo-700">{engineMode}</div>
            </div>
            <div>
              <div className="font-bold uppercase tracking-wider text-slate-400">Documents</div>
              <div className="mt-0.5 font-semibold text-slate-800">
                {docsParsedCount} parsed ({docFormats.join(', ') || 'N/A'})
              </div>
            </div>
          </div>
        </header>

        {/* 2. KPI Summary Grid */}
        <section className="print-avoid-break">
          <div className="grid grid-cols-6 gap-2">
            <div className="rounded-lg border border-slate-300 bg-white p-2.5">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                Files Parsed
              </div>
              <div className="mt-0.5 text-lg font-black text-slate-900">{docsParsedCount}</div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-white p-2.5">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                Facts Extracted
              </div>
              <div className="mt-0.5 text-lg font-black text-slate-900">{factsCount}</div>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-2.5">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-rose-700">
                Conflicts
              </div>
              <div className="mt-0.5 text-lg font-black text-rose-700">{aiConflictsCount}</div>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-amber-800">
                Confirmed
              </div>
              <div className="mt-0.5 text-lg font-black text-amber-800">{confirmedCount}</div>
            </div>
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-2.5">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-teal-800">
                Dismissed / Pend
              </div>
              <div className="mt-0.5 text-lg font-black text-teal-800">
                {dismissedCount} <span className="text-xs font-bold text-slate-500">/ {pendingCount}</span>
              </div>
            </div>
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-2.5">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-indigo-700">
                Agreement %
              </div>
              <div className="mt-0.5 text-lg font-black text-indigo-700">
                {verdictSubmitted ? `${agreementScore}%` : 'Pending'}
              </div>
            </div>
          </div>
        </section>

        {/* 3. Side-by-Side SVG Summary Charts */}
        <section className="grid grid-cols-3 gap-3 print-avoid-break">
          <div className="rounded-lg border border-slate-300 bg-white p-3">
            <DiscrepancyTypeBarChart conflicts={caseData.conflicts} compact />
          </div>
          <div className="rounded-lg border border-slate-300 bg-white p-3">
            <ReviewStatusDonutChart
              confirmed={confirmedCount}
              dismissed={dismissedCount}
              pending={pendingCount}
              compact
            />
          </div>
          <div className="rounded-lg border border-slate-300 bg-white p-3">
            <AgreementScoreRing
              score={agreementScore}
              submitted={verdictSubmitted}
              userCount={userConflictsCount}
              aiCount={aiConflictsCount}
              compact
            />
          </div>
        </section>

        {/* 4. Full List of Flagged Discrepancies */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between border-b border-slate-300 pb-1">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-900">
              Flagged Discrepancies ({caseData.conflicts.length})
            </h2>
            <span className="text-[10px] font-semibold text-slate-500">
              Benign suppressed: {benignSuppressedCount}
            </span>
          </div>

          {caseData.conflicts.length === 0 ? (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-center print-avoid-break">
              <div className="text-sm font-black text-emerald-800">
                0 Potential Conflicts Detected — All records are consistent.
              </div>
              <p className="mt-1 text-xs text-emerald-700">
                All extracted dates, timestamps, locations, quantities, and sequences aligned across{' '}
                {docsParsedCount} parsed documents.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {caseData.conflicts.map((conflict, idx) => {
                const aIsJson = isJsonLike(conflict.source_a.exact_quote, conflict.source_a.filename);
                const bIsJson = isJsonLike(conflict.source_b.exact_quote, conflict.source_b.filename);
                const verdictPillClass =
                  conflict.verdict === 'confirmed'
                    ? 'border-amber-500 bg-amber-50 text-amber-900'
                    : conflict.verdict === 'dismissed'
                    ? 'border-teal-500 bg-teal-50 text-teal-900'
                    : 'border-slate-300 bg-slate-100 text-slate-700';

                return (
                  <article
                    key={`print-${conflict.conflict_id}`}
                    className="rounded-lg border border-slate-300 bg-white p-3 space-y-2.5 print-avoid-break"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono font-bold text-white">
                            #{idx + 1}
                          </span>
                          <span className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-extrabold uppercase text-slate-800">
                            {conflict.type.replace('_', '/')}
                          </span>
                          <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono font-bold text-slate-700">
                            {conflict.entity_label}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-bold ${getConfidencePillClass(
                              conflict.confidence_label
                            )}`}
                          >
                            {conflict.confidence_label} · {conflict.confidence}%
                          </span>
                          {conflict.delta && (
                            <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono font-bold text-rose-700">
                              Δ {conflict.delta}
                            </span>
                          )}
                        </div>
                        <h3 className="text-xs font-extrabold text-slate-900">
                          {conflict.summary}
                        </h3>
                      </div>

                      <div className="shrink-0 text-right space-y-0.5">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 text-[9px] font-black uppercase tracking-wider ${verdictPillClass}`}
                        >
                          {conflict.verdict === 'confirmed'
                            ? 'Confirmed Follow-Up'
                            : conflict.verdict === 'dismissed'
                            ? 'Dismissed Benign'
                            : 'Pending Review'}
                        </span>
                        {conflict.reviewed_at && (
                          <div className="font-mono text-[8.5px] text-slate-500">
                            {new Date(conflict.reviewed_at).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Side-by-side Quote A vs Quote B */}
                    <div className="grid grid-cols-2 gap-2.5">
                      {[
                        { label: 'Quote A', side: conflict.source_a, isJson: aIsJson, hdr: 'text-indigo-800 bg-indigo-50 border-indigo-200' },
                        { label: 'Quote B', side: conflict.source_b, isJson: bIsJson, hdr: 'text-rose-800 bg-rose-50 border-rose-200' },
                      ].map(({ label, side, isJson, hdr }) => (
                        <div
                          key={label}
                          className="rounded border border-slate-200 bg-slate-50/70 p-2 space-y-1.5 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-1 text-[9.5px]">
                            <span className={`rounded border px-1.5 py-0.5 font-extrabold uppercase ${hdr}`}>
                              {label}
                            </span>
                            <span className="font-mono text-slate-600 truncate">
                              {side.filename} · {side.source_ref}
                            </span>
                          </div>
                          <div className="font-mono text-[10px] font-bold text-slate-900">
                            Claim: {side.value}
                          </div>
                          {isJson ? (
                            <pre className="rounded border border-slate-200 bg-white p-1.5 font-mono text-[9px] leading-snug text-slate-800 whitespace-pre-wrap break-words">
                              {formatPrettyJson(side.exact_quote)}
                            </pre>
                          ) : (
                            <blockquote className="rounded border-l-2 border-amber-400 bg-white px-2 py-1 text-[10px] leading-snug text-slate-800">
                              “{side.exact_quote}”
                            </blockquote>
                          )}
                          <div className="text-[9px] font-semibold text-slate-500">
                            {side.quote_verified ? 'Quote verified verbatim ✓' : 'Manual quote check advised'}
                          </div>
                        </div>
                      ))}
                    </div>

                    {conflict.benign_explanations.length > 0 && (
                      <div className="rounded border border-amber-200 bg-amber-50/50 px-2.5 py-1.5 text-[10px] text-slate-700">
                        <span className="font-extrabold uppercase tracking-wider text-amber-900">
                          Benign Explanations:{' '}
                        </span>
                        {conflict.benign_explanations.join(' • ')}
                      </div>
                    )}

                    {conflict.reviewer_note && (
                      <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-800">
                        <span className="font-extrabold uppercase tracking-wider text-slate-600">
                          Reviewer Note:{' '}
                        </span>
                        {conflict.reviewer_note}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* 5. Chronological Timeline Summary Table */}
        <section className="space-y-2">
          <h2 className="border-b border-slate-300 pb-1 text-sm font-black uppercase tracking-wider text-slate-900">
            Chronological Timeline Summary ({caseData.timeline.length})
          </h2>
          {caseData.timeline.length === 0 ? (
            <p className="text-xs text-slate-500">No timestamped events recorded.</p>
          ) : (
            <table className="w-full border-collapse border border-slate-300 text-left text-[10px]">
              <thead>
                <tr className="bg-slate-100 text-[9px] font-extrabold uppercase tracking-wider text-slate-700">
                  <th className="border border-slate-300 px-2 py-1.5">Time</th>
                  <th className="border border-slate-300 px-2 py-1.5">Entity</th>
                  <th className="border border-slate-300 px-2 py-1.5">Event / Location</th>
                  <th className="border border-slate-300 px-2 py-1.5">Source</th>
                  <th className="border border-slate-300 px-2 py-1.5">Certainty</th>
                  <th className="border border-slate-300 px-2 py-1.5">Status</th>
                </tr>
              </thead>
              <tbody>
                {caseData.timeline.map((entry, idx) => {
                  const hasFlag = entry.flagged_conflict_ids.length > 0;
                  return (
                    <tr
                      key={`print-tl-${entry.segment_id}-${idx}`}
                      className={`print-avoid-break ${hasFlag ? 'bg-rose-50/40' : 'bg-white'}`}
                    >
                      <td className="border border-slate-300 px-2 py-1.5 font-mono font-bold whitespace-nowrap">
                        {entry.display_time}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono font-semibold text-indigo-800">
                        {entry.entity}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">
                        <span className="font-bold text-slate-900">{entry.event_label}</span>
                        {entry.location && (
                          <span className="text-slate-600"> · {entry.location}</span>
                        )}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono text-slate-700">
                        {entry.filename} ({entry.source_ref})
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 capitalize">
                        {entry.certainty}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 font-bold whitespace-nowrap">
                        {hasFlag ? (
                          <span className="text-rose-700">
                            Flagged ({entry.flagged_conflict_ids.length})
                          </span>
                        ) : (
                          <span className="text-emerald-700">Aligned</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>

        {/* 6. Benign Controls & Unchecked Claims */}
        <section className="grid grid-cols-2 gap-3 pt-1">
          <div className="space-y-1.5">
            <h2 className="border-b border-slate-300 pb-1 text-xs font-black uppercase tracking-wider text-slate-900">
              Benign Controls &amp; Suppressed Noise ({caseData.benign_notes.length})
            </h2>
            {caseData.benign_notes.length === 0 ? (
              <p className="text-[10px] text-slate-500">None recorded.</p>
            ) : (
              <ul className="space-y-1.5 text-[10px]">
                {caseData.benign_notes.map((note) => (
                  <li
                    key={`print-bn-${note.note_id}`}
                    className="rounded border border-slate-200 bg-slate-50/70 p-2 print-avoid-break"
                  >
                    <div className="font-extrabold text-slate-900">{note.title}</div>
                    <div className="text-slate-600 leading-snug">{note.description}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1.5">
            <h2 className="border-b border-slate-300 pb-1 text-xs font-black uppercase tracking-wider text-slate-900">
              Unchecked Single-Source Claims ({caseData.unchecked_claims.length})
            </h2>
            {caseData.unchecked_claims.length === 0 ? (
              <p className="text-[10px] text-slate-500">
                All extracted claims had cross-document coverage.
              </p>
            ) : (
              <ul className="space-y-1.5 text-[10px]">
                {caseData.unchecked_claims.map((claim) => (
                  <li
                    key={`print-uc-${claim.fact_id}`}
                    className="rounded border border-slate-200 bg-slate-50/70 p-2 print-avoid-break"
                  >
                    <div className="font-mono font-bold text-slate-800">
                      {claim.filename} · {claim.source_ref}
                    </div>
                    <div className="text-slate-700 leading-snug">“{claim.exact_quote}”</div>
                    <div className="text-amber-800 font-semibold">{claim.reason}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* 7. Mandatory Footer Disclaimer */}
        <footer className="mt-4 border-t-2 border-slate-900 pt-2.5 flex items-center justify-between gap-4 text-[10px] print-avoid-break">
          <div className="font-black text-slate-900">
            Model flag is never proof of wrongdoing — human review required.
          </div>
          <div className="text-slate-500 whitespace-nowrap">
            Contradiction Hunter · Fictional simulation data · {printDateLabel}
          </div>
        </footer>
      </div>

      {/* ===================================================================
          EXPORT FORMAT MODAL (centered card on desktop / bottom-sheet mobile)
         =================================================================== */}
      {exportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4 no-print print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handleCloseExportModal();
            }
          }}
        >
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl border-2 border-slate-200 border-b-0 sm:border-b-4 sm:border-b-slate-300 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[90dvh] app-safe-bottom">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div>
                <h2
                  id="export-modal-title"
                  className="text-lg font-black text-slate-900 leading-tight"
                >
                  Export Case Report
                </h2>
                <p className="mt-0.5 text-xs font-medium text-slate-500">
                  Choose a file format to download
                </p>
              </div>
              <button
                type="button"
                aria-label="Close export modal"
                disabled={isExporting}
                onClick={handleCloseExportModal}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border-2 border-slate-200 bg-slate-50 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 5 Selectable Tactile Format Cards */}
            <div
              className="overflow-y-auto px-5 py-4 sm:px-6 space-y-2.5 touch-scroll"
              role="radiogroup"
              aria-label="Export file format"
            >
              {EXPORT_OPTIONS.map((option) => {
                const Icon = option.icon;
                const isSelected = selectedExportFormat === option.format;
                return (
                  <button
                    key={option.format}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={isExporting}
                    onClick={() => {
                      playFeedbackChime('click');
                      setSelectedExportFormat(option.format);
                      setExportError(null);
                      setExportSuccess(false);
                    }}
                    className={`w-full flex items-center gap-3.5 rounded-2xl border-2 p-3.5 text-left transition-all ${
                      isSelected
                        ? 'border-indigo-500 border-b-4 border-b-indigo-700 bg-indigo-50/60 shadow-sm'
                        : 'border-slate-200 border-b-4 border-b-slate-300 bg-white hover:bg-slate-50'
                    } disabled:opacity-60`}
                  >
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${option.iconBgClass}`}
                    >
                      <Icon className={`h-5 w-5 ${option.iconColorClass}`} />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900">
                          {option.label}
                        </span>
                        <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                          {option.extension}
                        </span>
                        {option.recommended && (
                          <span className="rounded-full border border-indigo-200 bg-indigo-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
                            Recommended
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 leading-snug">
                        {option.description}
                      </p>
                    </div>

                    <div
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        isSelected
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                    </div>
                  </button>
                );
              })}

              {exportError && (
                <div className="flex items-start gap-2 rounded-xl border-2 border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>{exportError}</span>
                </div>
              )}

              {exportSuccess && (
                <div className="flex items-center gap-2 rounded-xl border-2 border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>Downloaded! Your {activeExportOption.extension.toUpperCase()} report is ready.</span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 sm:px-6">
              <button
                type="button"
                disabled={isExporting}
                onClick={handleCloseExportModal}
                className="rounded-xl px-4 py-2.5 text-xs font-extrabold text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50"
              >
                Cancel
              </button>
              <TactileButton
                variant={exportSuccess ? 'emerald' : 'primary'}
                size="sm"
                disabled={isExporting}
                onClick={() => {
                  void handleConfirmExport();
                }}
              >
                <span className="inline-flex items-center gap-1.5 min-w-[120px] justify-center">
                  {isExporting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Downloading...
                    </>
                  ) : exportSuccess ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Downloaded!
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      Download {activeExportOption.format.toUpperCase()}
                    </>
                  )}
                </span>
              </TactileButton>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
