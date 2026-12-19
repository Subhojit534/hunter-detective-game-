import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  FileCode,
  FileSpreadsheet,
  FileText,
  Image,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { AppShell } from '../components/AppShell';
import {
  SimDisclaimerBanner,
  TactileButton,
  TactileCard,
} from '../components/ui';

type UploadMode = 'files' | 'paste';
type FormatBadgeCode = 'TXT' | 'PDF' | 'CSV' | 'JSON' | 'DOCX' | 'IMG';

interface PastedStatementDraft {
  id: string;
  filename: string;
  content: string;
}

const ACCEPTED_EXTENSIONS = [
  '.txt',
  '.md',
  '.pdf',
  '.csv',
  '.json',
  '.docx',
  '.png',
  '.jpg',
  '.jpeg',
];

const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.join(',');

const FORMAT_PILL_STYLES: Record<FormatBadgeCode, string> = {
  TXT: 'bg-sky-100 text-sky-800 border-sky-200',
  PDF: 'bg-rose-100 text-rose-800 border-rose-200',
  CSV: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  JSON: 'bg-amber-100 text-amber-800 border-amber-200',
  DOCX: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  IMG: 'bg-violet-100 text-violet-800 border-violet-200',
};

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx).toLowerCase();
}

function isSupportedFile(filename: string): boolean {
  return ACCEPTED_EXTENSIONS.includes(getFileExtension(filename));
}

