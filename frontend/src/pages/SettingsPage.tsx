import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Cpu,
  Database,
  Eye,
  Info,
  LogOut,
  Mic,
  Play,
  RefreshCw,
  Server,
  Shield,
  Sliders,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { HealthStatus, UserProfile, UserSettings } from '../types';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  playFeedbackChime,
  playNarration,
  setAudioPrefs,
  stopNarration,
} from '../lib/audio';
import { AppShell } from '../components/AppShell';
import {
  LoadingSpinner,
  TactileButton,
  TactileCard,
} from '../components/ui';

const DEFAULT_SETTINGS: UserSettings = {
  voice_mode: 'auto',
  voice_rate: 1.0,
  sfx_enabled: true,
  comfort_font: false,
  reduced_motion: false,
};

const VOICE_MODES: {
  value: UserSettings['voice_mode'];
  title: string;
  subtitle: string;
  badge: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    value: 'auto',
    title: 'Auto (ElevenLabs + Fallback)',
    subtitle: 'Studio voice when configured, browser fallback otherwise',
    badge: 'Recommended',
    Icon: Sparkles,
  },
  {
    value: 'browser',
    title: 'Browser Web Speech',
    subtitle: 'Local browser synthesis, no external calls',
    badge: 'Local',
    Icon: Volume2,
  },
  {
    value: 'muted',
    title: 'Muted',
    subtitle: 'Disable spoken narration everywhere',
    badge: 'Silent',
    Icon: VolumeX,
  },
];

const SPEED_PRESETS = [0.75, 1.0, 1.2, 1.4];

function applyDocumentAccessibilityPrefs(comfortFont: boolean, reducedMotion: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('comfort-font', comfortFont);
  document.documentElement.classList.toggle('reduced-motion', reducedMotion);
}

interface TactileSwitchProps {
  id: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
}

