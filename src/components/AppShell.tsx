import React from 'react';
import {
  BarChart3,
  Bell,
  Compass,
  Crown,
  Film,
  Home,
  MessageSquare,
  Moon,
  Plus,
  Settings,
  Shield,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { NavRoute } from '../lib/types';
import { Avatar, BrandLogo, FourFriendsIcon, GoldenStarSvg } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  activeRoute: NavRoute;
  onNavigate: (route: NavRoute) => void;
  onOpenComposer: () => void;
  unreadAlerts: number;
  children: React.ReactNode;
}

export function AppShell({
  activeRoute,
  onNavigate,
  onOpenComposer,
  unreadAlerts,
  children,
}: AppShellProps) {
  const { profile, isAdmin, theme, setTheme, t } = useAuth();

  const primaryNav: { id: NavRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'feed', label: t('home'), icon: Home },
    { id: 'explore', label: t('explore'), icon: Compass },
    { id: 'reels', label: t('reels'), icon: Film },
    { id: 'world_request', label: t('worldRequest'), icon: FourFriendsIcon },
    { id: 'messages', label: t('messages'), icon: MessageSquare },
    { id: 'notifications', label: t('notifications'), icon: Bell },
    { id: 'profile', label: t('profile'), icon: User },
  ];

  const secondaryNav: { id: NavRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'golden_star', label: t('goldenStar'), icon: GoldenStarSvg },
    { id: 'subscriptions', label: t('subscriptions'), icon: Crown },
    { id: 'creator_studio', label: t('creatorStudio'), icon: BarChart3 },
    { id: 'settings', label: t('settings'), icon: Settings },
  ];

  if (isAdmin) {
    secondaryNav.push({ id: 'admin', label: t('adminPanel'), icon: Shield });
  }

  return (
    <div className="min-h-[100svh] h-auto w-full max-w-full overflow-x-clip bg-[#F8F7F4] dark:bg-[#09090B] text-neutral-900 dark:text-neutral-100 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 border-r border-neutral-200 dark:border-neutral-800/90 bg-white dark:bg-[#0B0B0E] sticky top-0 h-screen px-4 py-6">
        <button
          onClick={() => onNavigate('feed')}
          className="text-left px-2 mb-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C9A24B] rounded-lg"
        >
          <BrandLogo size="sm" />
        </button>

        <nav className="flex-1 space-y-1 overflow-y-auto pr-1">
          {primaryNav.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#C9A24B]/12 text-[#8E6A1E] dark:text-[#E7C97A]'
                    : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-[18px] h-[18px]" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadAlerts > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-[#C9A24B] tabular-nums">
                    {unreadAlerts}
                  </span>
                )}
              </button>
            );
          })}

          <div className="my-4 h-px bg-neutral-200 dark:bg-neutral-800/80 mx-2" />

          {secondaryNav.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#C9A24B]/12 text-[#8E6A1E] dark:text-[#E7C97A]'
                    : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="pt-4 space-y-2.5 border-t border-neutral-200 dark:border-neutral-800/80">
          <PWAInstallButton variant="sidebar" />
          <button
            onClick={onOpenComposer}
            className="w-full py-2.5 px-4 rounded-lg gold-gradient-bg text-[#09090B] text-sm font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {t('createPost')}
          </button>

          <div className="flex items-center justify-between gap-2 px-1">
            <button
              onClick={() => onNavigate('profile')}
              className="flex items-center gap-2.5 min-w-0 text-left flex-1"
            >
              <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'S'} size="sm" />
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate">{profile?.displayName}</p>
                <p className="text-[11px] text-neutral-500 truncate">@{profile?.username}</p>
              </div>
            </button>
            <button
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="p-2 rounded-lg text-neutral-500 hover:text-[#C9A24B] hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 max-w-full h-auto overflow-x-clip ${
          activeRoute === 'reels' ? 'pb-0' : 'pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] lg:pb-0'
        }`}
      >
        {/* Mobile Compact Top Header */}
        {activeRoute !== 'reels' && (
        <header className="safe-top lg:hidden sticky top-0 z-30 min-h-14 px-4 bg-white/90 dark:bg-[#0B0B0E]/90 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <button onClick={() => onNavigate('feed')} className="shrink-0">
            <BrandLogo size="sm" />
          </button>
          <div className="flex items-center gap-1.5">
            {isAdmin && (
              <button
                onClick={() => onNavigate('admin')}
                aria-label="Admin Panel"
                title="Admin Panel"
                className={`min-w-[40px] h-9 flex items-center justify-center rounded-lg border transition-colors ${
                  activeRoute === 'admin'
                    ? 'border-[#C9A24B] bg-[#C9A24B]/20 text-[#C9A24B]'
                    : 'border-[#C9A24B]/40 text-[#C9A24B] hover:bg-[#C9A24B]/10'
                }`}
              >
                <Shield className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={() => onNavigate('subscriptions')}
              aria-label="Subscriptions & Plans"
              title="Plans & Subscriptions"
              className={`min-w-[40px] h-9 flex items-center justify-center rounded-lg transition-colors ${
                activeRoute === 'subscriptions'
                  ? 'bg-[#C9A24B]/15 text-[#C9A24B]'
                  : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <Crown className="w-4 h-4" />
            </button>
            <button
              onClick={() => onNavigate('settings')}
              aria-label="Settings"
              title="Settings"
              className={`min-w-[40px] h-9 flex items-center justify-center rounded-lg transition-colors ${
                activeRoute === 'settings'
                  ? 'bg-[#C9A24B]/15 text-[#C9A24B]'
                  : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              onClick={onOpenComposer}
              aria-label="Create post"
              className="min-w-[40px] h-9 flex items-center justify-center rounded-lg gold-gradient-bg text-[#09090B]"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </header>
        )}

        <main className="flex-1 w-full">{children}</main>
      </div>

      {/* Mobile Bottom Navigation */}
      {activeRoute !== 'reels' && (
      <nav className="safe-bottom lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-16 bg-white/95 dark:bg-[#0B0B0E]/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-6 items-center px-1 pt-1">
        {[
          { id: 'feed' as NavRoute, label: t('home'), icon: Home },
          { id: 'explore' as NavRoute, label: t('explore'), icon: Compass },
          { id: 'reels' as NavRoute, label: t('reels'), icon: Film },
          { id: 'world_request' as NavRoute, label: 'World', icon: FourFriendsIcon },
          { id: 'messages' as NavRoute, label: t('messages'), icon: MessageSquare },
          { id: 'profile' as NavRoute, label: t('profile'), icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeRoute === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
                active ? 'text-[#C9A24B]' : 'text-neutral-500 dark:text-neutral-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[54px]">{item.label}</span>
            </button>
          );
        })}
      </nav>
      )}
    </div>
  );
}
