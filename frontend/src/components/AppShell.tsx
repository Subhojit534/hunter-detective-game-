import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  Compass,
  FolderKanban,
  SearchCheck,
  Settings,
  UploadCloud,
  UserCircle2,
} from 'lucide-react';
import type { UserProfile } from '../types';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { ProgressBar, StreakPill, XpPill } from './ui';

export interface AppShellProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  matchPrefixes: string[];
}

const DESKTOP_NAV: NavItem[] = [
  { label: 'Home', to: '/home', icon: Compass, matchPrefixes: ['/home', '/mission'] },
  { label: 'Upload', to: '/upload', icon: UploadCloud, matchPrefixes: ['/upload', '/processing'] },
  { label: 'Dashboard', to: '/dashboard', icon: FolderKanban, matchPrefixes: ['/dashboard'] },
  { label: 'Study', to: '/study', icon: BookOpen, matchPrefixes: ['/study'] },
  { label: 'Analytics', to: '/analytics', icon: BarChart3, matchPrefixes: ['/analytics'] },
  { label: 'Profile', to: '/profile', icon: UserCircle2, matchPrefixes: ['/profile'] },
  { label: 'Settings', to: '/settings', icon: Settings, matchPrefixes: ['/settings'] },
];

const MOBILE_TABS: NavItem[] = [
  { label: 'Home', to: '/home', icon: Compass, matchPrefixes: ['/home', '/mission'] },
  { label: 'Upload', to: '/upload', icon: UploadCloud, matchPrefixes: ['/upload', '/processing'] },
  { label: 'Study', to: '/study', icon: BookOpen, matchPrefixes: ['/study'] },
  { label: 'Dashboard', to: '/dashboard', icon: FolderKanban, matchPrefixes: ['/dashboard'] },
  { label: 'Profile', to: '/profile', icon: UserCircle2, matchPrefixes: ['/profile'] },
];

let cachedProfile: UserProfile | null = null;
let cachedAt = 0;