function TactileSwitch({
  id,
  checked,
  onChange,
  label,
  description,
}: TactileSwitchProps) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 px-3.5 py-3">
      <div className="space-y-0.5 min-w-0">
        <label
          htmlFor={id}
          className="text-sm font-extrabold text-slate-900 cursor-pointer block"
        >
          {label}
        </label>
        <p className="text-xs text-slate-500 leading-snug">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:ring-offset-2 ${
          checked
            ? 'bg-emerald-500 border-emerald-600'
            : 'bg-slate-300 border-slate-400/80'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 mt-0.5 ${
            checked ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

interface ServiceHealthPillProps {
  configured: boolean;
  trueLabel: string;
  falseLabel: string;
}

function ServiceHealthPill({
  configured,
  trueLabel,
  falseLabel,
}: ServiceHealthPillProps) {
  return configured ? (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
      <span className="h-2 w-2 rounded-full bg-emerald-500" />
      <span>{trueLabel}</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-extrabold bg-amber-50 text-amber-700 border border-amber-200">
      <span className="h-2 w-2 rounded-full bg-amber-500" />
      <span>{falseLabel}</span>
    </span>
  );
}

export default function SettingsPage() {
  const navigate = useNavigate();
  const { user, signOut, supabaseConfigured } = useAuth();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(true);
  const [checkingHealth, setCheckingHealth] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [signingOut, setSigningOut] = useState<boolean>(false);
  const [isTestingVoice, setIsTestingVoice] = useState<boolean>(false);
  const [dirty, setDirty] = useState<boolean>(false);

  const [toast, setToast] = useState<{
    tone: 'emerald' | 'amber';
    message: string;
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (message: string, tone: 'emerald' | 'amber' = 'emerald') => {
      setToast({ message, tone });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 4200);
    },
    []
  );

  useEffect(() => {
    return () => {
      stopNarration();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const refreshHealthOnly = useCallback(async () => {
    try {
      setCheckingHealth(true);
      const res = await api.getHealth();
      setHealth(res);
      setBackendOnline(res.status === 'ok' || Boolean(res.status));
    } catch {
      setBackendOnline(false);
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      const [profileRes, healthRes] = await Promise.allSettled([
        api.getProfile(),
        api.getHealth(),
      ]);

      if (!active) return;

      if (profileRes.status === 'fulfilled') {
        const loadedProfile = profileRes.value;
        setProfile(loadedProfile);
        const loadedSettings: UserSettings = {
          ...DEFAULT_SETTINGS,
          ...loadedProfile.settings,
        };
        setSettings(loadedSettings);
        setAudioPrefs(loadedSettings);
        applyDocumentAccessibilityPrefs(
          loadedSettings.comfort_font,
          loadedSettings.reduced_motion
        );
      }

      if (healthRes.status === 'fulfilled') {
        setHealth(healthRes.value);
        setBackendOnline(
          healthRes.value.status === 'ok' || Boolean(healthRes.value.status)
        );
      } else {
        setBackendOnline(false);
      }

      setLoading(false);
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  const updateSettingField = <K extends keyof UserSettings>(
    key: K,
    value: UserSettings[K]
  ) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      setAudioPrefs(next);
      applyDocumentAccessibilityPrefs(next.comfort_font, next.reduced_motion);
      return next;
    });
    setDirty(true);
  };

  const handleTestVoice = async () => {
    if (settings.voice_mode === 'muted') {
      showToast(
        'Voice Mode is set to Muted. Select Auto or Browser Web Speech to test narration.',
        'amber'
      );
      return;
    }

    setAudioPrefs({
      voice_mode: settings.voice_mode,
      voice_rate: settings.voice_rate,
      sfx_enabled: settings.sfx_enabled,
    });

    try {
      setIsTestingVoice(true);
      await playNarration(
        'Contradiction Hunter audio check ready. Every flagged discrepancy is a lead for careful human review, never automatic proof of wrongdoing.'
      );
    } catch {
      showToast('Voice playback could not start in this browser.', 'amber');
    } finally {
      setIsTestingVoice(false);
    }
  };

  const handleStopVoice = () => {
    stopNarration();
    setIsTestingVoice(false);
  };

  const handleSavePreferences = async () => {
    setSaving(true);
    setAudioPrefs(settings);
    applyDocumentAccessibilityPrefs(
      settings.comfort_font,
      settings.reduced_motion
    );

    try {
      const updated = await api.updateSettings(settings);
      setProfile(updated);
      setDirty(false);
      playFeedbackChime('success');
      showToast('Preferences saved! Audio & accessibility settings updated.', 'emerald');
    } catch {
      setDirty(false);
      playFeedbackChime('success');
      showToast(
        'Saved locally in browser! Backend profile sync will update when online.',
        'amber'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    try {
      setSigningOut(true);
      stopNarration();
      await signOut();
      navigate('/login');
    } finally {
      setSigningOut(false);
    }
  };

  const displayName =
    user?.name || profile?.display_name || 'Demo Investigator';
  const displayEmail =
    user?.email || profile?.email || 'demo@contradictionhunter.local';
  const isDemo = user ? user.is_demo : profile?.is_demo ?? true;
  const supabaseLive = Boolean(
    health?.supabase_configured || supabaseConfigured
  );

  return (
    <AppShell
      title="Settings"
      subtitle="Audio, reading comfort, and connected services"
      rightSlot={
        dirty ? (
          <TactileButton
            variant="emerald"
            size="sm"
            disabled={saving}
            onClick={() => void handleSavePreferences()}
            className="inline-flex items-center gap-1.5"
          >
            <Check className="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
          </TactileButton>
        ) : undefined
      }
    >
      <div className="space-y-6">
        {/* Toast Confirmation Banner */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-2xl border border-b-4 px-4 py-3.5 flex items-center justify-between gap-3 shadow-sm transition-all ${
              toast.tone === 'emerald'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2.5 text-sm font-bold">
              <CheckCircle2
                className={`h-5 w-5 shrink-0 ${
                  toast.tone === 'emerald' ? 'text-emerald-600' : 'text-amber-600'
                }`}
              />
              <span>{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs font-extrabold underline opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <TactileCard className="py-16 flex flex-col items-center justify-center">
            <LoadingSpinner label="Loading preferences & service health..." />
          </TactileCard>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* 1. Voice & Audio Card */}
            <TactileCard accent="indigo" className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <Volume2 className="h-5 w-5 text-indigo-600" />
                  <span>Voice &amp; Audio</span>
                </h2>
                <span className="px-2.5 py-1 rounded-full text-xs font-mono font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {settings.voice_rate.toFixed(2).replace(/\.?0+$/, '')}x
                </span>
              </div>

              {/* Voice Mode Selector */}
              <div className="space-y-2.5" role="radiogroup" aria-label="Voice Mode">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Voice Mode
                </p>
                <div className="space-y-2.5">
                  {VOICE_MODES.map((option) => {
                    const selected = settings.voice_mode === option.value;
                    const OptionIcon = option.Icon;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => updateSettingField('voice_mode', option.value)}
                        className={`w-full text-left rounded-2xl border p-3 transition-all ${
                          selected
                            ? 'border-indigo-400 border-b-4 border-b-indigo-500 bg-indigo-50/70 shadow-sm'
                            : 'border-slate-200 border-b-2 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div
                              className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                selected
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              <OptionIcon className="h-4 w-4" />
                            </div>
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-extrabold text-slate-900">
                                  {option.title}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide ${
                                    selected
                                      ? 'bg-indigo-100 text-indigo-700'
                                      : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {option.badge}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                                {option.subtitle}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-1 ${
                              selected
                                ? 'border-indigo-600 bg-indigo-600 text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {selected && <Check className="h-3 w-3" />}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Speech Speed Slider (0.75x - 1.4x) */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="voice-rate-slider"
                    className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5"
                  >
                    <Sliders className="h-4 w-4 text-indigo-600" />
                    <span>Speech Speed</span>
                  </label>
                  <span className="font-mono text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800">
                    {settings.voice_rate.toFixed(2)}x
                  </span>
                </div>

                <input
                  id="voice-rate-slider"
                  type="range"
                  min={0.75}
                  max={1.4}
                  step={0.05}
                  value={settings.voice_rate}
                  onChange={(e) =>
                    updateSettingField('voice_rate', parseFloat(e.target.value))
                  }
                  className="w-full accent-indigo-600 cursor-pointer"
                />

                <div className="flex items-center justify-between gap-1.5 pt-0.5">
                  {SPEED_PRESETS.map((preset) => {
                    const active = Math.abs(settings.voice_rate - preset) < 0.02;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateSettingField('voice_rate', preset)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border transition-colors ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-700'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}x
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Sound Effects Toggle */}
              <TactileSwitch
                id="sfx-enabled-switch"
                checked={settings.sfx_enabled}
                onChange={(val) => updateSettingField('sfx_enabled', val)}
                label="Sound Effects"
                description="Subtle chimes for clues, badges, and saved verdicts."
              />

              {/* Test Voice Narration + Stop Buttons */}
              <div className="pt-1 flex flex-wrap items-center gap-3">
                <TactileButton
                  variant="primary"
                  size="md"
                  onClick={() => void handleTestVoice()}
                  className="inline-flex items-center gap-2"
                >
                  <Play className="h-4 w-4" />
                  <span>
                    {isTestingVoice ? 'Playing Sample...' : 'Test Voice Narration'}
                  </span>
                </TactileButton>

                <TactileButton
                  variant="secondary"
                  size="md"
                  onClick={handleStopVoice}
                  className="inline-flex items-center gap-2"
                >
                  <Square className="h-4 w-4" />
                  <span>Stop</span>
                </TactileButton>
              </div>
            </TactileCard>

            {/* Right Column Stack: Accessibility & Connected Services */}
            <div className="space-y-5">
              {/* 2. Accessibility & Reading Comfort Card */}
              <TactileCard accent="emerald" className="p-5 space-y-4">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <Eye className="h-5 w-5 text-emerald-600" />
                  <span>Accessibility</span>
                </h2>

                <div className="space-y-2.5">
                  <TactileSwitch
                    id="comfort-font-switch"
                    checked={settings.comfort_font}
                    onChange={(val) => updateSettingField('comfort_font', val)}
                    label="Larger Reading Font"
                    description="Increases quote and clue text size."
                  />

                  <TactileSwitch
                    id="reduced-motion-switch"
                    checked={settings.reduced_motion}
                    onChange={(val) => updateSettingField('reduced_motion', val)}
                    label="Reduced Motion"
                    description="Minimizes bounce and transition animations."
                  />
                </div>

                <div className="pt-1 flex justify-end border-t border-slate-100">
                  <TactileButton
                    variant="emerald"
                    size="md"
                    disabled={saving}
                    onClick={() => void handleSavePreferences()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 shrink-0"
                  >
                    <Check className="h-4 w-4" />
                    <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
                  </TactileButton>
                </div>
              </TactileCard>

              {/* 3. Connected Services Status Card */}
              <TactileCard accent="teal" className="p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                    <Server className="h-5 w-5 text-teal-600" />
                    <span>Connected Services</span>
                  </h2>
                  <TactileButton
                    variant="secondary"
                    size="sm"
                    disabled={checkingHealth}
                    onClick={() => void refreshHealthOnly()}
                    className="inline-flex items-center gap-1.5"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${checkingHealth ? 'animate-spin' : ''}`}
                    />
                    <span>Check</span>
                  </TactileButton>
                </div>

                <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50/60 px-4">
                  {/* FastAPI Backend */}
                  <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Server className="h-4 w-4 text-slate-500" />
                      <span className="text-sm font-bold text-slate-800">
                        FastAPI Backend
                      </span>
                    </div>
                    <ServiceHealthPill
                      configured={backendOnline}
                      trueLabel="Connected"
                      falseLabel="Offline / Retry"
                    />
                  </div>

                  {/* Groq AI */}
                  <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Cpu className="h-4 w-4 text-slate-500" />
                      <span className="text-sm font-bold text-slate-800">
                        Groq AI
                      </span>
                    </div>
                    <ServiceHealthPill
                      configured={Boolean(health?.groq_configured)}
                      trueLabel="Groq Hybrid Active"
                      falseLabel="Local Rule Engine"
                    />
                  </div>

                  {/* Supabase DB / Auth */}
                  <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Database className="h-4 w-4 text-slate-500" />
                      <span className="text-sm font-bold text-slate-800">
                        Supabase DB/Auth
                      </span>
                    </div>
                    <ServiceHealthPill
                      configured={supabaseLive}
                      trueLabel="Cloud Sync Ready"
                      falseLabel="SQLite + Demo Auth"
                    />
                  </div>

                  {/* ElevenLabs Voice */}
                  <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Mic className="h-4 w-4 text-slate-500" />
                      <span className="text-sm font-bold text-slate-800">
                        ElevenLabs Voice
                      </span>
                    </div>
                    <ServiceHealthPill
                      configured={Boolean(health?.elevenlabs_configured)}
                      trueLabel="Studio TTS Active"
                      falseLabel="Web Speech Fallback"
                    />
                  </div>

                  {/* Active Engine Mode */}
                  <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Active Engine Mode
                    </span>
                    <code className="px-2.5 py-1 rounded-lg bg-slate-900 text-emerald-300 font-mono text-xs font-bold">
                      {health?.engine_mode || 'deterministic-local'}
                    </code>
                  </div>
                </div>

                {/* Compact .env upgrade hint */}
                <div className="rounded-xl bg-indigo-50/70 border border-indigo-100 px-3 py-2 flex items-start gap-2 text-[11px] text-slate-600 leading-snug">
                  <Info className="h-3.5 w-3.5 text-indigo-600 shrink-0 mt-0.5" />
                  <span>
                    Zero-key local mode works offline. Optional <code className="font-mono">.env</code> keys:{' '}
                    <code className="font-mono bg-white px-1 rounded border border-indigo-100">GROQ_API_KEY</code>,{' '}
                    <code className="font-mono bg-white px-1 rounded border border-indigo-100">SUPABASE_URL</code>,{' '}
                    <code className="font-mono bg-white px-1 rounded border border-indigo-100">ELEVENLABS_API_KEY</code>.
                  </span>
                </div>
              </TactileCard>
            </div>

            {/* 4. Account & Ethics Card */}
            <TactileCard accent="amber" className="lg:col-span-2 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                      <Shield className="h-5 w-5 text-amber-600" />
                      <span>Account</span>
                    </h2>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold border ${
                        isDemo
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {isDemo ? 'Demo Session' : 'Google OAuth'}
                    </span>
                  </div>

                  <p className="text-sm font-semibold text-slate-700 truncate">
                    <span className="font-extrabold">{displayName}</span>{' '}
                    <span className="text-slate-400">({displayEmail})</span>
                  </p>

                  <p className="text-xs text-slate-500">
                    Fictional demo data — model flags require human review.
                  </p>
                </div>

                <div className="shrink-0">
                  <TactileButton
                    variant="danger"
                    size="md"
                    disabled={signingOut}
                    onClick={() => void handleSignOut()}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
                  </TactileButton>
                </div>
              </div>
            </TactileCard>
          </div>
        )}
      </div>
    </AppShell>
  );
}
