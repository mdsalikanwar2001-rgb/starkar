import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FileText,
  Film,
  Music2,
  AlertCircle,
  Palette,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { invalidateAudioTracksCache } from './ReelMediaPlayer';
import { AdminSongPreviewBar } from './AdminSongPreviewBar';
import { MigrationPanel } from './MigrationPanel';
import { isDemoAudioTrack, isValidRemoteAudioUrl, stopAudioPreview } from '../lib/audioCatalog';
import { uploadAudioToCloudinary, uploadPhotoToCloudinary } from '../lib/cloudinary';
import { formatCompactNumber, formatRelativeTime } from '../lib/media';
import type {
  AppSettings,
  AuditLogItem,
  CustomAudioTrack,
  CustomChatTheme,
  GoldenStarApplication,
  ModerationReport,
  MonetizationRequest,
  Post,
  PublicProfile,
  Reel,
  Story,
  SubscriptionPlan,
  TransactionRecord,
} from '../lib/types';

type AdminTab =
  | 'overview'
  | 'finance'
  | 'monetization'
  | 'users'
  | 'content'
  | 'audio'
  | 'themes'
  | 'subscriptions'
  | 'golden_star'
  | 'moderation'
  | 'settings'
  | 'migration'
  | 'audit';

const DEFAULT_UPI_QR = './assets/aistudio/IMG_20261224_231400_491ffd59.jpg';

const GRADIENT_PRESETS = [
  { label: 'Royal Gold', value: 'from-[#18181D] via-[#5A4519] to-[#C9A24B]' },
  { label: 'Midnight Blue', value: 'from-[#0F172A] via-[#312E81] to-[#6366F1]' },
  { label: 'Sunset Amber', value: 'from-[#451A03] via-[#B45309] to-[#FCD34D]' },
  { label: 'Emerald Night', value: 'from-[#064E3B] via-[#0F766E] to-[#5EEAD4]' },
  { label: 'Neon Rose', value: 'from-[#4C1D95] via-[#9D174D] to-[#F472B6]' },
];

