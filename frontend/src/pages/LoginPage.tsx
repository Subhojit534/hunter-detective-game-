import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Search,
  ShieldCheck,
  Sparkles,
  ArrowLeft,
  ArrowRight,
  Info,
  AlertCircle,
  Lock,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import {
  TactileButton,
  TactileCard,
  SimDisclaimerBanner,
  LoadingSpinner,
} from '../components/ui';

export default function LoginPage() {
  const navigate = useNavigate();
  const {
    user,
    loading,
    signInWithGoogle,
    enterDemoMode,
    supabaseConfigured,
  } = useAuth();

  const [oauthBusy, setOauthBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    if (!supabaseConfigured) {
      setNotice(
        'Supabase OAuth keys are not configured in this local environment yet. Click "Continue as Demo Investigator" below for instant 1-click access!'
      );
      return;
    }

    try {
      setOauthBusy(true);
      await signInWithGoogle();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to launch Google OAuth right now. Please try Demo Investigator mode.';
      setErrorMsg(msg);
    } finally {
      setOauthBusy(false);
    }
  };

  const handleDemoAccess = () => {
    setErrorMsg(null);
    setNotice(null);
    enterDemoMode();
    navigate('/home');
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-slate-800 flex flex-col justify-between px-4 py-6 sm:px-6 lg:px-8">
      {/* Top Bar */}
      <div className="max-w-md w-full mx-auto flex items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-indigo-600 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Overview</span>
        </Link>
        <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-amber-50 text-amber-800 border border-amber-200">
          Simulation Only
        </span>
      </div>

      {/* Main Centered Tactile Login Card */}
      <div className="max-w-md w-full mx-auto my-8 space-y-5">
        <TactileCard accent="indigo" className="p-6 sm:p-8 space-y-6">
          {/* Brand Header */}
          <div className="text-center space-y-2.5">
            <div className="w-14 h-14 rounded-2xl bg-indigo-600 border-b-4 border-indigo-800 text-white flex items-center justify-center mx-auto shadow-sm">
              <Search className="w-7 h-7" />
            </div>
            <div>
              <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-slate-900">
                Investigator Sign In
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Save your detective missions, XP streak, and human review stamps.
              </p>
            </div>
          </div>

          {/* Active Session Shortcut if already authenticated */}
          {!loading && user && (
            <div className="rounded-xl bg-indigo-50/80 border border-indigo-200 p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-indigo-700 uppercase tracking-wider">
                  Active Session
                </div>
                <div className="text-sm font-extrabold text-slate-900 truncate">
                  {user.name} {user.is_demo ? '(Demo Mode)' : ''}
                </div>
              </div>
              <TactileButton
                variant="primary"
                size="sm"
                onClick={() => navigate('/home')}
              >
                <span className="inline-flex items-center gap-1">
                  Hub
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </TactileButton>
            </div>
          )}

          {loading ? (
            <div className="py-4">
              <LoadingSpinner label="Checking session..." />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Primary Google OAuth Button */}
              <div className="space-y-2">
                <TactileButton
                  variant="primary"
                  size="lg"
                  fullWidth
                  disabled={oauthBusy}
                  onClick={handleGoogleSignIn}
                >
                  <span className="inline-flex items-center justify-center gap-2.5">
                    <Lock className="w-4 h-4" />
                    <span>
                      {oauthBusy
                        ? 'Connecting to Google...'
                        : 'Continue with Google (Supabase OAuth)'}
                    </span>
                  </span>
                </TactileButton>

                {/* Subtle Note When Supabase Env Vars Aren't Configured */}
                {!supabaseConfigured && (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-600">
                    <Info className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-slate-800">Local setup note:</strong>{' '}
                      Optional Supabase OAuth env vars aren&apos;t configured yet. Use{' '}
                      <strong className="text-emerald-700">Demo Investigator</strong>{' '}
                      below for instant zero-key access with local SQLite persistence.
                    </span>
                  </div>
                )}
              </div>

              {/* Friendly Notice / Error Feedback */}
              {notice && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
                  <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-800">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Divider */}
              <div className="relative py-1">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center">
                  <span className="bg-white px-3 text-xs font-extrabold uppercase tracking-wider text-slate-400">
                    Instant Demo & Local Access
                  </span>
                </div>
              </div>

              {/* Secondary 1-Click Demo Mode Button */}
              <div className="space-y-2">
                <TactileButton
                  variant="emerald"
                  size="lg"
                  fullWidth
                  onClick={handleDemoAccess}
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <Sparkles className="w-5 h-5" />
                    <span>Continue as Demo Investigator</span>
                  </span>
                </TactileButton>
                <p className="text-center text-xs text-slate-500">
                  1-click entry · Preloaded sample missions + custom uploads unlocked
                </p>
              </div>
            </div>
          )}

          {/* Clear Fictional / Non-Sensitive Data Promise Strip */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-700 leading-relaxed">
                <span className="font-extrabold text-emerald-950 block mb-0.5">
                  Fictional &amp; Non-Sensitive Data Promise
                </span>
                Contradiction Hunter is built strictly for fictional simulations and
                non-sensitive test records. Every AI flag is treated as a neutral lead
                requiring human review—never proof of wrongdoing.
              </div>
            </div>

            <div className="flex items-center justify-center gap-2 text-[11px] font-semibold text-slate-500">
              <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
              <span>Human-in-the-loop verification enforced across all cases</span>
            </div>
          </div>
        </TactileCard>

        <SimDisclaimerBanner compact />
      </div>

      {/* Minimal Bottom Note */}
      <div className="max-w-md w-full mx-auto text-center text-xs text-slate-400 font-medium">
        Contradiction Hunter · Multi-Format Verification Engine
      </div>
    </div>
  );
}
