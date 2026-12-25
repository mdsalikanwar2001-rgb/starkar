import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Download,
  Edit2,
  FolderPlus,
  Heart,
  History,
  Languages,
  MapPin,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Plus,
  Repeat2,
  Send,
  Square,
  ThumbsDown,
  Trash2,
  Volume2,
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
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { formatCompactNumber } from '../lib/media';
import { recordUniqueView } from '../lib/views';
import type { CommentItem, Reel } from '../lib/types';
import { Avatar, GoldenStarBadge } from './BrandMark';
import { ShareSheetModal } from './ShareSheetModal';

interface ReelsViewProps {
  onOpenComposer: (mode: 'reel') => void;
  onViewProfile: (uid: string) => void;
  onBack?: () => void;
}

const DEFAULT_FOLDERS = ['Comedy', 'Cricket', 'Shayari', 'Favorites'];

const DUB_LANGS = [
  { code: 'en', label: 'English', speech: 'en-US' },
  { code: 'hi', label: 'Hindi', speech: 'hi-IN' },
  { code: 'ta', label: 'Tamil', speech: 'ta-IN' },
  { code: 'te', label: 'Telugu', speech: 'te-IN' },
  { code: 'bn', label: 'Bengali', speech: 'bn-IN' },
  { code: 'mr', label: 'Marathi', speech: 'mr-IN' },
  { code: 'ur', label: 'Urdu', speech: 'ur-PK' },
  { code: 'es', label: 'Spanish', speech: 'es-ES' },
  { code: 'ar', label: 'Arabic', speech: 'ar-SA' },
];

