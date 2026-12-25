import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bookmark,
  Clock,
  CreditCard,
  Crown,
  Download,
  EyeOff,
  Fingerprint,
  FolderPlus,
  Heart,
  History,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Megaphone,
  MonitorSmartphone,
  Plus,
  Share2,
  ShieldCheck,
  Trash2,
  UserCircle2,
  UserCog,
  Wallet,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../../contexts/AuthContext';
import { hashLockPin } from '../../lib/crypto';
import { db } from '../../lib/firebase';
import type { NavRoute, Post, Reel, Story } from '../../lib/types';
import type { resolveMonetizationConfig } from '../../lib/monetization';
import { Avatar } from '../BrandMark';
import {
  RadioGroup,
  SettingRow,
  SettingsPage,
  ToggleRow,
  UserListPicker,
} from './SettingsPrimitives';

interface SubPagesAProps {
  page: SettingsPage;
  setPage: (p: SettingsPage) => void;
  onNavigate?: (route: NavRoute) => void;
  onOpenMonetization?: () => void;
  monetizationCfg: ReturnType<typeof resolveMonetizationConfig>;
  showNotice: (msg: string) => void;
  showError: (msg: string) => void;
  onDownloadData: () => Promise<void>;
}

const AD_TOPICS_LIST = [
  'Fashion & Style',
  'Technology',
  'Travel',
  'Cricket & Sports',
  'Food & Dining',
  'Music & Reels',
  'Education',
  'Fitness',
];

