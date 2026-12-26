import React, { useEffect, useState } from 'react';
import {
  FileText,
  HelpCircle,
  Moon,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from '../../lib/db';
import { useAuth } from '../../contexts/AuthContext';
import { db } from '../../lib/db';
import type { ModerationReport } from '../../lib/types';
import {
  RadioGroup,
  SettingRow,
  SettingsPage,
  ToggleRow,
  UserListPicker,
} from './SettingsPrimitives';
import { PWAInstallButton } from '../PWAInstallButton';
import { fetchServerVersion, getCurrentStoredVersion, isNewerVersion } from '../../lib/appVersion';
import { STARKAR_UPDATE_EVENT } from '../AppRuntimeGuards';

interface SubPagesBProps {
  page: SettingsPage;
  showNotice: (msg: string) => void;
  showError: (msg: string) => void;
}

export function SettingsSubPagesB({ page, showNotice, showError }: SubPagesBProps) {
  const {
    profile,
    privateData,
    theme,
    setTheme,
    language,
    setLanguage,
    updatePrivatePrefs,
  } = useAuth();

  const [hiddenWords, setHiddenWords] = useState(privateData?.hiddenCommentWords || '');
  const [browserPerms, setBrowserPerms] = useState<Record<string, string>>({});

  // Help / Report a Problem
  const [reportReason, setReportReason] = useState('App issue / bug');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [myReports, setMyReports] = useState<ModerationReport[]>([]);
  const [helpTab, setHelpTab] = useState<'centre' | 'report' | 'requests'>('centre');

  // About tab
  const [aboutTab, setAboutTab] = useState<'terms' | 'privacy' | 'guidelines'>('terms');
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const handleManualUpdateCheck = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showError('You are offline');
      return;
    }
    setCheckingUpdate(true);
    try {
      const remote = await fetchServerVersion();
      if (remote && isNewerVersion(remote)) {
        window.dispatchEvent(new CustomEvent(STARKAR_UPDATE_EVENT, { detail: remote }));
        showNotice(`New update v${remote.version} available!`);
      } else {
        showNotice(`You are on the latest version (v${getCurrentStoredVersion()}).`);
      }
    } catch {
      showError('Could not check for updates right now.');
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    setHiddenWords(privateData?.hiddenCommentWords || '');
  }, [privateData?.hiddenCommentWords]);

  useEffect(() => {
    if (page !== 'app_permissions') return;
    const readPerm = async (name: string) => {
      try {
        if (!navigator.permissions?.query) return '';
        const res = await navigator.permissions.query({ name: name as PermissionName });
        return res.state;
      } catch {
        return '';
      }
    };
    Promise.all([readPerm('camera'), readPerm('microphone'), readPerm('geolocation')]).then(
      ([cam, mic, geo]) => {
        setBrowserPerms({
          camera: cam,
          microphone: mic,
          location: geo,
          notifications: typeof Notification !== 'undefined' ? Notification.permission : '',
        });
      }
    );
  }, [page]);

  useEffect(() => {
    if (page !== 'help' || !profile) return;
    getDocs(query(collection(db, 'reports'), where('reporterId', '==', profile.uid)))
      .then((snap) => {
        setMyReports(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ModerationReport, 'id'>) }))
        );
      })
      .catch(() => {});
  }, [page, profile]);

  const handleMirrorToggle = async (
    key: 'hideLikeCounts' | 'showActivityStatus' | 'allowStoryReplies' | 'allowComments',
    next: boolean,
    label: string
  ) => {
    await updatePrivatePrefs({ [key]: next });
    if (profile) {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        [key]: next,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    showNotice(`${label} ${next ? 'enabled' : 'disabled'}.`);
  };

  const handleSubmitProblem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || reportDetails.trim().length < 5) {
      showError('Please describe the problem (min 5 characters).');
      return;
    }
    setSubmittingReport(true);
    try {
      const payload = {
        reporterId: profile.uid,
        targetType: 'user' as const,
        targetId: profile.uid,
        reason: reportReason.slice(0, 80),
        details: reportDetails.trim().slice(0, 500),
        status: 'open' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const ref = await addDoc(collection(db, 'reports'), payload);
      setMyReports((prev) => [
        { id: ref.id, ...payload, createdAt: null, updatedAt: null },
        ...prev,
      ]);
      setReportDetails('');
      showNotice('Problem submitted to STARKAR Support.');
      setHelpTab('requests');
    } catch {
      showError('Unable to submit report right now.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleClearBrowser = (kind: 'data' | 'cookies') => {
    try {
      window.sessionStorage.clear();
      if (kind === 'data') {
        const keepKeys = new Set<string>();
        Object.keys(window.localStorage).forEach((k) => {
          if (k.startsWith('starkar-') || k.startsWith('sb-') || k.includes('auth')) keepKeys.add(k);
        });
        Object.keys(window.localStorage).forEach((k) => {
          if (!keepKeys.has(k)) window.localStorage.removeItem(k);
        });
      }
      showNotice(kind === 'data' ? 'Browsing cache data cleared.' : 'App cookies preferences cleared.');
    } catch {
      showNotice('Browser storage cleaned.');
    }
  };

  // ── 4. HOW OTHERS CAN INTERACT WITH YOU ──────────────────────────────────
  if (page === 'messages_replies') {
    return (
      <div className="space-y-5">
        <RadioGroup
          title="Who can message you"
          value={privateData?.whoCanMessage || 'everyone'}
          options={[
            { value: 'everyone', label: 'Everyone' },
            { value: 'followers', label: 'Followers only' },
            { value: 'nobody', label: 'Nobody' },
          ]}
          onChange={(v) => void updatePrivatePrefs({ whoCanMessage: v })}
        />
        <RadioGroup
          title="Who can add you to groups"
          value={privateData?.whoCanAddToGroup || 'everyone'}
          options={[
            { value: 'everyone', label: 'Everyone' },
            { value: 'followers', label: 'Followers only' },
            { value: 'nobody', label: 'Nobody' },
          ]}
          onChange={(v) => void updatePrivatePrefs({ whoCanAddToGroup: v })}
        />
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <ToggleRow
            label="Message requests"
            description="Filter messages from people you don't follow into Requests"
            checked={privateData?.messageRequestsEnabled ?? true}
            onChange={(next) => void updatePrivatePrefs({ messageRequestsEnabled: next })}
          />
          <ToggleRow
            label="Allow story replies"
            description="Let viewers reply or react to your stories"
            checked={privateData?.allowStoryReplies ?? true}
            onChange={(next) => void handleMirrorToggle('allowStoryReplies', next, 'Story replies')}
          />
          <ToggleRow
            label="Show activity status"
            description="Let others see your active green dot in Messages"
            checked={privateData?.showActivityStatus ?? true}
            onChange={(next) => void handleMirrorToggle('showActivityStatus', next, 'Activity status')}
          />
          <ToggleRow
            label="Show read receipts"
            description="Let others see when you've read their messages"
            checked={privateData?.readReceiptsEnabled ?? true}
            onChange={(next) => void updatePrivatePrefs({ readReceiptsEnabled: next })}
          />
        </div>
      </div>
    );
  }

  if (page === 'tags_mentions') {
    return (
      <div className="space-y-5">
        <RadioGroup
          title="Who can tag you"
          value={privateData?.whoCanTag || 'everyone'}
          options={[
            { value: 'everyone', label: 'Everyone' },
            { value: 'followers', label: 'Followers only' },
            { value: 'nobody', label: 'Nobody' },
          ]}
          onChange={(v) => void updatePrivatePrefs({ whoCanTag: v })}
        />
        <RadioGroup
          title="Who can @mention you"
          value={privateData?.mentionsPrivacy || 'everyone'}
          options={[
            { value: 'everyone', label: 'Everyone' },
            { value: 'followers', label: 'Followers only' },
            { value: 'nobody', label: 'Nobody' },
          ]}
          onChange={(v) => void updatePrivatePrefs({ mentionsPrivacy: v })}
        />
        <ToggleRow
          label="Manual tag approval"
          description="Approve tags manually before they appear on your profile"
          checked={Boolean(privateData?.manualTagApproval)}
          onChange={(next) => void updatePrivatePrefs({ manualTagApproval: next })}
        />
      </div>
    );
  }

  if (page === 'comments' && profile) {
    return (
      <div className="space-y-5">
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <ToggleRow
            label="Allow comments"
            description="Let others comment on your posts and reels"
            checked={privateData?.allowComments ?? true}
            onChange={(next) => void handleMirrorToggle('allowComments', next, 'Comments')}
          />
          <ToggleRow
            label="Filter offensive comments"
            description="Automatically hide offensive or abusive comments"
            checked={privateData?.filterOffensiveComments ?? true}
            onChange={(next) => void updatePrivatePrefs({ filterOffensiveComments: next })}
          />
        </div>

        <div className="space-y-2 border-t border-neutral-100 dark:border-neutral-800 pt-4">
          <p className="text-sm font-semibold">Hidden words</p>
          <p className="text-xs text-neutral-500">Comma-separated words to automatically hide in comments.</p>
          <div className="flex gap-2">
            <input
              value={hiddenWords}
              onChange={(e) => setHiddenWords(e.target.value)}
              placeholder="spam, scam, fake"
              maxLength={400}
              className="flex-1 h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
            />
            <button
              type="button"
              onClick={() =>
                void updatePrivatePrefs({ hiddenCommentWords: hiddenWords.trim().slice(0, 400) }).then(() =>
                  showNotice('Hidden words saved.')
                )
              }
              className="h-10 px-4 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold"
            >
              Save
            </button>
          </div>
        </div>

        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-4">
          <p className="text-sm font-semibold mb-2">Block comments from</p>
          <UserListPicker
            currentUid={profile.uid}
            selectedIds={privateData?.blockCommentsFromIds || []}
            onSaveIds={async (next) => {
              await updatePrivatePrefs({ blockCommentsFromIds: next });
              showNotice('Comment block list updated.');
            }}
            emptyLabel="Comments are not blocked from anyone."
            actionLabel="Block"
            removeLabel="Allow"
          />
        </div>
      </div>
    );
  }

  if (page === 'restricted' && profile) {
    return (
      <UserListPicker
        currentUid={profile.uid}
        selectedIds={privateData?.restrictedIds || []}
        onSaveIds={async (next) => {
          await updatePrivatePrefs({ restrictedIds: next });
          showNotice('Restricted accounts updated.');
        }}
        emptyLabel="No restricted accounts."
        actionLabel="Restrict"
        removeLabel="Unrestrict"
        description="Limit unwanted interactions without blocking or unfollowing someone."
      />
    );
  }

  if (page === 'limits') {
    return (
      <div className="space-y-4">
        <ToggleRow
          label="Limit interactions from non-followers"
          description="Temporarily limit comments and message requests from accounts that don't follow you."
          checked={Boolean(privateData?.limitNonFollowers)}
          onChange={(next) =>
            void updatePrivatePrefs({ limitNonFollowers: next }).then(() =>
              showNotice(next ? 'Limits enabled for non-followers.' : 'Limits turned off.')
            )
          }
        />
      </div>
    );
  }

  // ── 5. WHAT YOU SEE ──────────────────────────────────────────────────────
  if (page === 'content_preferences') {
    return (
      <div className="space-y-5">
        <RadioGroup
          title="Sensitive content control"
          description="Control how much sensitive content appears in Explore and Reels."
          value={privateData?.sensitiveContentFilter || 'standard'}
          options={[
            { value: 'less', label: 'Less', hint: 'See fewer sensitive posts' },
            { value: 'standard', label: 'Standard', hint: 'Default balanced filter' },
            { value: 'more', label: 'More', hint: 'See more variety in Explore' },
          ]}
          onChange={(v) => void updatePrivatePrefs({ sensitiveContentFilter: v })}
        />
        <RadioGroup
          title="Suggested content"
          value={privateData?.suggestedContentPref || 'standard'}
          options={[
            { value: 'interested', label: 'Interested', hint: 'Show more recommended posts & reels' },
            { value: 'standard', label: 'Standard', hint: 'Normal mix of suggestions' },
            { value: 'not_interested', label: 'Not interested', hint: 'Show fewer suggestions in feed' },
          ]}
          onChange={(v) => void updatePrivatePrefs({ suggestedContentPref: v })}
        />
      </div>
    );
  }

  if (page === 'muted' && profile) {
    return (
      <UserListPicker
        currentUid={profile.uid}
        selectedIds={privateData?.mutedIds || []}
        onSaveIds={async (next) => {
          await updatePrivatePrefs({ mutedIds: next });
          showNotice('Muted accounts updated.');
        }}
        emptyLabel="You haven't muted any accounts."
        actionLabel="Mute"
        removeLabel="Unmute"
        description="Hide posts and stories from accounts you've muted without unfollowing them."
      />
    );
  }

  if (page === 'like_counts') {
    return (
      <div className="space-y-4">
        <ToggleRow
          label="Hide like and share counts"
          description="Hide like and share numbers on your posts and reels across STARKAR."
          checked={Boolean(privateData?.hideLikeCounts)}
          onChange={(next) => void handleMirrorToggle('hideLikeCounts', next, 'Hide like counts')}
        />
      </div>
    );
  }

  // ── 6. YOUR APP AND MEDIA ────────────────────────────────────────────────
  if (page === 'media_quality') {
    return (
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
        <ToggleRow
          label="Upload at highest quality"
          description="Always upload photos and reels in the highest available clarity"
          checked={privateData?.highQualityUploads ?? true}
          onChange={(next) => void updatePrivatePrefs({ highQualityUploads: next })}
        />
        <ToggleRow
          label="Data saver"
          description="Reduce media preloading when using mobile data"
          checked={Boolean(privateData?.dataSaverMode)}
          onChange={(next) => void updatePrivatePrefs({ dataSaverMode: next })}
        />
      </div>
    );
  }

  if (page === 'data_usage') {
    return (
      <div className="space-y-4">
        <RadioGroup
          title="Cellular data use"
          value={privateData?.cellularDataMode || 'default'}
          options={[
            { value: 'default', label: 'Default', hint: 'Standard media loading speed and quality' },
            { value: 'less_data', label: 'Use less data', hint: 'Load lower-bandwidth previews on cellular' },
          ]}
          onChange={(v) =>
            void updatePrivatePrefs({
              cellularDataMode: v,
              dataSaverMode: v === 'less_data',
            })
          }
        />
      </div>
    );
  }

  if (page === 'language') {
    return (
      <RadioGroup
        title="App language"
        description="Choose your preferred language across STARKAR."
        value={language}
        options={[
          { value: 'en', label: 'English' },
          { value: 'hi', label: 'हिन्दी (Hindi)' },
        ]}
        onChange={(v) => {
          setLanguage(v);
          showNotice(v === 'hi' ? 'Language set to Hindi.' : 'Language set to English.');
        }}
      />
    );
  }

  if (page === 'accessibility') {
    return (
      <div className="space-y-5">
        <RadioGroup
          title="Text size"
          value={privateData?.textSizePref || 'normal'}
          options={[
            { value: 'small', label: 'Small' },
            { value: 'normal', label: 'Normal' },
            { value: 'large', label: 'Large' },
          ]}
          onChange={(v) => void updatePrivatePrefs({ textSizePref: v })}
        />
        <ToggleRow
          label="Captions"
          description="Show captions automatically on Reels when available"
          checked={privateData?.captionsEnabled ?? true}
          onChange={(next) => void updatePrivatePrefs({ captionsEnabled: next })}
        />
      </div>
    );
  }

  if (page === 'browser_settings') {
    return (
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
        <SettingRow
          icon={Trash2}
          label="Clear browsing data"
          subtitle="Clear cached session data (keeps you signed in)"
          onClick={() => handleClearBrowser('data')}
        />
        <SettingRow
          icon={Trash2}
          label="Clear cookies"
          subtitle="Reset temporary browser preferences"
          onClick={() => handleClearBrowser('cookies')}
        />
      </div>
    );
  }

  if (page === 'archiving_downloading') {
    return (
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
        <ToggleRow
          label="Save story to archive"
          description="Automatically save your stories to your archive after 24 hours"
          checked={privateData?.saveStoriesToArchive ?? true}
          onChange={(next) => void updatePrivatePrefs({ saveStoriesToArchive: next })}
        />
        <ToggleRow
          label="Save original photos"
          description="Keep original unedited photos when publishing posts"
          checked={Boolean(privateData?.saveOriginalPhotos)}
          onChange={(next) => void updatePrivatePrefs({ saveOriginalPhotos: next })}
        />
      </div>
    );
  }

  if (page === 'app_permissions') {
    const rows = [
      { key: 'permCamera' as const, label: 'Camera', state: browserPerms.camera, val: privateData?.permCamera ?? true },
      { key: 'permMicrophone' as const, label: 'Microphone', state: browserPerms.microphone, val: privateData?.permMicrophone ?? true },
      { key: 'permLocation' as const, label: 'Location', state: browserPerms.location, val: privateData?.permLocation ?? true },
      { key: 'permNotifications' as const, label: 'Notifications', state: browserPerms.notifications, val: privateData?.permNotifications ?? true },
      { key: 'permContacts' as const, label: 'Contacts', state: '', val: privateData?.permContacts ?? false },
      { key: 'permPhotos' as const, label: 'Photos and videos', state: '', val: privateData?.permPhotos ?? true },
    ];
    return (
      <div className="space-y-4">
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          {rows.map((r) => (
            <ToggleRow
              key={r.key}
              label={r.label}
              description={r.state ? `Browser status: ${r.state}` : r.val ? 'Allowed' : 'Not allowed'}
              checked={r.val}
              onChange={(next) => void updatePrivatePrefs({ [r.key]: next })}
            />
          ))}
        </div>
        <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center gap-3 text-xs text-neutral-500">
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>No third-party websites currently connected to your STARKAR account.</span>
        </div>
      </div>
    );
  }

  if (page === 'appearance') {
    return (
      <div className="space-y-3">
        <RadioGroup
          title="Theme"
          value={theme}
          options={[
            { value: 'light', label: 'Light mode', hint: 'Clean white background with black text' },
            { value: 'dark', label: 'Dark mode', hint: 'Deep obsidian night look' },
          ]}
          onChange={(v) => {
            setTheme(v);
            showNotice(`Appearance changed to ${v} mode.`);
          }}
        />
        <div className="flex items-center gap-2 text-xs text-neutral-500 pt-1">
          {theme === 'light' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          <span>Synced to your STARKAR account in real time.</span>
        </div>
      </div>
    );
  }

  // ── 7. HELP & ABOUT ──────────────────────────────────────────────────────
  if (page === 'help') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 border-b border-neutral-200 dark:border-neutral-800">
          {[
            { id: 'centre' as const, label: 'Help Centre' },
            { id: 'report' as const, label: 'Report' },
            { id: 'requests' as const, label: 'Requests' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setHelpTab(t.id)}
              className={`h-10 text-xs font-semibold border-b-2 ${
                helpTab === t.id
                  ? 'border-neutral-900 dark:border-[#C9A24B] text-neutral-900 dark:text-neutral-100'
                  : 'border-transparent text-neutral-500'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {helpTab === 'centre' && (
          <div className="space-y-3">
            {[
              { q: 'How do I earn through STARKAR Monetization?', a: 'Open Settings → Starkar Pay / Payments → Monetization to track your real-time views, reels, and likes progress.' },
              { q: 'How does World Request work?', a: 'Tap the 4-Friends icon in navigation, pick DUO / TRIO / SQUAD, and send a live request to all online STARKAR users.' },
              { q: 'How do I keep my account private?', a: 'Open Settings → Account Privacy and turn on Private account.' },
            ].map((item) => (
              <div key={item.q} className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1">
                <p className="text-sm font-semibold flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  {item.q}
                </p>
                <p className="text-xs text-neutral-500 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        )}

        {helpTab === 'report' && (
          <form onSubmit={(e) => void handleSubmitProblem(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Topic</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
              >
                <option value="App issue / bug">App issue / bug</option>
                <option value="Account & login">Account &amp; login</option>
                <option value="Payments & subscription">Payments &amp; subscription</option>
                <option value="Safety concern">Safety concern</option>
                <option value="Feature feedback">Feature feedback</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-500 mb-1">Describe the problem</label>
              <textarea
                rows={4}
                required
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                maxLength={500}
                placeholder="Tell us what went wrong..."
                className="w-full p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm resize-none"
              />
            </div>
            <button
              type="submit"
              disabled={submittingReport}
              className="w-full h-11 rounded-xl bg-neutral-900 dark:bg-[#C9A24B] text-white dark:text-[#09090B] text-sm font-semibold disabled:opacity-60"
            >
              {submittingReport ? 'Submitting...' : 'Submit report'}
            </button>
          </form>
        )}

        {helpTab === 'requests' && (
          myReports.length === 0 ? (
            <p className="text-xs text-neutral-500 text-center py-8">No support requests submitted yet.</p>
          ) : (
            <div className="space-y-2.5">
              {myReports.map((r) => (
                <div key={r.id} className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{r.reason}</p>
                    <span className="text-[11px] font-semibold uppercase text-neutral-500">{r.status}</span>
                  </div>
                  <p className="text-xs text-neutral-500">{r.details}</p>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    );
  }

  if (page === 'about') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 border-b border-neutral-200 dark:border-neutral-800">
          {[
            { id: 'terms' as const, label: 'Terms of Use' },
            { id: 'privacy' as const, label: 'Privacy Policy' },
            { id: 'guidelines' as const, label: 'Guidelines' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setAboutTab(t.id)}
              className={`h-10 text-xs font-semibold border-b-2 ${
                aboutTab === t.id
                  ? 'border-neutral-900 dark:border-[#C9A24B] text-neutral-900 dark:text-neutral-100'
                  : 'border-transparent text-neutral-500'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
          {aboutTab === 'terms' && (
            <>
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <FileText className="w-4 h-4" /> Terms of Use
              </p>
              <p>By using STARKAR, you agree to share authentic content, respect other creators, and follow applicable laws. You retain ownership of everything you publish.</p>
            </>
          )}
          {aboutTab === 'privacy' && (
            <>
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> Privacy Policy
              </p>
              <p>Your private contact details, messages, and settings are isolated strictly for your account and synced securely via Supabase Postgres row-level security. Direct messages are visible only to participants.</p>
            </>
          )}
          {aboutTab === 'guidelines' && (
            <>
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4" /> Community Guidelines
              </p>
              <p>Keep STARKAR welcoming and safe. Harassment, spam, impersonation, and unsafe content are not allowed and may lead to content removal or account suspension.</p>
            </>
          )}
        </div>

        <PWAInstallButton variant="card" />

        <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800">
          <div>
            <p className="text-sm font-semibold">App Updates</p>
            <p className="text-xs text-neutral-500">Current version: v{getCurrentStoredVersion()}</p>
          </div>
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleManualUpdateCheck()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 dark:bg-[#C9A24B] px-3 py-2 text-xs font-semibold text-white dark:text-[#09090B] disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
            {checkingUpdate ? 'Checking...' : 'Check for updates'}
          </button>
        </div>

        <p className="text-xs text-center text-neutral-400">STARKAR · Version {getCurrentStoredVersion()}</p>
      </div>
    );
  }

  return null;
}
