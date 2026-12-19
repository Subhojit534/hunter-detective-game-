import { useMemo, useState } from 'react';
import { Check, Copy, Maximize2, Minimize2 } from 'lucide-react';

/**
 * Determine whether text or filename represents JSON or a structured JSON log snippet.
 */
export function isJsonLike(text: string, filename?: string): boolean {
  if (filename && /\.json$/i.test(filename.trim())) {
    return true;
  }

  const trimmed = (text || '').trim();
  if (!trimmed) return false;

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed);
      return true;
    } catch {
      // Handle truncated or slightly malformed JSON snippets
      if (/"[^"]+"\s*:/.test(trimmed)) {
        return true;
      }
    }
  }

  // Detect pipe-delimited JSON log summaries like "entry_id: LOG-01 | vehicle: VAN-19 | ..."
  if (/\bentry_id\s*:/i.test(trimmed)) {
    return true;
  }

  if (trimmed.includes('|')) {
    const parts = trimmed
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    const kvCount = parts.filter((p) => /^[a-zA-Z_][a-zA-Z0-9_]*\s*:\s*.+$/.test(p)).length;
    if (kvCount >= 2 && kvCount >= Math.ceil(parts.length * 0.6)) {
      return true;
    }
  }

  // Detect multi-line key: value structured log records
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length >= 2) {
    const kvLines = lines.filter((l) => /^[a-zA-Z_][a-zA-Z0-9_]*\s*:\s*.+$/.test(l)).length;
    if (kvLines >= 2 && kvLines === lines.length) {
      return true;
    }
  }

  return false;
}

function parseScalarLiteral(rawVal: string): unknown {
  const val = rawVal.trim();
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null') return null;
  if (/^-?\d+(?:\.\d+)?$/.test(val)) {
    const num = Number(val);
    if (Number.isFinite(num)) return num;
  }
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}

/**
 * Pretty-print valid JSON or gracefully indent structured pipe/line-separated log records.
 */
export function formatPrettyJson(text: string): string {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';

  // 1. Valid JSON string
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return JSON.stringify(parsed, null, 2);
  } catch {
    // Fall through to structured log formatting
  }

  // 2. Pipe-delimited "key: value | key: value" log excerpt
  if (trimmed.includes('|')) {
    const parts = trimmed
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    const record: Record<string, unknown> = {};
    let kvMatched = 0;

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      const colonIdx = part.indexOf(':');
      if (colonIdx > 0) {
        const key = part.slice(0, colonIdx).trim();
        const rawVal = part.slice(colonIdx + 1).trim();
        if (/^[a-zA-Z_][a-zA-Z0-9_.\- ]*$/.test(key)) {
          record[key] = parseScalarLiteral(rawVal);
          kvMatched += 1;
          continue;
        }
      }
      record[`field_${i + 1}`] = part;
    }

    if (kvMatched >= 1) {
      return JSON.stringify(record, null, 2);
    }
  }

  // 3. Multi-line "key: value" record
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length >= 2) {
    const allKv = lines.every((line) => {
      const colonIdx = line.indexOf(':');
      return colonIdx > 0 && /^[a-zA-Z_][a-zA-Z0-9_.\-]*$/.test(line.slice(0, colonIdx).trim());
    });
    if (allKv) {
      const record: Record<string, unknown> = {};
      for (const line of lines) {
        const colonIdx = line.indexOf(':');
        const key = line.slice(0, colonIdx).trim();
        const rawVal = line.slice(colonIdx + 1).trim();
        record[key] = parseScalarLiteral(rawVal);
      }
      return JSON.stringify(record, null, 2);
    }
  }

  return trimmed;
}

const JSON_TOKEN_REGEX =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\]:,])/g;