function getFormatBadge(filename: string): FormatBadgeCode {
  switch (getFileExtension(filename)) {
    case '.pdf':
      return 'PDF';
    case '.csv':
      return 'CSV';
    case '.json':
      return 'JSON';
    case '.docx':
      return 'DOCX';
    case '.png':
    case '.jpg':
    case '.jpeg':
      return 'IMG';
    case '.txt':
    case '.md':
    default:
      return 'TXT';
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function deriveSuggestedTitle(filename: string): string {
  const base = filename
    .replace(/\.[^/.]+$/, '')
    .replace(/^\d+[_-\s]*/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!base) return 'Custom Evidence Investigation';
  const capitalized = base.replace(/\b\w/g, (ch) => ch.toUpperCase());
  return `${capitalized} Investigation`;
}

function renderFormatIcon(code: FormatBadgeCode) {
  switch (code) {
    case 'CSV':
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />;
    case 'JSON':
      return <FileCode className="w-4 h-4 text-amber-600 shrink-0" />;
    case 'IMG':
      return <Image className="w-4 h-4 text-violet-600 shrink-0" />;
    case 'PDF':
      return <FileText className="w-4 h-4 text-rose-600 shrink-0" />;
    case 'DOCX':
      return <FileText className="w-4 h-4 text-indigo-600 shrink-0" />;
    case 'TXT':
    default:
      return <FileText className="w-4 h-4 text-sky-600 shrink-0" />;
  }
}

let draftCounter = 3;

export default function UploadPage() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<UploadMode>('files');
  const [title, setTitle] = useState<string>('');
  const [subtitle, setSubtitle] = useState<string>('');

  // Upload Files mode state
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [skippedFilesNotice, setSkippedFilesNotice] = useState<string | null>(null);

  // Paste Statements mode state (2 to 6 cards)
  const [statements, setStatements] = useState<PastedStatementDraft[]>([
    {
      id: 'stmt-1',
      filename: '01_witness_statement.txt',
      content: '',
    },
    {
      id: 'stmt-2',
      filename: '02_incident_log.txt',
      content: '',
    },
  ]);

  // Required ethics confirmation
  const [fictionalConfirmed, setFictionalConfirmed] = useState<boolean>(false);

  // Submission state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const addFilesToSelection = (incomingList: FileList | File[]) => {
    const incoming = Array.from(incomingList);
    if (incoming.length === 0) return;

    const valid: File[] = [];
    const rejected: string[] = [];

    for (const file of incoming) {
      if (isSupportedFile(file.name)) {
        valid.push(file);
      } else {
        rejected.push(file.name);
      }
    }

    if (rejected.length > 0) {
      setSkippedFilesNotice(
        `Skipped unsupported: ${rejected.join(', ')}. Allowed: TXT, MD, PDF, CSV, JSON, DOCX, PNG, JPG.`
      );
    } else {
      setSkippedFilesNotice(null);
    }

    if (valid.length > 0) {
      setErrorMsg(null);
      setSelectedFiles((prev) => {
        const existingKeys = new Set(
          prev.map((f) => `${f.name.toLowerCase()}::${f.size}::${f.lastModified}`)
        );
        const merged = [...prev];
        for (const f of valid) {
          const key = `${f.name.toLowerCase()}::${f.size}::${f.lastModified}`;
          if (!existingKeys.has(key)) {
            existingKeys.add(key);
            merged.push(f);
          }
        }
        return merged;
      });

      if (!title.trim() && valid[0]) {
        setTitle(deriveSuggestedTitle(valid[0].name));
      }
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      addFilesToSelection(e.target.files);
      e.target.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFilesToSelection(e.dataTransfer.files);
    }
  };

  const removeSelectedFile = (indexToRemove: number) => {
    setSelectedFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleAddStatement = () => {
    if (statements.length >= 6) return;
    const nextNum = statements.length + 1;
    const padded = String(nextNum).padStart(2, '0');
    const id = `stmt-${draftCounter++}`;
    setStatements((prev) => [
      ...prev,
      {
        id,
        filename: `${padded}_statement_${nextNum}.txt`,
        content: '',
      },
    ]);
  };

  const handleRemoveStatement = (id: string) => {
    if (statements.length <= 2) return;
    setStatements((prev) => prev.filter((item) => item.id !== id));
  };

  const handleUpdateStatement = (
    id: string,
    field: 'filename' | 'content',
    value: string
  ) => {
    setErrorMsg(null);
    setStatements((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const filledStatements = statements.filter((s) => s.content.trim().length > 0);
  const hasRequiredEvidence =
    mode === 'files' ? selectedFiles.length >= 1 : filledStatements.length >= 2;
  const canSubmit = hasRequiredEvidence && fictionalConfirmed && !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!fictionalConfirmed) {
      setErrorMsg(
        'Please confirm that your documents are fictional or non-sensitive test data before scanning.'
      );
      return;
    }

    if (mode === 'files' && selectedFiles.length === 0) {
      setErrorMsg('Select or drop at least 1 document file to scan.');
      return;
    }

    if (mode === 'paste' && filledStatements.length < 2) {
      setErrorMsg('Paste text into at least 2 statement cards for cross-comparison.');
      return;
    }

    const finalTitle =
      title.trim() ||
      (mode === 'files' && selectedFiles[0]
        ? deriveSuggestedTitle(selectedFiles[0].name)
        : 'Custom Detective Investigation');
    const finalSubtitle = subtitle.trim() || undefined;

    setIsSubmitting(true);
    try {
      const res =
        mode === 'files'
          ? await api.uploadCaseFiles(finalTitle, selectedFiles, finalSubtitle)
          : await api.analyzePastedText({
              title: finalTitle,
              subtitle: finalSubtitle,
              documents: filledStatements.map((s, idx) => {
                const rawName =
                  s.filename.trim() || `0${idx + 1}_statement_${idx + 1}.txt`;
                const hasExt = /\.[a-z0-9]{2,5}$/i.test(rawName);
                return {
                  filename: hasExt ? rawName : `${rawName}.txt`,
                  content: s.content.trim(),
                };
              }),
            });

      navigate(
        `/processing/${encodeURIComponent(res.case_id)}?job=${encodeURIComponent(
          res.job_id
        )}`
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to start evidence scan. Check that the backend server is running.';
      setErrorMsg(message);
      setIsSubmitting(false);
    }
  };

  return (
    <AppShell
      title="New Case"
      subtitle="Upload files or paste statements to build a mission"
    >
      <div className="max-w-2xl mx-auto space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border-2 border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <p className="flex-1 text-xs sm:text-sm font-medium">{errorMsg}</p>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-500 hover:text-rose-700 p-0.5 rounded-lg shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* 1. Case Identity */}
          <TactileCard className="p-4 sm:p-5 space-y-3">
            <h2 className="font-display font-extrabold text-sm text-slate-800 flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                1
              </span>
              Case Identity
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="case-title-input"
                  className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1"
                >
                  Title
                </label>
                <input
                  id="case-title-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Loading Bay B Audit"
                  disabled={isSubmitting}
                  className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/70 px-3 py-2 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 transition-all"
                />
              </div>

              <div>
                <label
                  htmlFor="case-subtitle-input"
                  className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1"
                >
                  Subtitle{' '}
                  <span className="font-normal normal-case text-slate-400">
                    (optional)
                  </span>
                </label>
                <input
                  id="case-subtitle-input"
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="e.g., Statement vs. CSV & JSON"
                  disabled={isSubmitting}
                  className="w-full rounded-xl border-2 border-slate-200 bg-slate-50/70 px-3 py-2 text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 transition-all"
                />
              </div>
            </div>
          </TactileCard>

          {/* 2. Evidence Input (Files / Paste) */}
          <TactileCard className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h2 className="font-display font-extrabold text-sm text-slate-800 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                Add Evidence
              </h2>

              {/* Compact Segmented Toggle */}
              <div
                role="tablist"
                aria-label="Evidence input mode"
                className="grid grid-cols-2 sm:inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'files'}
                  onClick={() => setMode('files')}
                  disabled={isSubmitting}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-display font-extrabold transition-all whitespace-nowrap ${
                    mode === 'files'
                      ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>Upload Files</span>
                  {selectedFiles.length > 0 && (
                    <span className="rounded-full bg-indigo-100 text-indigo-700 px-1.5 text-[10px] font-mono">
                      {selectedFiles.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'paste'}
                  onClick={() => setMode('paste')}
                  disabled={isSubmitting}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-display font-extrabold transition-all whitespace-nowrap ${
                    mode === 'paste'
                      ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-800'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>Paste Text</span>
                  <span className="rounded-full bg-slate-200/80 text-slate-700 px-1.5 text-[10px] font-mono">
                    {statements.length}
                  </span>
                </button>
              </div>
            </div>

            {mode === 'files' ? (
              <div className="space-y-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPT_ATTR}
                  onChange={handleFileInputChange}
                  className="hidden"
                  disabled={isSubmitting}
                />

                {/* Compact Tactile Dropzone */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => !isSubmitting && fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !isSubmitting) {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={handleDragOver}
                  onDragEnter={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`group rounded-2xl border-2 border-dashed px-4 py-7 sm:py-9 text-center cursor-pointer transition-all select-none ${
                    isDragging
                      ? 'border-indigo-500 bg-indigo-50/80 scale-[1.005]'
                      : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30'
                  }`}
                >
                  <div className="mx-auto w-12 h-12 rounded-2xl bg-white border border-slate-200 border-b-4 border-b-slate-300 flex items-center justify-center text-indigo-600 group-hover:border-indigo-200 group-hover:border-b-indigo-300 transition-all">
                    <Upload className="w-5 h-5" />
                  </div>

                  <p className="mt-3 font-display font-extrabold text-sm sm:text-base text-slate-800">
                    {isDragging ? 'Drop files here' : 'Tap to browse or drop files'}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1">
                    {(['TXT', 'PDF', 'CSV', 'JSON', 'DOCX', 'IMG'] as FormatBadgeCode[]).map(
                      (fmt) => (
                        <span
                          key={fmt}
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-mono font-bold ${FORMAT_PILL_STYLES[fmt]}`}
                        >
                          {fmt}
                        </span>
                      )
                    )}
                  </div>
                </div>

                {skippedFilesNotice && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span className="flex-1 min-w-0 break-words">{skippedFilesNotice}</span>
                    <button
                      type="button"
                      onClick={() => setSkippedFilesNotice(null)}
                      className="text-amber-600 hover:text-amber-800 shrink-0"
                      aria-label="Dismiss format notice"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Sleek Selected Files List */}
                {selectedFiles.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-display font-extrabold text-slate-600">
                        {selectedFiles.length}{' '}
                        {selectedFiles.length === 1 ? 'file' : 'files'} selected
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isSubmitting}
                          className="font-bold text-indigo-600 hover:text-indigo-800"
                        >
                          + Add
                        </button>
                        {selectedFiles.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setSelectedFiles([])}
                            disabled={isSubmitting}
                            className="font-semibold text-slate-400 hover:text-rose-600"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>

                    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
                      {selectedFiles.map((file, idx) => {
                        const badge = getFormatBadge(file.name);
                        return (
                          <li
                            key={`${file.name}-${file.size}-${idx}`}
                            className="flex items-center gap-2.5 px-3 py-2 min-w-0"
                          >
                            {renderFormatIcon(badge)}
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-mono font-bold shrink-0 ${FORMAT_PILL_STYLES[badge]}`}
                            >
                              {badge}
                            </span>
                            <span className="flex-1 min-w-0 truncate text-xs sm:text-sm font-medium text-slate-800">
                              {file.name}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 shrink-0 hidden sm:inline">
                              {formatFileSize(file.size)}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeSelectedFile(idx)}
                              disabled={isSubmitting}
                              aria-label={`Remove ${file.name}`}
                              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {selectedFiles.length === 1 && (
                  <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Add a 2nd file for cross-document checks.</span>
                  </div>
                )}
              </div>
            ) : (
              /* Paste Statements Tab (2-6 cards) */
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    {filledStatements.length}/{statements.length} filled (min 2)
                  </span>
                  <TactileButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={statements.length >= 6 || isSubmitting}
                    onClick={handleAddStatement}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add ({statements.length}/6)</span>
                  </TactileButton>
                </div>

                <div className="space-y-3">
                  {statements.map((stmt, idx) => {
                    const badge = getFormatBadge(stmt.filename || 'statement.txt');
                    const hasText = stmt.content.trim().length > 0;
                    return (
                      <div
                        key={stmt.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="rounded-md bg-indigo-100 text-indigo-700 font-display font-extrabold text-[11px] px-1.5 py-0.5 shrink-0">
                            #{idx + 1}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-mono font-bold shrink-0 ${FORMAT_PILL_STYLES[badge]}`}
                          >
                            {badge}
                          </span>
                          <input
                            type="text"
                            value={stmt.filename}
                            onChange={(e) =>
                              handleUpdateStatement(stmt.id, 'filename', e.target.value)
                            }
                            placeholder={`0${idx + 1}_statement.txt`}
                            aria-label={`Document ${idx + 1} filename`}
                            disabled={isSubmitting}
                            className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-mono text-slate-800 focus:border-indigo-500 focus:outline-none"
                          />
                          {hasText && (
                            <span
                              aria-label="Filled"
                              className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0"
                            >
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveStatement(stmt.id)}
                            disabled={statements.length <= 2 || isSubmitting}
                            aria-label={`Remove Document ${idx + 1}`}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 disabled:pointer-events-none transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <textarea
                          rows={3}
                          value={stmt.content}
                          onChange={(e) =>
                            handleUpdateStatement(stmt.id, 'content', e.target.value)
                          }
                          disabled={isSubmitting}
                          placeholder={
                            idx === 0
                              ? 'Paste witness statement or report...'
                              : 'Paste log, receipt CSV, or JSON entry...'
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15 transition-all resize-y"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </TactileCard>

          {/* 3. Confirm & Submit */}
          <TactileCard
            accent={canSubmit ? 'emerald' : 'none'}
            className="p-4 sm:p-5 space-y-3.5"
          >
            <label
              htmlFor="fictional-confirm-checkbox"
              className={`flex items-start gap-3 rounded-xl border-2 p-3 cursor-pointer transition-all select-none ${
                fictionalConfirmed
                  ? 'border-emerald-300 bg-emerald-50/60'
                  : 'border-slate-200 bg-slate-50/70 hover:border-indigo-300'
              }`}
            >
              <input
                id="fictional-confirm-checkbox"
                type="checkbox"
                checked={fictionalConfirmed}
                onChange={(e) => setFictionalConfirmed(e.target.checked)}
                disabled={isSubmitting}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
              />
              <span className="text-xs sm:text-sm font-medium text-slate-700 leading-snug">
                I confirm these documents are{' '}
                <strong className="text-slate-900">
                  fictional or non-sensitive test data
                </strong>
                .
              </span>
            </label>

            <TactileButton
              type="submit"
              variant="emerald"
              size="lg"
              fullWidth
              disabled={!canSubmit}
            >
              {isSubmitting ? (
                <>
                  <Sparkles className="w-5 h-5 animate-spin" />
                  <span>Starting Scan...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-5 h-5" />
                  <span>Scan &amp; Build Mission</span>
                  <ArrowRight className="w-5 h-5" />
                </>
              )}
            </TactileButton>
          </TactileCard>
        </form>

        <SimDisclaimerBanner compact />
      </div>
    </AppShell>
  );
}
