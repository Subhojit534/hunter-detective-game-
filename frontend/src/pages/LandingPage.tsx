import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  FileSpreadsheet,
  FileText,
  Scale,
  SearchCheck,
  Sparkles,
} from 'lucide-react';
import { ConflictType } from '../types';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ConflictBadge, TactileButton } from '../components/ui';

interface MiniClash {
  id: 'quantity' | 'time';
  label: string;
  type: ConflictType;
  entity: string;
  sourceA: { name: string; value: string };
  sourceB: { name: string; value: string };
  note: string;
}

const MINI_CLASHES: MiniClash[] = [
  {
    id: 'quantity',
    label: '50 vs 38 crates',
    type: 'QUANTITY',
    entity: 'Batch #W-402',
    sourceA: { name: 'statement.txt', value: '50 crates' },
    sourceB: { name: 'receipt.csv', value: '38 crates' },
    note: '12-crate gap · verify addendum slip first',
  },
  {
    id: 'time',
    label: '9:00 PM vs 20:15',
    type: 'DATE_TIME',
    entity: 'Vehicle VAN-19',
    sourceA: { name: 'statement.txt', value: '9:00 PM' },
    sourceB: { name: 'gate_log.json', value: '20:15 IST' },
    note: '45-min gap · possible gate queue delay',
  },
];

export default function LandingPage() {
  const navigate = useNavigate();
  const { user, enterDemoMode } = useAuth();
  const [activeId, setActiveId] = useState<'quantity' | 'time'>('quantity');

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
      {/* Minimal Clean Top Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-600 border border-indigo-700 border-b-2 border-b-indigo-800 flex items-center justify-center text-white shrink-0">
              <SearchCheck className="w-4 h-4" />
            </div>
            <span className="font-display font-black text-sm sm:text-base text-slate-900 truncate">
              Contradiction Hunter
            </span>
          </div>

          <TactileButton variant="secondary" size="sm" onClick={handleSignIn}>
            {user && !user.is_demo ? user.name : 'Sign In'}
          </TactileButton>
        </div>
      </header>

      {/* Compact App-Welcome Hero */}
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:py-10">
        <div className="w-full max-w-md lg:max-w-4xl mx-auto flex flex-col lg:grid lg:grid-cols-12 gap-6 lg:gap-10 items-center">
          {/* Short Punchy Copy + Dual CTAs */}
          <div className="w-full lg:col-span-6 text-center lg:text-left space-y-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-display font-extrabold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Evidence Verification Game</span>
            </div>

            <h1 className="font-display font-black text-3xl sm:text-4xl lg:text-5xl text-slate-900 leading-[1.1] tracking-tight">
              Spot the clash.{' '}
              <span className="text-indigo-600">Verify the facts.</span>
            </h1>

            <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-sm mx-auto lg:mx-0">
              Upload statements, receipts, and logs to play bite-sized fact-check
              missions backed by exact quotes.
            </p>

            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-center lg:justify-start gap-2.5 pt-1">
              <TactileButton
                variant="primary"
                size="lg"
                fullWidth
                className="sm:w-auto"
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
                className="sm:w-auto"
                onClick={handleSignIn}
              >
                Sign In
              </TactileButton>
            </div>
          </div>

          {/* One Clean Compact Mini-Preview Card */}
          <div className="w-full lg:col-span-6">
            <div className="bg-white rounded-2xl border border-indigo-200 border-b-4 border-b-indigo-300 shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <ConflictBadge type={active.type} size="sm" />
                <span className="font-mono text-[11px] font-bold text-slate-500">
                  {active.entity}
                </span>
              </div>

              {/* Compact Scenario Toggle Pills */}
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {MINI_CLASHES.map((item) => {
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

              {/* Side-by-Side Clash Pill Box */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-amber-50/80 border border-amber-200 p-3 space-y-1.5">
                  <div className="flex items-center gap-1 text-[10px] font-mono font-bold text-amber-800 truncate">
                    <FileText className="w-3 h-3 shrink-0 text-amber-600" />
                    <span className="truncate">{active.sourceA.name}</span>
                  </div>
                  <div className="font-display font-black text-base sm:text-lg text-amber-950 leading-tight">
                    {active.sourceA.value}
                  </div>
                </div>

                <div className="rounded-xl bg-rose-50/80 border border-rose-200 p-3 space-y-1.5">
                  <div className="flex items-center gap-1 text-[10px] font-mono font-bold text-rose-800 truncate">
                    <FileSpreadsheet className="w-3 h-3 shrink-0 text-rose-600" />
                    <span className="truncate">{active.sourceB.name}</span>
                  </div>
                  <div className="font-display font-black text-base sm:text-lg text-rose-950 leading-tight">
                    {active.sourceB.value}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/80 border border-emerald-200 text-[11px] font-bold text-emerald-800">
                <span className="truncate">{active.note}</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Tiny 1-Line Fictional-Data Footer */}
      <footer className="py-3 px-4 border-t border-slate-200/70 bg-white/80">
        <p className="max-w-4xl mx-auto flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-500 text-center">
          <Scale className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
          <span>Fictional demo data — model flags require human review.</span>
        </p>
      </footer>
    </div>
  );
}