function renderHighlightedLine(line: string, lineIndex: number): JSX.Element {
  const parts: JSX.Element[] = [];
  let lastIndex = 0;
  JSON_TOKEN_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null = JSON_TOKEN_REGEX.exec(line);
  let tokIdx = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      parts.push(
        <span key={`${lineIndex}-txt-${tokIdx}`} className="text-slate-200">
          {line.slice(lastIndex, match.index)}
        </span>
      );
      tokIdx += 1;
    }

    const [, strLit, colonPart, boolNull, numLit, punct] = match;

    if (strLit && colonPart !== undefined) {
      parts.push(
        <span key={`${lineIndex}-key-${tokIdx}`} className="text-sky-300">
          {strLit}
        </span>
      );
      tokIdx += 1;
      parts.push(
        <span key={`${lineIndex}-col-${tokIdx}`} className="text-slate-400">
          {colonPart}
        </span>
      );
    } else if (strLit) {
      parts.push(
        <span key={`${lineIndex}-str-${tokIdx}`} className="text-emerald-300">
          {strLit}
        </span>
      );
    } else if (boolNull) {
      parts.push(
        <span key={`${lineIndex}-bool-${tokIdx}`} className="text-violet-300">
          {boolNull}
        </span>
      );
    } else if (numLit) {
      parts.push(
        <span key={`${lineIndex}-num-${tokIdx}`} className="text-amber-300">
          {numLit}
        </span>
      );
    } else if (punct) {
      parts.push(
        <span key={`${lineIndex}-p-${tokIdx}`} className="text-slate-400">
          {punct}
        </span>
      );
    }

    tokIdx += 1;
    lastIndex = JSON_TOKEN_REGEX.lastIndex;
    match = JSON_TOKEN_REGEX.exec(line);
  }

  if (lastIndex < line.length) {
    parts.push(
      <span key={`${lineIndex}-end`} className="text-slate-200">
        {line.slice(lastIndex)}
      </span>
    );
  }

  return (
    <div key={lineIndex} className="min-h-[1.25em]">
      {parts.length > 0 ? parts : '\u00A0'}
    </div>
  );
}

export function JsonViewer(props: {
  content: string;
  filename?: string;
  maxHeightClass?: string;
  title?: string;
}): JSX.Element {
  const { content, filename, maxHeightClass = 'max-h-56', title } = props;
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const formatted = useMemo(() => formatPrettyJson(content), [content]);
  const lines = useMemo(() => formatted.split('\n'), [formatted]);
  const displayLabel = title || filename || 'JSON';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback copy attempt for restricted environments
      try {
        const area = document.createElement('textarea');
        area.value = formatted;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } catch {
        // Ignore clipboard errors gracefully
      }
    }
  };

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 overflow-hidden max-w-full min-w-0 shadow-sm">
      {/* Compact Header Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-800/90 border-b border-slate-700/80 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
            <span className="w-2 h-2 rounded-full bg-rose-400/80" />
            <span className="w-2 h-2 rounded-full bg-amber-400/80" />
            <span className="w-2 h-2 rounded-full bg-emerald-400/80" />
          </span>
          <span
            title={displayLabel}
            className="text-[10px] sm:text-[11px] font-mono font-semibold text-slate-300 truncate min-w-0"
          >
            {displayLabel}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold text-slate-300 hover:text-white hover:bg-slate-700/80 transition-colors cursor-pointer"
            title={expanded ? 'Collapse code height' : 'Expand code height'}
          >
            {expanded ? (
              <>
                <Minimize2 className="w-3 h-3" />
                <span className="hidden sm:inline">Collapse</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3 h-3" />
                <span className="hidden sm:inline">Expand</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
              copied
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-slate-300 hover:text-white hover:bg-slate-700/80'
            }`}
            title="Copy formatted JSON"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Syntax-Highlighted Body */}
      <div
        className={`overflow-auto ${
          expanded ? 'max-h-[36rem]' : maxHeightClass
        } p-3 font-mono text-[11px] sm:text-xs leading-relaxed max-w-full min-w-0`}
      >
        <code className="block whitespace-pre w-max min-w-full">
          {lines.map((line, idx) => renderHighlightedLine(line, idx))}
        </code>
      </div>
    </div>
  );
}
