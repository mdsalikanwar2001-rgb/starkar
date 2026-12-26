import React, { useEffect, useState } from 'react';
import {
  Eye,
  Heart,
  Loader2,
  MessageCircle,
  Music2,
  Pause,
  Play,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../lib/firebase';
import { formatCompactNumber, formatRelativeTime, isVideoMedia } from '../lib/media';
import { recordUniqueView } from '../lib/views';
import type { CommentItem, Post, Reel } from '../lib/types';
import { Avatar, GoldenStarBadge } from './BrandMark';
import { LikesViewsModal } from './LikesViewsModal';
import { ReelMediaPlayer } from './ReelMediaPlayer';
import { ShareSheetModal } from './ShareSheetModal';

export type FullscreenLookup = {
  kind: 'reel' | 'post';
  entityId: string;
  fallbackMediaUrl?: string;
  fallbackMediaType?: 'image' | 'video';
  fallbackAuthorUsername?: string;
  fallbackCaption?: string;
};

interface FullscreenMediaModalProps {
  initialReel?: Reel | null;
  initialPost?: Post | null;
  lookup?: FullscreenLookup | null;
  onViewProfile?: (uid: string) => void;
  onDeleted?: (kind: 'reel' | 'post', id: string) => void;
  onClose: () => void;
}

export function FullscreenMediaModal({
  initialReel = null,
  initialPost = null,
  lookup = null,
  onViewProfile,
  onDeleted,
  onClose,
}: FullscreenMediaModalProps) {
  const { profile, privateData, updatePrivatePrefs } = useAuth();
  const [reel, setReel] = useState<Reel | null>(initialReel);
  const [post, setPost] = useState<Post | null>(initialPost);
  const [loading, setLoading] = useState(Boolean(lookup && !initialReel && !initialPost));

  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [speed, setSpeed] = useState<1 | 1.5 | 2>(1);
  const [progress, setProgress] = useState(0);

  const [isLiked, setIsLiked] = useState(false);
  const [likesOpen, setLikesOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2400);
  };

  // Fetch live entity if opened via lookup (e.g., from DM shared card)
  useEffect(() => {
    if (initialReel || initialPost || !lookup) return;
    let cancelled = false;
    setLoading(true);
    const col = lookup.kind === 'reel' ? 'reels' : 'posts';
    getDoc(doc(db, col, lookup.entityId))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          if (lookup.kind === 'reel') {
            setReel({ id: snap.id, ...(snap.data() as Omit<Reel, 'id'>) });
          } else {
            setPost({ id: snap.id, ...(snap.data() as Omit<Post, 'id'>) });
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialReel, initialPost, lookup]);

  const activeKind: 'reel' | 'post' = reel ? 'reel' : post ? 'post' : lookup?.kind || 'reel';
  const activeId = reel?.id || post?.id || lookup?.entityId || '';

  // Record view & check like status
  useEffect(() => {
    if (!profile || !activeId) return;
    const col = activeKind === 'reel' ? 'reels' : 'posts';
    void recordUniqueView(col, activeId, profile);
    getDoc(doc(db, col, activeId, 'likes', profile.uid))
      .then((snap) => setIsLiked(snap.exists()))
      .catch(() => {});
  }, [profile, activeId, activeKind]);

  // Comments listener when comments sheet opens
  useEffect(() => {
    if (!commentsOpen || !activeId) return;
    const col = activeKind === 'reel' ? 'reels' : 'posts';
    const q = query(collection(db, col, activeId, 'comments'), orderBy('createdAt', 'asc'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      },
      () => {},
    );
    return unsub;
  }, [commentsOpen, activeId, activeKind]);

  const handleToggleLike = async () => {
    if (!profile || !activeId) return;
    const col = activeKind === 'reel' ? 'reels' : 'posts';
    const ref = doc(db, col, activeId, 'likes', profile.uid);
    const parentRef = doc(db, col, activeId);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await deleteDoc(ref);
        await updateDoc(parentRef, { likesCount: increment(-1), updatedAt: serverTimestamp() }).catch(() => {});
        setIsLiked(false);
        if (reel) setReel((r) => (r ? { ...r, likesCount: Math.max(0, (r.likesCount || 0) - 1) } : r));
        if (post) setPost((p) => (p ? { ...p, likesCount: Math.max(0, (p.likesCount || 0) - 1) } : p));
      } else {
        await setDoc(ref, { userId: profile.uid, createdAt: serverTimestamp() });
        await updateDoc(parentRef, { likesCount: increment(1), updatedAt: serverTimestamp() }).catch(() => {});
        setIsLiked(true);
        if (reel) setReel((r) => (r ? { ...r, likesCount: (r.likesCount || 0) + 1 } : r));
        if (post) setPost((p) => (p ? { ...p, likesCount: (p.likesCount || 0) + 1 } : p));
      }
    } catch {
      showToast('Unable to update like.');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activeId || !commentInput.trim()) return;
    const col = activeKind === 'reel' ? 'reels' : 'posts';
    const text = commentInput.trim().slice(0, 500);
    setCommentInput('');
    try {
      await addDoc(collection(db, col, activeId, 'comments'), {
        authorId: profile.uid,
        authorUsername: profile.username,
        authorDisplayName: profile.displayName,
        authorIsGoldenStar: Boolean(profile.isGoldenStar),
        text,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, col, activeId), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      if (reel) setReel((r) => (r ? { ...r, commentsCount: (r.commentsCount || 0) + 1 } : r));
      if (post) setPost((p) => (p ? { ...p, commentsCount: (p.commentsCount || 0) + 1 } : p));
    } catch {
      showToast('Unable to post comment.');
    }
  };

  const handleToggleSave = async () => {
    if (!activeId) return;
    if (activeKind === 'reel') {
      const current = privateData?.savedReelIds || [];
      const exists = current.includes(activeId);
      const next = exists ? current.filter((id) => id !== activeId) : [activeId, ...current].slice(0, 200);
      await updatePrivatePrefs({ savedReelIds: next });
      showToast(exists ? 'Removed from saved' : 'Reel saved!');
    } else {
      const current = privateData?.savedPostIds || [];
      const exists = current.includes(activeId);
      await updatePrivatePrefs({
        savedPostIds: (exists ? arrayRemove(activeId) : arrayUnion(activeId)) as unknown as string[],
      });
      await updateDoc(doc(db, 'posts', activeId), {
        savesCount: increment(exists ? -1 : 1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      showToast(exists ? 'Removed from saved' : 'Post saved!');
    }
  };

  const handleDelete = async () => {
    if (!profile || !activeId) return;
    const ownerId = reel?.authorId || post?.authorId;
    if (ownerId !== profile.uid) return;
    const col = activeKind === 'reel' ? 'reels' : 'posts';
    try {
      await deleteDoc(doc(db, col, activeId));
      onDeleted?.(activeKind, activeId);
      onClose();
    } catch {
      showToast('Unable to delete item.');
    }
  };

  const mediaUrl =
    reel?.mediaUrl || post?.mediaUrls?.[0] || lookup?.fallbackMediaUrl || '';
  const mediaType: 'image' | 'video' = reel
    ? isVideoMedia(reel.mediaUrl, reel.mediaType)
      ? 'video'
      : 'image'
    : post
      ? isVideoMedia(post.mediaUrls?.[0], post.postType)
        ? 'video'
        : 'image'
      : isVideoMedia(lookup?.fallbackMediaUrl, lookup?.fallbackMediaType)
        ? 'video'
        : 'image';
  const coverUrl = reel?.coverUrl;
  const authorId = reel?.authorId || post?.authorId || '';
  const authorUsername =
    reel?.authorUsername || post?.authorUsername || lookup?.fallbackAuthorUsername || 'creator';
  const authorDisplayName =
    reel?.authorDisplayName || post?.authorDisplayName || authorUsername;
  const authorAvatarUrl = reel?.authorAvatarUrl || post?.authorAvatarUrl;
  const authorGolden = reel?.authorIsGoldenStar || post?.authorIsGoldenStar;
  const caption = reel?.caption || post?.caption || lookup?.fallbackCaption || '';
  const likesCount = reel?.likesCount ?? post?.likesCount ?? 0;
  const viewsCount = reel?.viewsCount ?? post?.viewsCount ?? 0;
  const commentsCount = reel?.commentsCount ?? post?.commentsCount ?? 0;
  const isOwner = Boolean(profile?.uid && authorId === profile.uid);
  const isSaved =
    activeKind === 'reel'
      ? (privateData?.savedReelIds || []).includes(activeId)
      : (privateData?.savedPostIds || []).includes(activeId);

  return (
    <div className="fixed inset-0 z-[80] bg-black text-white flex flex-col">
      {toast && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-40 px-4 py-1.5 rounded-full bg-neutral-900 border border-[#C9A24B]/40 text-xs font-medium shadow-xl">
          {toast}
        </div>
      )}

      {/* Top Header */}
      <div className="absolute top-0 inset-x-0 z-20 px-4 py-3.5 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between">
        <button
          onClick={() => {
            if (authorId && onViewProfile) {
              onClose();
              onViewProfile(authorId);
            }
          }}
          className="flex items-center gap-2.5 min-w-0 text-left"
        >
          <Avatar src={authorAvatarUrl} name={authorDisplayName} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold truncate">@{authorUsername}</span>
              {authorGolden && <GoldenStarBadge />}
            </div>
            {(reel?.createdAt || post?.createdAt) && (
              <p className="text-[11px] text-neutral-300">
                {formatRelativeTime(reel?.createdAt || post?.createdAt)}
              </p>
            )}
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {(activeKind === 'reel' || mediaType === 'video') && (
            <button
              onClick={() => setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))}
              className="px-2.5 h-8 rounded-full bg-black/50 border border-white/25 text-xs font-bold"
            >
              {speed}x
            </button>
          )}
          {isOwner && (
            <button
              onClick={() => void handleDelete()}
              aria-label="Delete"
              className="w-9 h-9 rounded-full bg-black/50 text-red-400 flex items-center justify-center hover:bg-red-500/20"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={onClose}
            aria-label="Close player"
            className="w-9 h-9 rounded-full bg-black/55 border border-white/20 flex items-center justify-center hover:bg-white/15"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Media Area */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden bg-black">
        {loading ? (
          <Loader2 className="w-8 h-8 animate-spin text-[#C9A24B]" />
        ) : mediaUrl ? (
          activeKind === 'reel' || mediaType === 'video' || Boolean(reel?.audioUrl || reel?.audioTrack) ? (
            <ReelMediaPlayer
              mediaUrl={mediaUrl}
              coverUrl={coverUrl}
              mediaType={mediaType}
              audioUrl={reel?.audioUrl}
              audioTrack={reel?.audioTrack}
              audioTrackId={reel?.audioTrackId}
              durationSeconds={reel?.durationSeconds}
              playbackRate={speed}
              isActive
              isPaused={isPaused}
              isMuted={isMuted}
              onChangeMuted={setIsMuted}
              onTapSurface={() => setIsPaused((p) => !p)}
              onDoubleTapSurface={() => {
                if (!isLiked) void handleToggleLike();
              }}
              onProgress={(pct) => {
                if (pct >= 0) setProgress(pct);
              }}
              soundButtonClassName="absolute top-16 right-4 z-20 w-10 h-10 rounded-full bg-black/60 border border-white/25 flex items-center justify-center"
            />
          ) : (
            <img
              src={mediaUrl}
              alt={caption || 'Media'}
              referrerPolicy="no-referrer"
              className="max-w-full max-h-full object-contain"
            />
          )
        ) : (
          <div className="max-w-md px-6 text-center">
            <p className="font-display text-2xl leading-relaxed">{caption || 'Text post'}</p>
          </div>
        )}

        {isPaused && (activeKind === 'reel' || mediaType === 'video') && (
          <button
            onClick={() => setIsPaused(false)}
            className="absolute inset-0 z-10 flex items-center justify-center bg-black/25"
            aria-label="Resume"
          >
            <span className="w-16 h-16 rounded-full bg-black/65 border border-white/30 flex items-center justify-center">
              <Play className="w-7 h-7 fill-white text-white ml-0.5" />
            </span>
          </button>
        )}

        {/* Right Actions Overlay */}
        <div className="absolute right-3 bottom-24 z-20 flex flex-col items-center gap-4">
          <div className="flex flex-col items-center gap-0.5">
            <button onClick={() => void handleToggleLike()} className="p-1" aria-label="Like">
              <Heart className={`w-7 h-7 drop-shadow ${isLiked ? 'text-[#E7C97A] fill-[#E7C97A]' : 'text-white'}`} />
            </button>
            <button
              onClick={() => setLikesOpen(true)}
              className="text-[11px] font-semibold hover:text-[#E7C97A] tabular-nums"
              title="View likes and views"
            >
              Like · {formatCompactNumber(likesCount)}
            </button>
          </div>

          <button
            onClick={() => setCommentsOpen(true)}
            className="flex flex-col items-center gap-0.5"
            aria-label="Comments"
          >
            <MessageCircle className="w-7 h-7 drop-shadow" />
            <span className="text-[11px] font-semibold tabular-nums">{formatCompactNumber(commentsCount)}</span>
          </button>

          <button
            onClick={() => setShareOpen(true)}
            className="flex flex-col items-center gap-0.5"
            aria-label="Share"
          >
            <Share2 className="w-6 h-6 drop-shadow" />
            <span className="text-[10px]">Share</span>
          </button>

          <button
            onClick={() => setLikesOpen(true)}
            className="flex flex-col items-center gap-0.5"
            aria-label="Views"
          >
            <Eye className="w-5 h-5 text-[#E7C97A]" />
            <span className="text-[10px] tabular-nums">{formatCompactNumber(viewsCount)}</span>
          </button>
        </div>

        {/* Bottom Caption & Controls */}
        <div className="absolute left-4 right-20 bottom-6 z-20 space-y-2 pointer-events-none">
          {caption && <p className="text-sm text-white/95 line-clamp-3 leading-snug">{caption}</p>}
          <div className="flex items-center gap-3 text-xs text-[#E7C97A] pointer-events-auto">
            {(activeKind === 'reel' || mediaType === 'video') && (
              <button
                onClick={() => setIsPaused((p) => !p)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 border border-white/20 text-white text-[11px]"
              >
                {isPaused ? <Play className="w-3 h-3 fill-white" /> : <Pause className="w-3 h-3" />}
                {isPaused ? 'Play' : 'Pause'}
              </button>
            )}
            {reel?.audioTrack && (
              <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                <Music2 className="w-3.5 h-3.5 shrink-0" />
                {reel.audioTrack}
              </span>
            )}
          </div>
        </div>

        {(activeKind === 'reel' || mediaType === 'video') && (
          <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/20 z-20">
            <div className="h-full bg-[#E7C97A] transition-all duration-150" style={{ width: `${progress}%` }} />
          </div>
        )}
      </div>

      {/* Likes & Views Modal */}
      {likesOpen && activeId && (
        <LikesViewsModal
          entityType={activeKind === 'reel' ? 'reels' : 'posts'}
          entityId={activeId}
          likesCount={likesCount}
          viewsCount={viewsCount}
          onViewProfile={(uid) => {
            setLikesOpen(false);
            onClose();
            onViewProfile?.(uid);
          }}
          onClose={() => setLikesOpen(false)}
        />
      )}

      {/* Comments Drawer */}
      {commentsOpen && (
        <div className="fixed inset-0 z-[85] bg-black/70 flex items-end justify-center" onClick={() => setCommentsOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg h-[70vh] rounded-t-3xl bg-[#16171B] text-white flex flex-col border-t border-white/15"
          >
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Comments ({comments.length})</h3>
              <button onClick={() => setCommentsOpen(false)} className="p-1 rounded-full hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3">
              {comments.length === 0 ? (
                <p className="text-center text-xs text-neutral-400 py-10">No comments yet.</p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="space-y-0.5">
                    <span className="text-xs font-semibold text-[#E7C97A]">@{c.authorUsername}</span>
                    <p className="text-xs text-neutral-200">{c.text}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleAddComment} className="p-3 border-t border-white/10 flex items-center gap-2">
              <input
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Write a comment..."
                className="flex-1 h-10 px-4 rounded-full bg-[#24262D] text-xs text-white focus:outline-none"
              />
              <button type="submit" className="w-10 h-10 rounded-full gold-gradient-bg text-[#09090B] flex items-center justify-center">
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Share Sheet */}
      {shareOpen && activeId && (
        <ShareSheetModal
          item={{
            kind: activeKind,
            id: activeId,
            authorUsername,
            caption,
            mediaUrl,
            coverUrl,
            mediaType,
          }}
          isSaved={isSaved}
          onToggleSave={handleToggleSave}
          onShared={(msg) => showToast(msg)}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
