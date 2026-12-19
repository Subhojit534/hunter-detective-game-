import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from './supabase';

const DEMO_STORAGE_KEY = 'ch_demo_investigator_session';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar_url?: string;
  is_demo: boolean;
}

export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  enterDemoMode: () => void;
  signOut: () => Promise<void>;
  supabaseConfigured: boolean;
  getAccessToken: () => Promise<string | null>;
}

const DEMO_USER: AuthUser = {
  id: 'demo-investigator',
  email: 'demo@contradictionhunter.local',
  name: 'Demo Investigator',
  is_demo: true,
};

function mapSupabaseUser(u: User): AuthUser {
  const meta = u.user_metadata || {};
  const fallbackName = u.email ? u.email.split('@')[0] : 'Investigator';
  return {
    id: u.id,
    email: u.email || '',
    name: meta.full_name || meta.name || fallbackName,
    avatar_url: meta.avatar_url || meta.picture || undefined,
    is_demo: false,
  };
}

function readStoredDemoSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DEMO_STORAGE_KEY) === 'active';
  } catch {
    return false;
  }
}

function writeStoredDemoSession(active: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (active) {
      window.localStorage.setItem(DEMO_STORAGE_KEY, 'active');
    } else {
      window.localStorage.removeItem(DEMO_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy errors gracefully
  }
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() =>
    readStoredDemoSession() ? DEMO_USER : null
  );
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      if (readStoredDemoSession()) {
        setUser(DEMO_USER);
      }
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        if (data.session?.user) {
          writeStoredDemoSession(false);
          setUser(mapSupabaseUser(data.session.user));
        } else if (readStoredDemoSession()) {
          setUser(DEMO_USER);
        } else {
          setUser(null);
        }
      })
      .catch(() => {
        if (!mounted) return;
        if (readStoredDemoSession()) {
          setUser(DEMO_USER);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      if (session?.user) {
        writeStoredDemoSession(false);
        setUser(mapSupabaseUser(session.user));
      } else if (readStoredDemoSession()) {
        setUser(DEMO_USER);
      } else {
        setUser(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const enterDemoMode = useCallback(() => {
    writeStoredDemoSession(true);
    setUser(DEMO_USER);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error(
        'Supabase Google OAuth is not configured in .env. Use Demo Investigator mode for instant local access.'
      );
    }
    writeStoredDemoSession(false);
    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}/home` : undefined;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo },
    });
    if (error) {
      throw error;
    }
  }, []);

  const signOut = useCallback(async () => {
    writeStoredDemoSession(false);
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignore network errors on sign-out
      }
    }
    setUser(null);
  }, []);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    if (!isSupabaseConfigured || !supabase) return null;
    try {
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token ?? null;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      signInWithGoogle,
      enterDemoMode,
      signOut,
      supabaseConfigured: isSupabaseConfigured,
      getAccessToken,
    }),
    [user, loading, signInWithGoogle, enterDemoMode, signOut, getAccessToken]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}
