import type { UserSettings } from '../types';
import { API_BASE_URL, api, applyAccessibilityClasses } from './api';

const AUDIO_PREFS_KEY = 'ch_audio_prefs';

export interface AudioPrefs {
  voice_mode: 'auto' | 'browser' | 'muted';
  voice_rate: number;
  sfx_enabled: boolean;
}

const DEFAULT_PREFS: AudioPrefs = {
  voice_mode: 'auto',
  voice_rate: 1.0,
  sfx_enabled: true,
};

let activeAudio: HTMLAudioElement | null = null;
let activeResolve: (() => void) | null = null;
let sharedAudioCtx: AudioContext | null = null;

export function getAudioPrefs(): AudioPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
    const mode =
      parsed.voice_mode === 'auto' ||
      parsed.voice_mode === 'browser' ||
      parsed.voice_mode === 'muted'
        ? parsed.voice_mode
        : DEFAULT_PREFS.voice_mode;
    const rate =
      typeof parsed.voice_rate === 'number' && !Number.isNaN(parsed.voice_rate)
        ? Math.min(1.6, Math.max(0.6, parsed.voice_rate))
        : DEFAULT_PREFS.voice_rate;
    const sfx =
      typeof parsed.sfx_enabled === 'boolean' ? parsed.sfx_enabled : DEFAULT_PREFS.sfx_enabled;
    return { voice_mode: mode, voice_rate: rate, sfx_enabled: sfx };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function setAudioPrefs(patch: Partial<UserSettings>): AudioPrefs {
  const current = getAudioPrefs();
  const next: AudioPrefs = {
    voice_mode:
      patch.voice_mode === 'auto' ||
      patch.voice_mode === 'browser' ||
      patch.voice_mode === 'muted'
        ? patch.voice_mode
        : current.voice_mode,
    voice_rate:
      typeof patch.voice_rate === 'number' && !Number.isNaN(patch.voice_rate)
        ? Math.min(1.6, Math.max(0.6, patch.voice_rate))
        : current.voice_rate,
    sfx_enabled:
      typeof patch.sfx_enabled === 'boolean' ? patch.sfx_enabled : current.sfx_enabled,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
    applyAccessibilityClasses(patch);
  }

  if (next.voice_mode === 'muted') {
    stopNarration();
  }

  return next;
}

export function stopNarration(): void {
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore cleanup errors
    }
    activeAudio = null;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cleanup errors
    }
  }

  if (activeResolve) {
    const done = activeResolve;
    activeResolve = null;
    done();
  }
}

function speakWithBrowserSynthesis(text: string, rate: number, role?: string): Promise<void> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = Math.min(1.6, Math.max(0.6, rate || 1.0));
      utterance.pitch = role === 'system' || role === 'log' ? 0.94 : 1.02;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.startsWith('en') && /natural|google|samantha|aria|zira/i.test(v.name)) ||
        voices.find((v) => v.lang.startsWith('en'));
      if (preferred) {
        utterance.voice = preferred;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (activeResolve === finish) {
          activeResolve = null;
        }
        resolve();
      };

      activeResolve = finish;
      utterance.onend = finish;
      utterance.onerror = finish;
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve();
    }
  });
}

function playAudioUrl(url: string, rate: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    try {
      const resolvedUrl = url.startsWith('/') ? `${API_BASE_URL}${url}` : url;
      const audio = new Audio(resolvedUrl);
      audio.playbackRate = Math.min(1.6, Math.max(0.6, rate || 1.0));
      activeAudio = audio;

      let settled = false;
      const settle = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (activeAudio === audio) {
          activeAudio = null;
        }
        if (activeResolve) {
          activeResolve = null;
        }
        resolve(ok);
      };

      activeResolve = () => settle(true);
      audio.onended = () => settle(true);
      audio.onerror = () => settle(false);

      audio
        .play()
        .catch(() => {
          settle(false);
        });
    } catch {
      resolve(false);
    }
  });
}

export async function playNarration(text: string, role?: string): Promise<void> {
  stopNarration();

  const clean = text?.trim();
  if (!clean) return;

  const prefs = getAudioPrefs();
  if (prefs.voice_mode === 'muted') return;

  if (prefs.voice_mode === 'auto') {
    try {
      const synth = await api.synthesizeVoice(clean, role);
      if (synth.available && synth.audio_url) {
        const played = await playAudioUrl(synth.audio_url, prefs.voice_rate);
        if (played) return;
      }
    } catch {
      // Fall back seamlessly to browser speech synthesis
    }
  }

  await speakWithBrowserSynthesis(clean, prefs.voice_rate, role);
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedAudioCtx) return sharedAudioCtx;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    sharedAudioCtx = new Ctx();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playFeedbackChime(kind: 'success' | 'warn' | 'click' | 'complete'): void {
  const prefs = getAudioPrefs();
  if (!prefs.sfx_enabled) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;

    const playNote = (
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType,
      peakGain: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'click') {
      playNote(580, 0, 0.055, 'triangle', 0.06);
    } else if (kind === 'success') {
      playNote(523.25, 0, 0.12, 'triangle', 0.09);
      playNote(659.25, 0.075, 0.14, 'triangle', 0.1);
      playNote(783.99, 0.15, 0.2, 'sine', 0.1);
    } else if (kind === 'warn') {
      playNote(349.23, 0, 0.13, 'sine', 0.08);
      playNote(293.66, 0.11, 0.18, 'sine', 0.08);
    } else if (kind === 'complete') {
      playNote(523.25, 0, 0.11, 'triangle', 0.09);
      playNote(659.25, 0.08, 0.11, 'triangle', 0.1);
      playNote(783.99, 0.16, 0.12, 'triangle', 0.1);
      playNote(1046.5, 0.25, 0.3, 'sine', 0.12);
    }
  } catch {
    // Never fail UI actions due to browser audio restrictions
  }
}