export function AdminDashboardView() {
  const { isAdmin, adminRole, firebaseUser } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<PublicProfile[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [reels, setReels] = useState<Reel[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [audioTracks, setAudioTracks] = useState<CustomAudioTrack[]>([]);
  const [chatThemes, setChatThemes] = useState<CustomChatTheme[]>([]);
  const [applications, setApplications] = useState<GoldenStarApplication[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [monetizationRequests, setMonetizationRequests] = useState<MonetizationRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [searchUser, setSearchUser] = useState('');
  const [contentFilter, setContentFilter] = useState<'reels' | 'posts' | 'stories'>('reels');
  const [zoomedScreenshot, setZoomedScreenshot] = useState<string | null>(null);

  // Add Audio / Song form
  const [newTrackTitle, setNewTrackTitle] = useState('');
  const [newTrackArtist, setNewTrackArtist] = useState('');
  const [newTrackDuration, setNewTrackDuration] = useState('1:30');
  const [newTrackCategory, setNewTrackCategory] = useState<'for_you' | 'trending' | 'original'>('trending');
  const [newTrackTrending, setNewTrackTrending] = useState(true);
  const [newTrackGradient, setNewTrackGradient] = useState(GRADIENT_PRESETS[0].value);
  const [newTrackAudioUrl, setNewTrackAudioUrl] = useState('');

  // Add Chat Theme form
  const [newThemeLabel, setNewThemeLabel] = useState('');
  const [newThemeColor, setNewThemeColor] = useState('#EC4899');
  const [newThemeText, setNewThemeText] = useState('#FFFFFF');

  // Plan editing draft benefits
  const [settings, setSettings] = useState<AppSettings>({
    appName: 'STARKAR',
    tagline: 'Your Identity. Your Stardom.',
    maintenanceMode: false,
    registrationOpen: true,
    maxUploadMb: 25,
    announcementBanner: '',
    upiQrUrl: DEFAULT_UPI_QR,
    upiId: '',
    goldenStarMonthlyPrice: 499,
    goldenStarQuarterlyPrice: 1299,
    goldenStarHalfYearlyPrice: 2399,
    goldenStarYearlyPrice: 4499,
    monetizationEnabled: true,
    monetizationMinViews: 99,
    monetizationMinReels: 16,
    monetizationMinLikes: 50,
    monetizationViewsPerPayout: 1000,
    monetizationPayoutAmount: 50,
    monetizationAnnouncement: '',
  });
  const [notice, setNotice] = useState('');
  const [loadingData, setLoadingData] = useState(true);
  const [refreshingData, setRefreshingData] = useState(false);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const writeAudit = async (action: string, targetType: string, targetId: string, summary: string) => {
    if (!firebaseUser) return;
    await addDoc(collection(db, 'audit_logs'), {
      actorId: firebaseUser.uid,
      actorEmail: firebaseUser.email || 'admin',
      action: action.slice(0, 80),
      targetType: targetType.slice(0, 40),
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  };

  const loadAll = async (isManual = false) => {
    if (!isAdmin) return;
    if (isManual) setRefreshingData(true);
    try {
      const results = await Promise.allSettled([
        getDocs(query(collection(db, 'profiles'), limit(200))),
        getDocs(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(120))),
        getDocs(query(collection(db, 'reels'), orderBy('createdAt', 'desc'), limit(120))),
        getDocs(query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(80))),
        getDocs(query(collection(db, 'golden_star_applications'), orderBy('createdAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'subscription_plans'), orderBy('sortOrder', 'asc'), limit(15))),
        getDoc(doc(db, 'app_settings', 'global')),
        getDocs(query(collection(db, 'audio_tracks'), limit(150))),
        getDocs(query(collection(db, 'chat_themes'), limit(80))),
        getDocs(query(collection(db, 'monetization_requests'), orderBy('createdAt', 'desc'), limit(80))),
      ]);

      const [uRes, pRes, rRes, sRes, aRes, repRes, txRes, logRes, plRes, setRes, audRes, thRes, monRes] = results;

      if (uRes.status === 'fulfilled') setUsers(uRes.value.docs.map((d) => d.data() as PublicProfile));
      if (pRes.status === 'fulfilled') setPosts(pRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) })));
      if (rRes.status === 'fulfilled') setReels(rRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) })));
      if (sRes.status === 'fulfilled') setStories(sRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Story, 'id'>) })));
      if (aRes.status === 'fulfilled') setApplications(aRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GoldenStarApplication, 'id'>) })));
      if (repRes.status === 'fulfilled') setReports(repRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ModerationReport, 'id'>) })));
      if (txRes.status === 'fulfilled') setTransactions(txRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TransactionRecord, 'id'>) })));
      if (monRes.status === 'fulfilled') setMonetizationRequests(monRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MonetizationRequest, 'id'>) })));
      if (logRes.status === 'fulfilled') setAuditLogs(logRes.value.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogItem, 'id'>) })));
      if (audRes.status === 'fulfilled') setAudioTracks(audRes.value.docs.map((d) => ({ ...(d.data() as CustomAudioTrack), id: d.id })));
      if (thRes.status === 'fulfilled') setChatThemes(thRes.value.docs.map((d) => ({ ...(d.data() as CustomChatTheme), id: d.id })));

      if (setRes.status === 'fulfilled' && setRes.value.exists()) {
        const s = setRes.value.data() as AppSettings;
        setSettings((prev) => ({
          ...prev,
          ...s,
          upiQrUrl: s.upiQrUrl || DEFAULT_UPI_QR,
        }));
      }

      if (plRes.status === 'fulfilled') {
        if (!plRes.value.empty) {
          setPlans(plRes.value.docs.map((d) => d.data() as SubscriptionPlan));
        } else {
          // Local UI defaults only — never overwrite or seed Firestore automatically on load
          setPlans([
            { id: 'plus', name: 'STARKAR Plus', tagline: 'For creators expanding reach', monthlyPrice: 299, quarterlyPrice: 799, halfYearlyPrice: 1499, yearlyPrice: 2699, currency: 'INR', isActive: true, sortOrder: 1, benefits: ['Custom profile themes', 'Creator Studio analytics', 'Expanded saved collections'] },
            { id: 'gold', name: 'STARKAR Gold', tagline: 'For public figures & creators', monthlyPrice: 699, quarterlyPrice: 1899, halfYearlyPrice: 3599, yearlyPrice: 6499, currency: 'INR', isActive: true, sortOrder: 2, benefits: ['Golden Star eligibility', 'Exclusive themes', 'Priority support'] },
            { id: 'elite', name: 'STARKAR Elite', tagline: 'For studios and global talent', monthlyPrice: 1499, quarterlyPrice: 4199, halfYearlyPrice: 7999, yearlyPrice: 14499, currency: 'INR', isActive: true, sortOrder: 3, benefits: ['All Gold benefits', 'Executive Creator Studio', 'Dedicated moderation liaison'] },
          ]);
        }
      }
    } finally {
      setLoadingData(false);
      setRefreshingData(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    void loadAll();
  }, [isAdmin]);

  // Stealth security: return nothing for non-admins so normal users never see hints of an Admin Panel
  if (!isAdmin) return null;

  // ─── Payment Approvals ──────────────────────────────────────────
  const handleReviewPayment = async (tx: TransactionRecord, decision: 'verified' | 'failed') => {
    try {
      const note =
        decision === 'verified'
          ? `Payment verified via UPI UTR ${tx.utrNumber || ''}. Plan activated.`
          : 'Payment could not be verified. Please check UTR & screenshot and resubmit.';

      await updateDoc(doc(db, 'transactions', tx.id), {
        status: decision,
        adminNote: note.slice(0, 300),
        reviewedBy: firebaseUser?.uid || '',
        updatedAt: serverTimestamp(),
      });

      if (decision === 'verified' && ['plus', 'gold', 'elite'].includes(tx.planId)) {
        await updateDoc(doc(db, 'profiles', tx.userId), {
          subscriptionTier: tx.planId,
          updatedAt: serverTimestamp(),
        });
        setUsers((prev) =>
          prev.map((u) =>
            u.uid === tx.userId ? { ...u, subscriptionTier: tx.planId as PublicProfile['subscriptionTier'] } : u,
          ),
        );
      }

      await addDoc(collection(db, 'notifications'), {
        recipientId: tx.userId,
        actorId: firebaseUser?.uid || '',
        actorName: 'STARKAR Billing',
        type: 'subscription',
        entityId: tx.id,
        message:
          decision === 'verified'
            ? `Your ${tx.planName || tx.planId.toUpperCase()} payment (₹${tx.amount}) was approved! Plan is now active.`
            : `Your ${tx.planName || tx.planId.toUpperCase()} payment (UTR: ${tx.utrNumber || 'N/A'}) was rejected.`,
        isRead: false,
        createdAt: serverTimestamp(),
      }).catch(() => {});

      await writeAudit(
        `payment.${decision}`,
        'transaction',
        tx.id,
        `${decision === 'verified' ? 'Approved' : 'Rejected'} ${tx.planId} (₹${tx.amount}) for @${tx.userUsername || tx.userId}`,
      );

      setTransactions((prev) =>
        prev.map((item) => (item.id === tx.id ? { ...item, status: decision, adminNote: note } : item)),
      );
      showNotice(decision === 'verified' ? 'Accepted & Plan Activated!' : 'Payment rejected.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${tx.id}`);
    }
  };

  // ─── Monetization Request Approvals ─────────────────────────────
  const handleReviewMonetization = async (req: MonetizationRequest, decision: 'approved' | 'rejected') => {
    try {
      const note =
        decision === 'approved'
          ? 'Approved! Your creator account is now Monetized.'
          : 'Not approved yet. Keep growing views/reels and verify your payout QR.';
      await updateDoc(doc(db, 'monetization_requests', req.id), {
        status: decision,
        adminNote: note,
        reviewedBy: firebaseUser?.uid || '',
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'profiles', req.userId), {
        isMonetized: decision === 'approved',
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'notifications'), {
        recipientId: req.userId,
        actorId: firebaseUser?.uid || '',
        actorName: 'STARKAR Monetization',
        type: 'monetization',
        entityId: req.id,
        message:
          decision === 'approved'
            ? 'Congratulations! Your STARKAR monetization request was approved!'
            : 'Your STARKAR monetization request was rejected. Check your Creator Studio for details.',
        isRead: false,
        createdAt: serverTimestamp(),
      }).catch(() => {});
      await writeAudit(
        `monetization.${decision}`,
        'monetization_request',
        req.id,
        `${decision === 'approved' ? 'Approved' : 'Rejected'} monetization for @${req.username}`,
      );
      setMonetizationRequests((prev) =>
        prev.map((m) => (m.id === req.id ? { ...m, status: decision, adminNote: note } : m)),
      );
      setUsers((prev) =>
        prev.map((u) => (u.uid === req.userId ? { ...u, isMonetized: decision === 'approved' } : u)),
      );
      showNotice(decision === 'approved' ? `@${req.username} Monetized!` : 'Request rejected.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `monetization_requests/${req.id}`);
    }
  };

  // ─── User Controls ──────────────────────────────────────────────
  const handleUserStatus = async (u: PublicProfile, nextStatus: PublicProfile['status']) => {
    await updateDoc(doc(db, 'profiles', u.uid), { status: nextStatus, updatedAt: serverTimestamp() });
    setUsers((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, status: nextStatus } : x)));
    await writeAudit(`user.status.${nextStatus}`, 'profile', u.uid, `Set @${u.username} status to ${nextStatus}`);
    showNotice(`@${u.username} set to ${nextStatus}.`);
  };

  const handleUserTierChange = async (u: PublicProfile, tier: PublicProfile['subscriptionTier']) => {
    await updateDoc(doc(db, 'profiles', u.uid), { subscriptionTier: tier, updatedAt: serverTimestamp() });
    setUsers((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, subscriptionTier: tier } : x)));
    await writeAudit('user.tier.update', 'profile', u.uid, `Set @${u.username} plan to ${tier}`);
    showNotice(`@${u.username} plan changed to ${tier.toUpperCase()}.`);
  };

  const handleToggleUserStar = async (u: PublicProfile) => {
    const next = !u.isGoldenStar;
    await updateDoc(doc(db, 'profiles', u.uid), {
      isGoldenStar: next,
      identityVerified: next,
      updatedAt: serverTimestamp(),
    });
    setUsers((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, isGoldenStar: next, identityVerified: next } : x)));
    await writeAudit('user.golden_star', 'profile', u.uid, `${next ? 'Granted' : 'Removed'} Golden Star for @${u.username}`);
    showNotice(next ? `Golden Star granted to @${u.username}` : `Golden Star removed from @${u.username}`);
  };

  // ─── Content Delete (Reels / Posts / Stories) ───────────────────
  const handleDeleteContent = async (kind: 'reels' | 'posts' | 'stories', id: string, label: string) => {
    await deleteDoc(doc(db, kind, id));
    if (kind === 'reels') setReels((prev) => prev.filter((r) => r.id !== id));
    if (kind === 'posts') setPosts((prev) => prev.filter((p) => p.id !== id));
    if (kind === 'stories') setStories((prev) => prev.filter((s) => s.id !== id));
    await writeAudit(`${kind}.delete`, kind, id, `Deleted ${label}`);
    showNotice(`Deleted ${label}.`);
  };

  // ─── Audio / Songs Library Controls ─────────────────────────────
  const [audioUploadProgress, setAudioUploadProgress] = useState<number | null>(null);
  const [audioUploading, setAudioUploading] = useState(false);
  const [audioFileUploadFailed, setAudioFileUploadFailed] = useState(false);
  const [reuploadingSongId, setReuploadingSongId] = useState<string | null>(null);
  const [selectedAudioFileName, setSelectedAudioFileName] = useState('');
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);
  const [audioFormError, setAudioFormError] = useState('');

  useEffect(() => {
    return () => {
      stopAudioPreview();
    };
  }, []);

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAudioFormError('');
    setAudioFileUploadFailed(false);
    stopAudioPreview();
    setActivePreviewId(null);

    if (file.size > 10 * 1024 * 1024) {
      const msg = 'Upload Failed: File 10MB se bada hai (MP3/M4A/WAV max 10MB).';
      setAudioFileUploadFailed(true);
      setAudioFormError(msg);
      showNotice(msg);
      return;
    }

    setSelectedAudioFileName(file.name);
    if (!newTrackTitle.trim()) {
      setNewTrackTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80));
    }
    setNewTrackAudioUrl('');

    try {
      setAudioUploading(true);
      setAudioUploadProgress(0);
      const downloadUrl = await uploadAudioToCloudinary(file, (pct) =>
        setAudioUploadProgress(pct),
      );
      if (!isValidRemoteAudioUrl(downloadUrl) || !downloadUrl.startsWith('https://res.cloudinary.com/')) {
        throw new Error('Upload Failed');
      }
      setNewTrackAudioUrl(downloadUrl);
      setAudioFileUploadFailed(false);
      setAudioUploadProgress(null);
      setAudioUploading(false);
      setActivePreviewId('__draft__');
      showNotice('Saved to Cloudinary! Play karke check karein aur Publish karein.');
    } catch (error) {
      console.error('Cloudinary audio upload error:', error);
      stopAudioPreview();
      setActivePreviewId(null);
      setAudioUploadProgress(null);
      setAudioUploading(false);
      setAudioFileUploadFailed(true);
      setNewTrackAudioUrl('');
      const msg =
        error instanceof Error && error.message.startsWith('Upload Failed')
          ? error.message
          : 'Upload Failed';
      setAudioFormError(msg);
      showNotice(msg);
    }
  };

  const handlePurgeInvalidSongs = async () => {
    const targets = audioTracks.filter(
      (t) => isDemoAudioTrack(t) || !isValidRemoteAudioUrl(t.audioUrl),
    );
    if (targets.length === 0) {
      showNotice('Koi demo ya empty-URL song nahi mila.');
      return;
    }
    let removed = 0;
    for (const t of targets) {
      try {
        await deleteDoc(doc(db, 'audio_tracks', t.id));
        removed += 1;
      } catch (err) {
        console.error('Failed to delete invalid track:', t.id, err);
      }
    }
    invalidateAudioTracksCache();
    const removedIds = new Set(targets.map((t) => t.id));
    setAudioTracks((prev) => prev.filter((x) => !removedIds.has(x.id)));
    if (activePreviewId && removedIds.has(activePreviewId)) {
      stopAudioPreview();
      setActivePreviewId(null);
    }
    await writeAudit('audio.cleanup', 'audio_track', 'bulk', `Deleted ${removed} demo/empty-URL songs`);
    showNotice(`${removed} demo / bina-URL songs permanently delete ho gaye!`);
  };

  const handleReuploadExistingSong = async (
    t: CustomAudioTrack,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showNotice('File 10MB se bada hai, please chhota MP3/M4A/WAV file select karein.');
      return;
    }
    try {
      setReuploadingSongId(t.id);
      const downloadUrl = await uploadAudioToCloudinary(file);
      if (!isValidRemoteAudioUrl(downloadUrl) || !downloadUrl.startsWith('https://res.cloudinary.com/')) {
        throw new Error('Upload Failed');
      }
      await updateDoc(doc(db, 'audio_tracks', t.id), {
        audioUrl: downloadUrl.slice(0, 2000),
        updatedAt: serverTimestamp(),
      });
      invalidateAudioTracksCache();
      setAudioTracks((prev) =>
        prev.map((x) => (x.id === t.id ? { ...x, audioUrl: downloadUrl.slice(0, 2000) } : x)),
      );
      await writeAudit('audio.update', 'audio_track', t.id, `Re-uploaded audio file for "${t.title}"`);
      setActivePreviewId(t.id);
      showNotice(`Saved "${t.title}" to Cloudinary! Tap Play to verify.`);
    } catch (err) {
      console.error('Song re-upload error:', err);
      const msg =
        err instanceof Error && err.message.startsWith('Upload Failed')
          ? err.message
          : 'Upload Failed';
      showNotice(msg);
    } finally {
      setReuploadingSongId(null);
    }
  };

  const handleAddAudioTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setAudioFormError('');
    if (!newTrackTitle.trim() || !newTrackArtist.trim()) return;
    if (audioUploading) {
      setAudioFormError('Please wait until the audio file finishes uploading.');
      return;
    }

    const cleanAudioUrl = newTrackAudioUrl.trim();
    if (!cleanAudioUrl || !isValidRemoteAudioUrl(cleanAudioUrl)) {
      const msg = audioFileUploadFailed
        ? 'Upload Failed'
        : 'Pehle audio file select karke Cloudinary me upload karein (MP3, M4A, WAV).';
      setAudioFormError(msg);
      showNotice(msg);
      return;
    }

    const id = `song-${Date.now()}`;
    const payload = {
      id,
      title: newTrackTitle.trim().slice(0, 80),
      artist: newTrackArtist.trim().slice(0, 80),
      duration: (newTrackDuration.trim() || '1:30').slice(0, 16),
      category: newTrackCategory,
      trending: newTrackTrending,
      coverGradient: newTrackGradient,
      bpm: 112,
      noteFreq: 240,
      audioUrl: cleanAudioUrl.slice(0, 2000),
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'audio_tracks', id), payload, { merge: true });
    invalidateAudioTracksCache();
    setAudioTracks((prev) => [{ ...payload, createdAt: null, updatedAt: null } as CustomAudioTrack, ...prev]);
    await writeAudit('audio.create', 'audio_track', id, `Added song "${payload.title}" by ${payload.artist}`);
    stopAudioPreview();
    setActivePreviewId(null);
    setSelectedAudioFileName('');
    setAudioFileUploadFailed(false);
    setNewTrackTitle('');
    setNewTrackArtist('');
    setNewTrackAudioUrl('');
    showNotice(`Song "${payload.title}" Saved & live in Reels & Stories!`);
  };

  const handleDeleteAudioTrack = async (t: CustomAudioTrack) => {
    if (activePreviewId === t.id) {
      stopAudioPreview();
      setActivePreviewId(null);
    }
    await deleteDoc(doc(db, 'audio_tracks', t.id));
    invalidateAudioTracksCache();
    setAudioTracks((prev) => prev.filter((x) => x.id !== t.id));
    await writeAudit('audio.delete', 'audio_track', t.id, `Removed song "${t.title}"`);
    showNotice(`Removed "${t.title}".`);
  };

  // ─── Chat Themes Controls ───────────────────────────────────────
  const handleAddChatTheme = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newThemeLabel.trim()) return;
    const cleanId = `th-${newThemeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 18)}-${Date.now().toString().slice(-4)}`;
    const payload = {
      id: cleanId,
      label: newThemeLabel.trim().slice(0, 40),
      swatch: newThemeColor,
      bubbleBg: newThemeColor,
      bubbleText: newThemeText,
      tintBg: `${newThemeColor}14`,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'chat_themes', cleanId), payload, { merge: true });
    setChatThemes((prev) => [{ ...payload, createdAt: null, updatedAt: null } as CustomChatTheme, ...prev]);
    await writeAudit('chat_theme.create', 'chat_theme', cleanId, `Added chat theme "${payload.label}"`);
    setNewThemeLabel('');
    showNotice(`Theme "${payload.label}" live in Messages!`);
  };

  const handleDeleteChatTheme = async (th: CustomChatTheme) => {
    await deleteDoc(doc(db, 'chat_themes', th.id));
    setChatThemes((prev) => prev.filter((x) => x.id !== th.id));
    await writeAudit('chat_theme.delete', 'chat_theme', th.id, `Deleted chat theme "${th.label}"`);
    showNotice(`Deleted theme "${th.label}".`);
  };

  // ─── Golden Star & Moderation & Plans & Settings ────────────────
  const handleReviewApplication = async (app: GoldenStarApplication, decision: 'approved' | 'rejected' | 'revoked') => {
    const note = decision === 'approved' ? 'Identity documentation verified.' : decision === 'rejected' ? 'Insufficient identity documentation.' : 'Verification revoked by admin.';
    await updateDoc(doc(db, 'golden_star_applications', app.id), {
      status: decision,
      reviewNotes: note,
      reviewedBy: firebaseUser?.uid || '',
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'profiles', app.userId), {
      isGoldenStar: decision === 'approved',
      identityVerified: decision === 'approved',
      updatedAt: serverTimestamp(),
    });
    await writeAudit(`golden_star.${decision}`, 'golden_star_application', app.id, `${decision} Golden Star for @${app.username}`);
    setApplications((prev) => prev.map((a) => (a.id === app.id ? { ...a, status: decision, reviewNotes: note } : a)));
    showNotice(`Golden Star application ${decision}.`);
  };

  const handleAiTriageReport = async (rep: ModerationReport) => {
    try {
      const res = await fetch('/api/ai/moderate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: rep.details || rep.reason, reason: rep.reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI service error');
      const advisory = `[${String(data.riskLevel).toUpperCase()}] ${data.advisory}`;
      await updateDoc(doc(db, 'reports', rep.id), { aiAdvisory: advisory.slice(0, 500), updatedAt: serverTimestamp() });
      setReports((prev) => prev.map((r) => (r.id === rep.id ? { ...r, aiAdvisory: advisory } : r)));
      showNotice('AI advisory added.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to generate triage summary');
    }
  };

  const handleResolveReport = async (rep: ModerationReport, decision: 'resolved' | 'dismissed') => {
    await updateDoc(doc(db, 'reports', rep.id), {
      status: decision,
      reviewedBy: firebaseUser?.uid || '',
      resolutionNote: `Moderator marked ${decision}.`,
      updatedAt: serverTimestamp(),
    });
    await writeAudit(`report.${decision}`, 'report', rep.id, `Marked report ${decision}`);
    setReports((prev) => prev.map((r) => (r.id === rep.id ? { ...r, status: decision } : r)));
  };

  const handleSavePlans = async () => {
    for (const p of plans) {
      await setDoc(
        doc(db, 'subscription_plans', p.id),
        {
          ...p,
          isActive: p.isActive !== false,
          benefits: (p.benefits || []).filter(Boolean).slice(0, 20),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }
    await writeAudit('plans.update', 'subscription_plans', 'catalog', 'Updated subscription plans & pricing');
    showNotice('All plans & pricing saved live!');
  };

  const handleUploadQr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const url = await uploadPhotoToCloudinary(file, 'starkar/qr');
      setSettings((prev) => ({ ...prev, upiQrUrl: url }));
      showNotice('QR uploaded to Cloudinary — tap Save Settings to apply.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to upload QR image.');
    }
  };

  const handleSaveSettings = async () => {
    const cleanSettings = {
      ...settings,
      monetizationMinViews: Math.max(0, Number(settings.monetizationMinViews ?? 99)),
      monetizationMinReels: Math.max(0, Number(settings.monetizationMinReels ?? 16)),
      monetizationMinLikes: Math.max(0, Number(settings.monetizationMinLikes ?? 50)),
      monetizationViewsPerPayout: Math.max(1, Number(settings.monetizationViewsPerPayout ?? 1000)),
      monetizationPayoutAmount: Math.max(0, Number(settings.monetizationPayoutAmount ?? 50)),
      monetizationAnnouncement: (settings.monetizationAnnouncement || '').slice(0, 800),
      goldenStarMonthlyPrice: Math.max(0, Number(settings.goldenStarMonthlyPrice ?? 499)),
      goldenStarQuarterlyPrice: Math.max(0, Number(settings.goldenStarQuarterlyPrice ?? 1299)),
      goldenStarHalfYearlyPrice: Math.max(0, Number(settings.goldenStarHalfYearlyPrice ?? 2399)),
      goldenStarYearlyPrice: Math.max(0, Number(settings.goldenStarYearlyPrice ?? 4499)),
      updatedBy: firebaseUser?.uid || '',
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'app_settings', 'global'), cleanSettings, { merge: true });
    await writeAudit('settings.update', 'app_settings', 'global', 'Updated global app, monetization rules, payout rates & UPI QR');
    showNotice('All settings, prices & monetization rules saved live!');
  };

  const verifiedRevenue = transactions.filter((t) => t.status === 'verified').reduce((sum, t) => sum + t.amount, 0);
  const pendingPayments = transactions.filter((t) => t.status === 'pending_verification').length;
  const pendingMonetization = monetizationRequests.filter((m) => m.status === 'pending').length;
  const pendingVerifications = applications.filter((a) => a.status === 'pending').length;
  const openReports = reports.filter((r) => r.status === 'open').length;

  const overviewData = [
    { metric: 'Users', count: users.length },
    { metric: 'Posts', count: posts.length },
    { metric: 'Reels', count: reels.length },
    { metric: 'Songs', count: audioTracks.length },
    { metric: 'Themes', count: chatThemes.length },
    { metric: 'Pending Pay', count: pendingPayments },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#C9A24B]/15 border border-[#C9A24B]/40 flex items-center justify-center">
            <Shield className="w-5 h-5 text-[#C9A24B]" />
          </div>
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold">Owner Control Center</h1>
            <p className="text-xs text-neutral-500 capitalize">
              Role: {(adminRole || 'super_admin').replace('_', ' ')} · Stealth RBAC active
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {loadingData && (
            <span className="text-xs text-neutral-500">Loading admin data...</span>
          )}
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshingData}
            className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs font-medium inline-flex items-center gap-1.5 hover:border-[#C9A24B] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingData ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {notice && (
            <span className="px-3 py-1.5 rounded-lg bg-[#C9A24B]/15 border border-[#C9A24B]/40 text-xs font-medium text-[#C9A24B]">
              {notice}
            </span>
          )}
        </div>
      </div>

      {/* Scrollable Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-neutral-200 dark:border-neutral-800">
        {([
          { id: 'overview', label: 'Overview' },
          { id: 'finance', label: `Payments (${pendingPayments})` },
          { id: 'monetization', label: `Monetization (${pendingMonetization})` },
          { id: 'users', label: `Users (${users.length})` },
          { id: 'content', label: `Content (${reels.length + posts.length})` },
          { id: 'audio', label: `Audio / Songs (${audioTracks.length})` },
          { id: 'themes', label: `Chat Themes (${chatThemes.length})` },
          { id: 'subscriptions', label: 'Plans & Pricing' },
          { id: 'golden_star', label: `Golden Star (${pendingVerifications})` },
          { id: 'moderation', label: `Moderation (${openReports})` },
          { id: 'settings', label: 'App & QR Settings' },
          { id: 'migration', label: 'SQL Migration & Verify' },
          { id: 'audit', label: 'Audit Logs' },
        ] as const).map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap shrink-0 transition-colors ${
              tab === item.id
                ? 'border-[#C9A24B] text-[#C9A24B]'
                : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* ─── OVERVIEW ─── */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Total Users', value: formatCompactNumber(users.length), onClick: () => setTab('users') },
              { label: 'Pending Payments', value: String(pendingPayments), onClick: () => setTab('finance'), highlight: pendingPayments > 0 },
              { label: 'Posts / Reels', value: `${posts.length} / ${reels.length}`, onClick: () => setTab('content') },
              { label: 'Custom Songs', value: String(audioTracks.length), onClick: () => setTab('audio') },
              { label: 'Verified Revenue', value: `₹${verifiedRevenue.toLocaleString()}`, onClick: () => setTab('finance') },
            ].map((k) => (
              <button
                key={k.label}
                onClick={k.onClick}
                className={`text-left rounded-xl border p-4 bg-white dark:bg-[#111114] transition-colors ${
                  k.highlight ? 'border-[#C9A24B]' : 'border-neutral-200 dark:border-neutral-800 hover:border-[#C9A24B]/50'
                }`}
              >
                <p className="text-[11px] text-neutral-500">{k.label}</p>
                <p className="font-mono text-2xl font-semibold tabular-nums mt-1.5">{k.value}</p>
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-6">
            <h2 className="font-display text-2xl font-semibold mb-4">Platform Snapshot</h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={overviewData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(161,161,170,0.18)" />
                  <XAxis dataKey="metric" stroke="#71717A" fontSize={12} />
                  <YAxis stroke="#71717A" fontSize={12} />
                  <Tooltip contentStyle={{ backgroundColor: '#111114', borderColor: '#27272A', borderRadius: '10px', fontSize: '12px' }} />
                  <Bar dataKey="count" fill="#C9A24B" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ─── PAYMENTS ─── */}
      {tab === 'finance' && (
        <div className="space-y-4">
          {transactions.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-10 text-center text-sm text-neutral-500">
              No payment requests yet. Users' UPI screenshots & UTR numbers will appear here.
            </div>
          ) : (
            transactions.map((tx) => (
              <div
                key={tx.id}
                className={`rounded-2xl border bg-white dark:bg-[#111114] p-5 flex flex-col sm:flex-row gap-4 justify-between ${
                  tx.status === 'pending_verification' ? 'border-[#C9A24B]/60' : 'border-neutral-200 dark:border-neutral-800'
                }`}
              >
                <div className="flex items-start gap-4 min-w-0">
                  {tx.screenshotUrl ? (
                    <button
                      onClick={() => setZoomedScreenshot(tx.screenshotUrl!)}
                      className="w-20 h-28 rounded-xl overflow-hidden border border-neutral-300 dark:border-neutral-700 bg-black shrink-0"
                    >
                      <img src={tx.screenshotUrl} alt="Payment proof" className="w-full h-full object-cover" />
                    </button>
                  ) : (
                    <div className="w-20 h-28 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-[10px] text-neutral-500 shrink-0 text-center p-2">
                      No screenshot
                    </div>
                  )}
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-sm font-semibold">{tx.userName || tx.userUsername || 'STARKAR User'} <span className="text-xs font-normal text-neutral-500">{tx.userUsername ? `@${tx.userUsername}` : ''}</span></p>
                    {tx.userEmail && <p className="text-[11px] text-neutral-500 truncate">{tx.userEmail}</p>}
                    <p className="text-xs">
                      <strong className="uppercase">{tx.planName || tx.planId}</strong> · <span className="capitalize">{tx.billingCycle.replace('_', ' ')}</span> · <strong className="font-mono text-[#C9A24B]">₹{tx.amount.toLocaleString()}</strong>
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-neutral-500">UTR:</span>
                      <span className="font-mono font-semibold">{tx.utrNumber || tx.reference || 'N/A'}</span>
                      {tx.utrNumber && (
                        <button onClick={() => { navigator.clipboard?.writeText(tx.utrNumber!).catch(() => {}); showNotice('UTR copied'); }} className="text-neutral-400 hover:text-[#C9A24B]">
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-500">
                      {formatRelativeTime(tx.createdAt)} · <span className={tx.status === 'verified' ? 'text-emerald-500 font-semibold' : tx.status === 'failed' ? 'text-red-500 font-semibold' : 'text-[#C9A24B] font-semibold'}>{tx.status.replace('_', ' ')}</span>
                    </p>
                  </div>
                </div>
                <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 shrink-0">
                  {tx.status !== 'verified' && (
                    <button onClick={() => handleReviewPayment(tx, 'verified')} className="px-4 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Accept & Activate
                    </button>
                  )}
                  {tx.status === 'pending_verification' && (
                    <button onClick={() => handleReviewPayment(tx, 'failed')} className="px-4 py-2 rounded-lg border border-red-500/40 text-red-500 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-red-500/10">
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ─── MONETIZATION REQUESTS & RULES CONTROL ─── */}
      {tab === 'monetization' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#C9A24B]/40 bg-white dark:bg-[#111114] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#C9A24B]" />
                  Monetization Rules, Views Payout Rate &amp; Settings Announcement
                </h2>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Yahan se set karein kitne views/reels/likes par monetization unlock hoga aur har views unit par kitna rupya (₹) milega.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.monetizationEnabled !== false}
                  onChange={(e) => setSettings({ ...settings, monetizationEnabled: e.target.checked })}
                  className="accent-[#C9A24B]"
                />
                Monetization Open
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-neutral-500">Min Views</span>
                <input
                  type="number"
                  min={0}
                  value={settings.monetizationMinViews ?? 99}
                  onChange={(e) => setSettings({ ...settings, monetizationMinViews: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-neutral-500">Min Reels</span>
                <input
                  type="number"
                  min={0}
                  value={settings.monetizationMinReels ?? 16}
                  onChange={(e) => setSettings({ ...settings, monetizationMinReels: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-neutral-500">Min Likes</span>
                <input
                  type="number"
                  min={0}
                  value={settings.monetizationMinLikes ?? 50}
                  onChange={(e) => setSettings({ ...settings, monetizationMinLikes: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-neutral-500">Views Unit</span>
                <input
                  type="number"
                  min={1}
                  value={settings.monetizationViewsPerPayout ?? 1000}
                  onChange={(e) => setSettings({ ...settings, monetizationViewsPerPayout: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono tabular-nums"
                />
              </label>
              <label className="space-y-1">
                <span className="text-neutral-500">Payout (₹)</span>
                <input
                  type="number"
                  min={0}
                  value={settings.monetizationPayoutAmount ?? 50}
                  onChange={(e) => setSettings({ ...settings, monetizationPayoutAmount: Number(e.target.value) })}
                  className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono tabular-nums"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-neutral-500">
                Announcement / Rule Notice (shown directly below the Monetization button in user Settings)
              </span>
              <textarea
                rows={3}
                maxLength={800}
                value={settings.monetizationAnnouncement || ''}
                onChange={(e) => setSettings({ ...settings, monetizationAnnouncement: e.target.value })}
                placeholder={`Leave blank to auto-show: "Monetization shuru karne ke liye ${settings.monetizationMinViews ?? 99} unique views, ${settings.monetizationMinReels ?? 16} reels, aur ${settings.monetizationMinLikes ?? 50} likes complete karein — approval ke baad har ${settings.monetizationViewsPerPayout ?? 1000} views par ₹${settings.monetizationPayoutAmount ?? 50} milenge."`}
                className="w-full p-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#C9A24B] font-medium">
                Live Rate: ₹{settings.monetizationPayoutAmount ?? 50} per {settings.monetizationViewsPerPayout ?? 1000} views
              </p>
              <button
                onClick={handleSaveSettings}
                className="px-5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold"
              >
                Save Monetization Rules Live
              </button>
            </div>
          </div>

          {monetizationRequests.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-10 text-center text-sm text-neutral-500">
              No monetization requests yet. Creators meeting your target tasks will appear here with their Payout UPI QR.
            </div>
          ) : (
            monetizationRequests.map((req) => (
              <div
                key={req.id}
                className={`rounded-2xl border bg-white dark:bg-[#111114] p-5 flex flex-col sm:flex-row gap-4 justify-between ${
                  req.status === 'pending' ? 'border-[#C9A24B]/60' : 'border-neutral-200 dark:border-neutral-800'
                }`}
              >
                <div className="flex items-start gap-4 min-w-0">
                  {req.payoutQrUrl ? (
                    <button
                      onClick={() => setZoomedScreenshot(req.payoutQrUrl!)}
                      className="w-20 h-20 rounded-xl overflow-hidden border border-[#C9A24B]/40 bg-white shrink-0"
                      title="Click to zoom Payout QR"
                    >
                      <img src={req.payoutQrUrl} alt="Payout QR" className="w-full h-full object-contain" />
                    </button>
                  ) : (
                    <div className="w-20 h-20 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-[10px] text-neutral-500 shrink-0 text-center p-2">
                      No QR uploaded
                    </div>
                  )}
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-semibold flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-[#C9A24B]" />
                      {req.displayName} <span className="text-xs font-normal text-neutral-500">@{req.username}</span>
                    </p>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300 tabular-nums">
                      <strong>{req.totalViews}</strong> views · <strong>{req.reelsCount}</strong> reels · <strong>{req.followersCount ?? 0}</strong> followers
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-neutral-500">UPI ID:</span>
                      <span className="font-mono font-semibold">{req.payoutUpiId || 'Not provided'}</span>
                      {req.payoutUpiId && (
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(req.payoutUpiId!).catch(() => {});
                            showNotice('UPI ID copied');
                          }}
                          className="text-neutral-400 hover:text-[#C9A24B]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-500 capitalize">
                      Status:{' '}
                      <span
                        className={
                          req.status === 'approved'
                            ? 'text-emerald-500 font-semibold'
                            : req.status === 'rejected'
                            ? 'text-red-500 font-semibold'
                            : 'text-[#C9A24B] font-semibold'
                        }
                      >
                        {req.status}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 shrink-0">
                  {req.status !== 'approved' && (
                    <button
                      onClick={() => void handleReviewMonetization(req, 'approved')}
                      className="px-4 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Accept &amp; Monetize
                    </button>
                  )}
                  {req.status === 'pending' && (
                    <button
                      onClick={() => void handleReviewMonetization(req, 'rejected')}
                      className="px-4 py-2 rounded-lg border border-red-500/40 text-red-500 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-red-500/10"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ─── USERS ─── */}
      {tab === 'users' && (
        <div className="space-y-4">
          <input
            value={searchUser}
            onChange={(e) => setSearchUser(e.target.value)}
            placeholder="Search users by name or @username..."
            className="w-full max-w-md h-10 px-3.5 rounded-lg bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 text-xs"
          />
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 text-left">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Plan Tier</th>
                  <th className="py-3 px-4">Golden Star</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                {users
                  .filter((u) => !searchUser.trim() || `${u.displayName} ${u.username}`.toLowerCase().includes(searchUser.toLowerCase()))
                  .map((u) => (
                    <tr key={u.uid}>
                      <td className="py-3 px-4">
                        <p className="font-medium">{u.displayName}</p>
                        <p className="text-[11px] text-neutral-500">@{u.username}</p>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={u.subscriptionTier}
                          onChange={(e) => handleUserTierChange(u, e.target.value as PublicProfile['subscriptionTier'])}
                          className="h-8 px-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 uppercase text-[11px]"
                        >
                          <option value="free">FREE</option>
                          <option value="plus">PLUS</option>
                          <option value="gold">GOLD</option>
                          <option value="elite">ELITE</option>
                        </select>
                      </td>
                      <td className="py-3 px-4">
                        <button onClick={() => handleToggleUserStar(u)} className={`px-2.5 py-1 rounded-md border text-[11px] ${u.isGoldenStar ? 'border-[#C9A24B] text-[#C9A24B]' : 'border-neutral-300 dark:border-neutral-700 text-neutral-500'}`}>
                          {u.isGoldenStar ? 'Verified ★' : 'Grant ★'}
                        </button>
                      </td>
                      <td className="py-3 px-4 capitalize">{u.status}</td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {u.status === 'active' ? (
                          <button onClick={() => handleUserStatus(u, 'suspended')} className="text-amber-500 hover:underline">Suspend</button>
                        ) : (
                          <button onClick={() => handleUserStatus(u, 'active')} className="text-emerald-500 hover:underline">Restore</button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── CONTENT (REELS / POSTS / STORIES DELETE) ─── */}
      {tab === 'content' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {(['reels', 'posts', 'stories'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setContentFilter(k)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold capitalize border ${
                  contentFilter === k
                    ? 'border-[#C9A24B] bg-[#C9A24B]/15 text-[#C9A24B]'
                    : 'border-neutral-200 dark:border-neutral-800 text-neutral-500'
                }`}
              >
                {k} ({k === 'reels' ? reels.length : k === 'posts' ? posts.length : stories.length})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {contentFilter === 'reels' && reels.map((r) => (
              <div key={r.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] overflow-hidden flex flex-col">
                <div className="h-44 bg-black relative">
                  <img src={r.coverUrl || r.mediaUrl} alt={r.caption} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/70 text-white text-[10px] inline-flex items-center gap-1"><Film className="w-3 h-3" /> @{r.authorUsername}</span>
                </div>
                <div className="p-3.5 flex items-center justify-between gap-3">
                  <p className="text-xs truncate">{r.caption || 'No caption'}</p>
                  <button onClick={() => handleDeleteContent('reels', r.id, `reel by @${r.authorUsername}`)} className="px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-500 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 hover:bg-red-500/25">
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            ))}
            {contentFilter === 'posts' && posts.map((p) => (
              <div key={p.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold">@{p.authorUsername} <span className="text-neutral-500 font-normal">· {p.status}</span></p>
                  <p className="text-xs text-neutral-500 truncate mt-0.5">{p.caption || 'Media post'}</p>
                </div>
                <button onClick={() => handleDeleteContent('posts', p.id, `post by @${p.authorUsername}`)} className="px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-500 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            ))}
            {contentFilter === 'stories' && stories.map((s) => (
              <div key={s.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold">@{s.authorUsername} <span className="text-neutral-500 font-normal">· {s.storyType}</span></p>
                  <p className="text-xs text-neutral-500 truncate mt-0.5">{s.textContent || 'Photo story'}</p>
                </div>
                <button onClick={() => handleDeleteContent('stories', s.id, `story by @${s.authorUsername}`)} className="px-2.5 py-1.5 rounded-lg bg-red-500/15 text-red-500 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ─── AUDIO / SONGS MANAGER ─── */}
      {tab === 'audio' && (
        <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-6">
          <form onSubmit={handleAddAudioTrack} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 space-y-3 h-fit">
            <h2 className="text-sm font-semibold flex items-center gap-2"><Music2 className="w-4 h-4 text-[#C9A24B]" /> Add New Song / Audio</h2>
            <input required value={newTrackTitle} onChange={(e) => setNewTrackTitle(e.target.value)} placeholder="Song title (e.g. Royal Night Beat)" className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs" />
            <input required value={newTrackArtist} onChange={(e) => setNewTrackArtist(e.target.value)} placeholder="Artist name" className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <input value={newTrackDuration} onChange={(e) => setNewTrackDuration(e.target.value)} placeholder="1:30" className="h-10 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs" />
              <select value={newTrackCategory} onChange={(e) => setNewTrackCategory(e.target.value as 'for_you' | 'trending' | 'original')} className="h-10 px-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs">
                <option value="trending">Trending</option>
                <option value="for_you">For You</option>
                <option value="original">Original</option>
              </select>
            </div>
            <select value={newTrackGradient} onChange={(e) => setNewTrackGradient(e.target.value)} className="w-full h-10 px-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs">
              {GRADIENT_PRESETS.map((g) => <option key={g.label} value={g.value}>{g.label} Cover</option>)}
            </select>
            <div className="space-y-2">
              <label className="w-full py-3.5 px-4 rounded-xl border-2 border-dashed border-[#C9A24B]/50 bg-[#C9A24B]/5 hover:bg-[#C9A24B]/10 transition-colors flex flex-col items-center justify-center gap-1.5 cursor-pointer text-center">
                <Upload className="w-5 h-5 text-[#C9A24B]" />
                <span className="text-xs font-semibold text-[#C9A24B]">
                  {audioUploading
                    ? 'Uploading to Cloudinary…'
                    : selectedAudioFileName && newTrackAudioUrl.trim()
                      ? `Change Audio File (${selectedAudioFileName})`
                      : 'Upload Audio File to Cloudinary (MP3, M4A, WAV · max 10MB)'}
                </span>
                <span className="text-[11px] text-neutral-500">
                  Direct phone/computer se song file choose karein
                </span>
                <input
                  type="file"
                  accept="audio/mp3,audio/mpeg,audio/m4a,audio/mp4,audio/wav,audio/*"
                  onChange={handleAudioFileUpload}
                  disabled={audioUploading}
                  className="hidden"
                />
              </label>

              {audioUploadProgress !== null && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-neutral-500">
                    <span>Uploading to Cloudinary…</span>
                    <span className="font-mono tabular-nums">{audioUploadProgress}%</span>
                  </div>
                  <div className="w-full bg-neutral-200 dark:bg-neutral-800 rounded-full h-1.5 overflow-hidden">
                    <div className="bg-[#C9A24B] h-full transition-all duration-200" style={{ width: `${audioUploadProgress}%` }} />
                  </div>
                </div>
              )}
            </div>

            {/* Song Preview & Check Player — plays real Cloudinary URL only */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-neutral-500">
                {newTrackAudioUrl.trim() && isValidRemoteAudioUrl(newTrackAudioUrl)
                  ? 'Song Check Player (Saved)'
                  : audioFileUploadFailed
                    ? 'Upload Failed'
                    : audioUploading
                      ? 'Uploading to Cloudinary…'
                      : 'Song Check Player'}
              </p>
              {newTrackAudioUrl.trim() && isValidRemoteAudioUrl(newTrackAudioUrl) ? (
                <AdminSongPreviewBar
                  title={newTrackTitle.trim() || selectedAudioFileName || 'Song Preview'}
                  src={newTrackAudioUrl.trim()}
                  statusLabel="Saved"
                  isActive={activePreviewId === '__draft__'}
                  onTogglePlay={() =>
                    setActivePreviewId((cur) => (cur === '__draft__' ? null : '__draft__'))
                  }
                  onError={(msg) => setAudioFormError(msg)}
                />
              ) : (
                <div className="rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#18181D] p-3 text-[11px] text-neutral-500 flex items-center gap-2">
                  <Play className="w-3.5 h-3.5 text-[#C9A24B] shrink-0" />
                  Upar se audio file upload karein, Cloudinary URL save hote hi yahan Play karke check kar sakte hain.
                </div>
              )}
            </div>

            {audioFormError && (
              <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-[11px] text-red-500 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{audioFormError}</span>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={newTrackTrending} onChange={(e) => setNewTrackTrending(e.target.checked)} className="accent-[#C9A24B]" />
              Show in Trending tab
            </label>
            <button
              type="submit"
              disabled={audioUploading}
              className="w-full h-10 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {audioUploading ? 'Uploading song…' : 'Publish Song to App'}
            </button>
          </form>

          <div className="space-y-3">
            {audioTracks.some((t) => isDemoAudioTrack(t) || !isValidRemoteAudioUrl(t.audioUrl)) && (
              <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-red-600 dark:text-red-300 font-medium">
                  {audioTracks.filter((t) => isDemoAudioTrack(t) || !isValidRemoteAudioUrl(t.audioUrl)).length} demo / empty-URL song(s) database me mile.
                </p>
                <button
                  type="button"
                  onClick={() => void handlePurgeInvalidSongs()}
                  className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Demo / Empty Songs
                </button>
              </div>
            )}
            {audioTracks.length === 0 ? (
              <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-8 text-center text-xs text-neutral-500">
                No custom songs added yet. Songs added here instantly appear in Reels & Stories Audio Picker.
              </div>
            ) : (
              audioTracks.map((t) => {
                const isThisPlaying = activePreviewId === t.id;
                const hasValidUrl = isValidRemoteAudioUrl(t.audioUrl);
                return (
                  <div
                    key={t.id}
                    className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => setActivePreviewId((cur) => (cur === t.id ? null : t.id))}
                          aria-label={isThisPlaying ? `Pause ${t.title}` : `Play ${t.title}`}
                          className={`w-11 h-11 rounded-lg bg-gradient-to-br ${t.coverGradient} flex items-center justify-center text-white shrink-0 hover:opacity-90 transition-opacity`}
                        >
                          {isThisPlaying ? (
                            <Pause className="w-4 h-4 fill-white" />
                          ) : (
                            <Play className="w-4 h-4 fill-white ml-0.5" />
                          )}
                        </button>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{t.title}</p>
                          <p className="text-[11px] text-neutral-500 truncate">
                            {t.artist} · {t.duration} · {t.category}
                          </p>
                          {!hasValidUrl ? (
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <span className="text-[10px] text-red-500 inline-flex items-center gap-1">
                                <AlertCircle className="w-3 h-3" />
                                Audio file missing
                              </span>
                              <label className="text-[10px] font-semibold text-[#C9A24B] hover:underline cursor-pointer">
                                {reuploadingSongId === t.id ? 'Uploading…' : 'Upload Audio'}
                                <input
                                  type="file"
                                  accept="audio/mp3,audio/mpeg,audio/m4a,audio/mp4,audio/wav,audio/*"
                                  onChange={(e) => void handleReuploadExistingSong(t, e)}
                                  disabled={reuploadingSongId === t.id}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          ) : (
                            <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5 font-medium">
                              Saved · Ready to play
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActivePreviewId((cur) => (cur === t.id ? null : t.id))}
                          className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 text-[11px] font-medium inline-flex items-center gap-1 hover:border-[#C9A24B]"
                        >
                          {isThisPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          {isThisPlaying ? 'Pause' : 'Play'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAudioTrack(t)}
                          className="p-2 rounded-lg text-red-500 hover:bg-red-500/10"
                          title="Delete song"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {isThisPlaying && hasValidUrl && (
                      <AdminSongPreviewBar
                        compact
                        title={t.title}
                        src={t.audioUrl || ''}
                        statusLabel="Saved"
                        isActive={isThisPlaying}
                        onTogglePlay={() => setActivePreviewId(null)}
                      />
                    )}
                    {isThisPlaying && !hasValidUrl && (
                      <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-500 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>No Audio File — Upload Failed ya missing hai.</span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ─── CHAT THEMES MANAGER ─── */}
      {tab === 'themes' && (
        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-6">
          <form onSubmit={handleAddChatTheme} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 space-y-3 h-fit">
            <h2 className="text-sm font-semibold flex items-center gap-2"><Palette className="w-4 h-4 text-[#C9A24B]" /> Add New Chat Theme</h2>
            <input required value={newThemeLabel} onChange={(e) => setNewThemeLabel(e.target.value)} placeholder="Theme name (e.g. Neon Pink)" className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs" />
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-neutral-500">Bubble / Swatch Color</span>
                <input type="color" value={newThemeColor} onChange={(e) => setNewThemeColor(e.target.value)} className="w-full h-10 rounded-lg border border-neutral-200 dark:border-neutral-800 cursor-pointer" />
              </label>
              <label className="space-y-1">
                <span className="text-neutral-500">Text Color</span>
                <input type="color" value={newThemeText} onChange={(e) => setNewThemeText(e.target.value)} className="w-full h-10 rounded-lg border border-neutral-200 dark:border-neutral-800 cursor-pointer" />
              </label>
            </div>
            <div className="p-3 rounded-xl flex justify-end" style={{ backgroundColor: `${newThemeColor}14` }}>
              <span className="px-3.5 py-2 rounded-2xl rounded-br-sm text-xs font-medium" style={{ backgroundColor: newThemeColor, color: newThemeText }}>
                Preview message bubble
              </span>
            </div>
            <button type="submit" className="w-full h-10 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-1.5">
              <Plus className="w-4 h-4" /> Add Theme to Messages
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 h-fit">
            {chatThemes.length === 0 ? (
              <div className="sm:col-span-2 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-8 text-center text-xs text-neutral-500">
                No custom chat themes added yet. Add one here and it instantly appears in every chat's Palette picker.
              </div>
            ) : (
              chatThemes.map((th) => (
                <div key={th.id} className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-full border border-white/20 shrink-0" style={{ backgroundColor: th.swatch }} />
                    <div>
                      <p className="text-sm font-semibold">{th.label}</p>
                      <p className="text-[11px] font-mono text-neutral-500">{th.bubbleBg}</p>
                    </div>
                  </div>
                  <button onClick={() => handleDeleteChatTheme(th)} className="p-2 rounded-lg text-red-500 hover:bg-red-500/10">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ─── PLANS & PRICING ─── */}
      {tab === 'subscriptions' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {plans.map((p, idx) => (
              <div key={p.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 space-y-3">
                <input
                  value={p.name}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...p, name: e.target.value };
                    setPlans(next);
                  }}
                  className="w-full font-display text-2xl font-semibold bg-transparent border-b border-transparent focus:border-[#C9A24B] focus:outline-none"
                />
                <input
                  value={p.tagline || ''}
                  onChange={(e) => {
                    const next = [...plans];
                    next[idx] = { ...p, tagline: e.target.value };
                    setPlans(next);
                  }}
                  placeholder="Plan tagline"
                  className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                />
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {(['monthlyPrice', 'quarterlyPrice', 'halfYearlyPrice', 'yearlyPrice'] as const).map((field) => (
                    <label key={field} className="space-y-1">
                      <span className="text-neutral-500 capitalize">{field.replace('Price', '')} (₹)</span>
                      <input
                        type="number"
                        value={p[field]}
                        onChange={(e) => {
                          const next = [...plans];
                          next[idx] = { ...p, [field]: Number(e.target.value) };
                          setPlans(next);
                        }}
                        className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono tabular-nums"
                      />
                    </label>
                  ))}
                </div>
                <label className="block space-y-1 text-xs">
                  <span className="text-neutral-500">Benefits (one per line)</span>
                  <textarea
                    rows={3}
                    value={(p.benefits || []).join('\n')}
                    onChange={(e) => {
                      const next = [...plans];
                      next[idx] = { ...p, benefits: e.target.value.split('\n') };
                      setPlans(next);
                    }}
                    className="w-full p-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                  />
                </label>
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-[#C9A24B]/35 bg-white dark:bg-[#111114] p-5 space-y-3">
            <h3 className="text-sm font-semibold">Golden Star Verification Pricing (₹)</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {([
                { key: 'goldenStarMonthlyPrice', label: 'Monthly (₹)' },
                { key: 'goldenStarQuarterlyPrice', label: 'Quarterly (₹)' },
                { key: 'goldenStarHalfYearlyPrice', label: '6 Months (₹)' },
                { key: 'goldenStarYearlyPrice', label: 'Yearly (₹)' },
              ] as const).map((item) => (
                <label key={item.key} className="space-y-1">
                  <span className="text-neutral-500">{item.label}</span>
                  <input
                    type="number"
                    min={0}
                    value={settings[item.key] ?? 0}
                    onChange={(e) => setSettings({ ...settings, [item.key]: Number(e.target.value) })}
                    className="w-full h-9 px-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono tabular-nums"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button onClick={handleSavePlans} className="px-6 py-2.5 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold">
              Save All Plans &amp; Prices Live
            </button>
            <button onClick={handleSaveSettings} className="px-6 py-2.5 rounded-lg border border-[#C9A24B]/50 text-[#A98230] dark:text-[#E7C97A] text-xs font-semibold hover:bg-[#C9A24B]/10">
              Save Golden Star Prices Live
            </button>
          </div>
        </div>
      )}

      {/* ─── GOLDEN STAR ─── */}
      {tab === 'golden_star' && (
        <div className="space-y-4">
          {applications.length === 0 ? (
            <p className="text-sm text-neutral-500">No Golden Star applications submitted yet.</p>
          ) : (
            applications.map((app) => (
              <div key={app.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold">{app.fullLegalName} <span className="text-xs font-normal text-neutral-500">@{app.username}</span></p>
                  <p className="text-xs text-neutral-500">{app.category} · {app.idProofType.replace('_', ' ')} · {app.requestedCycle}</p>
                  <p className="text-xs font-medium capitalize text-[#C9A24B]">Status: {app.status}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => handleReviewApplication(app, 'approved')} className="px-3.5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold">Approve</button>
                  <button onClick={() => handleReviewApplication(app, 'rejected')} className="px-3.5 py-2 rounded-lg border border-red-500/30 text-red-500 text-xs font-medium">Reject</button>
                  <button onClick={() => handleReviewApplication(app, 'revoked')} className="px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs">Revoke</button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ─── MODERATION ─── */}
      {tab === 'moderation' && (
        <div className="space-y-4">
          {reports.length === 0 ? (
            <p className="text-sm text-neutral-500">Moderation queue is clear.</p>
          ) : (
            reports.map((rep) => (
              <div key={rep.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">{rep.reason}</p>
                    <p className="text-xs text-neutral-500 capitalize">{rep.targetType} · Status: {rep.status}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button onClick={() => handleAiTriageReport(rep)} className="px-3 py-1.5 rounded-lg border border-[#C9A24B]/40 text-[#C9A24B] text-xs inline-flex items-center gap-1">
                      <Sparkles className="w-3 h-3" /> AI Triage
                    </button>
                    <button onClick={() => handleResolveReport(rep, 'resolved')} className="px-3 py-1.5 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-medium">Resolve</button>
                    <button onClick={() => handleResolveReport(rep, 'dismissed')} className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs">Dismiss</button>
                  </div>
                </div>
                {rep.aiAdvisory && <p className="text-xs p-3 rounded-lg bg-[#C9A24B]/10 border border-[#C9A24B]/30">{rep.aiAdvisory}</p>}
              </div>
            ))
          )}
        </div>
      )}

      {/* ─── APP & QR SETTINGS ─── */}
      {tab === 'settings' && (
        <div className="max-w-xl rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-6 space-y-5">
          <label className="block space-y-1 text-xs">
            <span className="text-neutral-500">App Name</span>
            <input value={settings.appName} onChange={(e) => setSettings({ ...settings, appName: e.target.value })} className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800" />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-neutral-500">Live Announcement Banner (shown at top of Feed)</span>
            <input value={settings.announcementBanner || ''} onChange={(e) => setSettings({ ...settings, announcementBanner: e.target.value })} placeholder="Leave empty to hide banner" className="w-full h-10 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800" />
          </label>
          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold"><QrCode className="w-4 h-4 text-[#C9A24B]" /> UPI Payment Scanner</div>
            <div className="flex items-center gap-4">
              <div className="w-24 h-24 rounded-xl bg-white p-1.5 border border-neutral-300 shrink-0">
                <img src={settings.upiQrUrl || DEFAULT_UPI_QR} alt="UPI QR" className="w-full h-full object-contain" />
              </div>
              <div className="space-y-2 text-xs">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 cursor-pointer hover:border-[#C9A24B]">
                  <Upload className="w-3.5 h-3.5" /> Replace QR Image
                  <input type="file" accept="image/*" onChange={handleUploadQr} className="hidden" />
                </label>
                <input value={settings.upiId || ''} onChange={(e) => setSettings({ ...settings, upiId: e.target.value })} placeholder="Optional UPI ID (e.g. name@ybl)" className="w-full h-9 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 font-mono" />
              </div>
            </div>
          </div>
          <label className="flex items-center justify-between text-xs p-3 rounded-lg border border-neutral-200 dark:border-neutral-800">
            <span>Maintenance Mode</span>
            <input type="checkbox" checked={settings.maintenanceMode} onChange={(e) => setSettings({ ...settings, maintenanceMode: e.target.checked })} className="accent-[#C9A24B]" />
          </label>
          <label className="flex items-center justify-between text-xs p-3 rounded-lg border border-neutral-200 dark:border-neutral-800">
            <span>Allow New Registrations</span>
            <input type="checkbox" checked={settings.registrationOpen} onChange={(e) => setSettings({ ...settings, registrationOpen: e.target.checked })} className="accent-[#C9A24B]" />
          </label>
          <button onClick={handleSaveSettings} className="px-6 py-2.5 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold">
            Save Settings
          </button>
        </div>
      )}

      {/* ─── CLOUD SQL MIGRATION & VERIFY ─── */}
      {tab === 'migration' && <MigrationPanel />}

      {/* ─── AUDIT LOGS ─── */}
      {tab === 'audit' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 text-left">
              <tr>
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
              {auditLogs.length === 0 ? (
                <tr><td colSpan={4} className="py-8 text-center text-neutral-500"><FileText className="w-4 h-4 inline mr-1" />No audit entries yet.</td></tr>
              ) : (
                auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 px-4 text-neutral-500 whitespace-nowrap">{formatRelativeTime(l.createdAt)}</td>
                    <td className="py-3 px-4 font-mono">{l.actorEmail}</td>
                    <td className="py-3 px-4 font-mono text-[#C9A24B]">{l.action}</td>
                    <td className="py-3 px-4">{l.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {zoomedScreenshot && (
        <div className="fixed inset-0 z-[80] bg-black/90 flex items-center justify-center p-4" onClick={() => setZoomedScreenshot(null)}>
          <button onClick={() => setZoomedScreenshot(null)} className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white"><X className="w-5 h-5" /></button>
          <img src={zoomedScreenshot} alt="Payment proof" className="max-w-full max-h-[88vh] rounded-xl object-contain" />
        </div>
      )}
    </div>
  );
}