function isRouteActive(pathname: string, prefixes: string[]): boolean {
  return prefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function AppShell({ children, title, subtitle, rightSlot }: AppShellProps) {
  const location = useLocation();
  const { user } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(cachedProfile);

  useEffect(() => {
    let active = true;

    const handleProfileEvent = (ev: Event) => {
      const custom = ev as CustomEvent<UserProfile>;
      if (custom.detail) {
        cachedProfile = custom.detail;
        cachedAt = Date.now();
        if (active) {
          setProfile(custom.detail);
        }
      }
    };

    window.addEventListener('ch:profile-updated', handleProfileEvent);

    const now = Date.now();
    if (!cachedProfile || now - cachedAt > 15_000) {
      api
        .getProfile()
        .then((p) => {
          cachedProfile = p;
          cachedAt = Date.now();
          if (active) setProfile(p);
        })
        .catch(() => {
          // Gracefully render fallback XP/Streak if backend is starting up
        });
    }

    return () => {
      active = false;
      window.removeEventListener('ch:profile-updated', handleProfileEvent);
    };
  }, [user?.id]);

  const xp = profile?.xp ?? 0;
  const streak = profile?.streak_count ?? 1;
  const level = profile?.level ?? Math.max(1, 1 + Math.floor(xp / 250));
  const rankTitle = profile?.rank_title || 'Junior Sleuth';
  const levelProgress = xp % 250;

  const displayName = user?.name || profile?.display_name || 'Demo Investigator';
  const isDemo = user ? user.is_demo : profile?.is_demo ?? true;
  const initials =
    displayName
      .split(' ')
      .map((part) => part[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'DI';

  return (
    <div className="app-shell-root flex flex-col h-[100dvh] overflow-hidden lg:h-auto lg:min-h-screen lg:overflow-visible lg:flex-row bg-[#F5F7FB] text-slate-800">
      {/* Desktop Left Sidebar (240px) */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:justify-between lg:w-60 lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 bg-white border-r-2 border-slate-200/90 px-3.5 py-5">
        <div className="space-y-6">
          {/* Brand Mark */}
          <Link
            to="/home"
            className="flex items-center gap-3 px-2.5 py-1.5 rounded-2xl hover:bg-slate-50 transition-colors group"
          >
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 border border-indigo-700 border-b-4 border-b-indigo-800 flex items-center justify-center text-white shadow-sm shrink-0 group-active:translate-y-0.5 transition-transform">
              <SearchCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-black text-base leading-tight text-slate-900 truncate">
                Contradiction
              </div>
              <div className="mt-0.5">
                <span className="font-display font-extrabold text-xs text-indigo-600">
                  Hunter
                </span>
              </div>
            </div>
          </Link>

          {/* Navigation Links */}
          <nav className="space-y-1" aria-label="Main Navigation">
            {DESKTOP_NAV.map((item) => {
              const Icon = item.icon;
              const active = isRouteActive(location.pathname, item.matchPrefixes);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={[
                    'flex items-center gap-3 px-3.5 py-2.5 rounded-2xl font-display text-sm transition-all',
                    active
                      ? 'bg-indigo-50 text-indigo-700 border-2 border-indigo-200 font-extrabold shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 border-2 border-transparent font-bold',
                  ].join(' ')}
                >
                  <Icon
                    className={[
                      'w-5 h-5 shrink-0',
                      active ? 'text-indigo-600' : 'text-slate-400',
                    ].join(' ')}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Bottom XP/Streak Mini Card & User Pill */}
        <div className="space-y-3 pt-4 border-t border-slate-200/80">
          <div className="p-3 rounded-2xl bg-[#F5F7FB] border border-slate-200/90 space-y-2">
            <div className="flex items-center justify-between gap-1">
              <XpPill xp={xp} className="!px-2.5 !py-0.5 !text-[11px]" />
              <StreakPill streak={streak} className="!px-2.5 !py-0.5 !text-[11px]" />
            </div>
            <div>
              <div className="flex items-center justify-between text-[11px] font-display font-extrabold text-slate-600 mb-1">
                <span className="truncate">
                  Lv.{level} · {rankTitle}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {levelProgress}/250
                </span>
              </div>
              <ProgressBar value={levelProgress} max={250} color="emerald" />
            </div>
          </div>

          <Link
            to="/profile"
            className="flex items-center gap-2.5 p-2 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 border-b-2 border-b-slate-300 transition-colors"
          >
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={displayName}
                className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 border border-indigo-200 flex items-center justify-center font-display font-extrabold text-xs shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-display font-extrabold text-xs text-slate-900 truncate">
                {displayName}
              </p>
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {isDemo ? 'Demo Investigator' : 'Google Verified'}
              </p>
            </div>
          </Link>
        </div>
      </aside>

      {/* Mobile Full-Screen App Top Header */}
      <header className="no-print lg:hidden shrink-0 app-safe-top bg-white border-b border-slate-200/80 z-30">
        <div className="px-3.5 py-2 flex items-center justify-between gap-2">
          <Link to="/home" className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-600 border border-indigo-700 border-b-2 border-b-indigo-800 flex items-center justify-center text-white shrink-0">
              <SearchCheck className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-display font-black text-sm text-slate-900 truncate leading-none sm:hidden">
                Hunter
              </span>
              <span className="font-display font-black text-sm text-slate-900 truncate leading-none hidden sm:inline">
                Contradiction Hunter
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-1.5 shrink-0">
            <StreakPill streak={streak} className="!px-2 !py-0.5 !text-[10px] !gap-1" />
            <XpPill xp={xp} className="!px-2 !py-0.5 !text-[10px] !gap-1" />
            <Link
              to="/analytics"
              aria-label="Analytics"
              className={[
                'w-8 h-8 rounded-xl border flex items-center justify-center transition-colors',
                isRouteActive(location.pathname, ['/analytics'])
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200 active:bg-slate-100',
              ].join(' ')}
            >
              <BarChart3 className="w-4 h-4" />
            </Link>
            <Link
              to="/settings"
              aria-label="Settings"
              className={[
                'w-8 h-8 rounded-xl border flex items-center justify-center transition-colors',
                isRouteActive(location.pathname, ['/settings'])
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-slate-50 text-slate-600 border-slate-200 active:bg-slate-100',
              ].join(' ')}
            >
              <Settings className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content Container (Independent Scroll Viewport on Mobile) */}
      <div className="app-shell-main flex-1 min-h-0 overflow-y-auto touch-scroll lg:overflow-visible lg:pl-60 min-w-0">
        <main className="max-w-6xl mx-auto px-3.5 py-4 pb-8 lg:px-8 lg:py-7 lg:pb-10">
          {(title || subtitle || rightSlot) && (
            <div className="mb-4 lg:mb-6 flex items-center justify-between gap-2.5">
              <div className="min-w-0">
                {title && (
                  <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-black text-slate-900 tracking-tight truncate">
                    {title}
                  </h1>
                )}
                {subtitle && (
                  <p className="hidden sm:block text-sm text-slate-500 mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
              </div>
              {rightSlot && (
                <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>
              )}
            </div>
          )}

          {children}
        </main>
      </div>

      {/* Mobile Docked 5-Tab Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print lg:hidden shrink-0 app-safe-bottom bg-white border-t border-slate-200/90 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] z-30"
      >
        <div className="px-1.5 py-1.5">
          <div className="grid grid-cols-5 items-center max-w-md mx-auto">
            {MOBILE_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = isRouteActive(location.pathname, tab.matchPrefixes);
              return (
                <Link
                  key={tab.to}
                  to={tab.to}
                  className="flex flex-col items-center justify-center min-w-0 py-0.5 select-none group"
                >
                  <span
                    className={[
                      'flex items-center justify-center w-11 h-7 rounded-full transition-all duration-150',
                      active
                        ? 'bg-indigo-100 text-indigo-700'
                        : 'text-slate-400 group-active:bg-slate-100',
                    ].join(' ')}
                  >
                    <Icon
                      className={[
                        'w-[18px] h-[18px] transition-transform duration-150',
                        active ? 'text-indigo-600 scale-105' : 'text-slate-500',
                      ].join(' ')}
                    />
                  </span>
                  <span
                    className={[
                      'text-[10px] leading-tight mt-0.5 truncate max-w-full px-0.5 font-display',
                      active
                        ? 'text-indigo-700 font-extrabold'
                        : 'text-slate-500 font-bold',
                    ].join(' ')}
                  >
                    {tab.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </nav>
    </div>
  );
}

export default AppShell;
