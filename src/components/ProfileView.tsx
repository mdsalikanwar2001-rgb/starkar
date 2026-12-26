import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Camera,
  Check,
  ChevronRight,
  Copy,
  Crown,
  Edit3,
  ExternalLink,
  Eye,
  Film,
  Grid3X3,
  Instagram,
  Link2,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Music2,
  Play,
  Plus,
  QrCode,
  Repeat2,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { uploadPhotoToCloudinary } from '../lib/cloudinary';
import { formatCompactNumber, isVideoMedia, sanitizeUsername } from '../lib/media';
import type { NavRoute, Post, PublicProfile, Reel } from '../lib/types';
import { Avatar, GoldenStarBadge, GoldenStarSvg } from './BrandMark';
import { FullscreenMediaModal } from './FullscreenMediaModal';

interface ProfileViewProps {
  targetUid?: string | null;
  onStartMessage: (uid: string, name: string) => void;
  onNavigate?: (route: NavRoute) => void;
  onOpenComposer?: (mode: 'post' | 'story' | 'reel') => void;
}

export function ProfileView({
  targetUid,
  onStartMessage,
  onNavigate,
  onOpenComposer,
}: ProfileViewProps) {
  const { profile: myProfile, privateData, updatePrivatePrefs, isAdmin, language, logout } = useAuth();
  const uid = targetUid || myProfile?.uid || '';
  const isMe = uid === myProfile?.uid;

  const [viewedProfile, setViewedProfile] = useState<PublicProfile | null>(null);
  const [userPosts, setUserPosts] = useState<Post[]>([]);
  const [userReels, setUserReels] = useState<Reel[]>([]);
  const [repostedPosts, setRepostedPosts] = useState<Post[]>([]);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [savedReels, setSavedReels] = useState<Reel[]>([]);
  const [fullscreenTarget, setFullscreenTarget] = useState<{ reel?: Reel; post?: Post } | null>(null);
  const [activeTab, setActiveTab] = useState<'posts' | 'reels' | 'reposts' | 'saved' | 'tagged'>('posts');
  const [isFollowing, setIsFollowing] = useState(false);

  // Quick Menus & Modals
  const [menuOpen, setMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [highlightModalOpen, setHighlightModalOpen] = useState(false);
  const [highlightTitle, setHighlightTitle] = useState('');
  const [toast, setToast] = useState('');

  // Profile visitors (#1) & followers/following list modal
  const [visitors, setVisitors] = useState<Array<{ id: string; viewerId: string; viewerUsername: string; viewerDisplayName: string; viewerAvatarUrl?: string; visitCount: number }>>([]);
  const [visitorsOpen, setVisitorsOpen] = useState(false);
  const [followListMode, setFollowListMode] = useState<'followers' | 'following' | null>(null);
  const [followListUsers, setFollowListUsers] = useState<PublicProfile[]>([]);
  const [followListLoading, setFollowListLoading] = useState(false);

  // Edit profile state
  const [editUsername, setEditUsername] = useState('');
  const [editUsernameError, setEditUsernameError] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editWebsite, setEditWebsite] = useState('');
  const [editMusic, setEditMusic] = useState('');
  const [editPrivate, setEditPrivate] = useState(false);
  const [editAvatar, setEditAvatar] = useState('');
  const [editCover, setEditCover] = useState('');
  const [editPayoutQr, setEditPayoutQr] = useState('');
  const [editPayoutUpi, setEditPayoutUpi] = useState('');
  const [editBioLinks, setEditBioLinks] = useState<Array<{ id: string; label: string; url: string; platform?: string }>>([]);
  const [newLinkLabel, setNewLinkLabel] = useState('YouTube');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [aiBioBusy, setAiBioBusy] = useState(false);
  const [aiBios, setAiBios] = useState<string[]>([]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  useEffect(() => {
    if (!uid || !myProfile) return;

    if (isMe) {
      setViewedProfile(myProfile);
      // Load who viewed my profile (#1)
      getDocs(query(collection(db, 'profile_views'), where('targetUid', '==', myProfile.uid), limit(40)))
        .then((snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as {
              viewerId: string;
              viewerUsername: string;
              viewerDisplayName: string;
              viewerAvatarUrl?: string;
              visitCount: number;
            }),
          }));
          list.sort((a, b) => (b.visitCount || 1) - (a.visitCount || 1));
          setVisitors(list);
        })
        .catch(() => {});
    } else {
      getDoc(doc(db, 'profiles', uid))
        .then((snap) => setViewedProfile(snap.exists() ? (snap.data() as PublicProfile) : null))
        .catch((err) => handleFirestoreError(err, OperationType.GET, `profiles/${uid}`));

      getDoc(doc(db, 'follows', `${myProfile.uid}_${uid}`))
        .then((snap) => setIsFollowing(snap.exists()))
        .catch(() => {});

      // Record this visit in profile_views (#1)
      const viewDocRef = doc(db, 'profile_views', `${uid}_${myProfile.uid}`);
      getDoc(viewDocRef)
        .then((snap) => {
          if (snap.exists()) {
            updateDoc(viewDocRef, {
              visitCount: increment(1),
              viewerDisplayName: myProfile.displayName,
              viewerUsername: myProfile.username,
              viewerAvatarUrl: myProfile.avatarUrl || '',
              lastViewedAt: serverTimestamp(),
            }).catch(() => {});
          } else {
            setDoc(viewDocRef, {
              targetUid: uid,
              viewerId: myProfile.uid,
              viewerUsername: myProfile.username,
              viewerDisplayName: myProfile.displayName,
              viewerAvatarUrl: myProfile.avatarUrl || '',
              visitCount: 1,
              lastViewedAt: serverTimestamp(),
            }).catch(() => {});
          }
        })
        .catch(() => {});
    }

    getDocs(
      query(
        collection(db, 'posts'),
        where('authorId', '==', uid),
        where('status', '==', 'published'),
        orderBy('createdAt', 'desc'),
        limit(30),
      ),
    )
      .then((snap) => setUserPosts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }))))
      .catch(() => {});

    getDocs(
      query(
        collection(db, 'reels'),
        where('authorId', '==', uid),
        where('status', '==', 'published'),
        orderBy('createdAt', 'desc'),
        limit(30),
      ),
    )
      .then((snap) => setUserReels(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) }))))
      .catch(() => {});
  }, [uid, myProfile, isMe]);

  useEffect(() => {
    if (isMe && activeTab === 'saved' && privateData?.savedPostIds?.length) {
      const ids = privateData.savedPostIds.slice(0, 12);
      Promise.all(ids.map((id) => getDoc(doc(db, 'posts', id))))
        .then((snaps) => {
          setSavedPosts(
            snaps.filter((s) => s.exists()).map((s) => ({ id: s.id, ...(s.data() as Omit<Post, 'id'>) })),
          );
        })
        .catch(() => {});
    }
    if (isMe && activeTab === 'saved' && privateData?.savedReelIds?.length) {
      const ids = privateData.savedReelIds.slice(0, 12);
      Promise.all(ids.map((id) => getDoc(doc(db, 'reels', id))))
        .then((snaps) => {
          setSavedReels(
            snaps.filter((s) => s.exists()).map((s) => ({ id: s.id, ...(s.data() as Omit<Reel, 'id'>) })),
          );
        })
        .catch(() => {});
    }
    if (isMe && activeTab === 'reposts' && privateData?.repostedPostIds?.length) {
      const ids = privateData.repostedPostIds.slice(0, 12);
      Promise.all(ids.map((id) => getDoc(doc(db, 'posts', id))))
        .then((snaps) => {
          setRepostedPosts(
            snaps.filter((s) => s.exists()).map((s) => ({ id: s.id, ...(s.data() as Omit<Post, 'id'>) })),
          );
        })
        .catch(() => {});
    }
  }, [isMe, activeTab, privateData?.savedPostIds, privateData?.savedReelIds, privateData?.repostedPostIds]);

  const openFollowList = async (mode: 'followers' | 'following') => {
    if (!viewedProfile) return;
    setFollowListMode(mode);
    setFollowListLoading(true);
    setFollowListUsers([]);
    try {
      const field = mode === 'followers' ? 'followingId' : 'followerId';
      const targetField = mode === 'followers' ? 'followerId' : 'followingId';
      const snap = await getDocs(
        query(collection(db, 'follows'), where(field, '==', viewedProfile.uid), limit(80)),
      );
      const ids = Array.from(
        new Set(snap.docs.map((d) => String(d.data()[targetField] || '')).filter(Boolean)),
      );
      if (ids.length === 0) {
        setFollowListUsers([]);
      } else {
        const docs = await Promise.all(ids.map((id) => getDoc(doc(db, 'profiles', id))));
        setFollowListUsers(
          docs.filter((s) => s.exists()).map((s) => s.data() as PublicProfile),
        );
      }
    } catch {
      setFollowListUsers([]);
    } finally {
      setFollowListLoading(false);
    }
  };

  const openEdit = () => {
    if (!myProfile) return;
    setEditUsername(myProfile.username || '');
    setEditUsernameError('');
    setEditName(myProfile.displayName);
    setEditBio(myProfile.bio || '');
    setEditLocation(myProfile.location || '');
    setEditWebsite(myProfile.website || '');
    setEditMusic(myProfile.profileMusicTitle || '');
    setEditPrivate(myProfile.isPrivate);
    setEditAvatar(myProfile.avatarUrl || '');
    setEditCover(myProfile.coverUrl || '');
    setEditPayoutQr(privateData?.payoutQrUrl || '');
    setEditPayoutUpi(privateData?.payoutUpiId || '');
    setEditBioLinks(myProfile.bioLinks || []);
    setAiBios([]);
    setEditOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myProfile) return;
    setEditUsernameError('');
    const normalized = sanitizeUsername(editUsername);
    if (normalized.length < 3) {
      setEditUsernameError('Username must be at least 3 characters.');
      return;
    }
    setEditSaving(true);
    try {
      if (normalized !== myProfile.username) {
        const dupSnap = await getDocs(
          query(
            collection(db, 'profiles'),
            where('status', '==', 'active'),
            where('username', '==', normalized),
          ),
        );
        const takenByOther = dupSnap.docs.some((d) => d.id !== myProfile.uid);
        if (takenByOther) {
          setEditUsernameError('This username already exists');
          setEditSaving(false);
          return;
        }
      }

      await updateDoc(doc(db, 'profiles', myProfile.uid), {
        username: normalized,
        displayName: editName.trim().slice(0, 60),
        bio: editBio.trim().slice(0, 240),
        location: editLocation.trim().slice(0, 80),
        website: editWebsite.trim().slice(0, 200),
        profileMusicTitle: editMusic.trim().slice(0, 80),
        isPrivate: editPrivate,
        avatarUrl: editAvatar.slice(0, 180000),
        coverUrl: editCover.slice(0, 180000),
        bioLinks: editBioLinks.slice(0, 10),
        updatedAt: serverTimestamp(),
      });

      if (editPayoutQr !== (privateData?.payoutQrUrl || '') || editPayoutUpi.trim() !== (privateData?.payoutUpiId || '')) {
        await updatePrivatePrefs({
          payoutQrUrl: editPayoutQr.slice(0, 180000),
          payoutUpiId: editPayoutUpi.trim().slice(0, 100),
        });
      }

      setEditOpen(false);
      showToast('Profile updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${myProfile.uid}`);
    } finally {
      setEditSaving(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myProfile) return;
    try {
      await updateDoc(doc(db, 'profiles', myProfile.uid), {
        noteText: noteDraft.trim().slice(0, 120),
        updatedAt: serverTimestamp(),
      });
      setNoteModalOpen(false);
      showToast('Note updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${myProfile.uid}`);
    }
  };

  const handleAddHighlight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myProfile || !highlightTitle.trim()) return;
    const existing = myProfile.highlights || [];
    const next = [
      ...existing,
      { id: `hl_${Date.now()}`, title: highlightTitle.trim().slice(0, 20) },
    ].slice(0, 12);
    try {
      await updateDoc(doc(db, 'profiles', myProfile.uid), {
        highlights: next,
        updatedAt: serverTimestamp(),
      });
      setHighlightTitle('');
      setHighlightModalOpen(false);
      showToast('Highlight added');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${myProfile.uid}`);
    }
  };

  const handleGenerateAiBio = async () => {
    setAiBioBusy(true);
    try {
      const res = await fetch('/api/ai/bio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: editName || 'Creative Director', interests: editBio, language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI service unavailable');
      setAiBios(data.bios || []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate bios');
    } finally {
      setAiBioBusy(false);
    }
  };

  const handleFollowToggle = async () => {
    if (!myProfile || !viewedProfile) return;
    const edgeId = `${myProfile.uid}_${viewedProfile.uid}`;
    try {
      if (isFollowing) {
        await deleteDoc(doc(db, 'follows', edgeId));
        setIsFollowing(false);
        await updateDoc(doc(db, 'profiles', viewedProfile.uid), {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'notifications'), {
          recipientId: viewedProfile.uid,
          actorId: myProfile.uid,
          actorName: myProfile.displayName,
          type: 'unfollow',
          entityId: myProfile.uid,
          message: `${myProfile.displayName} unfollowed you.`,
          isRead: false,
          createdAt: serverTimestamp(),
        });
        showToast('Unfollowed');
      } else {
        await setDoc(doc(db, 'follows', edgeId), {
          followerId: myProfile.uid,
          followingId: viewedProfile.uid,
          status: viewedProfile.isPrivate ? 'pending' : 'active',
          createdAt: serverTimestamp(),
        });
        setIsFollowing(true);
        await updateDoc(doc(db, 'profiles', viewedProfile.uid), {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'notifications'), {
          recipientId: viewedProfile.uid,
          actorId: myProfile.uid,
          actorName: myProfile.displayName,
          type: 'follow',
          entityId: myProfile.uid,
          message: `${myProfile.displayName} followed you.`,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `follows/${edgeId}`);
    }
  };

  if (!viewedProfile) {
    return <div className="p-12 text-center text-sm text-neutral-500">Loading profile...</div>;
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 space-y-5">
      {/* Top Profile Action Bar (Inspired by attached screenshot) */}
      <div className="flex items-center justify-between py-1">
        <div className="flex items-center gap-2">
          {isMe ? (
            <button
              onClick={() => setCreateMenuOpen(true)}
              aria-label="Quick create post, story, or reel"
              className="w-10 h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] flex items-center justify-center hover:border-[#C9A24B] transition-colors"
            >
              <Plus className="w-5 h-5" />
            </button>
          ) : (
            <div className="w-10" />
          )}
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-base truncate">{viewedProfile.username}</span>
          {viewedProfile.isPrivate && <Lock className="w-3.5 h-3.5 text-neutral-500 shrink-0" />}
          {viewedProfile.isGoldenStar && <GoldenStarBadge verifiedIdentity={viewedProfile.identityVerified} />}
        </div>

        <div className="flex items-center gap-1.5">
          {isMe && (
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Open profile menu and settings"
              className="w-10 h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] flex items-center justify-center hover:border-[#C9A24B] transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Profile Header Card */}
      <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-5 sm:gap-7">
          {/* Avatar + Floating Note Bubble */}
          <div className="relative shrink-0 pt-5">
            {isMe ? (
              <button
                onClick={() => {
                  setNoteDraft(myProfile?.noteText || '');
                  setNoteModalOpen(true);
                }}
                className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 px-2.5 py-1 rounded-xl bg-neutral-100 dark:bg-[#1E1E24] border border-neutral-200 dark:border-neutral-700 text-[10px] font-medium text-neutral-700 dark:text-neutral-200 whitespace-nowrap max-w-[110px] truncate shadow-sm hover:border-[#C9A24B]"
              >
                {viewedProfile.noteText || 'Add a note...'}
              </button>
            ) : (
              viewedProfile.noteText && (
                <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 px-2.5 py-1 rounded-xl bg-neutral-100 dark:bg-[#1E1E24] border border-neutral-200 dark:border-neutral-700 text-[10px] whitespace-nowrap max-w-[110px] truncate">
                  {viewedProfile.noteText}
                </div>
              )
            )}
            <Avatar src={viewedProfile.avatarUrl} name={viewedProfile.displayName} size="xl" hasStoryRing />
            {isMe && (
              <button
                onClick={() => onOpenComposer?.('story')}
                aria-label="Add story"
                className="absolute bottom-0 right-0 w-7 h-7 rounded-full gold-gradient-bg text-[#09090B] flex items-center justify-center border-2 border-white dark:border-[#111114]"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Name + Compact Stats Row */}
          <div className="flex-1 min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="font-display text-2xl sm:text-3xl font-semibold truncate">{viewedProfile.displayName}</h1>
              {viewedProfile.isGoldenStar && <GoldenStarBadge verifiedIdentity={viewedProfile.identityVerified} />}
              {viewedProfile.isMonetized && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold">
                  <Wallet className="w-3 h-3" /> Monetized
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 max-w-xs">
              <div>
                <p className="text-base sm:text-lg font-bold tabular-nums">{formatCompactNumber(userPosts.length + userReels.length)}</p>
                <p className="text-[11px] text-neutral-500">posts</p>
              </div>
              <button
                onClick={() => void openFollowList('followers')}
                className="text-left hover:opacity-75 transition-opacity"
              >
                <p className="text-base sm:text-lg font-bold tabular-nums">{formatCompactNumber(viewedProfile.followersCount)}</p>
                <p className="text-[11px] text-neutral-500">followers</p>
              </button>
              <button
                onClick={() => void openFollowList('following')}
                className="text-left hover:opacity-75 transition-opacity"
              >
                <p className="text-base sm:text-lg font-bold tabular-nums">{formatCompactNumber(viewedProfile.followingCount)}</p>
                <p className="text-[11px] text-neutral-500">following</p>
              </button>
            </div>
          </div>
        </div>

        {/* Bio, Music & Connected Social Handles */}
        <div className="space-y-2">
          {viewedProfile.bio && (
            <p className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-wrap">
              {viewedProfile.bio}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-neutral-500">
            <span className="capitalize text-[#C9A24B] font-medium">{viewedProfile.subscriptionTier} plan</span>
            {viewedProfile.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" />
                {viewedProfile.location}
              </span>
            )}
            {viewedProfile.profileMusicTitle && (
              <span className="inline-flex items-center gap-1 text-neutral-700 dark:text-neutral-200">
                <Music2 className="w-3.5 h-3.5 text-[#C9A24B]" />
                {viewedProfile.profileMusicTitle}
              </span>
            )}
            {viewedProfile.showConnectedLinks && viewedProfile.instagramHandle && (
              <span className="inline-flex items-center gap-1 text-neutral-700 dark:text-neutral-300">
                <Instagram className="w-3.5 h-3.5 text-[#C9A24B]" />
                @{viewedProfile.instagramHandle.replace(/^@/, '')}
              </span>
            )}
            {viewedProfile.showConnectedLinks && viewedProfile.facebookHandle && (
              <span className="inline-flex items-center gap-1 text-neutral-700 dark:text-neutral-300">
                <Link2 className="w-3.5 h-3.5 text-[#C9A24B]" />
                {viewedProfile.facebookHandle}
              </span>
            )}
          </div>

          {/* #7 Multiple Links in Bio (Free!) */}
          {(viewedProfile.bioLinks?.length || 0) > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {viewedProfile.bioLinks!.map((lnk) => (
                <a
                  key={lnk.id}
                  href={lnk.url.startsWith('http') ? lnk.url : `https://${lnk.url}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs font-medium hover:border-[#C9A24B] transition-colors"
                >
                  <ExternalLink className="w-3 h-3 text-[#C9A24B]" />
                  <span>{lnk.label}</span>
                </a>
              ))}
            </div>
          )}
        </div>

        {/* Your Dashboard + Who Viewed You (#1) + Subscription Card */}
        {isMe && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              onClick={() => onNavigate?.('creator_studio')}
              className="text-left p-3.5 rounded-xl bg-neutral-100 dark:bg-[#18181D] hover:bg-neutral-200/70 dark:hover:bg-[#1F1F26] transition-colors flex items-center justify-between"
            >
              <div>
                <p className="text-xs font-semibold">Your dashboard</p>
                <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                  {userPosts.length} posts · {userReels.length} reels
                </p>
              </div>
              <BarChart3 className="w-4 h-4 text-[#C9A24B]" />
            </button>
            <button
              onClick={() => setVisitorsOpen(true)}
              className="text-left p-3.5 rounded-xl bg-neutral-100 dark:bg-[#18181D] hover:bg-neutral-200/70 dark:hover:bg-[#1F1F26] transition-colors flex items-center justify-between"
            >
              <div>
                <p className="text-xs font-semibold">Profile Views</p>
                <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                  {visitors.length} visitor{visitors.length !== 1 ? 's' : ''}
                </p>
              </div>
              <Eye className="w-4 h-4 text-[#C9A24B]" />
            </button>
            <button
              onClick={() => onNavigate?.('subscriptions')}
              className="text-left p-3.5 rounded-xl border border-[#C9A24B]/35 bg-[#C9A24B]/[0.07] hover:bg-[#C9A24B]/[0.12] transition-colors flex items-center justify-between"
            >
              <div>
                <p className="text-xs font-semibold text-[#9F7828] dark:text-[#E7C97A]">Plans & Star</p>
                <p className="text-[11px] text-neutral-600 dark:text-neutral-400 mt-0.5">
                  Upgrade or verify
                </p>
              </div>
              <Crown className="w-4 h-4 text-[#C9A24B]" />
            </button>
          </div>
        )}

        {/* Action Buttons Row */}
        <div className="grid grid-cols-2 gap-2.5">
          {isMe ? (
            <>
              <button
                onClick={openEdit}
                className="h-10 rounded-xl bg-neutral-100 dark:bg-[#18181D] text-xs font-semibold hover:bg-neutral-200/80 dark:hover:bg-[#22222A] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit profile
              </button>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}/?u=${viewedProfile.username}`).catch(() => {});
                  showToast('Profile link copied');
                }}
                className="h-10 rounded-xl bg-neutral-100 dark:bg-[#18181D] text-xs font-semibold hover:bg-neutral-200/80 dark:hover:bg-[#22222A] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                Share profile
              </button>
            </>
          ) : (
            <>
              <button
                onClick={handleFollowToggle}
                className={`h-10 rounded-xl text-xs font-semibold transition-colors ${
                  isFollowing
                    ? 'border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                    : 'gold-gradient-bg text-[#09090B]'
                }`}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </button>
              <button
                onClick={() => onStartMessage(viewedProfile.uid, viewedProfile.displayName)}
                className="h-10 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Message
              </button>
            </>
          )}
        </div>

        {/* Story Highlights Strip */}
        <div className="flex items-center gap-4 overflow-x-auto pt-1">
          {isMe && (
            <button
              onClick={() => setHighlightModalOpen(true)}
              className="flex flex-col items-center gap-1.5 shrink-0"
            >
              <div className="w-16 h-16 rounded-full border border-neutral-300 dark:border-neutral-700 flex items-center justify-center hover:border-[#C9A24B] transition-colors">
                <Plus className="w-5 h-5" />
              </div>
              <span className="text-[11px] text-neutral-500">New</span>
            </button>
          )}
          {(viewedProfile.highlights || []).map((hl) => (
            <div key={hl.id} className="flex flex-col items-center gap-1.5 shrink-0">
              <div className="w-16 h-16 rounded-full p-[2px] gold-ring">
                <div className="w-full h-full rounded-full bg-[#121216] flex items-center justify-center text-xs font-display font-semibold text-[#E7C97A]">
                  {hl.title.slice(0, 2).toUpperCase()}
                </div>
              </div>
              <span className="text-[11px] max-w-[68px] truncate text-neutral-600 dark:text-neutral-300">{hl.title}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Profile Content Tabs: Posts | Reels | Reposts | Saved | Tagged */}
      <div className="grid grid-cols-5 border-b border-neutral-200 dark:border-neutral-800">
        {([
          { id: 'posts' as const, label: 'Posts', icon: Grid3X3 },
          { id: 'reels' as const, label: 'Reels', icon: Play },
          { id: 'reposts' as const, label: 'Reposts', icon: Repeat2 },
          ...(isMe ? [{ id: 'saved' as const, label: 'Saved', icon: Bookmark }] : []),
          { id: 'tagged' as const, label: 'Tagged', icon: UserCheck },
        ]).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`py-3 flex flex-col items-center justify-center gap-1 border-b-2 text-[11px] font-medium transition-colors ${
                active ? 'border-[#C9A24B] text-[#C9A24B]' : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content Grids — Click any Reel or Post to play in Fullscreen */}
      {activeTab === 'posts' && (
        userPosts.length === 0 ? (
          <div className="py-12 text-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] space-y-3">
            <p className="text-sm text-neutral-500">No posts published yet.</p>
            {isMe && (
              <button
                onClick={() => onOpenComposer?.('post')}
                className="px-5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold"
              >
                Create Your First Post
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1 sm:gap-2">
            {userPosts.map((post) => {
              const firstUrl = post.mediaUrls?.[0];
              const isVid = firstUrl && isVideoMedia(firstUrl, post.postType === 'video' ? 'video' : undefined);
              return (
                <button
                  key={post.id}
                  onClick={() => setFullscreenTarget({ post })}
                  className="relative aspect-square rounded-lg overflow-hidden bg-[#111114] border border-neutral-200 dark:border-neutral-800 text-left group"
                >
                  {firstUrl ? (
                    isVid ? (
                      <>
                        <video src={firstUrl} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                        <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center">
                          <Play className="w-3 h-3 fill-white ml-0.5" />
                        </span>
                      </>
                    ) : (
                      <img src={firstUrl} alt={post.caption} referrerPolicy="no-referrer" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    )
                  ) : (
                    <div className="w-full h-full p-3 flex items-center justify-center text-center text-neutral-100">
                      <p className="font-display text-sm line-clamp-4">{post.caption}</p>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )
      )}

      {activeTab === 'reels' && (
        userReels.length === 0 ? (
          <div className="py-12 text-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] space-y-3">
            <p className="text-sm text-neutral-500">No reels uploaded yet.</p>
            {isMe && (
              <button
                onClick={() => onOpenComposer?.('reel')}
                className="px-5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Film className="w-4 h-4" />
                Upload Reel
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1 sm:gap-2">
            {userReels.map((r) => {
              const isVid = isVideoMedia(r.mediaUrl, r.mediaType);
              return (
                <button
                  key={r.id}
                  onClick={() => setFullscreenTarget({ reel: r })}
                  className="relative aspect-[9/14] rounded-lg overflow-hidden bg-[#09090B] border border-neutral-800 text-left group"
                >
                  {isVid && !r.coverUrl ? (
                    <video src={r.mediaUrl} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                  ) : (
                    <img src={r.coverUrl || r.mediaUrl} alt={r.caption} referrerPolicy="no-referrer" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                  <div className="absolute bottom-2 left-2 text-[11px] text-white font-mono inline-flex items-center gap-1 tabular-nums">
                    <Play className="w-3 h-3 fill-white" />
                    {formatCompactNumber(r.viewsCount)}
                  </div>
                </button>
              );
            })}
          </div>
        )
      )}

      {activeTab === 'reposts' && (
        repostedPosts.length === 0 ? (
          <div className="py-12 text-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] text-sm text-neutral-500">
            Tap the repost icon on any feed post to collect it here.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1 sm:gap-2">
            {repostedPosts.map((post) => {
              const firstUrl = post.mediaUrls?.[0];
              const isVid = firstUrl && isVideoMedia(firstUrl, post.postType === 'video' ? 'video' : undefined);
              return (
                <button
                  key={post.id}
                  onClick={() => setFullscreenTarget({ post })}
                  className="relative aspect-square rounded-lg overflow-hidden bg-[#111114] border border-neutral-200 dark:border-neutral-800 text-left"
                >
                  {firstUrl ? (
                    isVid ? (
                      <video src={firstUrl} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                    ) : (
                      <img src={firstUrl} alt={post.caption} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    )
                  ) : (
                    <div className="w-full h-full p-3 flex items-center justify-center text-center text-neutral-100">
                      <p className="font-display text-sm line-clamp-4">{post.caption}</p>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )
      )}

      {activeTab === 'saved' && isMe && (
        <div className="space-y-5">
          {/* #18 Saved Reel Folders */}
          {(privateData?.savedReelFolders?.length || 0) > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-neutral-500 px-1">Reel Folders</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {privateData!.savedReelFolders!.map((folder) => (
                  <button
                    key={folder.name}
                    onClick={() => onNavigate?.('reels')}
                    className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] text-left hover:border-[#C9A24B]"
                  >
                    <p className="text-xs font-semibold truncate">{folder.name}</p>
                    <p className="text-[11px] text-neutral-500 tabular-nums mt-0.5">{folder.reelIds.length} reels</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {savedReels.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-neutral-500 px-1">Saved Reels</p>
              <div className="grid grid-cols-3 gap-1 sm:gap-2">
                {savedReels.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setFullscreenTarget({ reel: r })}
                    className="relative aspect-[9/14] rounded-lg overflow-hidden bg-[#09090B] border border-neutral-800 text-left"
                  >
                    {isVideoMedia(r.mediaUrl, r.mediaType) && !r.coverUrl ? (
                      <video src={r.mediaUrl} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                    ) : (
                      <img src={r.coverUrl || r.mediaUrl} alt={r.caption} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    )}
                    <div className="absolute bottom-2 left-2 text-[11px] text-white font-mono inline-flex items-center gap-1">
                      <Play className="w-3 h-3 fill-white" />
                      {formatCompactNumber(r.viewsCount)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {savedPosts.length === 0 ? (
            savedReels.length === 0 && (
              <div className="py-12 text-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] text-sm text-neutral-500">
                No saved posts or reels yet.
              </div>
            )
          ) : (
            <div className="grid grid-cols-3 gap-1 sm:gap-2">
              {savedPosts.map((post) => {
                const firstUrl = post.mediaUrls?.[0];
                const isVid = firstUrl && isVideoMedia(firstUrl, post.postType === 'video' ? 'video' : undefined);
                return (
                  <button
                    key={post.id}
                    onClick={() => setFullscreenTarget({ post })}
                    className="relative aspect-square rounded-lg overflow-hidden bg-[#111114] border border-neutral-200 dark:border-neutral-800 text-left"
                  >
                    {firstUrl ? (
                      isVid ? (
                        <video src={firstUrl} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                      ) : (
                        <img src={firstUrl} alt={post.caption} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      )
                    ) : (
                      <div className="w-full h-full p-3 flex items-center justify-center text-center text-neutral-100">
                        <p className="font-display text-sm line-clamp-4">{post.caption}</p>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'tagged' && (
        <div className="py-12 text-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] text-sm text-neutral-500">
          Posts where @{viewedProfile.username} is mentioned will appear here.
        </div>
      )}

      {/* Corner Menu Drawer (☰) — Settings, Cross-profile, Subscriptions, Admin */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setMenuOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
              <h2 className="font-display text-2xl font-semibold">Menu</h2>
              <button onClick={() => setMenuOpen(false)} className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900"><X className="w-4 h-4" /></button>
            </div>
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
              {[
                { label: 'Settings & Privacy', sub: 'Language, Password, Security & IG/FB link', icon: Settings, route: 'settings' as NavRoute },
                { label: 'Subscriptions & Plans', sub: 'Upgrade to Plus, Gold or Elite', icon: Crown, route: 'subscriptions' as NavRoute },
                { label: 'Creator Studio & Monetization', sub: 'Eligibility (99 views · 16 reels) & Payout QR', icon: Wallet, route: 'creator_studio' as NavRoute },
                { label: 'Golden Star Verification', sub: 'Identity verification & star badge', icon: GoldenStarSvg, route: 'golden_star' as NavRoute },
                ...(isAdmin ? [{ label: 'Admin Console', sub: 'Platform governance & moderation', icon: Shield, route: 'admin' as NavRoute }] : []),
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    onClick={() => { setMenuOpen(false); onNavigate?.(item.route); }}
                    className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-neutral-50 dark:hover:bg-[#18181D] transition-colors"
                  >
                    <div className="flex items-center gap-3.5">
                      <Icon className="w-5 h-5 text-[#C9A24B]" />
                      <div>
                        <p className="text-sm font-medium">{item.label}</p>
                        <p className="text-[11px] text-neutral-500">{item.sub}</p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400" />
                  </button>
                );
              })}
              <button
                onClick={() => { setMenuOpen(false); void logout(); }}
                className="w-full px-5 py-4 flex items-center gap-3.5 text-left text-red-500 hover:bg-red-500/5 transition-colors text-sm font-medium"
              >
                <LogOut className="w-5 h-5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Create Sheet (+ in top-left corner) */}
      {createMenuOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setCreateMenuOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-5 space-y-2.5">
            <h2 className="font-display text-2xl font-semibold px-1 mb-2">Create New</h2>
            {([
              { mode: 'reel' as const, label: 'Upload Reel', desc: 'Vertical video / visual reel', icon: Film },
              { mode: 'story' as const, label: 'Add Story (24h)', desc: 'Photo, text, or interactive poll', icon: Plus },
              { mode: 'post' as const, label: 'Create Post', desc: 'Photo, carousel, or text essay', icon: Grid3X3 },
            ]).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.mode}
                  onClick={() => { setCreateMenuOpen(false); onOpenComposer?.(item.mode); }}
                  className="w-full p-4 rounded-xl bg-neutral-100 dark:bg-[#18181D] hover:bg-[#C9A24B]/15 flex items-center gap-3.5 text-left transition-colors"
                >
                  <Icon className="w-5 h-5 text-[#C9A24B]" />
                  <div>
                    <p className="text-sm font-semibold">{item.label}</p>
                    <p className="text-[11px] text-neutral-500">{item.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Note Editor Modal */}
      {noteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleSaveNote} className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">Profile Note</h3>
            <input
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              maxLength={120}
              placeholder="Share a quick thought..."
              className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoteModalOpen(false)} className="px-4 py-2 text-xs text-neutral-500">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold">Share Note</button>
            </div>
          </form>
        </div>
      )}

      {/* Add Highlight Modal */}
      {highlightModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleAddHighlight} className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">New Highlight</h3>
            <input
              required
              value={highlightTitle}
              onChange={(e) => setHighlightTitle(e.target.value)}
              maxLength={20}
              placeholder="Highlight title (e.g., Travel, Studio)"
              className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setHighlightModalOpen(false)} className="px-4 py-2 text-xs text-neutral-500">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold">Add Highlight</button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-3xl font-semibold">Edit Profile</h2>
              <button onClick={() => setEditOpen(false)} className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="flex flex-wrap gap-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  Avatar
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        setEditAvatar(await uploadPhotoToCloudinary(f, 'starkar/avatars'));
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'Avatar upload failed.');
                      }
                    }}
                  />
                </label>
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  Cover Banner
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      try {
                        setEditCover(await uploadPhotoToCloudinary(f, 'starkar/photos'));
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : 'Cover upload failed.');
                      }
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">Display Name</label>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={60}
                    placeholder="Display Name"
                    className="w-full h-10 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-500 mb-1">Username (Unique)</label>
                  <input
                    value={editUsername}
                    onChange={(e) => {
                      setEditUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''));
                      setEditUsernameError('');
                    }}
                    maxLength={30}
                    placeholder="username"
                    className={`w-full h-10 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border text-sm font-mono ${
                      editUsernameError
                        ? 'border-red-500 focus:outline-none'
                        : 'border-neutral-200 dark:border-neutral-800 focus:border-[#C9A24B] focus:outline-none'
                    }`}
                  />
                  {editUsernameError && (
                    <p className="text-[11px] text-red-500 mt-1 font-medium">{editUsernameError}</p>
                  )}
                </div>
              </div>

              <div>
                <textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  maxLength={240}
                  rows={3}
                  placeholder="Bio"
                  className="w-full p-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm resize-none"
                />
                <button
                  type="button"
                  onClick={handleGenerateAiBio}
                  disabled={aiBioBusy}
                  className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-[#C9A24B] hover:underline"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiBioBusy ? 'Generating bios...' : 'AI Bio Generator'}
                </button>
                {aiBios.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {aiBios.map((b, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => { setEditBio(b); setAiBios([]); }}
                        className="w-full text-left text-xs p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:border-[#C9A24B]"
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  maxLength={80}
                  placeholder="Location"
                  className="h-10 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                />
                <input
                  value={editWebsite}
                  onChange={(e) => setEditWebsite(e.target.value)}
                  maxLength={200}
                  placeholder="Website URL"
                  className="h-10 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                />
              </div>

              <input
                value={editMusic}
                onChange={(e) => setEditMusic(e.target.value)}
                maxLength={80}
                placeholder="Profile Song / Theme Track"
                className="w-full h-10 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
              />

              {/* #7 Free Multiple Links in Bio Editor */}
              <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <p className="text-xs font-semibold">Multiple Links in Bio (Free)</p>
                {editBioLinks.map((lnk) => (
                  <div key={lnk.id} className="flex items-center justify-between gap-2 text-xs bg-neutral-50 dark:bg-[#18181D] px-3 py-2 rounded-lg">
                    <span className="truncate font-medium">{lnk.label}: <span className="text-neutral-500 font-normal">{lnk.url}</span></span>
                    <button
                      type="button"
                      onClick={() => setEditBioLinks((prev) => prev.filter((item) => item.id !== lnk.id))}
                      className="text-red-500 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <div className="grid grid-cols-[110px_1fr_auto] gap-2">
                  <select
                    value={newLinkLabel}
                    onChange={(e) => setNewLinkLabel(e.target.value)}
                    className="h-9 px-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                  >
                    <option value="YouTube">YouTube</option>
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Telegram">Telegram</option>
                    <option value="Instagram">Instagram</option>
                    <option value="Website">Website</option>
                  </select>
                  <input
                    value={newLinkUrl}
                    onChange={(e) => setNewLinkUrl(e.target.value)}
                    placeholder="https://..."
                    className="h-9 px-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newLinkUrl.trim() || editBioLinks.length >= 10) return;
                      setEditBioLinks((prev) => [
                        ...prev,
                        { id: `lnk_${Date.now()}`, label: newLinkLabel, url: newLinkUrl.trim() },
                      ]);
                      setNewLinkUrl('');
                    }}
                    className="h-9 px-3 rounded-lg bg-[#C9A24B] text-[#09090B] text-xs font-semibold"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Optional Payout UPI QR & ID for Monetization */}
              <div className="p-3.5 rounded-xl border border-dashed border-[#C9A24B]/40 bg-[#C9A24B]/[0.04] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-[#C9A24B]" />
                      Payout UPI QR & ID (Optional)
                    </p>
                    <p className="text-[10px] text-neutral-500">Kept private — visible only to you and Admin for monetization payouts.</p>
                  </div>
                  {editPayoutQr && (
                    <img src={editPayoutQr} alt="Payout QR" className="w-11 h-11 rounded-lg object-cover border border-[#C9A24B]/40 shrink-0" />
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#18181D] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#C9A24B]">
                    <QrCode className="w-3.5 h-3.5 text-[#C9A24B]" />
                    {editPayoutQr ? 'Replace QR' : 'Upload UPI QR'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        try {
                          setEditPayoutQr(await uploadPhotoToCloudinary(f, 'starkar/qr'));
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'QR upload failed.');
                        }
                      }}
                    />
                  </label>
                  <input
                    value={editPayoutUpi}
                    onChange={(e) => setEditPayoutUpi(e.target.value)}
                    maxLength={100}
                    placeholder="yourname@upi"
                    className="h-9 px-3 rounded-lg bg-white dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between text-xs p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 cursor-pointer">
                <span>Private Account</span>
                <input type="checkbox" checked={editPrivate} onChange={(e) => setEditPrivate(e.target.checked)} className="accent-[#C9A24B]" />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditOpen(false)} className="px-4 py-2 text-xs text-neutral-500">Cancel</button>
                <button type="submit" disabled={editSaving} className="px-5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60">
                  <Check className="w-4 h-4" />
                  {editSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Followers / Following List Modal */}
      {followListMode && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setFollowListMode(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm max-h-[80vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold capitalize">
                {followListMode}
              </h2>
              <button onClick={() => setFollowListMode(null)} className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            {followListLoading ? (
              <p className="py-8 text-center text-xs text-neutral-500">Loading {followListMode}...</p>
            ) : followListUsers.length === 0 ? (
              <p className="py-8 text-center text-xs text-neutral-500">
                No {followListMode} yet.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {followListUsers.map((person) => (
                  <button
                    key={person.uid}
                    onClick={() => {
                      setFollowListMode(null);
                      if (person.uid === myProfile?.uid) {
                        onNavigate?.('profile');
                      } else {
                        onStartMessage(person.uid, person.displayName);
                      }
                    }}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-[#18181D] rounded-lg px-1 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={person.avatarUrl} name={person.displayName} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <p className="text-xs font-semibold truncate">{person.displayName}</p>
                          {person.isGoldenStar && <GoldenStarBadge verifiedIdentity={person.identityVerified} />}
                        </div>
                        <p className="text-[11px] text-neutral-500 truncate">@{person.username}</p>
                      </div>
                    </div>
                    <MessageSquare className="w-4 h-4 text-[#C9A24B] shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* #1 Profile Visitors Modal */}
      {visitorsOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setVisitorsOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm max-h-[80vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">Profile Visitors</h2>
              <button onClick={() => setVisitorsOpen(false)} className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            {visitors.length === 0 ? (
              <p className="py-8 text-center text-xs text-neutral-500">
                No visitors logged yet. Anyone who opens your profile will appear here with visit count.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {visitors.map((v) => (
                  <div key={v.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar src={v.viewerAvatarUrl} name={v.viewerDisplayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold truncate">{v.viewerDisplayName}</p>
                        <p className="text-[11px] text-neutral-500 truncate">@{v.viewerUsername}</p>
                      </div>
                    </div>
                    <span className={`text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md ${
                      v.visitCount > 1 ? 'bg-[#C9A24B]/15 text-[#A98230] dark:text-[#E7C97A] font-semibold' : 'text-neutral-500'
                    }`}>
                      {v.visitCount}×
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {fullscreenTarget && (
        <FullscreenMediaModal
          initialReel={fullscreenTarget.reel || null}
          initialPost={fullscreenTarget.post || null}
          onDeleted={(kind, id) => {
            if (kind === 'reel') {
              setUserReels((prev) => prev.filter((r) => r.id !== id));
              setSavedReels((prev) => prev.filter((r) => r.id !== id));
            } else {
              setUserPosts((prev) => prev.filter((p) => p.id !== id));
              setSavedPosts((prev) => prev.filter((p) => p.id !== id));
              setRepostedPosts((prev) => prev.filter((p) => p.id !== id));
            }
          }}
          onClose={() => setFullscreenTarget(null)}
        />
      )}

      {toast && (
        <div className="fixed bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg bg-neutral-900 dark:bg-[#18181D] border border-[#C9A24B]/40 text-xs text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
