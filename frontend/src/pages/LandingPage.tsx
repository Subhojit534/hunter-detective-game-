import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clock,
  FileDown,
  FileSpreadsheet,
  FileText,
  Gamepad2,
  GraduationCap,
  Layers,
  MapPin,
  Quote,
  SearchCheck,
  Shuffle,
  Sparkles,
  UploadCloud,
  Volume2,
  Zap,
} from 'lucide-react';
import { ConflictType } from '../types';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ConflictBadge, TactileButton } from '../components/ui';

interface MiniClash {
  id: 'quantity' | 'time' | 'location' | 'sequence';
  label: string;
  type: ConflictType;
  entity: string;
  delta: string;
  sourceA: { name: string; ref: string; value: string; quote: string };
  sourceB: { name: string; ref: string; value: string; quote: string };
  note: string;
}

const MINI_CLASHES: MiniClash[] = [
  {
    id: 'quantity',
    label: '50 vs 38 crates',
    type: 'QUANTITY',
    entity: 'Batch #W-402',
    delta: '12-crate gap',
    sourceA: {
      name: 'statement.txt',
      ref: 'Sentence 3',
      value: '50 crates',
      quote: 'Driver handed over 50 sealed crates for Batch #W-402.',
    },
    sourceB: {
      name: 'receipt.csv',
      ref: 'Row 2 · REC-01',
      value: '38 crates',
      quote: 'W-402, VAN-19, 38 crates, sealed, Loading Bay B.',
    },
    note: 'Possible split delivery, addendum slip, or typo.',
  },
  {
    id: 'time',
    label: '9:00 PM vs 20:15',
    type: 'DATE_TIME',
    entity: 'Vehicle VAN-19',
    delta: '45-min gap',
    sourceA: {
      name: 'statement.txt',
      ref: 'Sentence 2',
      value: '9:00 PM',
      quote: 'Delivery van VAN-19 arrived at 9:00 PM on Nov 12.',
    },
    sourceB: {
      name: 'gate_log.json',
      ref: 'entry_id: 2',
      value: '20:15 IST',
      quote: '"timestamp": "2026-11-12T20:15:00+05:30", "vehicle_id": "VAN-19"',
    },
    note: 'Possible gate queue delay or recall rounding.',
  },
  {
    id: 'location',
    label: 'North vs South Gate',
    type: 'LOCATION',
    entity: 'VAN-19 Entry',
    delta: 'Gate mismatch',
    sourceA: {
      name: 'statement.txt',
      ref: 'Sentence 2',
      value: 'North Gate',
      quote: 'Delivery van VAN-19 arrived at the North Gate.',
    },
    sourceB: {
      name: 'gate_log.json',
      ref: 'entry_id: 2',
      value: 'South Gate',
      quote: '"location": "South Gate", "event": "ARRIVAL_GATE_OPEN"',
    },
    note: 'Could reflect standard habit vs. sensor label.',
  },
  {
    id: 'sequence',
    label: 'Lock vs Alarm',
    type: 'SEQUENCE',
    entity: 'Loading Bay B',
    delta: '28-min inversion',
    sourceA: {
      name: 'statement.txt',
      ref: 'Sentence 4',
      value: 'Lock → Alarm',
      quote: 'I locked Bay B at 9:10 PM, and only after that did the alarm trigger.',
    },
    sourceB: {
      name: 'gate_log.json',
      ref: 'entries 3 & 4',
      value: 'Alarm → Lock',
      quote: '20:42 MOTION_ALARM_TRIGGERED · 21:10 BAY_DOOR_LOCKED',
    },
    note: 'Check panel clock sync or sequence recall.',
  },
];

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Upload Multi-Format Files',
    desc: 'Drop statements, PDFs, spreadsheets, Word files, and JSON logs together into one case.',
    icon: UploadCloud,
    accent: 'bg-indigo-50 text-indigo-600 border-indigo-200',
  },
  {
    num: '02',
    title: 'Extract & Cross-Check Facts',
    desc: 'Groq AI + deterministic rules normalize dates, locations, counts, and event sequences.',
    icon: Zap,
    accent: 'bg-emerald-50 text-emerald-600 border-emerald-200',
  },
  {
    num: '03',
    title: 'Play Your Custom Mission',
    desc: 'Every uploaded case builds a fresh step-by-step clue path with voice narration and XP.',
    icon: Gamepad2,
    accent: 'bg-amber-50 text-amber-600 border-amber-200',
  },
  {
    num: '04',
    title: 'Compare & Export Reports',
    desc: 'Review side-by-side verified quotes, view SVG charts, and export PDF, Word, Excel, CSV, or MD.',
    icon: FileDown,
    accent: 'bg-violet-50 text-violet-600 border-violet-200',
  },
];

