import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  Upload,
  RefreshCw,
  FolderOpen,
  Files,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  Play,
  FileBarChart,
  X,
  ShieldCheck,
  Clock,
  Lock,
} from 'lucide-react';
import { CaseSummaryItem } from '../types';
import { api } from '../lib/api';
import { AppShell } from '../components/AppShell';
import {
  TactileButton,
  TactileCard,
  ProgressBar,
  StatusPill,
  LoadingSpinner,
} from '../components/ui';

type FilterChip = 'All' | 'Completed' | 'Processing' | 'Sample' | 'Custom';

const FILTER_CHIPS: FilterChip[] = ['All', 'Completed', 'Processing', 'Sample', 'Custom'];

function normalizeExt(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!clean) return '.txt';
  return clean.startsWith('.') ? clean : `.${clean}`;
}

function formatCreatedAt(iso: string): string {
  if (!iso) return 'Recently';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export default function DashboardPage() {
  const navigate = useNavigate();

  const [cases, setCases] = useState<CaseSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterChip>('All');

  // Inline delete confirmation state (stores case_id awaiting confirmation)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchCases = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);
      const list = await api.listCases();
      setCases(Array.isArray(list) ? list : []);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load cases from the backend. Check that FastAPI is running.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchCases(false);
  }, [fetchCases]);

  const handleConfirmDelete = async (caseId: string) => {
    try {
      setDeletingId(caseId);
      setErrorMsg(null);
      const res = await api.deleteCase(caseId);
      if (res.deleted) {
        setCases((prev) => prev.filter((c) => c.case_id !== caseId));
      } else {
        setErrorMsg('This case could not be deleted (sample cases are protected).');
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to delete case. Please try again.';
      setErrorMsg(msg);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  // KPI aggregations across all loaded cases
  const kpis = useMemo(() => {
    const totalCases = cases.length;
    const documentsScanned = cases.reduce((acc, c) => acc + (c.files_count || 0), 0);
    const discrepanciesFlagged = cases.reduce(
      (acc, c) => acc + (c.conflicts_count || 0),
      0
    );
    const reviewedItems = cases.reduce((acc, c) => acc + (c.reviewed_count || 0), 0);

    return {
      totalCases,
      documentsScanned,
      discrepanciesFlagged,
      reviewedItems,
    };
  }, [cases]);

  // Chip counts
  const chipCounts = useMemo<Record<FilterChip, number>>(() => {
    return {
      All: cases.length,
      Completed: cases.filter((c) => c.status === 'completed').length,
      Processing: cases.filter(
        (c) => c.status === 'processing' || c.status === 'queued'
      ).length,
      Sample: cases.filter((c) => c.is_sample).length,
      Custom: cases.filter((c) => !c.is_sample).length,
    };
  }, [cases]);

  // Filtered & searched cases
  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return cases.filter((item) => {
      if (activeFilter === 'Completed' && item.status !== 'completed') return false;
      if (
        activeFilter === 'Processing' &&
        item.status !== 'processing' &&
        item.status !== 'queued'
      ) {
        return false;
      }
      if (activeFilter === 'Sample' && !item.is_sample) return false;
      if (activeFilter === 'Custom' && item.is_sample) return false;

      if (!q) return true;

      const haystack = [
        item.title,
        item.subtitle,
        item.case_id,
        item.difficulty,
        ...(item.doc_types || []),
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [cases, activeFilter, searchQuery]);

  const handleOpenMission = (item: CaseSummaryItem) => {
    if (item.status === 'queued' || item.status === 'processing') {
      const q = item.job_id ? `?job=${encodeURIComponent(item.job_id)}` : '';
      navigate(`/processing/${item.case_id}${q}`);
      return;
    }
    navigate(`/mission/${item.case_id}`);
  };

  const rightSlot = (
    <div className="flex items-center gap-1.5 sm:gap-2">
      <TactileButton
        variant="secondary"
        size="sm"
        disabled={loading || refreshing}
        onClick={() => fetchCases(true)}
        className="px-2.5 sm:px-3.5"
        title="Refresh cases"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        <span className="hidden sm:inline">Refresh</span>
      </TactileButton>

      <TactileButton
        variant="primary"
        size="sm"
        onClick={() => navigate('/upload')}
      >
        <Upload className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">New Case</span>
        <span className="sm:hidden">New</span>
      </TactileButton>
    </div>
  );

  return (
    <AppShell
      title="Dashboard"
      subtitle="Cases & review progress"
      rightSlot={rightSlot}
    >
      <div className="space-y-4">
        {/* Compact 2x2 KPI Grid (mobile) -> 4 columns (desktop) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <TactileCard accent="indigo" className="p-3.5 sm:p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200 flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-2xl leading-none text-slate-900">
                {kpis.totalCases}
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-1 truncate">
                Cases
              </div>
            </div>
          </TactileCard>

          <TactileCard accent="violet" className="p-3.5 sm:p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 border border-violet-200 flex items-center justify-center shrink-0">
              <Files className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-2xl leading-none text-slate-900">
                {kpis.documentsScanned}
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-1 truncate">
                Docs
              </div>
            </div>
          </TactileCard>

          <TactileCard accent="amber" className="p-3.5 sm:p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-2xl leading-none text-slate-900">
                {kpis.discrepanciesFlagged}
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-1 truncate">
                Flagged
              </div>
            </div>
          </TactileCard>

          <TactileCard accent="emerald" className="p-3.5 sm:p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-2xl leading-none text-slate-900">
                {kpis.reviewedItems}
              </div>
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mt-1 truncate">
                Reviewed
              </div>
            </div>
          </TactileCard>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <TactileCard
            accent="crimson"
            className="p-3.5 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm text-rose-800 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span className="truncate">{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-500 hover:text-rose-700 p-1 rounded-lg shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </TactileCard>
        )}

        {/* Search & Single-Row Horizontal Filter Chips */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, format, or ID..."
              aria-label="Search cases"
              className="w-full pl-10 pr-9 py-2.5 rounded-2xl bg-white border border-slate-200 border-b-2 border-b-slate-300/70 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-nowrap overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {FILTER_CHIPS.map((chip) => {
              const isActive = activeFilter === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setActiveFilter(chip)}
                  className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-display font-extrabold border border-b-2 transition-all ${
                    isActive
                      ? 'bg-indigo-600 text-white border-indigo-800'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span>{chip}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                      isActive
                        ? 'bg-indigo-500 text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {chipCounts[chip]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Cases Listing */}
        {loading ? (
          <TactileCard className="p-8">
            <LoadingSpinner label="Loading cases..." />
          </TactileCard>
        ) : filteredCases.length === 0 ? (
          <TactileCard className="p-7 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <Search className="w-5 h-5" />
            </div>
            <p className="font-display font-extrabold text-base text-slate-800">
              No matching cases
            </p>
            <div className="flex justify-center gap-2">
              {(searchQuery || activeFilter !== 'All') && (
                <TactileButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveFilter('All');
                  }}
                >
                  Reset
                </TactileButton>
              )}
              <TactileButton
                variant="primary"
                size="sm"
                onClick={() => navigate('/upload')}
              >
                + New Case
              </TactileButton>
            </div>
          </TactileCard>
        ) : (
          <>
            {/* Desktop Clean Spacious Table (lg+) */}
            <TactileCard className="hidden lg:block overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-5">Case</th>
                      <th className="py-3 px-4">Formats</th>
                      <th className="py-3 px-4 w-44">Progress</th>
                      <th className="py-3 px-4">Flags</th>
                      <th className="py-3 px-4">Reviewed</th>
                      <th className="py-3 px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredCases.map((item) => {
                      const isScanning =
                        item.status === 'queued' || item.status === 'processing';
                      const exts = Array.from(
                        new Set((item.doc_types || []).map(normalizeExt))
                      );
                      const isConfirming = confirmDeleteId === item.case_id;
                      const isDeleting = deletingId === item.case_id;
                      const allReviewed =
                        item.conflicts_count > 0 &&
                        item.reviewed_count >= item.conflicts_count;

                      return (
                        <tr
                          key={item.case_id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-5 align-middle">
                            <div className="space-y-1 max-w-xs">
                              <div className="font-display font-extrabold text-slate-900">
                                {item.title}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <StatusPill status={item.status} />
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    item.is_sample
                                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                      : 'bg-violet-50 text-violet-700 border-violet-200'
                                  }`}
                                >
                                  {item.is_sample ? 'Sample' : 'Custom'}
                                </span>
                                <span className="text-[11px] font-mono text-slate-400">
                                  {formatCreatedAt(item.created_at)}
                                </span>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 align-middle">
                            <div className="flex flex-wrap gap-1 items-center">
                              <span className="text-xs font-bold text-slate-600 mr-1">
                                {item.files_count}
                              </span>
                              {exts.map((ext) => (
                                <span
                                  key={ext}
                                  className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200"
                                >
                                  {ext}
                                </span>
                              ))}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 align-middle">
                            <ProgressBar
                              value={item.steps_completed}
                              max={Math.max(item.steps_total, 1)}
                              color={
                                item.steps_total > 0 &&
                                item.steps_completed >= item.steps_total
                                  ? 'emerald'
                                  : 'indigo'
                              }
                              label={`${item.steps_completed}/${item.steps_total}`}
                              showPercent
                            />
                          </td>

                          <td className="py-3.5 px-4 align-middle">
                            {isScanning ? (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-700">
                                <Clock className="w-3.5 h-3.5" />
                                Scanning
                              </span>
                            ) : item.conflicts_count > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                {item.conflicts_count}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                                Clean
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 align-middle">
                            {item.conflicts_count === 0 ? (
                              <span className="text-xs text-slate-400">—</span>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-extrabold ${
                                  allReviewed ? 'text-emerald-700' : 'text-slate-700'
                                }`}
                              >
                                {allReviewed && (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                )}
                                {item.reviewed_count}/{item.conflicts_count}
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-5 align-middle text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isConfirming ? (
                                <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2 py-1">
                                  <span className="text-xs font-extrabold text-rose-800">
                                    Delete?
                                  </span>
                                  <TactileButton
                                    variant="danger"
                                    size="sm"
                                    disabled={isDeleting}
                                    onClick={() => handleConfirmDelete(item.case_id)}
                                  >
                                    {isDeleting ? '...' : 'Yes'}
                                  </TactileButton>
                                  <TactileButton
                                    variant="secondary"
                                    size="sm"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    No
                                  </TactileButton>
                                </div>
                              ) : (
                                <>
                                  <TactileButton
                                    variant={isScanning ? 'amber' : 'primary'}
                                    size="sm"
                                    onClick={() => handleOpenMission(item)}
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                    <span>{isScanning ? 'Track' : 'Open'}</span>
                                  </TactileButton>

                                  <TactileButton
                                    variant="secondary"
                                    size="sm"
                                    disabled={isScanning}
                                    onClick={() =>
                                      navigate(`/mission/${item.case_id}/results`)
                                    }
                                  >
                                    <FileBarChart className="w-3.5 h-3.5" />
                                    <span>Results</span>
                                  </TactileButton>

                                  {!item.is_sample ? (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(item.case_id)}
                                      title="Delete custom case"
                                      aria-label={`Delete ${item.title}`}
                                      className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  ) : (
                                    <span
                                      title="Sample cases are protected"
                                      className="inline-flex items-center justify-center w-8 h-8 text-slate-300"
                                    >
                                      <Lock className="w-3.5 h-3.5" />
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </TactileCard>

            {/* Mobile & Tablet Crisp App Cards (< lg) */}
            <div className="lg:hidden space-y-3">
              {filteredCases.map((item) => {
                const isScanning =
                  item.status === 'queued' || item.status === 'processing';
                const exts = Array.from(
                  new Set((item.doc_types || []).map(normalizeExt))
                );
                const isConfirming = confirmDeleteId === item.case_id;
                const isDeleting = deletingId === item.case_id;
                const pct =
                  item.steps_total > 0
                    ? Math.min(
                        100,
                        Math.round((item.steps_completed / item.steps_total) * 100)
                      )
                    : 0;
                const isDone =
                  item.steps_total > 0 && item.steps_completed >= item.steps_total;

                return (
                  <TactileCard
                    key={item.case_id}
                    accent={item.is_sample ? 'indigo' : 'violet'}
                    className="p-3.5 space-y-3"
                  >
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="font-display font-extrabold text-base text-slate-900 leading-snug truncate">
                          {item.title}
                        </h3>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <StatusPill status={item.status} />
                          <span className="text-[11px] font-mono text-slate-400">
                            {formatCreatedAt(item.created_at)}
                          </span>
                        </div>
                      </div>

                      {!item.is_sample ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.case_id)}
                          aria-label={`Delete ${item.title}`}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : (
                        <span
                          title="Sample case"
                          className="p-1.5 text-slate-300 shrink-0"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>

                    {/* Format Chips + Compact Stat Pills */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1 flex-wrap">
                        {exts.map((ext) => (
                          <span
                            key={ext}
                            className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200"
                          >
                            {ext}
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 text-[11px] font-extrabold">
                        <span className="text-slate-500">
                          {item.files_count} {item.files_count === 1 ? 'doc' : 'docs'}
                        </span>
                        {isScanning ? (
                          <span className="text-amber-700 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Scanning
                          </span>
                        ) : item.conflicts_count > 0 ? (
                          <span className="text-amber-700 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" />
                            {item.reviewed_count}/{item.conflicts_count}
                          </span>
                        ) : (
                          <span className="text-emerald-700 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3" />
                            Clean
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Slim Progress Bar */}
                    <div className="flex items-center gap-2.5">
                      <div
                        role="progressbar"
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        className="flex-1 h-2 bg-slate-200/80 rounded-full overflow-hidden"
                      >
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isDone ? 'bg-emerald-500' : 'bg-indigo-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono font-bold text-slate-500 shrink-0">
                        {item.steps_completed}/{item.steps_total}
                      </span>
                    </div>

                    {/* Action Row / Inline Delete Confirm */}
                    {isConfirming ? (
                      <div className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-rose-900">
                          Delete case?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <TactileButton
                            variant="danger"
                            size="sm"
                            disabled={isDeleting}
                            onClick={() => handleConfirmDelete(item.case_id)}
                          >
                            {isDeleting ? '...' : 'Confirm'}
                          </TactileButton>
                          <TactileButton
                            variant="secondary"
                            size="sm"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </TactileButton>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <TactileButton
                          variant={isScanning ? 'amber' : 'primary'}
                          size="sm"
                          fullWidth
                          onClick={() => handleOpenMission(item)}
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{isScanning ? 'Track' : 'Open'}</span>
                        </TactileButton>

                        <TactileButton
                          variant="secondary"
                          size="sm"
                          fullWidth
                          disabled={isScanning}
                          onClick={() => navigate(`/mission/${item.case_id}/results`)}
                        >
                          <FileBarChart className="w-3.5 h-3.5" />
                          <span>Results</span>
                        </TactileButton>
                      </div>
                    )}
                  </TactileCard>
                );
              })}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
