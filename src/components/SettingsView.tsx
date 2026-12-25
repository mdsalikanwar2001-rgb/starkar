import { useEffect, useMemo, useState } from 'react';
import {
  Accessibility,
  Activity,
  ArchiveRestore,
  ArrowLeft,
  AtSign,
  Ban,
  Bell,
  Bookmark,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  EyeOff,
  Fingerprint,
  Globe,
  HardDrive,
  HeartOff,
  HelpCircle,
  History,
  Info,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquareText,
  Moon,
  Search,
  Share2,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Star,
  Sun,
  UserCircle2,
  UserCog,
  UserPlus,
  UserX,
  VolumeX,
  Wallet,
  Wifi,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../lib/firebase';
import { resolveMonetizationConfig } from '../lib/monetization';
import type { AppSettings, NavRoute } from '../lib/types';
import { GroupLabel, SettingRow, SettingsPage } from './settings/SettingsPrimitives';
import { SettingsSubPagesA } from './settings/SettingsSubPagesA';
import { SettingsSubPagesB } from './settings/SettingsSubPagesB';

interface SettingsViewProps {
  onNavigate?: (route: NavRoute) => void;
  onOpenMonetization?: () => void;
  onBack?: () => void;
}

const PAGE_TITLES: Record<SettingsPage, string> = {
  main: 'Settings and activity',
  accounts_centre: 'Accounts Centre',
  profiles: 'Profiles',
  personal_details: 'Personal details',
  password_security: 'Password and security',
  app_lock: 'App Lock',
  info_permissions: 'Your information and permissions',
  ad_preferences: 'Ad preferences',
  payments: 'Starkar Pay / Payments',
  account_ownership: 'Account ownership and control',
  saved: 'Saved',
  archive: 'Archive',
  your_activity: 'Your activity',
  notifications: 'Notifications',
  time_management: 'Time management',
  account_privacy: 'Account privacy',
  close_friends: 'Close friends',
  blocked: 'Blocked',
  story_location: 'Story and location',
  crossposting: 'Crossposting',
  messages_replies: 'Messages and story replies',
  tags_mentions: 'Tags and mentions',
  comments: 'Comments',
  restricted: 'Restricted',
  limits: 'Limits',
  content_preferences: 'Content preferences',
  muted: 'Muted accounts',
  like_counts: 'Like counts',
  media_quality: 'Media quality',
  data_usage: 'Data usage',
  language: 'Language',
  accessibility: 'Accessibility',
  browser_settings: 'Browser settings',
  archiving_downloading: 'Archiving and downloading',
  app_permissions: 'App and website permissions',
  appearance: 'Appearance',
  help: 'Help',
  about: 'About',
};

export function SettingsView({ onNavigate, onOpenMonetization, onBack }: SettingsViewProps) {
  const { profile, privateData, isAdmin, theme, language, logout } = useAuth();
  const [page, setPage] = useState<SettingsPage>('main');
  const [searchQuery, setSearchQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [appSettings, setAppSettings] = useState<Partial<AppSettings> | null>(null);

  useEffect(() => {
    if (!profile) return;
    getDoc(doc(db, 'app_settings', 'global'))
      .then((snap) => {
        if (snap.exists()) setAppSettings(snap.data() as AppSettings);
      })
      .catch(() => {});
  }, [profile]);

  const monetizationCfg = useMemo(() => resolveMonetizationConfig(appSettings), [appSettings]);

  const showNotice = (msg: string) => {
    setError('');
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3200);
  };

  const showError = (msg: string) => {
    setNotice('');
    setError(msg);
    window.setTimeout(() => setError(''), 4000);
  };

  const handleDownloadData = async () => {
    if (!profile) return;
    try {
      const [pSnap, rSnap, sSnap] = await Promise.all([
        getDocs(query(collection(db, 'posts'), where('authorId', '==', profile.uid))),
        getDocs(query(collection(db, 'reels'), where('authorId', '==', profile.uid))),
        getDocs(query(collection(db, 'stories'), where('authorId', '==', profile.uid))),
      ]);
      const exportPayload = {
        exportedAt: new Date().toISOString(),
        profile,
        posts: pSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        reels: rSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        stories: sSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      };
      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `starkar_data_${profile.username}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showNotice('Your STARKAR data JSON downloaded.');
    } catch {
      showError('Unable to export data right now.');
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const match = (label: string, keywords = '') =>
    !q || label.toLowerCase().includes(q) || keywords.toLowerCase().includes(q);

  const handleBack = () => {
    setError('');
    setNotice('');
    if (page === 'main') {
      onBack?.();
    } else if (
      page === 'profiles' ||
      page === 'personal_details' ||
      page === 'password_security' ||
      page === 'info_permissions' ||
      page === 'ad_preferences' ||
      page === 'payments' ||
      page === 'account_ownership'
    ) {
      setPage('accounts_centre');
    } else if (page === 'app_lock') {
      setPage('password_security');
    } else {
      setPage('main');
    }
  };

  const subA = [
    'accounts_centre',
    'profiles',
    'personal_details',
    'password_security',
    'app_lock',
    'info_permissions',
    'ad_preferences',
    'payments',
    'account_ownership',
    'saved',
    'archive',
    'your_activity',
    'notifications',
    'time_management',
    'account_privacy',
    'close_friends',
    'blocked',
    'story_location',
    'crossposting',
  ].includes(page);

  const subB = [
    'messages_replies',
    'tags_mentions',
    'comments',
    'restricted',
    'limits',
    'content_preferences',
    'muted',
    'like_counts',
    'media_quality',
    'data_usage',
    'language',
    'accessibility',
    'browser_settings',
    'archiving_downloading',
    'app_permissions',
    'appearance',
    'help',
    'about',
  ].includes(page);

  const timeLimitLabel = privateData?.dailyTimeLimitMinutes
    ? privateData.dailyTimeLimitMinutes >= 60
      ? `${privateData.dailyTimeLimitMinutes / 60}h`
      : `${privateData.dailyTimeLimitMinutes}m`
    : 'Off';

  return (
    <div className="min-h-screen bg-white dark:bg-[#0B0B0E] text-neutral-900 dark:text-neutral-100">
      <div className="max-w-xl mx-auto px-4 py-4 pb-24 space-y-5">
        {/* Header */}
        <header className="sticky top-0 z-20 -mx-4 px-4 py-2.5 bg-white/95 dark:bg-[#0B0B0E]/95 backdrop-blur-sm border-b border-neutral-100 dark:border-neutral-800/80 flex items-center gap-3">
          {(page !== 'main' || onBack) && (
            <button
              type="button"
              onClick={handleBack}
              aria-label="Back"
              className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h1 className="text-[19px] font-bold tracking-tight">{PAGE_TITLES[page]}</h1>
        </header>

        {notice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-400">
            {notice}
          </div>
        )}
        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-600 dark:text-red-400">
            {error}
          </div>
        )}

        {/* Sub-pages */}
        {subA && (
          <SettingsSubPagesA
            page={page}
            setPage={setPage}
            onNavigate={onNavigate}
            onOpenMonetization={onOpenMonetization}
            monetizationCfg={monetizationCfg}
            showNotice={showNotice}
            showError={showError}
            onDownloadData={handleDownloadData}
          />
        )}
        {subB && (
          <SettingsSubPagesB
            page={page}
            showNotice={showNotice}
            showError={showError}
          />
        )}

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* MAIN "SETTINGS AND ACTIVITY" MENU                                  */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {page === 'main' && (
          <div className="space-y-6">
            {/* Search Bar */}
            <div className="relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search"
                className="w-full h-10 pl-10 pr-4 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-neutral-300 dark:focus:ring-neutral-700"
              />
            </div>

            {/* Stealth Admin Panel Shortcut (Strictly Admin Only) */}
            {isAdmin && match('Admin panel', 'console payments approve users rules settings') && (
              <button
                type="button"
                onClick={() => onNavigate?.('admin')}
                className="w-full p-3.5 rounded-xl border border-[#C9A24B]/50 bg-[#C9A24B]/10 flex items-center justify-between text-left"
              >
                <div className="flex items-center gap-3">
                  <Shield className="w-5 h-5 text-[#C9A24B]" />
                  <div>
                    <p className="text-sm font-semibold">Admin Panel</p>
                    <p className="text-xs text-neutral-500">Manage app, payments &amp; monetization</p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#C9A24B]" />
              </button>
            )}

            {/* ── 1. ACCOUNTS CENTRE ── */}
            <section className="space-y-1">
              <GroupLabel>Accounts Centre</GroupLabel>

              {match('Accounts Centre', 'profiles personal details password security payments ads') && (
                <button
                  type="button"
                  onClick={() => setPage('accounts_centre')}
                  className="w-full p-3.5 mb-2 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#121216] flex items-center justify-between gap-3 text-left"
                >
                  <div>
                    <p className="text-sm font-bold tracking-tight">STARKAR</p>
                    <p className="text-[12px] text-neutral-500 mt-0.5 leading-snug">
                      Password, security, personal details, ad preferences, payments
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                </button>
              )}

              {match('Profiles', 'account switch add account') && (
                <SettingRow icon={UserCircle2} label="Profiles" value={profile?.displayName} onClick={() => setPage('profiles')} />
              )}
              {match('Personal details', 'name birthday email phone number') && (
                <SettingRow icon={UserCog} label="Personal details" onClick={() => setPage('personal_details')} />
              )}
              {match('Password and security', 'change password two-factor 2fa login alerts app lock fingerprint pin') && (
                <SettingRow icon={KeyRound} label="Password and security" onClick={() => setPage('password_security')} />
              )}
              {match('App lock', 'fingerprint biometric pin') && (
                <SettingRow
                  icon={Fingerprint}
                  label="App lock"
                  value={privateData?.appLockEnabled && privateData?.appLockPinHash ? 'On' : 'Off'}
                  onClick={() => setPage('app_lock')}
                />
              )}
              {match('Your information and permissions', 'download information search history clear contacts off starkar') && (
                <SettingRow icon={Download} label="Your information and permissions" onClick={() => setPage('info_permissions')} />
              )}
              {match('Ad preferences', 'ad topics ad settings') && (
                <SettingRow icon={Megaphone} label="Ad preferences" onClick={() => setPage('ad_preferences')} />
              )}
              {match('Starkar Pay Payments', 'meta pay payment method upi card add remove') && (
                <SettingRow icon={CreditCard} label="Starkar Pay / Payments" onClick={() => setPage('payments')} />
              )}
              {match('Account ownership and control', 'deactivation deletion delete account') && (
                <SettingRow icon={Lock} label="Account ownership and control" onClick={() => setPage('account_ownership')} />
              )}

              {/* Monetization + Live Rule Announcement (Preserved feature) */}
              {match('Monetization', 'earnings payout views reels likes rules announcement') && (
                <div className="pt-2 space-y-2">
                  <SettingRow
                    icon={Wallet}
                    label="Monetization"
                    value={profile?.isMonetized ? 'Active' : monetizationCfg.enabled ? 'Open' : 'Paused'}
                    onClick={() => (onOpenMonetization ? onOpenMonetization() : onNavigate?.('creator_studio'))}
                    accent
                  />
                  <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#121216] p-3 space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
                      Monetization Rules &amp; Announcement
                    </p>
                    <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-line leading-relaxed">
                      {monetizationCfg.announcement}
                    </p>
                  </div>
                </div>
              )}
            </section>

            {/* ── 2. HOW YOU USE STARKAR ── */}
            <section className="pt-4 border-t border-neutral-100 dark:border-neutral-800/80 space-y-0.5">
              <GroupLabel>How you use Starkar</GroupLabel>
              {match('Saved', 'saved posts reels collections folders') && (
                <SettingRow icon={Bookmark} label="Saved" onClick={() => setPage('saved')} />
              )}
              {match('Archive', 'archived posts stories drafts') && (
                <SettingRow icon={History} label="Archive" onClick={() => setPage('archive')} />
              )}
              {match('Your activity', 'likes comments tags recently deleted time spent account history') && (
                <SettingRow icon={Activity} label="Your activity" onClick={() => setPage('your_activity')} />
              )}
              {match('Notifications', 'push pause all sleep mode posts stories comments followers messages calls live reels birthdays') && (
                <SettingRow icon={Bell} label="Notifications" onClick={() => setPage('notifications')} />
              )}
              {match('Time management', 'daily limit 15min 30min 1hr 2hr sleep mode break reminder') && (
                <SettingRow icon={Clock} label="Time management" value={timeLimitLabel} onClick={() => setPage('time_management')} />
              )}
            </section>

            {/* ── 3. WHO CAN SEE YOUR CONTENT ── */}
            <section className="pt-4 border-t border-neutral-100 dark:border-neutral-800/80 space-y-0.5">
              <GroupLabel>Who can see your content</GroupLabel>
              {match('Account privacy', 'private account public') && (
                <SettingRow icon={Lock} label="Account privacy" value={profile?.isPrivate ? 'Private' : 'Public'} onClick={() => setPage('account_privacy')} />
              )}
              {match('Close friends', 'add remove close friends list') && (
                <SettingRow icon={Star} label="Close friends" value={String((privateData?.closeFriendsIds || []).length)} onClick={() => setPage('close_friends')} />
              )}
              {match('Blocked', 'blocked accounts unblock') && (
                <SettingRow icon={Ban} label="Blocked" value={String((privateData?.blockedIds || []).length)} onClick={() => setPage('blocked')} />
              )}
              {match('Story and location', 'hide story from story sharing location sharing') && (
                <SettingRow icon={MapPin} label="Story and location" onClick={() => setPage('story_location')} />
              )}
              {match('Crossposting', 'share to other apps instagram facebook') && (
                <SettingRow icon={Share2} label="Crossposting" onClick={() => setPage('crossposting')} />
              )}
            </section>

            {/* ── 4. HOW OTHERS CAN INTERACT WITH YOU ── */}
            <section className="pt-4 border-t border-neutral-100 dark:border-neutral-800/80 space-y-0.5">
              <GroupLabel>How others can interact with you</GroupLabel>
              {match('Messages and story replies', 'message requests group activity status read receipts') && (
                <SettingRow icon={MessageCircle} label="Messages and story replies" onClick={() => setPage('messages_replies')} />
              )}
              {match('Tags and mentions', 'who can tag mention manual approval') && (
                <SettingRow icon={AtSign} label="Tags and mentions" onClick={() => setPage('tags_mentions')} />
              )}
              {match('Comments', 'block comments hidden words filter offensive') && (
                <SettingRow icon={MessageSquareText} label="Comments" onClick={() => setPage('comments')} />
              )}
              {match('Restricted', 'restricted accounts') && (
                <SettingRow icon={UserX} label="Restricted" value={String((privateData?.restrictedIds || []).length)} onClick={() => setPage('restricted')} />
              )}
              {match('Limits', 'limit interactions non-followers') && (
                <SettingRow icon={ShieldAlert} label="Limits" value={privateData?.limitNonFollowers ? 'On' : 'Off'} onClick={() => setPage('limits')} />
              )}
            </section>

            {/* ── 5. WHAT YOU SEE ── */}
            <section className="pt-4 border-t border-neutral-100 dark:border-neutral-800/80 space-y-0.5">
              <GroupLabel>What you see</GroupLabel>
              {match('Content preferences', 'sensitive content less standard more suggested interested not interested') && (
                <SettingRow icon={SlidersHorizontal} label="Content preferences" onClick={() => setPage('content_preferences')} />
              )}
              {match('Muted accounts', 'muted list') && (
                <SettingRow icon={VolumeX} label="Muted accounts" value={String((privateData?.mutedIds || []).length)} onClick={() => setPage('muted')} />
              )}
              {match('Like counts', 'hide like and share counts') && (
                <SettingRow icon={HeartOff} label="Like counts" value={privateData?.hideLikeCounts ? 'Hidden' : 'Shown'} onClick={() => setPage('like_counts')} />
              )}
            </section>

            {/* ── 6. YOUR APP AND MEDIA ── */}
            <section className="pt-4 border-t border-neutral-100 dark:border-neutral-800/80 space-y-0.5">
              <GroupLabel>Your app and media</GroupLabel>
              {match('Media quality', 'upload highest quality data saver') && (
                <SettingRow icon={HardDrive} label="Media quality" onClick={() => setPage('media_quality')} />
              )}
              {match('Data usage', 'cellular data less data') && (
                <SettingRow icon={Wifi} label="Data usage" onClick={() => setPage('data_usage')} />
              )}
              {match('Language', 'app language english hindi') && (
                <SettingRow icon={Globe} label="Language" value={language === 'hi' ? 'हिन्दी' : 'English'} onClick={() => setPage('language')} />
              )}
              {match('Accessibility', 'text size captions') && (
                <SettingRow icon={Accessibility} label="Accessibility" onClick={() => setPage('accessibility')} />
              )}
              {match('Browser settings', 'clear browsing data clear cookies') && (
                <SettingRow icon={EyeOff} label="Browser settings" onClick={() => setPage('browser_settings')} />
              )}
              {match('Archiving and downloading', 'save story to archive save original photos') && (
                <SettingRow icon={ArchiveRestore} label="Archiving and downloading" onClick={() => setPage('archiving_downloading')} />
              )}
              {match('App and website permissions', 'camera microphone location contacts notifications connected websites') && (
                <SettingRow icon={Smartphone} label="App and website permissions" onClick={() => setPage('app_permissions')} />
              )}
              {match('Appearance', 'theme light dark mode') && (
                <SettingRow
                  icon={theme === 'dark' ? Moon : Sun}
                  label="Appearance"
                  value={theme === 'dark' ? 'Dark' : 'Light'}
                  onClick={() => setPage('appearance')}
                />
              )}
            </section>

            {/* ── 7. HELP, ABOUT & LOG OUT ── */}
            <section className="pt-4 border-t border-neutral-100 dark:border-neutral-800/80 space-y-0.5">
              <GroupLabel>More info and support</GroupLabel>
              {match('Help', 'help centre report a problem support requests') && (
                <SettingRow icon={HelpCircle} label="Help" onClick={() => setPage('help')} />
              )}
              {match('About', 'terms of use privacy policy community guidelines') && (
                <SettingRow icon={Info} label="About" onClick={() => setPage('about')} />
              )}

              <div className="pt-3 mt-2 border-t border-neutral-100 dark:border-neutral-800/80 space-y-1">
                {match('Add account', 'switch profile login') && (
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="w-full py-2.5 px-2 -mx-2 rounded-lg flex items-center gap-3.5 text-left text-[14px] font-medium text-[#0095F6] hover:bg-neutral-50 dark:hover:bg-neutral-900/70"
                  >
                    <UserPlus className="w-5 h-5" />
                    Add account
                  </button>
                )}
                {match('Log out', 'sign out exit') && (
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="w-full py-2.5 px-2 -mx-2 rounded-lg flex items-center gap-3.5 text-left text-[14px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/5"
                  >
                    <LogOut className="w-5 h-5" />
                    Log out {profile?.username ? `@${profile.username}` : ''}
                  </button>
                )}
              </div>
            </section>

            {/* Empty search state */}
            {q && !match('Log out') && !match('Help') && !match('About') && (
              <p className="text-xs text-center text-neutral-400 py-2">
                Showing results for &ldquo;{searchQuery}&rdquo;
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