const FEATURES = [
  {
    title: '5+ File Formats Together',
    desc: 'Mix .txt, .pdf, .csv, .json, and .docx in one upload with exact page, row, and line citations.',
    icon: Layers,
    iconStyle: 'bg-indigo-50 text-indigo-600',
  },
  {
    title: 'Dynamic Detective Missions',
    desc: 'Not static quizzes — your uploaded files automatically generate custom clues, traps, and verdicts.',
    icon: Gamepad2,
    iconStyle: 'bg-emerald-50 text-emerald-600',
  },
  {
    title: 'Verbatim Quote Grounding',
    desc: 'Every flagged mismatch is verified against original source text via RapidFuzz with benign alternatives.',
    icon: Quote,
    iconStyle: 'bg-amber-50 text-amber-600',
  },
  {
    title: 'Unified Timeline & Facts',
    desc: 'Chronological view merges timestamps across logs, tables, and prose into clean structured cards.',
    icon: BarChart3,
    iconStyle: 'bg-rose-50 text-rose-600',
  },
  {
    title: 'Voice Narration Built In',
    desc: 'Listen to case briefings and side-by-side conflict quotes with ElevenLabs or instant browser speech.',
    icon: Volume2,
    iconStyle: 'bg-teal-50 text-teal-600',
  },
  {
    title: 'Student Study Academy',
    desc: 'Five bite-sized interactive lessons teaching facts vs. opinions, timezones, receipts, and timelines.',
    icon: GraduationCap,
    iconStyle: 'bg-violet-50 text-violet-600',
  },
];

const DESKTOP_HIGHLIGHTS = [
  { value: '5+', label: 'File Formats' },
  { value: '4', label: 'Conflict Detectors' },
  { value: '100%', label: 'Quote Grounded' },
  { value: '5', label: 'Export Formats' },
];

