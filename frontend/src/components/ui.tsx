import React from 'react';
import {
  ArrowLeftRight,
  Clock,
  Flame,
  Loader2,
  MapPin,
  Package,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { ConflictType } from '../types';

export interface TactileButtonProps {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'emerald' | 'amber' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
  title?: string;
}

const BUTTON_VARIANTS: Record<NonNullable<TactileButtonProps['variant']>, string> = {
  primary:
    'bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-700 border-b-4 border-b-indigo-800 active:border-b-0 active:translate-y-1 shadow-sm',
  secondary:
    'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 border-b-4 border-b-slate-300 active:border-b-0 active:translate-y-1 shadow-sm',
  emerald:
    'bg-emerald-500 hover:bg-emerald-400 text-white border border-emerald-600 border-b-4 border-b-emerald-700 active:border-b-0 active:translate-y-1 shadow-sm',
  amber:
    'bg-amber-500 hover:bg-amber-400 text-white border border-amber-600 border-b-4 border-b-amber-700 active:border-b-0 active:translate-y-1 shadow-sm',
  danger:
    'bg-rose-500 hover:bg-rose-400 text-white border border-rose-600 border-b-4 border-b-rose-700 active:border-b-0 active:translate-y-1 shadow-sm',
  ghost:
    'bg-transparent hover:bg-slate-200/60 text-slate-600 hover:text-slate-900 border border-transparent active:translate-y-0.5',
};

const BUTTON_SIZES: Record<NonNullable<TactileButtonProps['size']>, string> = {
  sm: 'px-3.5 py-1.5 text-xs rounded-xl gap-1.5',
  md: 'px-4 py-2.5 text-sm rounded-2xl gap-2',
  lg: 'px-6 py-3.5 text-base rounded-2xl gap-2.5',
};

export function TactileButton({
  children,
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  disabled = false,
  onClick,
  type = 'button',
  className = '',
  title,
}: TactileButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      title={title}
      className={[
        'inline-flex items-center justify-center font-display font-extrabold tracking-tight select-none transition-all duration-100',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2',
        'disabled:opacity-50 disabled:pointer-events-none',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </button>
  );
}

export interface TactileCardProps {
  children: React.ReactNode;
  className?: string;
  accent?: 'none' | 'indigo' | 'emerald' | 'amber' | 'crimson' | 'violet' | 'teal';
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

const CARD_ACCENTS: Record<NonNullable<TactileCardProps['accent']>, string> = {
  none: 'border-slate-200 border-b-slate-300/80',
  indigo: 'border-indigo-200 border-b-indigo-300 ring-1 ring-indigo-50/80',
  emerald: 'border-emerald-200 border-b-emerald-300 ring-1 ring-emerald-50/80',
  amber: 'border-amber-200 border-b-amber-300 ring-1 ring-amber-50/80',
  crimson: 'border-rose-200 border-b-rose-300 ring-1 ring-rose-50/80',
  violet: 'border-violet-200 border-b-violet-300 ring-1 ring-violet-50/80',
  teal: 'border-teal-200 border-b-teal-300 ring-1 ring-teal-50/80',
};

export function TactileCard({
  children,
  className = '',
  accent = 'none',
  onClick,
}: TactileCardProps) {
  const interactive = Boolean(onClick);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!onClick) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick(e as unknown as React.MouseEvent<HTMLDivElement>);
    }
  };

  return (
    <div
      onClick={onClick}
      onKeyDown={interactive ? handleKeyDown : undefined}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      className={[
        'bg-white rounded-2xl border border-b-4 shadow-sm',
        CARD_ACCENTS[accent],
        interactive
          ? 'cursor-pointer hover:border-indigo-300 hover:shadow-md active:border-b active:translate-y-1 transition-all duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500'
          : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}

export interface ConflictBadgeProps {
  type: ConflictType;
  size?: 'sm' | 'md';
  className?: string;
}

const CONFLICT_META: Record<
  ConflictType,
  { label: string; classes: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  DATE_TIME: {
    label: 'Date & Time',
    classes: 'bg-rose-50 text-rose-700 border-rose-200',
    Icon: Clock,
  },
  LOCATION: {
    label: 'Location',
    classes: 'bg-amber-50 text-amber-700 border-amber-200',
    Icon: MapPin,
  },
  QUANTITY: {
    label: 'Quantity',
    classes: 'bg-violet-50 text-violet-700 border-violet-200',
    Icon: Package,
  },
  SEQUENCE: {
    label: 'Sequence',
    classes: 'bg-teal-50 text-teal-700 border-teal-200',
    Icon: ArrowLeftRight,
  },
};

export function ConflictBadge({ type, size = 'md', className = '' }: ConflictBadgeProps) {
  const meta = CONFLICT_META[type] || {
    label: String(type),
    classes: 'bg-slate-100 text-slate-700 border-slate-200',
    Icon: ShieldAlert,
  };
  const { Icon } = meta;

  const sizeClasses =
    size === 'sm' ? 'px-2.5 py-0.5 text-xs gap-1' : 'px-3 py-1 text-xs sm:text-sm gap-1.5';
  const iconSize = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <span
      className={[
        'inline-flex items-center rounded-full border font-display font-extrabold tracking-tight whitespace-nowrap',
        meta.classes,
        sizeClasses,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Icon className={iconSize} />
      <span>{meta.label}</span>
    </span>
  );
}

export interface ProgressBarProps {
  value: number;
  max?: number;
  color?: 'indigo' | 'emerald' | 'amber' | 'violet';
  label?: string;
  showPercent?: boolean;
  className?: string;
}

const PROGRESS_COLORS: Record<NonNullable<ProgressBarProps['color']>, string> = {
  indigo: 'bg-indigo-600',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  violet: 'bg-violet-600',
};

export function ProgressBar({
  value,
  max = 100,
  color = 'indigo',
  label,
  showPercent = false,
  className = '',
}: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const percent = Math.min(100, Math.max(0, Math.round((value / safeMax) * 100)));

  return (
    <div className={['w-full', className].filter(Boolean).join(' ')}>
      {(label || showPercent) && (
        <div className="flex items-center justify-between text-xs font-display font-bold text-slate-600 mb-1.5">
          <span>{label || ''}</span>
          {showPercent && <span className="text-slate-700">{percent}%</span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="w-full h-3.5 bg-slate-200/90 rounded-full overflow-hidden p-0.5 shadow-inner"
      >
        <div
          className={[
            'h-full rounded-full transition-all duration-500 ease-out relative',
            PROGRESS_COLORS[color],
          ].join(' ')}
          style={{ width: `${percent}%` }}
        >
          {percent > 6 && (
            <div className="absolute inset-x-1.5 top-0.5 h-1 rounded-full bg-white/30" />
          )}
        </div>
      </div>
    </div>
  );
}

export function XpPill({ xp, className = '' }: { xp: number; className?: string }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 px-3 py-1 rounded-full',
        'bg-amber-50 text-amber-700 border border-amber-200 border-b-2 border-b-amber-300',
        'font-display font-extrabold text-xs whitespace-nowrap',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Sparkles className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
      <span>{xp.toLocaleString()} XP</span>
    </span>
  );
}

export function StreakPill({ streak, className = '' }: { streak: number; className?: string }) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 px-3 py-1 rounded-full',
        'bg-orange-50 text-orange-600 border border-orange-200 border-b-2 border-b-orange-300',
        'font-display font-extrabold text-xs whitespace-nowrap',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Flame className="w-3.5 h-3.5 text-orange-500 fill-orange-400" />
      <span>{streak}d Streak</span>
    </span>
  );
}

export function SimDisclaimerBanner({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  if (compact) {
    return (
      <div
        className={[
          'flex items-center gap-2.5 px-3.5 py-2 rounded-xl',
          'bg-amber-50/90 border border-amber-200 text-amber-900 text-xs',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
        <p className="leading-snug">
          <strong className="font-display font-extrabold">Simulation Only:</strong> Fictional demo
          data — model flags require human review and never prove wrongdoing.
        </p>
      </div>
    );
  }

  return (
    <div
      className={[
        'flex items-start gap-3 p-4 rounded-2xl',
        'bg-amber-50/90 border border-amber-200 border-b-4 border-b-amber-300/80 text-amber-950',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0">
        <ShieldAlert className="w-5 h-5 text-amber-700" />
      </div>
      <div className="text-xs sm:text-sm leading-relaxed">
        <p className="font-display font-extrabold text-amber-900">
          Human-in-the-Loop Ethical Guardrail · Fictional Simulation
        </p>
        <p className="text-amber-800/90 mt-0.5">
          Model flags highlight potential factual discrepancies across records — never proof of
          dishonesty or wrongdoing. Always inspect verbatim quotes, clock/ clerical context, and
          plausible benign explanations before acting.
        </p>
      </div>
    </div>
  );
}

export function StatusPill({ status, className = '' }: { status: string; className?: string }) {
  const norm = (status || '').toLowerCase();

  let tone = 'bg-slate-100 text-slate-700 border-slate-200';
  let dot = 'bg-slate-400';

  if (
    norm === 'completed' ||
    norm === 'ok' ||
    norm === 'confirmed' ||
    norm === 'ready' ||
    norm === 'connected' ||
    norm === 'active' ||
    norm === 'verified'
  ) {
    tone = 'bg-emerald-50 text-emerald-700 border-emerald-200';
    dot = 'bg-emerald-500';
  } else if (
    norm === 'processing' ||
    norm === 'queued' ||
    norm === 'running' ||
    norm === 'scanning' ||
    norm === 'groq-hybrid'
  ) {
    tone = 'bg-indigo-50 text-indigo-700 border-indigo-200';
    dot = 'bg-indigo-500 animate-pulse';
  } else if (
    norm === 'pending' ||
    norm === 'fallback' ||
    norm === 'local' ||
    norm === 'deterministic-local'
  ) {
    tone = 'bg-amber-50 text-amber-700 border-amber-200';
    dot = 'bg-amber-500';
  } else if (norm === 'error' || norm === 'failed') {
    tone = 'bg-rose-50 text-rose-700 border-rose-200';
    dot = 'bg-rose-500';
  }

  const label = status ? status.replace(/_/g, ' ') : 'unknown';

  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border',
        'font-display font-bold text-xs capitalize whitespace-nowrap',
        tone,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span className={['w-1.5 h-1.5 rounded-full', dot].join(' ')} />
      <span>{label}</span>
    </span>
  );
}

export function LoadingSpinner({
  label = 'Loading investigation data...',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={[
        'flex flex-col items-center justify-center py-12 px-4 text-center gap-3',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 border-b-4 border-b-slate-300 flex items-center justify-center shadow-sm">
        <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
      </div>
      {label && <p className="font-display font-bold text-sm text-slate-600">{label}</p>}
    </div>
  );
}