export function ReelsView({ onOpenComposer, onViewProfile, onBack }: ReelsViewProps) {
  const { profile, privateData, updatePrivatePrefs } = useAuth();
  const [reels, setReels] = useState<Reel[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [dislikedIds, setDislikedIds] = useState<Set<string>>(new Set());
  const checkedReactionsRef = useRef<Set<string>>(new Set());
  const togglingReactionsRef = useRef<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.5 | 2>(1);
  const [progress, setProgress] = useState(10);

  // Comments + Voice Note + Edit Comment state
  const [commentInput, setCommentInput] = useState('');
  const [commentsOpenReel, setCommentsOpenReel] = useState<Reel | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // History, Folder Save, AI Dub, More sheets
  const [showHistorySheet, setShowHistorySheet] = useState(false);
  const [folderSheetReel, setFolderSheetReel] = useState<Reel | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [dubReel, setDubReel] = useState<Reel | null>(null);
  const [dubTargetLang, setDubTargetLang] = useState('en');
  const [dubBusy, setDubBusy] = useState(false);
  const [dubResult, setDubResult] = useState<{ dubbedScript: string; voiceStyle: string } | null>(null);
  const [moreReel, setMoreReel] = useState<Reel | null>(null);
  const [shareReel, setShareReel] = useState<Reel | null>(null);
  const [toast, setToast] = useState('');
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  useEffect(() => {
    const q = query(
      collection(db, 'reels'),
      where('status', '==', 'published'),
      orderBy('createdAt', 'desc'),
      limit(25),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setReels(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) })));
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reels'),
    );
    return unsub;
  }, []);

  // Hydrate existing likes/dislikes once per reel ID for the current user
  useEffect(() => {
    if (!profile || reels.length === 0) return;
    const unchecked = reels.filter((r) => !checkedReactionsRef.current.has(r.id));
    if (unchecked.length === 0) return;
    unchecked.forEach((r) => checkedReactionsRef.current.add(r.id));

    Promise.all(
      unchecked.map(async (r) => {
        try {
          const [likeSnap, dislikeSnap] = await Promise.all([
            getDoc(doc(db, 'reels', r.id, 'likes', profile.uid)),
            getDoc(doc(db, 'reels', r.id, 'dislikes', profile.uid)),
          ]);
          return { id: r.id, liked: likeSnap.exists(), disliked: dislikeSnap.exists() };
        } catch {
          return { id: r.id, liked: false, disliked: false };
        }
      }),
    ).then((results) => {
      const likesFound = results.filter((x) => x.liked).map((x) => x.id);
      const dislikesFound = results.filter((x) => x.disliked).map((x) => x.id);
      if (likesFound.length > 0) {
        setLikedIds((prev) => {
          const merged = new Set(prev);
          likesFound.forEach((id) => merged.add(id));
          return merged;
        });
      }
      if (dislikesFound.length > 0) {
        setDislikedIds((prev) => {
          const merged = new Set(prev);
          dislikesFound.forEach((id) => merged.add(id));
          return merged;
        });
      }
    });
  }, [profile, reels]);

  useEffect(() => {
    if (!profile) return;
    getDocs(query(collection(db, 'follows'), where('followerId', '==', profile.uid)))
      .then((snap) => {
        const next = new Set<string>();
        snap.docs.forEach((d) => next.add((d.data() as { followingId: string }).followingId));
        setFollowingIds(next);
      })
      .catch(() => {});
  }, [profile]);

  // Playback progress animation respecting Pause (#8) and 2x Speed (#17)
  useEffect(() => {
    if (reels.length === 0 || isPaused) return;
    const timer = window.setInterval(() => {
      setProgress((prev) => (prev >= 100 ? 0 : prev + 1.4 * playbackSpeed));
    }, 200);
    return () => window.clearInterval(timer);
  }, [activeIndex, reels.length, isPaused, playbackSpeed]);

  // Reset progress & record Reels History (#9) when switching active reel
  const activeReel = reels[activeIndex] || null;
  useEffect(() => {
    if (!activeReel || !profile) return;
    setProgress(4);
    setIsPaused(false);
    void recordUniqueView('reels', activeReel.id, profile);
    const prev = privateData?.watchedReelIds || [];
    if (prev[0] !== activeReel.id) {
      const updated = [activeReel.id, ...prev.filter((id) => id !== activeReel.id)].slice(0, 100);
      void updatePrivatePrefs({ watchedReelIds: updated });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeReel?.id, profile?.uid]);

  // Comments listener
  useEffect(() => {
    if (!commentsOpenReel) {
      setComments([]);
      return;
    }
    const q = query(
      collection(db, 'reels', commentsOpenReel.id, 'comments'),
      orderBy('createdAt', 'asc'),
      limit(60),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      },
      () => {},
    );
    return unsub;
  }, [commentsOpenReel]);

  const savedReelIds = useMemo(
    () => new Set(privateData?.savedReelIds || []),
    [privateData?.savedReelIds],
  );
  const repostedReelIds = useMemo(
    () => new Set(privateData?.repostedReelIds || []),
    [privateData?.repostedReelIds],
  );
  const savedFolders = useMemo(() => {
    const existing = privateData?.savedReelFolders || [];
    const names = new Set(existing.map((f) => f.name));
    const merged = [...existing];
    for (const def of DEFAULT_FOLDERS) {
      if (!names.has(def)) merged.push({ name: def, reelIds: [] });
    }
    return merged;
  }, [privateData?.savedReelFolders]);

  const watchedReels = useMemo(() => {
    const ids = privateData?.watchedReelIds || [];
    const map = new Map(reels.map((r) => [r.id, r]));
    return ids.map((id) => map.get(id)).filter(Boolean) as Reel[];
  }, [privateData?.watchedReelIds, reels]);

  const handleToggleLike = async (reel: Reel) => {
    if (!profile) return;
    const lockKey = `like:${reel.id}`;
    if (togglingReactionsRef.current.has(lockKey)) return;
    togglingReactionsRef.current.add(lockKey);

    const prevLiked = likedIds.has(reel.id);
    const optimistic = new Set(likedIds);
    if (prevLiked) optimistic.delete(reel.id);
    else optimistic.add(reel.id);
    setLikedIds(optimistic);

    const ref = doc(db, 'reels', reel.id, 'likes', profile.uid);
    let stepOp = OperationType.WRITE;
    let stepPath = `reels/${reel.id}/likes/${profile.uid}`;

    try {
      const existingLike = await getDoc(ref);
      if (existingLike.exists()) {
        stepOp = OperationType.DELETE;
        await deleteDoc(ref);
        if ((reel.likesCount || 0) > 0) {
          stepOp = OperationType.UPDATE;
          stepPath = `reels/${reel.id}`;
          await updateDoc(doc(db, 'reels', reel.id), { likesCount: increment(-1), updatedAt: serverTimestamp() });
        }
        setLikedIds((curr) => {
          const synced = new Set(curr);
          synced.delete(reel.id);
          return synced;
        });
      } else {
        stepOp = OperationType.CREATE;
        await setDoc(ref, { userId: profile.uid, createdAt: serverTimestamp() });
        stepOp = OperationType.UPDATE;
        stepPath = `reels/${reel.id}`;
        await updateDoc(doc(db, 'reels', reel.id), { likesCount: increment(1), updatedAt: serverTimestamp() });
        setLikedIds((curr) => {
          const synced = new Set(curr);
          synced.add(reel.id);
          return synced;
        });
      }
    } catch (err) {
      setLikedIds((curr) => {
        const reverted = new Set(curr);
        if (prevLiked) reverted.add(reel.id);
        else reverted.delete(reel.id);
        return reverted;
      });
      handleFirestoreError(err, stepOp, stepPath);
    } finally {
      togglingReactionsRef.current.delete(lockKey);
    }
  };

  // #3 Dislike Button
  const handleToggleDislike = async (reel: Reel) => {
    if (!profile) return;
    const lockKey = `dislike:${reel.id}`;
    if (togglingReactionsRef.current.has(lockKey)) return;
    togglingReactionsRef.current.add(lockKey);

    const prevDisliked = dislikedIds.has(reel.id);
    const optimistic = new Set(dislikedIds);
    if (prevDisliked) optimistic.delete(reel.id);
    else optimistic.add(reel.id);
    setDislikedIds(optimistic);

    try {
      const ref = doc(db, 'reels', reel.id, 'dislikes', profile.uid);
      const existingDislike = await getDoc(ref);
      if (existingDislike.exists()) {
        await deleteDoc(ref);
        if ((reel.dislikesCount || 0) > 0) {
          await updateDoc(doc(db, 'reels', reel.id), { dislikesCount: increment(-1), updatedAt: serverTimestamp() });
        }
        setDislikedIds((curr) => {
          const synced = new Set(curr);
          synced.delete(reel.id);
          return synced;
        });
      } else {
        await setDoc(ref, { userId: profile.uid, createdAt: serverTimestamp() });
        await updateDoc(doc(db, 'reels', reel.id), { dislikesCount: increment(1), updatedAt: serverTimestamp() });
        setDislikedIds((curr) => {
          const synced = new Set(curr);
          synced.add(reel.id);
          return synced;
        });
        showToast('Feedback saved — Disliked');
      }
    } catch {
      setDislikedIds((curr) => {
        const reverted = new Set(curr);
        if (prevDisliked) reverted.add(reel.id);
        else reverted.delete(reel.id);
        return reverted;
      });
      showToast('Unable to save dislike.');
    } finally {
      togglingReactionsRef.current.delete(lockKey);
    }
  };

  // #4 Download Reel cleanly without any watermark overlay
  const handleDownloadClean = async (reel: Reel) => {
    try {
      const link = document.createElement('a');
      if (reel.mediaUrl.startsWith('data:')) {
        link.href = reel.mediaUrl;
        link.download = `starkar_reel_${reel.id}.jpg`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        showToast('Clean Reel downloaded (no watermark)!');
      } else {
        const res = await fetch(reel.mediaUrl);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        link.href = url;
        link.download = `starkar_reel_${reel.id}.jpg`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        showToast('Clean Reel downloaded (no watermark)!');
      }
    } catch {
      showToast('Direct download blocked by source host.');
    }
  };

  // #10 Follow / Unfollow with Unfollow Notification
  const handleToggleFollow = async (targetUid: string) => {
    if (!profile || profile.uid === targetUid) return;
    const followDocId = `${profile.uid}_${targetUid}`;
    const isFollowing = followingIds.has(targetUid);
    const next = new Set(followingIds);
    if (isFollowing) next.delete(targetUid);
    else next.add(targetUid);
    setFollowingIds(next);

    try {
      if (isFollowing) {
        await deleteDoc(doc(db, 'follows', followDocId));
        await updateDoc(doc(db, 'profiles', targetUid), { followersCount: increment(-1), updatedAt: serverTimestamp() });
        await updateDoc(doc(db, 'profiles', profile.uid), { followingCount: increment(-1), updatedAt: serverTimestamp() });
        await addDoc(collection(db, 'notifications'), {
          recipientId: targetUid,
          actorId: profile.uid,
          actorName: profile.displayName,
          type: 'unfollow',
          entityId: profile.uid,
          message: `${profile.displayName} unfollowed you.`,
          isRead: false,
          createdAt: serverTimestamp(),
        });
        showToast('Unfollowed');
      } else {
        await setDoc(doc(db, 'follows', followDocId), {
          followerId: profile.uid,
          followingId: targetUid,
          status: 'active',
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'profiles', targetUid), { followersCount: increment(1), updatedAt: serverTimestamp() });
        await updateDoc(doc(db, 'profiles', profile.uid), { followingCount: increment(1), updatedAt: serverTimestamp() });
        await addDoc(collection(db, 'notifications'), {
          recipientId: targetUid,
          actorId: profile.uid,
          actorName: profile.displayName,
          type: 'follow',
          entityId: profile.uid,
          message: `${profile.displayName} started following you.`,
          isRead: false,
          createdAt: serverTimestamp(),
        });
        showToast('Following creator');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'follows');
    }
  };

  // #18 Save Reel into Folder (Comedy, Cricket, Shayari, etc.)
  const handleSaveToFolder = async (reelId: string, folderName: string) => {
    const cleanName = folderName.trim().slice(0, 24);
    if (!cleanName) return;
    const folders = [...savedFolders];
    const idx = folders.findIndex((f) => f.name.toLowerCase() === cleanName.toLowerCase());
    let added = true;
    if (idx >= 0) {
      const exists = folders[idx].reelIds.includes(reelId);
      folders[idx] = {
        ...folders[idx],
        reelIds: exists
          ? folders[idx].reelIds.filter((id) => id !== reelId)
          : [reelId, ...folders[idx].reelIds].slice(0, 80),
      };
      added = !exists;
    } else if (folders.length < 15) {
      folders.push({ name: cleanName, reelIds: [reelId] });
    }
    const flatIds = Array.from(new Set([...(privateData?.savedReelIds || []), reelId])).slice(0, 200);
    await updatePrivatePrefs({
      savedReelFolders: folders.slice(0, 15),
      savedReelIds: added ? flatIds : (privateData?.savedReelIds || []),
    });
    setNewFolderName('');
    showToast(added ? `Saved in "${cleanName}"` : `Removed from "${cleanName}"`);
  };

  const handleToggleRepostReel = async (reel: Reel) => {
    const current = privateData?.repostedReelIds || [];
    const exists = current.includes(reel.id);
    const next = exists ? current.filter((id) => id !== reel.id) : [reel.id, ...current].slice(0, 200);
    await updatePrivatePrefs({ repostedReelIds: next });
    await updateDoc(doc(db, 'reels', reel.id), {
      sharesCount: increment(exists ? -1 : 1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    showToast(exists ? 'Repost removed' : 'Reposted to your profile');
  };

  const handleShareReel = (reel: Reel) => {
    updateDoc(doc(db, 'reels', reel.id), {
      sharesCount: increment(1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    navigator.clipboard?.writeText(`${window.location.origin}/?reel=${reel.id}`).catch(() => {});
    showToast('Reel link copied');
  };

  const handleAddComment = async (e: React.FormEvent, targetReel: Reel | null) => {
    e.preventDefault();
    if (!profile || !targetReel || !commentInput.trim()) return;
    const text = commentInput.trim().slice(0, 500);
    setCommentInput('');
    try {
      await addDoc(collection(db, 'reels', targetReel.id, 'comments'), {
        authorId: profile.uid,
        authorUsername: profile.username,
        authorDisplayName: profile.displayName,
        authorIsGoldenStar: Boolean(profile.isGoldenStar),
        text,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'reels', targetReel.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      showToast('Comment posted');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `reels/${targetReel.id}/comments`);
    }
  };

  // #6 Edit Comment
  const handleSaveEditedComment = async (commentId: string) => {
    if (!commentsOpenReel || !editingCommentText.trim()) return;
    try {
      await updateDoc(doc(db, 'reels', commentsOpenReel.id, 'comments', commentId), {
        text: editingCommentText.trim().slice(0, 500),
        isEdited: true,
      });
      setEditingCommentId(null);
      setEditingCommentText('');
      showToast('Comment updated');
    } catch {
      showToast('Unable to edit comment.');
    }
  };

  // #13 Voice Note Comment (MediaRecorder -> base64 <= 160KB)
  const handleToggleVoiceRecord = async () => {
    if (!commentsOpenReel || !profile) return;
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (blob.size > 130000) {
          showToast('Voice note too long — keep it under ~8 seconds.');
          return;
        }
        const reader = new FileReader();
        reader.onloadend = async () => {
          const dataUrl = String(reader.result || '');
          if (!dataUrl || dataUrl.length > 175000) {
            showToast('Voice note too large to save.');
            return;
          }
          await addDoc(collection(db, 'reels', commentsOpenReel.id, 'comments'), {
            authorId: profile.uid,
            authorUsername: profile.username,
            authorDisplayName: profile.displayName,
            authorIsGoldenStar: Boolean(profile.isGoldenStar),
            text: 'Voice note comment',
            voiceNoteUrl: dataUrl,
            createdAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'reels', commentsOpenReel.id), {
            commentsCount: increment(1),
            updatedAt: serverTimestamp(),
          });
          showToast('Voice note comment posted!');
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      showToast('Recording voice note… Tap Stop to send.');
      window.setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
          setIsRecording(false);
        }
      }, 9000);
    } catch {
      showToast('Microphone access denied or unavailable.');
    }
  };

  // #19 AI Voice Dubbing (Gemini translation + browser SpeechSynthesis preview)
  const handleGenerateDub = async () => {
    if (!dubReel) return;
    setDubBusy(true);
    setDubResult(null);
    try {
      const res = await fetch('/api/ai/dub', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script: dubReel.caption || 'Welcome to my STARKAR Reel! Thanks for watching.',
          targetLang: dubTargetLang,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI Dubbing unavailable');
      setDubResult(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate AI dub.');
    } finally {
      setDubBusy(false);
    }
  };

  const handleSpeakDub = () => {
    if (!dubResult?.dubbedScript || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      showToast('Browser speech synthesis unavailable.');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(dubResult.dubbedScript);
    const cfg = DUB_LANGS.find((l) => l.code === dubTargetLang);
    utter.lang = cfg?.speech || 'en-US';
    window.speechSynthesis.speak(utter);
    showToast(`Playing AI dub in ${cfg?.label || 'English'}`);
  };

  const handleDeleteReel = async (reel: Reel) => {
    try {
      await deleteDoc(doc(db, 'reels', reel.id));
      await updateDoc(doc(db, 'profiles', reel.authorId), {
        reelsCount: increment(-1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      setMoreReel(null);
      showToast('Reel deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete reel.');
    }
  };

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el || el.clientHeight === 0) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx !== activeIndex && idx >= 0 && idx < reels.length) {
      setActiveIndex(idx);
    }
  };

  const jumpToReel = (reelId: string) => {
    const idx = reels.findIndex((r) => r.id === reelId);
    if (idx >= 0 && containerRef.current) {
      containerRef.current.scrollTo({ top: idx * containerRef.current.clientHeight, behavior: 'smooth' });
      setActiveIndex(idx);
      setShowHistorySheet(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-md mx-auto h-[82vh] sm:my-4 rounded-none sm:rounded-3xl bg-neutral-900 animate-pulse" />
    );
  }

  if (reels.length === 0) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-4xl font-semibold">STARKAR Reels</h1>
        <p className="text-sm text-neutral-500">
          No reels published yet. Create your first vertical reel with audio, hashtags, and location.
        </p>
        <button
          onClick={() => onOpenComposer('reel')}
          className="px-6 py-3 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Create First Reel
        </button>
      </div>
    );
  }

  return (
    <div className="relative max-w-[440px] mx-auto h-[calc(100vh-8rem)] sm:h-[86vh] sm:my-4 bg-[#050507] sm:rounded-[28px] overflow-hidden shadow-2xl border border-neutral-800/70">
      {toast && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-black/85 text-white border border-white/15 text-[11px] font-medium whitespace-nowrap">
          {toast}
        </div>
      )}

      {/* Top Overlay Header with 2x Speed (#17), History (#9), and + */}
      <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-3 py-3 bg-gradient-to-b from-black/75 to-transparent text-white">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button onClick={onBack} aria-label="Back" className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-white/10">
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <span className="text-sm font-semibold truncate">
            {activeReel?.hashtags?.[0] ? `#${activeReel.hashtags[0]}` : activeReel?.location || 'Reels'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setPlaybackSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))}
            title="Playback speed"
            className={`px-2.5 h-8 rounded-full text-[11px] font-bold border transition-colors ${
              playbackSpeed > 1
                ? 'bg-[#C9A24B] text-[#09090B] border-[#C9A24B]'
                : 'bg-black/40 text-white border-white/25'
            }`}
          >
            {playbackSpeed}x
          </button>
          <button
            onClick={() => setShowHistorySheet(true)}
            aria-label="Watched reels history"
            title="Watch History"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15"
          >
            <History className="w-4 h-4" />
          </button>
          <button
            onClick={() => onOpenComposer('reel')}
            aria-label="Create new reel"
            className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Vertical Snap Feed */}
      <div ref={containerRef} onScroll={handleScroll} className="h-full overflow-y-scroll snap-y snap-mandatory no-scrollbar">
        {reels.map((reel, idx) => {
          const liked = likedIds.has(reel.id);
          const disliked = dislikedIds.has(reel.id);
          const saved = savedReelIds.has(reel.id);
          const reposted = repostedReelIds.has(reel.id);
          const isOwner = profile?.uid === reel.authorId;
          const isFollowing = followingIds.has(reel.authorId);

          return (
            <div key={reel.id} className="relative h-full w-full snap-start snap-always overflow-hidden bg-black">
              <img
                src={reel.mediaUrl}
                alt={reel.caption}
                referrerPolicy="no-referrer"
                onClick={() => {
                  const now = Date.now();
                  if (lastTapRef.current && lastTapRef.current.id === reel.id && now - lastTapRef.current.time < 280) {
                    if (tapTimerRef.current) {
                      window.clearTimeout(tapTimerRef.current);
                      tapTimerRef.current = null;
                    }
                    lastTapRef.current = null;
                    setHeartBurstId(reel.id);
                    window.setTimeout(() => setHeartBurstId((cur) => (cur === reel.id ? null : cur)), 750);
                    if (!liked) {
                      void handleToggleLike(reel);
                    }
                    return;
                  }
                  lastTapRef.current = { id: reel.id, time: now };
                  tapTimerRef.current = window.setTimeout(() => {
                    setIsPaused((p) => !p);
                    tapTimerRef.current = null;
                  }, 260);
                }}
                className="w-full h-full object-cover cursor-pointer select-none"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-black/35 pointer-events-none" />

              {heartBurstId === reel.id && (
                <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                  <Heart className="w-24 h-24 text-[#E7C97A] fill-[#E7C97A] drop-shadow-2xl animate-ping" />
                </div>
              )}

              {/* Proper Center Pause Indicator (#8) */}
              {isPaused && idx === activeIndex && (
                <button
                  onClick={() => setIsPaused(false)}
                  aria-label="Resume Reel"
                  className="absolute inset-0 z-10 flex items-center justify-center bg-black/25"
                >
                  <div className="w-16 h-16 rounded-full bg-black/65 border border-white/30 flex items-center justify-center">
                    <Play className="w-7 h-7 text-white fill-white ml-0.5" />
                  </div>
                </button>
              )}

              {/* Right Action Stack */}
              <div className="absolute right-2.5 bottom-24 z-10 flex flex-col items-center gap-3 text-white">
                <button onClick={() => handleToggleLike(reel)} className="flex flex-col items-center gap-0.5">
                  <Heart className={`w-6 h-6 drop-shadow ${liked ? 'text-[#E7C97A] fill-[#E7C97A]' : ''}`} />
                  {!privateData?.hideLikeCounts && (
                    <span className="text-[10px] font-semibold tabular-nums">{formatCompactNumber(reel.likesCount)}</span>
                  )}
                </button>

                {/* #3 Dislike Button */}
                <button onClick={() => handleToggleDislike(reel)} className="flex flex-col items-center gap-0.5" title="Dislike">
                  <ThumbsDown className={`w-5 h-5 drop-shadow ${disliked ? 'text-red-400 fill-red-400' : ''}`} />
                  <span className="text-[10px] tabular-nums">{formatCompactNumber(reel.dislikesCount || 0)}</span>
                </button>

                <button onClick={() => setCommentsOpenReel(reel)} className="flex flex-col items-center gap-0.5">
                  <MessageCircle className="w-6 h-6 drop-shadow" />
                  <span className="text-[10px] font-semibold tabular-nums">{formatCompactNumber(reel.commentsCount)}</span>
                </button>

                <button onClick={() => handleToggleRepostReel(reel)} className="flex flex-col items-center gap-0.5">
                  <Repeat2 className={`w-6 h-6 drop-shadow ${reposted ? 'text-[#E7C97A]' : ''}`} />
                  <span className="text-[10px] font-semibold tabular-nums">{formatCompactNumber(reel.sharesCount)}</span>
                </button>

                {/* Paper-plane Share Sheet button */}
                <button
                  onClick={() => setShareReel(reel)}
                  className="flex flex-col items-center gap-0.5"
                  aria-label="Share reel"
                  title="Share reel"
                >
                  <Send className="w-5 h-5 drop-shadow -rotate-12" />
                </button>

                {/* #4 Clean Watermark-free Download */}
                <button onClick={() => handleDownloadClean(reel)} aria-label="Download without watermark" title="Download (No Watermark)">
                  <Download className="w-5 h-5 drop-shadow" />
                </button>

                {/* #18 Save into Folder */}
                <button onClick={() => setFolderSheetReel(reel)} aria-label="Save to folder" title="Save to Folder">
                  <Bookmark className={`w-5 h-5 drop-shadow ${saved ? 'text-[#E7C97A] fill-[#E7C97A]' : ''}`} />
                </button>

                {/* #19 AI Voice Dub */}
                <button
                  onClick={() => {
                    setDubReel(reel);
                    setDubResult(null);
                  }}
                  aria-label="AI Voice Dub"
                  title="AI Voice Dub"
                >
                  <Languages className="w-5 h-5 text-[#E7C97A] drop-shadow" />
                </button>

                <button onClick={() => setMoreReel(reel)} aria-label="More options">
                  <MoreHorizontal className="w-5 h-5 drop-shadow" />
                </button>
              </div>

              {/* Bottom Info + Follow + Explicit Pause/Play Button */}
              <div className="absolute left-4 right-14 bottom-20 z-10 text-white space-y-2">
                <div className="flex items-center gap-2">
                  <button onClick={() => onViewProfile(reel.authorId)} className="flex items-center gap-2 min-w-0">
                    <Avatar src={reel.authorAvatarUrl} name={reel.authorDisplayName} size="sm" />
                    <span className="text-sm font-semibold truncate">{reel.authorUsername}</span>
                    {reel.authorIsGoldenStar && <GoldenStarBadge />}
                  </button>
                  {!isOwner && (
                    <button
                      onClick={() => handleToggleFollow(reel.authorId)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                        isFollowing ? 'bg-white/20 border-white/40' : 'border-white/80 hover:bg-white/15'
                      }`}
                    >
                      {isFollowing ? 'Following' : 'Follow'}
                    </button>
                  )}
                </div>

                {reel.caption && <p className="text-xs leading-relaxed text-neutral-100 line-clamp-2">{reel.caption}</p>}

                <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[#E7C97A]">
                  <button
                    onClick={() => setIsPaused((p) => !p)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/55 border border-white/20 text-white text-[10px] font-medium"
                  >
                    {isPaused ? <Play className="w-3 h-3 fill-white" /> : <Pause className="w-3 h-3" />}
                    {isPaused ? 'Paused' : 'Pause'}
                  </button>
                  {reel.audioTrack && (
                    <span className="inline-flex items-center gap-1 truncate max-w-[160px]">
                      <Music2 className="w-3 h-3 shrink-0" />
                      {reel.audioTrack}
                    </span>
                  )}
                  {reel.location && (
                    <span className="inline-flex items-center gap-1 text-neutral-300">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {reel.location}
                    </span>
                  )}
                </div>
              </div>

              {/* Progress bar */}
              <div className="absolute bottom-[62px] inset-x-0 h-[2px] bg-white/20 z-20">
                <div className="h-full bg-[#E7C97A] transition-all duration-150" style={{ width: idx === activeIndex ? `${progress}%` : '0%' }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Pinned Bottom Comment Bar */}
      <form
        onSubmit={(e) => handleAddComment(e, activeReel)}
        className="absolute bottom-0 inset-x-0 z-20 px-3 py-2.5 bg-[#0A0B0E]/95 border-t border-white/10"
      >
        <div className="flex items-center gap-2 px-3.5 h-10 rounded-full bg-[#1B1D22]">
          <input
            value={commentInput}
            onChange={(e) => setCommentInput(e.target.value)}
            placeholder="Add comment..."
            maxLength={500}
            className="flex-1 bg-transparent text-xs text-white placeholder:text-neutral-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (activeReel) setCommentsOpenReel(activeReel);
            }}
            title="Voice note comment"
            className="text-neutral-300 hover:text-[#E7C97A]"
          >
            <Mic className="w-4 h-4" />
          </button>
          {commentInput.trim() && (
            <button type="submit" className="text-xs font-semibold text-[#E7C97A]">
              Post
            </button>
          )}
        </div>
      </form>

      {/* Comments Sheet with Edit (#6) + Voice Note (#13) */}
      {commentsOpenReel && (
        <div className="absolute inset-0 z-40 bg-black/65 flex items-end">
          <div className="w-full h-[72%] rounded-t-3xl bg-[#16171B] text-white flex flex-col border-t border-white/10">
            <div className="px-5 py-3.5 flex items-center justify-between border-b border-white/10">
              <h3 className="text-sm font-semibold">Comments ({comments.length})</h3>
              <button onClick={() => setCommentsOpenReel(null)} className="p-1 rounded-full hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3.5">
              {comments.length === 0 ? (
                <p className="text-center text-xs text-neutral-400 py-10">No comments yet. Send text or a voice note!</p>
              ) : (
                comments.map((c) => {
                  const isMine = c.authorId === profile?.uid;
                  const editing = editingCommentId === c.id;
                  return (
                    <div key={c.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">@{c.authorUsername}</span>
                          {c.authorIsGoldenStar && <GoldenStarBadge />}
                          {c.isEdited && <span className="text-[10px] text-neutral-400">(Edited)</span>}
                        </div>
                        {isMine && !c.voiceNoteUrl && !editing && (
                          <button
                            onClick={() => {
                              setEditingCommentId(c.id);
                              setEditingCommentText(c.text);
                            }}
                            className="text-neutral-400 hover:text-[#E7C97A]"
                            title="Edit comment"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {editing ? (
                        <div className="flex items-center gap-2">
                          <input
                            value={editingCommentText}
                            onChange={(e) => setEditingCommentText(e.target.value)}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#24262D] text-xs"
                          />
                          <button onClick={() => handleSaveEditedComment(c.id)} className="text-[11px] font-semibold text-[#E7C97A]">
                            Save
                          </button>
                          <button onClick={() => setEditingCommentId(null)} className="text-[11px] text-neutral-400">
                            Cancel
                          </button>
                        </div>
                      ) : c.voiceNoteUrl ? (
                        <audio controls src={c.voiceNoteUrl} className="w-full h-9 mt-1" />
                      ) : (
                        <p className="text-xs text-neutral-200">{c.text}</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <form onSubmit={(e) => handleAddComment(e, commentsOpenReel)} className="p-3 border-t border-white/10 flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleVoiceRecord}
                title={isRecording ? 'Stop & send voice note' : 'Record voice note comment'}
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  isRecording ? 'bg-red-500 text-white animate-pulse' : 'bg-[#24262D] text-[#E7C97A]'
                }`}
              >
                {isRecording ? <Square className="w-4 h-4 fill-white" /> : <Mic className="w-4 h-4" />}
              </button>
              <input
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Write a comment..."
                className="flex-1 h-10 px-4 rounded-full bg-[#24262D] text-xs text-white focus:outline-none"
              />
              <button type="submit" className="px-4 h-10 rounded-full gold-gradient-bg text-[#09090B] text-xs font-semibold">
                Post
              </button>
            </form>
          </div>
        </div>
      )}

      {/* #9 Watched Reels History Sheet */}
      {showHistorySheet && (
        <div className="absolute inset-0 z-40 bg-black/70 flex items-end">
          <div className="w-full max-h-[75%] rounded-t-3xl bg-[#16171B] text-white p-5 space-y-4 overflow-y-auto border-t border-white/10">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Reels Watch History ({watchedReels.length})</h3>
              <button onClick={() => setShowHistorySheet(false)} className="p-1 rounded-full hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            {watchedReels.length === 0 ? (
              <p className="py-10 text-center text-xs text-neutral-400">Reels you watch will appear here automatically.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {watchedReels.map((r) => (
                  <button key={r.id} onClick={() => jumpToReel(r.id)} className="aspect-[3/4] rounded-xl overflow-hidden bg-black relative">
                    <img src={r.mediaUrl} alt={r.caption} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    <div className="absolute bottom-1 left-1 right-1 text-[10px] text-white truncate bg-black/60 px-1.5 py-0.5 rounded">
                      @{r.authorUsername}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* #18 Save Reels Folder Sheet */}
      {folderSheetReel && (
        <div className="absolute inset-0 z-40 bg-black/70 flex items-end">
          <div className="w-full max-h-[72%] rounded-t-3xl bg-[#16171B] text-white p-5 space-y-4 overflow-y-auto border-t border-white/10">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Save Reel to Folder</h3>
              <button onClick={() => setFolderSheetReel(null)} className="p-1 rounded-full hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {savedFolders.map((folder) => {
                const inside = folder.reelIds.includes(folderSheetReel.id);
                return (
                  <button
                    key={folder.name}
                    onClick={() => handleSaveToFolder(folderSheetReel.id, folder.name)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      inside ? 'border-[#C9A24B] bg-[#C9A24B]/15' : 'border-white/10 bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    <p className="text-xs font-semibold">{folder.name}</p>
                    <p className="text-[10px] text-neutral-400 tabular-nums mt-0.5">
                      {folder.reelIds.length} saved {inside ? '· Saved' : ''}
                    </p>
                  </button>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveToFolder(folderSheetReel.id, newFolderName);
              }}
              className="flex gap-2 pt-1"
            >
              <input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                maxLength={24}
                placeholder="New folder (e.g. Travel, Quotes)"
                className="flex-1 h-10 px-3 rounded-xl bg-[#24262D] text-xs focus:outline-none"
              />
              <button type="submit" className="px-3.5 h-10 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1">
                <FolderPlus className="w-4 h-4" /> Add
              </button>
            </form>
          </div>
        </div>
      )}

      {/* #19 AI Voice Dubbing Sheet */}
      {dubReel && (
        <div className="absolute inset-0 z-40 bg-black/75 flex items-end">
          <div className="w-full max-h-[78%] rounded-t-3xl bg-[#16171B] text-white p-5 space-y-4 overflow-y-auto border-t border-white/10">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Languages className="w-5 h-5 text-[#E7C97A]" />
                <h3 className="text-sm font-semibold">AI Voice Dubbing</h3>
              </div>
              <button onClick={() => setDubReel(null)} className="p-1 rounded-full hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              Translate this Reel script into any language with Gemini AI and hear a live voice dub preview. (Full vocal-clone video re-encoding requires a dedicated GPU voice-cloning server.)
            </p>
            <div className="flex gap-2">
              <select
                value={dubTargetLang}
                onChange={(e) => setDubTargetLang(e.target.value)}
                className="flex-1 h-10 px-3 rounded-xl bg-[#24262D] text-xs"
              >
                {DUB_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>{l.label}</option>
                ))}
              </select>
              <button
                onClick={handleGenerateDub}
                disabled={dubBusy}
                className="px-4 h-10 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold"
              >
                {dubBusy ? 'Dubbing…' : 'Generate Dub'}
              </button>
            </div>
            {dubResult && (
              <div className="p-4 rounded-2xl bg-[#22232A] border border-[#C9A24B]/30 space-y-3">
                <p className="text-xs leading-relaxed text-white">{dubResult.dubbedScript}</p>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-neutral-400">Style: {dubResult.voiceStyle}</span>
                  <button
                    onClick={handleSpeakDub}
                    className="px-3.5 py-1.5 rounded-lg bg-[#C9A24B] text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> Play AI Voice
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* More Options Sheet */}
      {moreReel && (
        <div className="absolute inset-0 z-40 bg-black/65 flex items-end">
          <div className="w-full rounded-t-3xl bg-[#16171B] text-white p-5 space-y-2 border-t border-white/10">
            <button onClick={() => { setShareReel(moreReel); setMoreReel(null); }} className="w-full py-3 rounded-xl bg-white/5 text-sm font-medium hover:bg-white/10">
              Share to friends / WhatsApp / Story
            </button>
            <button onClick={() => { handleShareReel(moreReel); setMoreReel(null); }} className="w-full py-3 rounded-xl bg-white/5 text-sm font-medium hover:bg-white/10">
              Copy Reel link
            </button>
            <button onClick={() => { handleDownloadClean(moreReel); setMoreReel(null); }} className="w-full py-3 rounded-xl bg-white/5 text-sm font-medium hover:bg-white/10">
              Download without watermark
            </button>
            <button onClick={() => { onViewProfile(moreReel.authorId); setMoreReel(null); }} className="w-full py-3 rounded-xl bg-white/5 text-sm font-medium hover:bg-white/10">
              View creator profile
            </button>
            {profile?.uid === moreReel.authorId && (
              <button onClick={() => handleDeleteReel(moreReel)} className="w-full py-3 rounded-xl bg-red-500/15 text-red-400 text-sm font-medium flex items-center justify-center gap-2">
                <Trash2 className="w-4 h-4" /> Delete Reel
              </button>
            )}
            <button onClick={() => setMoreReel(null)} className="w-full py-2.5 text-xs text-neutral-400">Cancel</button>
          </div>
        </div>
      )}

      {/* Share Sheet Modal */}
      {shareReel && (
        <ShareSheetModal
          item={{
            kind: 'reel',
            id: shareReel.id,
            authorUsername: shareReel.authorUsername,
            caption: shareReel.caption,
            mediaUrl: shareReel.mediaUrl,
            coverUrl: shareReel.coverUrl,
            mediaType: shareReel.mediaType,
          }}
          isReposted={repostedReelIds.has(shareReel.id)}
          onToggleRepost={() => handleToggleRepostReel(shareReel)}
          onDownload={() => handleDownloadClean(shareReel)}
          onShared={(msg) => showToast(msg)}
          onClose={() => setShareReel(null)}
        />
      )}
    </div>
  );
}