export function SettingsSubPagesA({
  page,
  setPage,
  onNavigate,
  onOpenMonetization,
  monetizationCfg,
  showNotice,
  showError,
  onDownloadData,
}: SubPagesAProps) {
  const { firebaseUser, profile, privateData, updatePrivatePrefs, sendResetEmail, logout } = useAuth();

  // Personal details local state
  const [nameInput, setNameInput] = useState(profile?.displayName || '');
  const [birthdayInput, setBirthdayInput] = useState(privateData?.birthday || '');
  const [emailInput, setEmailInput] = useState(privateData?.email || firebaseUser?.email || '');
  const [phoneInput, setPhoneInput] = useState(privateData?.phone || '');
  const [savingPersonal, setSavingPersonal] = useState(false);

  // Security inputs
  const [resetEmailInput, setResetEmailInput] = useState(firebaseUser?.email || '');
  const [pinInput, setPinInput] = useState('');
  const [appLockPinInput, setAppLockPinInput] = useState('');
  const [bioSupported, setBioSupported] = useState(false);

  // Payments local state
  const [newPayLabel, setNewPayLabel] = useState('');
  const [newPayValue, setNewPayValue] = useState('');
  const [newPayType, setNewPayType] = useState<'upi' | 'card'>('upi');

  // Saved & Collections
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [savedReels, setSavedReels] = useState<Reel[]>([]);
  const [newFolderName, setNewFolderName] = useState('');
  const [savedTab, setSavedTab] = useState<'posts' | 'reels' | 'folders'>('posts');

  // Archive & Activity
  const [archivedStories, setArchivedStories] = useState<Story[]>([]);
  const [archivedPosts, setArchivedPosts] = useState<Post[]>([]);
  const [draftReels, setDraftReels] = useState<Reel[]>([]);
  const [activityStats, setActivityStats] = useState({ posts: 0, reels: 0, stories: 0, likes: 0, comments: 0 });

  // Crossposting handles
  const [igHandle, setIgHandle] = useState(profile?.instagramHandle || '');
  const [fbHandle, setFbHandle] = useState(profile?.facebookHandle || '');

  useEffect(() => {
    setNameInput(profile?.displayName || '');
    setIgHandle(profile?.instagramHandle || '');
    setFbHandle(profile?.facebookHandle || '');
  }, [profile?.displayName, profile?.instagramHandle, profile?.facebookHandle]);

  useEffect(() => {
    setBirthdayInput(privateData?.birthday || '');
    setEmailInput(privateData?.email || firebaseUser?.email || '');
    setPhoneInput(privateData?.phone || '');
  }, [privateData?.birthday, privateData?.email, privateData?.phone, firebaseUser?.email]);

  useEffect(() => {
    if (page !== 'app_lock') return;
    if (
      typeof window !== 'undefined' &&
      'PublicKeyCredential' in window &&
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function'
    ) {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then((ok) => setBioSupported(ok))
        .catch(() => setBioSupported(false));
    }
  }, [page]);

  useEffect(() => {
    if (page !== 'saved' || !profile) return;
    const savedPostIds = new Set(privateData?.savedPostIds || []);
    const savedReelIds = new Set(privateData?.savedReelIds || []);
    Promise.all([
      getDocs(query(collection(db, 'posts'), where('status', '==', 'published'))),
      getDocs(query(collection(db, 'reels'), where('status', '==', 'published'))),
    ])
      .then(([pSnap, rSnap]) => {
        setSavedPosts(
          pSnap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }))
            .filter((p) => savedPostIds.has(p.id))
        );
        setSavedReels(
          rSnap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) }))
            .filter((r) => savedReelIds.has(r.id))
        );
      })
      .catch(() => {});
  }, [page, profile, privateData?.savedPostIds, privateData?.savedReelIds]);

  useEffect(() => {
    if ((page !== 'archive' && page !== 'your_activity') || !profile) return;
    Promise.all([
      getDocs(query(collection(db, 'posts'), where('authorId', '==', profile.uid))),
      getDocs(query(collection(db, 'reels'), where('authorId', '==', profile.uid))),
      getDocs(query(collection(db, 'stories'), where('authorId', '==', profile.uid))),
    ])
      .then(([pSnap, rSnap, sSnap]) => {
        const posts = pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }));
        const reels = rSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) }));
        const stories = sSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Story, 'id'>) }));
        setArchivedPosts(posts.filter((p) => p.status === 'hidden' || p.status === 'scheduled'));
        setDraftReels(reels.filter((r) => r.status === 'draft' || r.status === 'hidden'));
        setArchivedStories(stories);
        const totalLikes =
          posts.reduce((a, b) => a + (b.likesCount || 0), 0) +
          reels.reduce((a, b) => a + (b.likesCount || 0), 0);
        const totalComments =
          posts.reduce((a, b) => a + (b.commentsCount || 0), 0) +
          reels.reduce((a, b) => a + (b.commentsCount || 0), 0);
        setActivityStats({
          posts: posts.length,
          reels: reels.length,
          stories: stories.length,
          likes: totalLikes,
          comments: totalComments,
        });
      })
      .catch(() => {});
  }, [page, profile]);

  const handleSavePersonalDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingPersonal(true);
    try {
      const cleanName = nameInput.trim().slice(0, 60);
      if (cleanName && cleanName !== profile.displayName) {
        await updateDoc(doc(db, 'profiles', profile.uid), {
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
      }
      await updatePrivatePrefs({
        birthday: birthdayInput.trim().slice(0, 20),
        email: emailInput.trim().slice(0, 160),
        phone: phoneInput.trim().slice(0, 30),
      });
      showNotice('Personal details saved to Firebase.');
    } catch {
      showError('Unable to save personal details.');
    } finally {
      setSavingPersonal(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = resetEmailInput.trim() || firebaseUser?.email || '';
    if (!target) {
      showError('Please enter your registered email address.');
      return;
    }
    try {
      await sendResetEmail(target);
      showNotice(`Password reset link sent to ${target}.`);
    } catch {
      showError('Unable to send password reset email right now.');
    }
  };

  const handleSaveLockChatPin = async () => {
    if (!profile || pinInput.trim().length < 4) {
      showError('PIN must be at least 4 digits/characters.');
      return;
    }
    const hashed = await hashLockPin(pinInput.trim(), profile.uid);
    await updatePrivatePrefs({ lockChatPinHash: hashed });
    setPinInput('');
    showNotice('Lock Chat PIN saved.');
  };

  const handleSaveAppLockPin = async () => {
    if (!profile || appLockPinInput.trim().length < 4) {
      showError('App Lock PIN must be at least 4 digits/characters.');
      return;
    }
    const hashed = await hashLockPin(appLockPinInput.trim(), profile.uid);
    await updatePrivatePrefs({ appLockPinHash: hashed, appLockEnabled: true });
    setAppLockPinInput('');
    showNotice('App Lock enabled.');
  };

  const handleAddPaymentMethod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPayLabel.trim() || !newPayValue.trim()) {
      showError('Enter both label and UPI/card details.');
      return;
    }
    const current = privateData?.savedPaymentMethods || [];
    if (current.length >= 10) {
      showError('Maximum 10 payment methods allowed.');
      return;
    }
    const next = [
      ...current,
      {
        id: `${Date.now()}`,
        label: newPayLabel.trim().slice(0, 40),
        value: newPayValue.trim().slice(0, 60),
        type: newPayType,
      },
    ];
    await updatePrivatePrefs({ savedPaymentMethods: next });
    setNewPayLabel('');
    setNewPayValue('');
    showNotice('Payment method added.');
  };

  const handleRemovePaymentMethod = async (id: string) => {
    const next = (privateData?.savedPaymentMethods || []).filter((m) => m.id !== id);
    await updatePrivatePrefs({ savedPaymentMethods: next });
    showNotice('Payment method removed.');
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim().slice(0, 32);
    if (!name) return;
    const folders = privateData?.savedReelFolders || [];
    if (folders.length >= 15) {
      showError('Maximum 15 folders allowed.');
      return;
    }
    if (folders.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      showError('Folder already exists.');
      return;
    }
    await updatePrivatePrefs({ savedReelFolders: [...folders, { name, reelIds: [] }] });
    setNewFolderName('');
    showNotice(`Folder "${name}" created.`);
  };

  const handleDeleteFolder = async (name: string) => {
    const next = (privateData?.savedReelFolders || []).filter((f) => f.name !== name);
    await updatePrivatePrefs({ savedReelFolders: next });
    showNotice(`Folder "${name}" deleted.`);
  };

  const handleToggleAdTopic = async (topic: string) => {
    const cur = privateData?.adTopics || [];
    const next = cur.includes(topic) ? cur.filter((t) => t !== topic) : [...cur, topic];
    await updatePrivatePrefs({ adTopics: next });
    showNotice('Ad topic preference updated.');
  };

  const handleTogglePrivateAccount = async (next: boolean) => {
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        isPrivate: next,
        updatedAt: serverTimestamp(),
      });
      showNotice(next ? 'Account is now Private.' : 'Account is now Public.');
    } catch {
      showError('Unable to update account privacy.');
    }
  };

  const handleSaveCrossHandles = async () => {
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'profiles', profile.uid), {
        instagramHandle: igHandle.trim().slice(0, 60),
        facebookHandle: fbHandle.trim().slice(0, 80),
        updatedAt: serverTimestamp(),
      });
      showNotice('Connected handles saved.');
    } catch {
      showError('Unable to save handles.');
    }
  };

  // ── 1. ACCOUNTS CENTRE HUB ───────────────────────────────────────────────
  if (page === 'accounts_centre') {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#121216]">
          <p className="text-sm font-semibold">STARKAR Accounts Centre</p>
          <p className="text-xs text-neutral-500 mt-1">
            Manage your connected experiences, personal details, security, and payments across STARKAR.
          </p>
        </div>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <SettingRow icon={UserCircle2} label="Profiles" subtitle={profile?.displayName} onClick={() => setPage('profiles')} />
          <SettingRow icon={UserCog} label="Personal details" subtitle="Name, birthday, email, phone" onClick={() => setPage('personal_details')} />
          <SettingRow icon={KeyRound} label="Password and security" subtitle="Change password, 2FA, login alerts" onClick={() => setPage('password_security')} />
          <SettingRow icon={Download} label="Your information and permissions" subtitle="Download data, search history, contacts" onClick={() => setPage('info_permissions')} />
          <SettingRow icon={Megaphone} label="Ad preferences" subtitle="Ad topics and settings" onClick={() => setPage('ad_preferences')} />
          <SettingRow icon={CreditCard} label="Starkar Pay / Payments" subtitle="Payment methods & monetization" onClick={() => setPage('payments')} />
          <SettingRow icon={Lock} label="Account ownership and control" subtitle="Deactivation or deletion" onClick={() => setPage('account_ownership')} />
        </div>
      </div>
    );
  }

  if (page === 'profiles' && profile) {
    return (
      <div className="space-y-4">
        <p className="text-xs text-neutral-500">Switch between accounts or add another STARKAR account.</p>
        <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar src={profile.avatarUrl} name={profile.displayName} size="md" />
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{profile.displayName}</p>
              <p className="text-xs text-neutral-500 truncate">@{profile.username} · Active</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Active</span>
        </div>

        <button
          type="button"
          onClick={() => void logout()}
          className="w-full h-11 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-medium flex items-center justify-center gap-2 hover:bg-neutral-50 dark:hover:bg-neutral-900"
        >
          <Plus className="w-4 h-4" />
          Add account / Switch account
        </button>
      </div>
    );
  }

  if (page === 'personal_details') {
    return (
      <form onSubmit={(e) => void handleSavePersonalDetails(e)} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-neutral-500 mb-1">Full Name</label>
          <input
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            maxLength={60}
            required
            className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm focus:outline-none focus:border-neutral-900 dark:focus:border-[#C9A24B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-neutral-500 mb-1">Birthday</label>
          <input
            type="date"
            value={birthdayInput}
            onChange={(e) => setBirthdayInput(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm focus:outline-none focus:border-neutral-900 dark:focus:border-[#C9A24B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-neutral-500 mb-1">Email Address</label>
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            maxLength={160}
            className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm focus:outline-none focus:border-neutral-900 dark:focus:border-[#C9A24B]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-neutral-500 mb-1">Phone Number</label>
          <input
            type="tel"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="+919876543210"
            maxLength={30}
            className="w-full h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm focus:outline-none focus:border-neutral-900 dark:focus:border-[#C9A24B]"
          />
        </div>
        <button
          type="submit"
          disabled={savingPersonal}
          className="w-full h-11 rounded-xl bg-neutral-900 dark:bg-[#C9A24B] text-white dark:text-[#09090B] text-sm font-semibold hover:opacity-90 disabled:opacity-60"
        >
          {savingPersonal ? 'Saving...' : 'Save changes'}
        </button>
      </form>
    );
  }

  if (page === 'password_security') {
    const deviceLabel = typeof navigator !== 'undefined' ? navigator.platform || 'Web Device' : 'Web Device';
    return (
      <div className="space-y-6">
        <form onSubmit={(e) => void handlePasswordReset(e)} className="space-y-3 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
          <p className="text-sm font-semibold flex items-center gap-2">
            <Mail className="w-4 h-4" />
            Change password
          </p>
          <p className="text-xs text-neutral-500">We will send a password reset link to your email.</p>
          <input
            type="email"
            value={resetEmailInput}
            onChange={(e) => setResetEmailInput(e.target.value)}
            placeholder="you@domain.com"
            className="w-full h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
          />
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold"
          >
            Send reset link
          </button>
        </form>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <ToggleRow
            label="Two-factor authentication"
            description="Require extra verification on unrecognized logins"
            checked={Boolean(privateData?.twoFactorEnabled)}
            onChange={(next) => void updatePrivatePrefs({ twoFactorEnabled: next }).then(() => showNotice('2FA setting updated.'))}
          />
          <ToggleRow
            label="Login alerts"
            description="Get notified when your account signs in from a new device"
            checked={privateData?.loginAlertsEnabled ?? true}
            onChange={(next) => void updatePrivatePrefs({ loginAlertsEnabled: next }).then(() => showNotice('Login alerts updated.'))}
          />
          <SettingRow
            icon={Fingerprint}
            label="App Lock (Fingerprint & PIN)"
            value={privateData?.appLockEnabled && privateData?.appLockPinHash ? 'On' : 'Off'}
            onClick={() => setPage('app_lock')}
          />
        </div>

        <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2">
          <p className="text-sm font-semibold flex items-center gap-2">
            <MonitorSmartphone className="w-4 h-4" />
            Where you&apos;re logged in
          </p>
          <div className="flex items-center justify-between text-xs pt-1">
            <div>
              <p className="font-medium text-neutral-900 dark:text-neutral-100">{deviceLabel}</p>
              <p className="text-neutral-500">Current active browser session</p>
            </div>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">This device</span>
          </div>
        </div>

        <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2.5">
          <p className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4" />
            Lock Chat PIN
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="New 4+ digit PIN"
              className="flex-1 h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
            />
            <button
              type="button"
              onClick={() => void handleSaveLockChatPin()}
              className="h-10 px-4 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'app_lock') {
    return (
      <div className="space-y-4">
        <ToggleRow
          label="Enable App Lock"
          description="Require PIN or biometric authentication when opening STARKAR"
          checked={Boolean(privateData?.appLockEnabled && privateData?.appLockPinHash)}
          onChange={(next) => {
            if (next && !privateData?.appLockPinHash) {
              showError('Set a PIN below first to enable App Lock.');
              return;
            }
            void updatePrivatePrefs({ appLockEnabled: next }).then(() => showNotice(next ? 'App Lock enabled.' : 'App Lock disabled.'));
          }}
        />
        <ToggleRow
          label="Use Fingerprint / Biometric"
          description={bioSupported ? 'Device biometric authenticator available' : 'PIN fallback active on this browser'}
          checked={Boolean(privateData?.appLockBiometric)}
          onChange={(next) => void updatePrivatePrefs({ appLockBiometric: next }).then(() => showNotice('Biometric preference updated.'))}
        />
        <div className="pt-2 space-y-2">
          <label className="block text-xs font-medium text-neutral-500">Set / Change App Lock PIN</label>
          <div className="flex gap-2">
            <input
              type="password"
              value={appLockPinInput}
              onChange={(e) => setAppLockPinInput(e.target.value)}
              placeholder="Enter 4+ digit PIN"
              className="flex-1 h-11 px-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
            />
            <button
              type="button"
              onClick={() => void handleSaveAppLockPin()}
              className="h-11 px-4 rounded-xl bg-neutral-900 dark:bg-[#C9A24B] text-white dark:text-[#09090B] text-xs font-semibold"
            >
              Save PIN
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'info_permissions') {
    return (
      <div className="space-y-4">
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <SettingRow
            icon={Download}
            label="Download your information"
            subtitle="Export your profile, posts, reels & stories as JSON"
            onClick={() => void onDownloadData()}
          />
          <SettingRow
            icon={Trash2}
            label="Clear search history"
            subtitle={`${(privateData?.searchHistory || []).length} saved searches`}
            onClick={() => void updatePrivatePrefs({ searchHistory: [] }).then(() => showNotice('Search history cleared.'))}
          />
          <ToggleRow
            label="Manage contacts sync"
            description="Allow contact matching preferences"
            checked={Boolean(privateData?.permContacts)}
            onChange={(next) => void updatePrivatePrefs({ permContacts: next }).then(() => showNotice('Contacts preference updated.'))}
          />
          <ToggleRow
            label="Your activity off STARKAR"
            description="Allow linked websites to tailor recommendations"
            checked={privateData?.offStarkarActivity ?? true}
            onChange={(next) => void updatePrivatePrefs({ offStarkarActivity: next }).then(() => showNotice('Off-STARKAR activity preference updated.'))}
          />
        </div>
      </div>
    );
  }

  if (page === 'ad_preferences') {
    const selected = privateData?.adTopics || [];
    return (
      <div className="space-y-5">
        <ToggleRow
          label="Personalized ads"
          description="Show ads based on your activity and interests on STARKAR"
          checked={privateData?.personalizedAds ?? true}
          onChange={(next) => void updatePrivatePrefs({ personalizedAds: next }).then(() => showNotice('Ad settings updated.'))}
        />
        <div className="space-y-2.5">
          <p className="text-sm font-semibold">Ad topics</p>
          <p className="text-xs text-neutral-500">Select topics you prefer to see.</p>
          <div className="flex flex-wrap gap-2">
            {AD_TOPICS_LIST.map((topic) => {
              const active = selected.includes(topic);
              return (
                <button
                  key={topic}
                  type="button"
                  onClick={() => void handleToggleAdTopic(topic)}
                  className={`px-3.5 py-2 rounded-full text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-neutral-900 dark:bg-[#C9A24B] text-white dark:text-[#09090B] border-neutral-900 dark:border-[#C9A24B]'
                      : 'border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  {topic}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (page === 'payments') {
    const methods = privateData?.savedPaymentMethods || [];
    return (
      <div className="space-y-5">
        {/* Saved payment methods */}
        <div className="space-y-2.5">
          <p className="text-sm font-semibold">Saved payment methods</p>
          {methods.length === 0 ? (
            <p className="text-xs text-neutral-500 py-2">No payment methods saved yet.</p>
          ) : (
            methods.map((m) => (
              <div key={m.id} className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{m.label}</p>
                  <p className="text-xs text-neutral-500">{m.type.toUpperCase()} · {m.value}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemovePaymentMethod(m.id)}
                  className="text-xs font-semibold text-red-600 dark:text-red-400"
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>

        <form onSubmit={(e) => void handleAddPaymentMethod(e)} className="space-y-2.5 p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
          <p className="text-sm font-semibold">Add payment method</p>
          <div className="flex gap-2">
            {(['upi', 'card'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setNewPayType(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  newPayType === t
                    ? 'bg-neutral-900 dark:bg-[#C9A24B] text-white dark:text-[#09090B] border-neutral-900 dark:border-[#C9A24B]'
                    : 'border-neutral-300 dark:border-neutral-700'
                }`}
              >
                {t.toUpperCase()}
              </button>
            ))}
          </div>
          <input
            value={newPayLabel}
            onChange={(e) => setNewPayLabel(e.target.value)}
            placeholder="Label (e.g. Personal PhonePe)"
            className="w-full h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
          />
          <input
            value={newPayValue}
            onChange={(e) => setNewPayValue(e.target.value)}
            placeholder={newPayType === 'upi' ? 'yourname@upi' : 'Last 4 digits (e.g. •••• 4242)'}
            className="w-full h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
          />
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold"
          >
            Add method
          </button>
        </form>

        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-3 space-y-2">
          <SettingRow
            icon={Crown}
            label="STARKAR Gold / Subscriptions"
            value={profile?.subscriptionTier && profile.subscriptionTier !== 'free' ? profile.subscriptionTier.toUpperCase() : 'Free'}
            onClick={() => onNavigate?.('subscriptions')}
            accent
          />
          <SettingRow
            icon={Wallet}
            label="Monetization"
            subtitle={profile?.isMonetized ? 'Active creator monetization' : 'Check progress & apply'}
            onClick={() => (onOpenMonetization ? onOpenMonetization() : onNavigate?.('creator_studio'))}
            accent
          />
          <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
              Monetization Rules &amp; Announcement
            </p>
            <p className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-line leading-relaxed">
              {monetizationCfg.announcement}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'account_ownership') {
    const deactivated = Boolean(privateData?.accountDeactivated);
    const delRequested = Boolean(privateData?.deletionRequestedAt);
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2">
          <p className="text-sm font-semibold">Temporary deactivation</p>
          <p className="text-xs text-neutral-500">
            Hide your account preference until you reactivate it.
          </p>
          <button
            type="button"
            onClick={() =>
              void updatePrivatePrefs({ accountDeactivated: !deactivated }).then(() =>
                showNotice(!deactivated ? 'Account marked as temporarily deactivated.' : 'Account reactivated.')
              )
            }
            className="h-9 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold"
          >
            {deactivated ? 'Reactivate account' : 'Temporarily deactivate'}
          </button>
        </div>

        <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/[0.04] space-y-2">
          <p className="text-sm font-semibold text-red-600 dark:text-red-400">Delete account request</p>
          <p className="text-xs text-neutral-500">
            {delRequested
              ? `Deletion requested on ${new Date(privateData?.deletionRequestedAt || '').toLocaleDateString()}.`
              : 'Request permanent account deletion. You can cancel before processing.'}
          </p>
          <button
            type="button"
            onClick={() =>
              void updatePrivatePrefs({
                deletionRequestedAt: delRequested ? '' : new Date().toISOString(),
              }).then(() =>
                showNotice(delRequested ? 'Deletion request cancelled.' : 'Account deletion request saved.')
              )
            }
            className="h-9 px-4 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-semibold"
          >
            {delRequested ? 'Cancel deletion request' : 'Request account deletion'}
          </button>
        </div>
      </div>
    );
  }

  // ── 2. HOW YOU USE STARKAR ──────────────────────────────────────────────
  if (page === 'saved') {
    const folders = privateData?.savedReelFolders || [];
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-3 border-b border-neutral-200 dark:border-neutral-800">
          {(['posts', 'reels', 'folders'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSavedTab(t)}
              className={`h-10 text-xs font-semibold capitalize border-b-2 ${
                savedTab === t
                  ? 'border-neutral-900 dark:border-[#C9A24B] text-neutral-900 dark:text-neutral-100'
                  : 'border-transparent text-neutral-500'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {savedTab === 'posts' && (
          savedPosts.length === 0 ? (
            <p className="text-xs text-neutral-500 text-center py-8">No saved posts yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1">
              {savedPosts.map((p) => (
                <div key={p.id} className="aspect-square bg-neutral-100 dark:bg-neutral-900 overflow-hidden rounded-sm flex items-center justify-center p-2">
                  {p.mediaUrls?.[0] ? (
                    <img src={p.mediaUrls[0]} alt={p.caption} className="w-full h-full object-cover" />
                  ) : (
                    <p className="text-[10px] line-clamp-3 text-center">{p.caption}</p>
                  )}
                </div>
              ))}
            </div>
          )
        )}

        {savedTab === 'reels' && (
          savedReels.length === 0 ? (
            <p className="text-xs text-neutral-500 text-center py-8">No saved reels yet.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1">
              {savedReels.map((r) => (
                <div key={r.id} className="aspect-[9/16] bg-neutral-100 dark:bg-neutral-900 overflow-hidden rounded-sm">
                  <img src={r.coverUrl || r.mediaUrl} alt={r.caption} className="w-full h-full object-cover" />
                </div>
              ))}
            </div>
          )
        )}

        {savedTab === 'folders' && (
          <div className="space-y-3">
            <form onSubmit={(e) => void handleCreateFolder(e)} className="flex gap-2">
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder (e.g. Comedy, Cricket)"
                className="flex-1 h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
              />
              <button
                type="submit"
                className="h-10 px-3.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold inline-flex items-center gap-1"
              >
                <FolderPlus className="w-4 h-4" />
                Add
              </button>
            </form>
            {folders.length === 0 ? (
              <p className="text-xs text-neutral-500 text-center py-6">No custom folders yet.</p>
            ) : (
              folders.map((f) => (
                <div key={f.name} className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Bookmark className="w-4 h-4" />
                    <div>
                      <p className="text-sm font-medium">{f.name}</p>
                      <p className="text-xs text-neutral-500">{f.reelIds.length} items</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteFolder(f.name)}
                    className="text-xs text-red-600 dark:text-red-400 font-medium"
                  >
                    Delete
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  if (page === 'archive') {
    return (
      <div className="space-y-5">
        <div>
          <p className="text-sm font-semibold mb-2">Archived stories ({archivedStories.length})</p>
          {archivedStories.length === 0 ? (
            <p className="text-xs text-neutral-500 py-4">No stories in archive.</p>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {archivedStories.map((s) => (
                <div key={s.id} className="aspect-[9/16] rounded-lg overflow-hidden bg-neutral-100 dark:bg-neutral-900 flex items-center justify-center p-2">
                  {s.mediaUrl ? (
                    <img src={s.mediaUrl} alt="Story" className="w-full h-full object-cover" />
                  ) : (
                    <p className="text-[10px] text-center line-clamp-4">{s.textContent}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-4">
          <p className="text-sm font-semibold mb-2">Archived / Scheduled posts ({archivedPosts.length})</p>
          {archivedPosts.length === 0 ? (
            <p className="text-xs text-neutral-500 py-2">No archived posts.</p>
          ) : (
            archivedPosts.map((p) => (
              <div key={p.id} className="py-2 text-xs border-b border-neutral-100 dark:border-neutral-800">
                <p className="font-medium truncate">{p.caption || 'Post'}</p>
                <p className="text-neutral-500 capitalize">{p.status}</p>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-4">
          <p className="text-sm font-semibold mb-2">Draft reels ({draftReels.length})</p>
          {draftReels.length === 0 ? (
            <p className="text-xs text-neutral-500 py-2">No draft reels.</p>
          ) : (
            draftReels.map((r) => (
              <div key={r.id} className="py-2 text-xs border-b border-neutral-100 dark:border-neutral-800">
                <p className="font-medium truncate">{r.caption || 'Draft Reel'}</p>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (page === 'your_activity') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {[
            { icon: Heart, label: 'Likes received', value: String(activityStats.likes) },
            { icon: MessageSquare, label: 'Comments', value: String(activityStats.comments) },
            { icon: Activity, label: 'Posts & Reels', value: String(activityStats.posts + activityStats.reels) },
            { icon: History, label: 'Stories shared', value: String(activityStats.stories) },
          ].map((item) => (
            <div key={item.label} className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-1">
              <item.icon className="w-4 h-4 text-neutral-500" />
              <p className="text-xl font-bold tabular-nums">{item.value}</p>
              <p className="text-xs text-neutral-500">{item.label}</p>
            </div>
          ))}
        </div>

        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <SettingRow
            icon={Clock}
            label="Time spent"
            value={privateData?.dailyTimeLimitMinutes ? `${privateData.dailyTimeLimitMinutes}m limit` : 'Off'}
            onClick={() => setPage('time_management')}
          />
          <SettingRow
            icon={Trash2}
            label="Recently deleted"
            subtitle="No recently deleted items in queue"
            onClick={() => showNotice('No recently deleted items.')}
          />
          <SettingRow
            icon={History}
            label="Account history"
            subtitle={profile?.createdAt ? `Joined ${profile.createdAt.toDate().toLocaleDateString()}` : 'Active STARKAR member'}
            onClick={() => onNavigate?.('creator_studio')}
          />
        </div>
      </div>
    );
  }

  if (page === 'notifications') {
    const prefs: Array<{ key: keyof NonNullable<typeof privateData>; label: string; desc: string; def: boolean }> = [
      { key: 'pushNotifications', label: 'Push notifications', desc: 'Master toggle for device alerts', def: true },
      { key: 'pauseAllNotifications', label: 'Pause all', desc: 'Temporarily silence all notifications', def: false },
      { key: 'sleepModeEnabled', label: 'Sleep mode', desc: 'Mute notifications overnight', def: false },
      { key: 'notifPosts', label: 'Posts', desc: 'Likes and interactions on your posts', def: true },
      { key: 'notifStories', label: 'Stories', desc: 'Story likes, replies, and mentions', def: true },
      { key: 'notifComments', label: 'Comments', desc: 'New comments and replies', def: true },
      { key: 'notifFollowers', label: 'Followers', desc: 'New followers and follow requests', def: true },
      { key: 'notifMessages', label: 'Messages', desc: 'Direct messages and requests', def: true },
      { key: 'notifCalls', label: 'Calls', desc: 'Audio and voice room invites', def: true },
      { key: 'notifLiveReels', label: 'Live and Reels', desc: 'Live updates and trending reels', def: true },
      { key: 'notifBirthdays', label: 'Birthdays', desc: 'Reminders from friends', def: true },
    ];
    return (
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
        {prefs.map((p) => {
          const val = (privateData?.[p.key] as boolean | undefined) ?? p.def;
          return (
            <ToggleRow
              key={p.key}
              label={p.label}
              description={p.desc}
              checked={val}
              onChange={(next) => void updatePrivatePrefs({ [p.key]: next } as Partial<NonNullable<typeof privateData>>)}
            />
          );
        })}
      </div>
    );
  }

  if (page === 'time_management') {
    const curLimit = privateData?.dailyTimeLimitMinutes ?? 60;
    const limits = [
      { value: '15', label: '15 min' },
      { value: '30', label: '30 min' },
      { value: '60', label: '1 hour' },
      { value: '120', label: '2 hours' },
      { value: '0', label: 'Off' },
    ];
    return (
      <div className="space-y-5">
        <RadioGroup
          title="Daily limit"
          description="Get a reminder when you reach your daily time on STARKAR."
          value={String(curLimit)}
          options={limits}
          onChange={(v) =>
            void updatePrivatePrefs({ dailyTimeLimitMinutes: Number(v) }).then(() =>
              showNotice(Number(v) === 0 ? 'Daily limit turned off.' : `Daily limit set to ${v} min.`)
            )
          }
        />
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <ToggleRow
            label="Sleep mode"
            description="Mute alerts during sleeping hours"
            checked={Boolean(privateData?.sleepModeEnabled)}
            onChange={(next) => void updatePrivatePrefs({ sleepModeEnabled: next })}
          />
          {privateData?.sleepModeEnabled && (
            <div className="py-3 grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-neutral-500">Start</label>
                <input
                  type="time"
                  value={privateData?.sleepStart || '23:00'}
                  onChange={(e) => void updatePrivatePrefs({ sleepStart: e.target.value })}
                  className="w-full mt-1 h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-neutral-500">End</label>
                <input
                  type="time"
                  value={privateData?.sleepEnd || '07:00'}
                  onChange={(e) => void updatePrivatePrefs({ sleepEnd: e.target.value })}
                  className="w-full mt-1 h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
                />
              </div>
            </div>
          )}
          <ToggleRow
            label="Break reminder"
            description="Remind me to take a break every 20 minutes"
            checked={(privateData?.breakReminderMinutes ?? 0) > 0}
            onChange={(next) => void updatePrivatePrefs({ breakReminderMinutes: next ? 20 : 0 })}
          />
        </div>
      </div>
    );
  }

  // ── 3. WHO CAN SEE YOUR CONTENT ──────────────────────────────────────────
  if (page === 'account_privacy') {
    return (
      <div className="space-y-4">
        <ToggleRow
          label="Private account"
          description="When your account is private, only approved followers can see your posts, reels, and stories."
          checked={Boolean(profile?.isPrivate)}
          onChange={(next) => void handleTogglePrivateAccount(next)}
        />
        <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
          Changing your privacy updates your public STARKAR profile instantly in real time.
        </div>
      </div>
    );
  }

  if (page === 'close_friends' && profile) {
    return (
      <UserListPicker
        currentUid={profile.uid}
        selectedIds={privateData?.closeFriendsIds || []}
        onSaveIds={async (next) => {
          await updatePrivatePrefs({ closeFriendsIds: next });
          showNotice('Close friends list updated.');
        }}
        emptyLabel="No close friends added yet."
        description="Only people on your Close Friends list can view stories you share with Close Friends."
      />
    );
  }

  if (page === 'blocked' && profile) {
    return (
      <UserListPicker
        currentUid={profile.uid}
        selectedIds={privateData?.blockedIds || []}
        onSaveIds={async (next) => {
          await updatePrivatePrefs({ blockedIds: next });
          showNotice('Blocked accounts updated.');
        }}
        emptyLabel="You haven't blocked anyone."
        actionLabel="Block"
        removeLabel="Unblock"
        description="Blocked accounts cannot message you or see your content."
      />
    );
  }

  if (page === 'story_location' && profile) {
    return (
      <div className="space-y-5">
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <ToggleRow
            label="Story sharing"
            description="Allow followers to share your stories"
            checked={privateData?.storySharingEnabled ?? true}
            onChange={(next) => void updatePrivatePrefs({ storySharingEnabled: next })}
          />
          <ToggleRow
            label="Location sharing"
            description="Allow location tags on your stories and posts"
            checked={privateData?.locationSharingEnabled ?? true}
            onChange={(next) => void updatePrivatePrefs({ locationSharingEnabled: next })}
          />
        </div>
        <div className="border-t border-neutral-100 dark:border-neutral-800 pt-4">
          <p className="text-sm font-semibold mb-2 flex items-center gap-2">
            <EyeOff className="w-4 h-4" />
            Hide story from
          </p>
          <UserListPicker
            currentUid={profile.uid}
            selectedIds={privateData?.hideStoryFromIds || []}
            onSaveIds={async (next) => {
              await updatePrivatePrefs({ hideStoryFromIds: next });
              showNotice('Hide story list updated.');
            }}
            emptyLabel="Your story is visible to your usual audience."
            actionLabel="Hide"
            removeLabel="Show"
          />
        </div>
      </div>
    );
  }

  if (page === 'crossposting') {
    return (
      <div className="space-y-5">
        <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          <ToggleRow
            label="Share stories to other apps"
            checked={Boolean(privateData?.crossShareStories)}
            onChange={(next) => void updatePrivatePrefs({ crossShareStories: next })}
          />
          <ToggleRow
            label="Share reels to other apps"
            checked={Boolean(privateData?.crossShareReels)}
            onChange={(next) => void updatePrivatePrefs({ crossShareReels: next })}
          />
          <ToggleRow
            label="Share posts to other apps"
            checked={Boolean(privateData?.crossSharePosts)}
            onChange={(next) => void updatePrivatePrefs({ crossSharePosts: next })}
          />
        </div>
        <div className="space-y-3 border-t border-neutral-100 dark:border-neutral-800 pt-4">
          <p className="text-sm font-semibold flex items-center gap-2">
            <Share2 className="w-4 h-4" />
            Linked handles
          </p>
          <input
            value={igHandle}
            onChange={(e) => setIgHandle(e.target.value)}
            placeholder="Instagram username"
            className="w-full h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
          />
          <input
            value={fbHandle}
            onChange={(e) => setFbHandle(e.target.value)}
            placeholder="Facebook profile name"
            className="w-full h-10 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#141418] text-sm"
          />
          <button
            type="button"
            onClick={() => void handleSaveCrossHandles()}
            className="h-9 px-4 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold"
          >
            Save handles
          </button>
        </div>
      </div>
    );
  }

  return null;
}