export default function LandingPage() {
  const navigate = useNavigate();
  const { user, enterDemoMode } = useAuth();
  const [activeId, setActiveId] = useState<MiniClash['id']>('quantity');

  const active = MINI_CLASHES.find((c) => c.id === activeId) ?? MINI_CLASHES[0];

  // Silently wake up the backend (e.g. Render free tier) while visitor reads the landing page.
  useEffect(() => {
    api.getHealth().catch(() => {});
  }, []);

  const handleTryDemo = () => {
    enterDemoMode();
    navigate('/home');
  };

  const handleSignIn = () => {
    navigate(user && !user.is_demo ? '/home' : '/login');
  };

  return (
    <div className="min-h-[100dvh] bg-[#F5F7FB] text-slate-800 flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-4xl lg:max-w-6xl mx-auto px-4 lg:px-8 h-14 lg:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 lg:w-9 lg:h-9 rounded-xl bg-indigo-600 border border-indigo-700 border-b-2 border-b-indigo-800 flex items-center justify-center text-white shrink-0">
              <SearchCheck className="w-4 h-4 lg:w-5 lg:h-5" />
            </div>
            <span className="font-display font-black text-sm sm:text-base lg:text-lg text-slate-900 truncate">
              Contradiction Hunter
            </span>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-bold text-slate-600">
            <a href="#how-it-works" className="hover:text-indigo-600 transition-colors">
              How It Works
            </a>
            <a href="#features" className="hover:text-indigo-600 transition-colors">
              Features
            </a>
            <a href="#study-preview" className="hover:text-indigo-600 transition-colors">
              Study Mode
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <TactileButton
              variant="secondary"
              size="sm"
              onClick={handleSignIn}
            >
              {user && !user.is_demo ? user.name : 'Sign In'}
            </TactileButton>
            <span className="hidden lg:inline-flex">
              <TactileButton variant="primary" size="sm" onClick={handleTryDemo}>
                Launch App
              </TactileButton>
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col justify-center lg:justify-start">
        {/* Hero Section (Compact on Mobile, Spacious Showcase on Desktop) */}
        <section className="relative overflow-hidden px-4 lg:px-8 py-6 sm:py-10 lg:py-16">
          {/* Desktop subtle decorative backdrop */}
          <div className="hidden lg:block pointer-events-none absolute inset-0 overflow-hidden">
            <div className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-indigo-200/35 blur-3xl" />
            <div className="absolute -bottom-24 -left-24 w-80 h-80 rounded-full bg-emerald-200/30 blur-3xl" />
          </div>

          <div className="relative w-full max-w-md lg:max-w-6xl mx-auto flex flex-col lg:grid lg:grid-cols-12 gap-6 lg:gap-12 items-center">
            {/* Hero Copy + CTAs */}
            <div className="w-full lg:col-span-6 text-center lg:text-left space-y-4 lg:space-y-6">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-display font-extrabold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Cross-Document Evidence Verification</span>
              </div>

              <h1 className="font-display font-black text-3xl sm:text-4xl lg:text-6xl text-slate-900 leading-[1.08] tracking-tight">
                Spot the clash.{' '}
                <span className="text-indigo-600">Verify the facts.</span>
              </h1>

              <p className="text-sm sm:text-base lg:text-lg text-slate-600 leading-relaxed max-w-sm lg:max-w-xl mx-auto lg:mx-0">
                Upload statements, receipts, and logs to play bite-sized fact-check
                missions backed by exact quotes.
                <span className="hidden lg:inline">
                  {' '}
                  Automatically extract timestamps, locations, quantities, and sequences
                  across PDF, CSV, JSON, Word, and text documents in seconds.
                </span>
              </p>

              <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-center lg:justify-start gap-2.5 lg:gap-3 pt-1">
                <TactileButton
                  variant="primary"
                  size="lg"
                  fullWidth
                  className="sm:w-auto lg:px-7"
                  onClick={handleTryDemo}
                >
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    Try Demo
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </TactileButton>

                <TactileButton
                  variant="secondary"
                  size="lg"
                  fullWidth
                  className="sm:w-auto lg:px-7"
                  onClick={handleSignIn}
                >
                  Sign In
                </TactileButton>
              </div>

              {/* Desktop Quick Trust Checks */}
              <div className="hidden lg:flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs font-bold text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Groq AI + Local Engine
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Zero Hallucinated Quotes
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  PDF · DOCX · XLSX Exports
                </span>
              </div>
            </div>

            {/* Interactive Preview Card (Compact on Mobile, Richer 4-Type Switcher on Desktop) */}
            <div className="w-full lg:col-span-6">
              <div className="bg-white rounded-2xl lg:rounded-3xl border border-indigo-200 border-b-4 border-b-indigo-300 shadow-sm lg:shadow-xl lg:shadow-indigo-100/60 p-4 lg:p-6 space-y-3 lg:space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ConflictBadge type={active.type} size="sm" />
                    <span className="hidden lg:inline-flex px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-bold">
                      {active.delta}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-slate-500 shrink-0">
                    {active.entity}
                  </span>
                </div>

                {/* Mobile 2-option toggle */}
                <div className="grid grid-cols-2 lg:hidden gap-1.5 bg-slate-100 p-1 rounded-xl">
                  {MINI_CLASHES.slice(0, 2).map((item) => {
                    const selected = item.id === activeId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveId(item.id)}
                        className={[
                          'px-2.5 py-1.5 rounded-lg text-[11px] font-display font-extrabold transition-all flex items-center justify-center gap-1 whitespace-nowrap',
                          selected
                            ? 'bg-white text-slate-900 shadow-sm border border-slate-200/80'
                            : 'text-slate-500 hover:text-slate-700',
                        ].join(' ')}
                      >
                        {item.id === 'time' && <Clock className="w-3 h-3 shrink-0" />}
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Desktop 4-option detector switcher */}
                <div className="hidden lg:grid grid-cols-4 gap-1.5 bg-slate-100 p-1.5 rounded-xl">
                  {MINI_CLASHES.map((item) => {
                    const selected = item.id === activeId;
                    const Icon =
                      item.id === 'time'
                        ? Clock
                        : item.id === 'location'
                          ? MapPin
                          : item.id === 'sequence'
                            ? Shuffle
                            : FileSpreadsheet;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveId(item.id)}
                        className={[
                          'px-2 py-2 rounded-lg text-xs font-display font-extrabold transition-all flex items-center justify-center gap-1.5 whitespace-nowrap',
                          selected
                            ? 'bg-white text-indigo-700 shadow-sm border border-slate-200/80'
                            : 'text-slate-500 hover:text-slate-800',
                        ].join(' ')}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {item.id === 'quantity'
                            ? 'Qty'
                            : item.id === 'time'
                              ? 'Time'
                              : item.id === 'location'
                                ? 'Location'
                                : 'Order'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Side-by-Side Comparison Boxes */}
                <div className="grid grid-cols-2 gap-2.5 lg:gap-3.5">
                  <div className="rounded-xl lg:rounded-2xl bg-amber-50/80 border border-amber-200 p-3 lg:p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-1 text-[10px] lg:text-[11px] font-mono font-bold text-amber-800">
                      <span className="inline-flex items-center gap-1 truncate">
                        <FileText className="w-3 h-3 shrink-0 text-amber-600" />
                        <span className="truncate">{active.sourceA.name}</span>
                      </span>
                    </div>
                    <div className="font-display font-black text-base sm:text-lg lg:text-2xl text-amber-950 leading-tight">
                      {active.sourceA.value}
                    </div>
                    <p className="hidden lg:block text-xs text-amber-900/80 leading-relaxed pt-1 border-t border-amber-200/70">
                      &ldquo;{active.sourceA.quote}&rdquo;
                    </p>
                    <p className="hidden lg:block font-mono text-[10px] font-bold text-amber-700">
                      {active.sourceA.ref}
                    </p>
                  </div>

                  <div className="rounded-xl lg:rounded-2xl bg-rose-50/80 border border-rose-200 p-3 lg:p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-1 text-[10px] lg:text-[11px] font-mono font-bold text-rose-800">
                      <span className="inline-flex items-center gap-1 truncate">
                        <FileSpreadsheet className="w-3 h-3 shrink-0 text-rose-600" />
                        <span className="truncate">{active.sourceB.name}</span>
                      </span>
                    </div>
                    <div className="font-display font-black text-base sm:text-lg lg:text-2xl text-rose-950 leading-tight">
                      {active.sourceB.value}
                    </div>
                    <p className="hidden lg:block text-xs text-rose-900/80 leading-relaxed pt-1 border-t border-rose-200/70">
                      &ldquo;{active.sourceB.quote}&rdquo;
                    </p>
                    <p className="hidden lg:block font-mono text-[10px] font-bold text-rose-700">
                      {active.sourceB.ref}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 px-3 py-2 lg:px-3.5 lg:py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200 text-[11px] lg:text-xs font-bold text-emerald-800">
                  <span className="truncate">
                    <span className="hidden lg:inline">Context note: </span>
                    {active.note}
                  </span>
                  <span className="hidden lg:inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-full bg-white text-emerald-700 border border-emerald-200 text-[10px] font-extrabold">
                    <CheckCircle2 className="w-3 h-3" />
                    Quote Verified
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Desktop-Only Highlights Strip */}
        <section className="hidden lg:block px-8 pb-12">
          <div className="max-w-6xl mx-auto grid grid-cols-4 gap-4">
            {DESKTOP_HIGHLIGHTS.map((stat) => (
              <div
                key={stat.label}
                className="bg-white rounded-2xl border border-slate-200 border-b-4 border-b-slate-300/70 px-6 py-5 text-center"
              >
                <div className="font-display font-black text-3xl text-indigo-600">
                  {stat.value}
                </div>
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mt-1">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Desktop-Only 4-Step Pipeline */}
        <section
          id="how-it-works"
          className="hidden lg:block px-8 py-14 bg-white border-y border-slate-200/80"
        >
          <div className="max-w-6xl mx-auto space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <span className="text-xs font-display font-extrabold uppercase tracking-wider text-indigo-600">
                How It Works
              </span>
              <h2 className="font-display font-black text-3xl text-slate-900">
                From messy files to verified answers in four steps
              </h2>
              <p className="text-sm text-slate-600">
                Upload your documents once — the backend scans them live while building an
                interactive investigation mission tailored to your case.
              </p>
            </div>

            <div className="grid grid-cols-4 gap-5">
              {WORKFLOW_STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.num}
                    className="rounded-2xl bg-[#F5F7FB] border border-slate-200 p-5 space-y-3 hover:-translate-y-0.5 transition-transform"
                  >
                    <div className="flex items-center justify-between">
                      <div
                        className={`w-11 h-11 rounded-2xl border flex items-center justify-center ${step.accent}`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="font-mono text-xs font-extrabold text-slate-400">
                        {step.num}
                      </span>
                    </div>
                    <h3 className="font-display font-extrabold text-base text-slate-900">
                      {step.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{step.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Desktop-Only Feature Bento Grid */}
        <section id="features" className="hidden lg:block px-8 py-14">
          <div className="max-w-6xl mx-auto space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2">
              <span className="text-xs font-display font-extrabold uppercase tracking-wider text-emerald-600">
                Built For Clarity &amp; Engagement
              </span>
              <h2 className="font-display font-black text-3xl text-slate-900">
                Serious verification engine, engaging app experience
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-5">
              {FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="bg-white rounded-2xl border border-slate-200 border-b-4 border-b-slate-300/70 p-6 space-y-3 hover:-translate-y-0.5 transition-transform"
                  >
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center ${feat.iconStyle}`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="font-display font-extrabold text-base text-slate-900">
                      {feat.title}
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">{feat.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Desktop-Only Study Mode + Final CTA Banner */}
        <section id="study-preview" className="hidden lg:block px-8 pb-16">
          <div className="max-w-6xl mx-auto rounded-3xl bg-gradient-to-br from-indigo-600 to-indigo-700 border-b-4 border-indigo-800 p-10 text-white shadow-lg flex items-center justify-between gap-8 relative overflow-hidden">
            <div className="pointer-events-none absolute -top-20 -right-20 w-72 h-72 rounded-full bg-white/10 blur-2xl" />
            <div className="relative space-y-3 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-white text-xs font-display font-extrabold">
                <GraduationCap className="w-3.5 h-3.5" />
                <span>Ready to Investigate?</span>
              </div>
              <h2 className="font-display font-black text-3xl leading-tight">
                Try a live multi-format case or learn step by step in Study Mode.
              </h2>
              <p className="text-sm text-indigo-100 leading-relaxed">
                Jump straight in with zero setup — explore preloaded cases, upload your own
                files, earn XP badges, and export polished audit reports.
              </p>
            </div>
            <div className="relative flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleTryDemo}
                className="px-6 py-3.5 rounded-2xl bg-white text-indigo-700 font-display font-black text-sm border-b-4 border-indigo-200 hover:-translate-y-0.5 active:translate-y-0.5 active:border-b-0 transition-all inline-flex items-center gap-2"
              >
                <span>Start Free Demo</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="px-6 py-3.5 rounded-2xl bg-indigo-800/60 text-white font-display font-extrabold text-sm border border-white/25 hover:bg-indigo-800/80 transition-colors"
              >
                Google Sign In
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="hidden lg:block py-5 px-8 border-t border-slate-200/70 bg-white">
        <div className="max-w-6xl mx-auto flex items-center justify-between text-xs font-semibold text-slate-500">
          <div className="flex items-center gap-2">
            <SearchCheck className="w-4 h-4 text-indigo-600" />
            <span className="font-display font-extrabold text-slate-700">
              Contradiction Hunter
            </span>
          </div>
          <span>Cross-Document Fact Checking &amp; Guided Investigation</span>
        </div>
      </footer>
    </div>
  );
}
