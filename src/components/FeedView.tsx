import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Edit2,
  Eye,
  Film,
  Flag,
  Heart,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Megaphone,
  MessageCircle,
  Music2,
  Play,
  Plus,
  Repeat2,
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
import { formatCompactNumber, formatRelativeTime, isVideoMedia } from '../lib/media';
import { recordUniqueStoryView, recordUniqueView } from '../lib/views';
import type { CommentItem, Post, PublicProfile, Reel, Story, StoryReactionUser } from '../lib/types';
import { Avatar, GoldenStarBadge } from './BrandMark';
import { FullscreenMediaModal } from './FullscreenMediaModal';
import { LikesViewsModal } from './LikesViewsModal';
import { ReelMediaPlayer } from './ReelMediaPlayer';
import { ShareSheetModal } from './ShareSheetModal';

const STORY_EMOJIS = ['🔥', '😍', '👏', '😂', '😮', '❤️'] as const;

type HomeFeedEntry =
  | { kind: 'post'; id: string; sortTime: number; score: number; post: Post }
  | { kind: 'reel'; id: string; sortTime: number; score: number; reel: Reel };

interface FeedViewProps {
  onOpenComposer: (mode?: 'post' | 'story' | 'reel') => void;
  onViewProfile: (uid: string) => void;
}

export function FeedView({ onOpenComposer, onViewProfile }: FeedViewProps) {
  const { profile, privateData, updatePrivatePrefs, t } = useAuth();
  const [tab, setTab] = useState<'recommended' | 'following' | 'trending'>('recommended');
  const [posts, setPosts] = useState<Post[]>([]);
  const [reels, setReels] = useState<Reel[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [suggested, setSuggested] = useState<PublicProfile[]>([]);
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [likedReelIds, setLikedReelIds] = useState<Set<string>>(new Set());
  const [likedStoryIds, setLikedStoryIds] = useState<Set<string>>(new Set());
  const checkedPostLikesRef = useRef<Set<string>>(new Set());
  const checkedReelLikesRef = useRef<Set<string>>(new Set());
  const viewedFeedIdsRef = useRef<Set<string>>(new Set());
  const togglingPostLikesRef = useRef<Set<string>>(new Set());
  const togglingReelLikesRef = useRef<Set<string>>(new Set());
  const [heartBurstKey, setHeartBurstKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [activeStory, setActiveStory] = useState<Story | null>(null);
  const [showStoryInsights, setShowStoryInsights] = useState(false);
  const [storyViewers, setStoryViewers] = useState<StoryReactionUser[]>([]);
  const [storyLikers, setStoryLikers] = useState<StoryReactionUser[]>([]);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [storyProgress, setStoryProgress] = useState(0);
  const [storyMuted, setStoryMuted] = useState(false);
  const [storyReplyText, setStoryReplyText] = useState('');
  const [storyReplySending, setStoryReplySending] = useState(false);
  const [storyReplyFocused, setStoryReplyFocused] = useState(false);
  const storyTouchStartYRef = useRef<number | null>(null);

  const [playingFeedReelId, setPlayingFeedReelId] = useState<string | null>(null);
  const [feedMuted, setFeedMuted] = useState(false);
  const [likesViewsTarget, setLikesViewsTarget] = useState<{
    entityType: 'posts' | 'reels';
    entityId: string;
    likesCount: number;
    viewsCount: number;
  } | null>(null);
  const [fullscreenTarget, setFullscreenTarget] = useState<{ reel?: Reel; post?: Post } | null>(null);

  const [activePostForComments, setActivePostForComments] = useState<Post | null>(null);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [reportTarget, setReportTarget] = useState<Post | null>(null);
  const [reportReason, setReportReason] = useState('Harassment or spam');
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [shareReel, setShareReel] = useState<Reel | null>(null);
  const [announcementBanner, setAnnouncementBanner] = useState('');
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2600);
  };

  useEffect(() => {
    if (!profile) return;

    const postsQuery = query(
      collection(db, 'posts'),
      where('status', '==', 'published'),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const unsubPosts = onSnapshot(
      postsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }));
        setPosts(list);
        setLoading(false);

        // Hydrate which posts the current user already liked (once per post ID)
        const unchecked = list.filter((p) => !checkedPostLikesRef.current.has(p.id));
        if (unchecked.length > 0) {
          unchecked.forEach((p) => checkedPostLikesRef.current.add(p.id));
          Promise.all(
            unchecked.map(async (p) => {
              try {
                const likeSnap = await getDoc(doc(db, 'posts', p.id, 'likes', profile.uid));
                return likeSnap.exists() ? p.id : null;
              } catch {
                return null;
              }
            }),
          ).then((ids) => {
            const found = ids.filter(Boolean) as string[];
            if (found.length > 0) {
              setLikedPostIds((prev) => {
                const merged = new Set(prev);
                found.forEach((id) => merged.add(id));
                return merged;
              });
            }
          });
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'posts'),
    );

    const reelsQuery = query(
      collection(db, 'reels'),
      where('status', '==', 'published'),
      orderBy('createdAt', 'desc'),
      limit(20),
    );
    const unsubReels = onSnapshot(
      reelsQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) }));
        setReels(list);
        const unchecked = list.filter((r) => !checkedReelLikesRef.current.has(r.id));
        if (unchecked.length > 0) {
          unchecked.forEach((r) => checkedReelLikesRef.current.add(r.id));
          Promise.all(
            unchecked.map(async (r) => {
              try {
                const likeSnap = await getDoc(doc(db, 'reels', r.id, 'likes', profile.uid));
                return likeSnap.exists() ? r.id : null;
              } catch {
                return null;
              }
            }),
          ).then((ids) => {
            const found = ids.filter(Boolean) as string[];
            if (found.length > 0) {
              setLikedReelIds((prev) => {
                const merged = new Set(prev);
                found.forEach((id) => merged.add(id));
                return merged;
              });
            }
          });
        }
      },
      () => {},
    );

    const storiesQuery = query(
      collection(db, 'stories'),
      orderBy('createdAt', 'desc'),
      limit(20),
    );
    const unsubStories = onSnapshot(
      storiesQuery,
      (snap) => {
        const nowIso = new Date().toISOString();
        const active = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Story, 'id'>) }))
          .filter((s) => !s.expiresAt || s.expiresAt > nowIso);
        setStories(active);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'stories'),
    );

    // Load suggested creators and user's following list once
    getDocs(query(collection(db, 'profiles'), where('status', '==', 'active'), limit(12)))
      .then((snap) => {
        const list = snap.docs
          .map((d) => d.data() as PublicProfile)
          .filter((p) => p.uid !== profile.uid);
        setSuggested(list.slice(0, 5));
      })
      .catch(() => {});

    getDocs(query(collection(db, 'follows'), where('followerId', '==', profile.uid), limit(100)))
      .then((snap) => {
        setFollowingIds(snap.docs.map((d) => d.data().followingId as string));
      })
      .catch(() => {});

    getDoc(doc(db, 'app_settings', 'global'))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data() as { announcementBanner?: string };
          setAnnouncementBanner((data.announcementBanner || '').trim());
        }
      })
      .catch(() => {});

    // #12 Free Auto-Publish Scheduler: promote due scheduled posts automatically
    const checkScheduled = () => {
      const nowIso = new Date().toISOString().slice(0, 16);
      getDocs(
        query(
          collection(db, 'posts'),
          where('authorId', '==', profile.uid),
          where('status', '==', 'scheduled'),
          limit(10),
        ),
      )
        .then((snap) => {
          snap.docs.forEach((d) => {
            const p = d.data() as Post;
            if (p.scheduledFor && p.scheduledFor <= nowIso) {
              updateDoc(doc(db, 'posts', d.id), {
                status: 'published',
                updatedAt: serverTimestamp(),
              })
                .then(() => showToast('Scheduled post published automatically!'))
                .catch(() => {});
            }
          });
        })
        .catch(() => {});
    };
    checkScheduled();
    const schedTimer = window.setInterval(checkScheduled, 30000);

    return () => {
      unsubPosts();
      unsubReels();
      unsubStories();
      window.clearInterval(schedTimer);
    };
  }, [profile]);

  // #2 Story Screenshot Notification listener (PrintScreen / Cmd+Shift+3/4/5)
  useEffect(() => {
    if (!activeStory || !profile || activeStory.authorId === profile.uid) return;
    const notifyCapture = () => {
      addDoc(collection(db, 'notifications'), {
        recipientId: activeStory.authorId,
        actorId: profile.uid,
        actorName: profile.displayName,
        type: 'security',
        entityId: activeStory.id,
        message: `${profile.displayName} may have taken a screenshot of your story.`,
        isRead: false,
        createdAt: serverTimestamp(),
      }).catch(() => {});
      showToast('Story owner notified of screenshot attempt.');
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || (e.metaKey && e.shiftKey && ['3', '4', '5'].includes(e.key))) {
        notifyCapture();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeStory, profile]);

  // Listen to comments when comment drawer is open
  useEffect(() => {
    if (!activePostForComments) {
      setComments([]);
      return;
    }
    const q = query(
      collection(db, 'posts', activePostForComments.id, 'comments'),
      orderBy('createdAt', 'asc'),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `posts/${activePostForComments.id}/comments`),
    );
    return unsub;
  }, [activePostForComments]);

  const savedSet = new Set(privateData?.savedPostIds || []);

  const toMillis = (ts: { toMillis?: () => number } | null | undefined) =>
    ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;

  const visibleEntries: HomeFeedEntry[] = [
    ...posts
      .filter((p) => (tab === 'following' ? p.authorId === profile?.uid || followingIds.includes(p.authorId) : true))
      .map((p): HomeFeedEntry => ({
        kind: 'post',
        id: p.id,
        sortTime: toMillis(p.createdAt),
        score: (p.likesCount || 0) + (p.commentsCount || 0) * 2 + (p.viewsCount || 0) * 0.1,
        post: p,
      })),
    ...reels
      .filter((r) => (tab === 'following' ? r.authorId === profile?.uid || followingIds.includes(r.authorId) : true))
      .map((r): HomeFeedEntry => ({
        kind: 'reel',
        id: r.id,
        sortTime: toMillis(r.createdAt),
        score: (r.likesCount || 0) + (r.commentsCount || 0) * 2 + (r.viewsCount || 0) * 0.1,
        reel: r,
      })),
  ].sort((a, b) => (tab === 'trending' ? b.score - a.score : b.sortTime - a.sortTime));

  // Record unique view once per visible post/reel card in this session (deduped in Firestore too)
  const markFeedViewOnce = (kind: 'posts' | 'reels', entityId: string) => {
    if (!profile) return;
    const key = `${kind}:${entityId}`;
    if (viewedFeedIdsRef.current.has(key)) return;
    viewedFeedIdsRef.current.add(key);
    void recordUniqueView(kind, entityId, profile);
  };

  const triggerHeartBurst = (key: string) => {
    setHeartBurstKey(key);
    window.setTimeout(() => setHeartBurstKey((cur) => (cur === key ? null : cur)), 700);
  };

  const handleToggleReelLike = async (reel: Reel) => {
    if (!profile || togglingReelLikesRef.current.has(reel.id)) return;
    togglingReelLikesRef.current.add(reel.id);

    const prevLiked = likedReelIds.has(reel.id);
    const optimistic = new Set(likedReelIds);
    if (prevLiked) optimistic.delete(reel.id);
    else optimistic.add(reel.id);
    setLikedReelIds(optimistic);

    const likeRef = doc(db, 'reels', reel.id, 'likes', profile.uid);
    try {
      const existing = await getDoc(likeRef);
      if (existing.exists()) {
        await deleteDoc(likeRef);
        if ((reel.likesCount || 0) > 0) {
          await updateDoc(doc(db, 'reels', reel.id), {
            likesCount: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }
        setLikedReelIds((curr) => {
          const s = new Set(curr);
          s.delete(reel.id);
          return s;
        });
      } else {
        await setDoc(likeRef, { userId: profile.uid, createdAt: serverTimestamp() });
        await updateDoc(doc(db, 'reels', reel.id), {
          likesCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        setLikedReelIds((curr) => {
          const s = new Set(curr);
          s.add(reel.id);
          return s;
        });
      }
    } catch (err) {
      setLikedReelIds((curr) => {
        const s = new Set(curr);
        if (prevLiked) s.add(reel.id);
        else s.delete(reel.id);
        return s;
      });
      handleFirestoreError(err, OperationType.WRITE, `reels/${reel.id}/likes/${profile.uid}`);
    } finally {
      togglingReelLikesRef.current.delete(reel.id);
    }
  };

  const handleDownloadMedia = async (url: string, filename: string) => {
    try {
      const a = document.createElement('a');
      if (url.startsWith('data:')) {
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast('Downloaded!');
        return;
      }
      const res = await fetch(url);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
      showToast('Downloaded!');
    } catch {
      showToast('Download blocked by source host.');
    }
  };

  const handleToggleLike = async (post: Post) => {
    if (!profile) return;
    if (togglingPostLikesRef.current.has(post.id)) return;
    togglingPostLikesRef.current.add(post.id);

    const prevLiked = likedPostIds.has(post.id);
    const optimistic = new Set(likedPostIds);
    if (prevLiked) optimistic.delete(post.id);
    else optimistic.add(post.id);
    setLikedPostIds(optimistic);

    const likeRef = doc(db, 'posts', post.id, 'likes', profile.uid);
    const postRef = doc(db, 'posts', post.id);
    let stepPath = `posts/${post.id}/likes/${profile.uid}`;
    let stepOp = OperationType.WRITE;

    try {
      const existingLike = await getDoc(likeRef);
      const shouldRemove = existingLike.exists();

      if (shouldRemove) {
        stepOp = OperationType.DELETE;
        stepPath = `posts/${post.id}/likes/${profile.uid}`;
        await deleteDoc(likeRef);

        if ((post.likesCount || 0) > 0) {
          stepOp = OperationType.UPDATE;
          stepPath = `posts/${post.id}`;
          await updateDoc(postRef, {
            likesCount: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }

        setLikedPostIds((curr) => {
          const synced = new Set(curr);
          synced.delete(post.id);
          return synced;
        });
      } else {
        stepOp = OperationType.CREATE;
        stepPath = `posts/${post.id}/likes/${profile.uid}`;
        await setDoc(likeRef, { userId: profile.uid, createdAt: serverTimestamp() });

        stepOp = OperationType.UPDATE;
        stepPath = `posts/${post.id}`;
        await updateDoc(postRef, {
          likesCount: increment(1),
          updatedAt: serverTimestamp(),
        });

        setLikedPostIds((curr) => {
          const synced = new Set(curr);
          synced.add(post.id);
          return synced;
        });

        if (post.authorId !== profile.uid) {
          const safeActor = (profile.displayName || 'User').slice(0, 60);
          addDoc(collection(db, 'notifications'), {
            recipientId: post.authorId,
            actorId: profile.uid,
            actorName: safeActor,
            type: 'like',
            entityId: post.id,
            message: `${safeActor} liked your post.`.slice(0, 240),
            isRead: false,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    } catch (err) {
      // Revert optimistic UI state if Firestore rejects the write
      setLikedPostIds((curr) => {
        const reverted = new Set(curr);
        if (prevLiked) reverted.add(post.id);
        else reverted.delete(post.id);
        return reverted;
      });
      handleFirestoreError(err, stepOp, stepPath);
    } finally {
      togglingPostLikesRef.current.delete(post.id);
    }
  };

  const handleToggleSave = async (post: Post) => {
    if (!profile) return;
    const saved = savedSet.has(post.id);
    try {
      await updatePrivatePrefs({
        savedPostIds: (saved ? arrayRemove(post.id) : arrayUnion(post.id)) as unknown as string[],
      });
      await updateDoc(doc(db, 'posts', post.id), {
        savesCount: increment(saved ? -1 : 1),
        updatedAt: serverTimestamp(),
      });
      showToast(saved ? 'Removed from saved' : 'Saved to bookmarks');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleRepost = async (post: Post) => {
    if (!profile) return;
    const reposted = new Set(privateData?.repostedPostIds || []).has(post.id);
    try {
      await updatePrivatePrefs({
        repostedPostIds: (reposted ? arrayRemove(post.id) : arrayUnion(post.id)) as unknown as string[],
      });
      await updateDoc(doc(db, 'posts', post.id), {
        repostsCount: increment(reposted ? -1 : 1),
        updatedAt: serverTimestamp(),
      });
      showToast(reposted ? 'Removed from your Reposts' : 'Reposted to your profile!');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleDeletePost = async (post: Post) => {
    try {
      await deleteDoc(doc(db, 'posts', post.id));
      showToast('Post deleted');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activePostForComments || !commentText.trim()) return;
    const text = commentText.trim().slice(0, 500);
    setCommentText('');
    try {
      await addDoc(collection(db, 'posts', activePostForComments.id, 'comments'), {
        authorId: profile.uid,
        authorUsername: profile.username,
        authorDisplayName: profile.displayName,
        authorIsGoldenStar: Boolean(profile.isGoldenStar),
        text,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'posts', activePostForComments.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      if (activePostForComments.authorId !== profile.uid) {
        await addDoc(collection(db, 'notifications'), {
          recipientId: activePostForComments.authorId,
          actorId: profile.uid,
          actorName: profile.displayName,
          type: 'comment',
          entityId: activePostForComments.id,
          message: `${profile.displayName} commented: "${text.slice(0, 60)}"`,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `posts/${activePostForComments.id}/comments`);
    }
  };

  const handleSubmitReport = async () => {
    if (!profile || !reportTarget) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: profile.uid,
        targetType: 'post',
        targetId: reportTarget.id,
        reason: reportReason.slice(0, 80),
        details: reportTarget.caption.slice(0, 240),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportTarget(null);
      showToast('Report submitted for human moderation review.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'reports');
    }
  };

  const handleVoteStoryPoll = async (story: Story, optionIdx: number) => {
    if (!story.pollOptions) return;
    const updated = story.pollOptions.map((opt, idx) =>
      idx === optionIdx ? { ...opt, votes: (opt.votes || 0) + 1 } : opt,
    );
    try {
      await updateDoc(doc(db, 'stories', story.id), { pollOptions: updated });
      setActiveStory({ ...story, pollOptions: updated });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stories/${story.id}`);
    }
  };

  const handleSaveEditedComment = async (commentId: string) => {
    if (!activePostForComments || !editingCommentText.trim()) return;
    try {
      await updateDoc(doc(db, 'posts', activePostForComments.id, 'comments', commentId), {
        text: editingCommentText.trim().slice(0, 500),
        isEdited: true,
      });
      setEditingCommentId(null);
      setEditingCommentText('');
      showToast('Comment edited');
    } catch {
      showToast('Unable to edit comment.');
    }
  };

  // #15 Story Download Button
  const handleDownloadStory = (story: Story) => {
    try {
      const a = document.createElement('a');
      if (story.mediaUrl) {
        a.href = story.mediaUrl;
        a.download = `starkar_story_${story.id}.jpg`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast('Story downloaded!');
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 1280;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = story.bgTheme === 'gold' ? '#C9A24B' : '#0B0B0E';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = story.bgTheme === 'gold' ? '#09090B' : '#FFFFFF';
      ctx.font = 'bold 42px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(story.textContent || 'STARKAR Story', 360, 620, 620);
      a.href = canvas.toDataURL('image/png');
      a.download = `starkar_story_${story.id}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast('Story downloaded!');
    } catch {
      showToast('Unable to download story.');
    }
  };

  const openStoryAt = (story: Story) => {
    setActiveStory(story);
    setShowStoryInsights(false);
    setStoryProgress(0);
    setStoryReplyText('');
    if (profile) {
      void recordUniqueStoryView(story.id, profile).then((counted) => {
        if (counted) {
          setActiveStory((cur) =>
            cur && cur.id === story.id ? { ...cur, viewersCount: (cur.viewersCount || 0) + 1 } : cur,
          );
        }
      });
      getDoc(doc(db, 'stories', story.id, 'likes', profile.uid))
        .then((snap) => {
          if (snap.exists()) {
            setLikedStoryIds((prev) => new Set(prev).add(story.id));
          }
        })
        .catch(() => {});
    }
  };

  // Group Stories cleanly per user so each user has their own separate story section
  const storyGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        authorId: string;
        authorUsername: string;
        authorDisplayName: string;
        authorAvatarUrl?: string;
        closeFriendsOnly?: boolean;
        stories: Story[];
      }
    >();
    for (const s of stories) {
      const existing = map.get(s.authorId);
      if (existing) {
        existing.stories.push(s);
        if (s.closeFriendsOnly) existing.closeFriendsOnly = true;
      } else {
        map.set(s.authorId, {
          authorId: s.authorId,
          authorUsername: s.authorUsername,
          authorDisplayName: s.authorDisplayName,
          authorAvatarUrl: s.authorAvatarUrl,
          closeFriendsOnly: s.closeFriendsOnly,
          stories: [s],
        });
      }
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      stories: [...g.stories].reverse(),
    }));
  }, [stories]);

  const activeStoryGroup = useMemo(
    () => (activeStory ? storyGroups.find((g) => g.authorId === activeStory.authorId) || null : null),
    [activeStory, storyGroups],
  );
  const activeStoryGroupList = activeStoryGroup?.stories || (activeStory ? [activeStory] : []);
  const activeStoryIndex = activeStory
    ? activeStoryGroupList.findIndex((s) => s.id === activeStory.id)
    : -1;

  const handleStepStory = (dir: -1 | 1) => {
    if (activeStoryIndex < 0) return;
    const nextIdx = activeStoryIndex + dir;
    if (nextIdx >= 0 && nextIdx < activeStoryGroupList.length) {
      openStoryAt(activeStoryGroupList[nextIdx]);
    } else if (dir === 1) {
      setActiveStory(null);
      setShowStoryInsights(false);
    }
  };

  // Auto-advance Story according to chosen durationSeconds (5s..40s)
  useEffect(() => {
    if (!activeStory || showStoryInsights || storyReplyFocused || storyReplySending) return;
    const durationMs = Math.max(5, Math.min(60, activeStory.durationSeconds || 15)) * 1000;
    const stepMs = 150;
    const stepPct = (stepMs / durationMs) * 100;
    const timer = window.setInterval(() => {
      setStoryProgress((prev) => {
        if (prev + stepPct >= 100) {
          return 100;
        }
        return prev + stepPct;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [activeStory, showStoryInsights, storyReplyFocused, storyReplySending]);

  useEffect(() => {
    if (storyProgress >= 100 && activeStory) {
      handleStepStory(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storyProgress]);

  const handleSendStoryReply = async (e: React.FormEvent, story: Story) => {
    e.preventDefault();
    if (!profile || !storyReplyText.trim() || storyReplySending) return;
    const reply = storyReplyText.trim().slice(0, 500);
    setStoryReplySending(true);
    try {
      const convSnap = await getDocs(
        query(collection(db, 'conversations'), where('participantIds', 'array-contains', profile.uid), limit(40)),
      );
      const existing = convSnap.docs.find((d) => {
        const data = d.data() as { type?: string; participantIds?: string[] };
        return (
          data.type === 'direct' &&
          Array.isArray(data.participantIds) &&
          data.participantIds.length === 2 &&
          data.participantIds.includes(story.authorId)
        );
      });
      let convId = existing?.id;
      if (!convId) {
        const created = await addDoc(collection(db, 'conversations'), {
          type: 'direct',
          title: story.authorDisplayName.slice(0, 80),
          isLocked: false,
          isHidden: false,
          chatTheme: 'gold',
          disappearingHours: 0,
          participantIds: [profile.uid, story.authorId],
          createdBy: profile.uid,
          lastMessagePreview: `Story reply: ${reply}`.slice(0, 120),
          lastMessageSenderId: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        convId = created.id;
      }

      const storyMediaIsVideo = isVideoMedia(story.mediaUrl, story.storyType === 'video' ? 'video' : 'image');
      await addDoc(collection(db, 'conversations', convId, 'messages'), {
        senderId: profile.uid,
        senderName: profile.displayName,
        text: `Replied to story: ${reply}`,
        isEncrypted: false,
        messageType: 'text',
        isDeleted: false,
        ...(story.mediaUrl
          ? {
              sharedKind: 'post',
              sharedEntityId: story.id,
              sharedAuthorUsername: story.authorUsername,
              sharedCaption: (story.textContent || 'Story').slice(0, 140),
              sharedMediaUrl: story.mediaUrl,
              sharedMediaType: storyMediaIsVideo ? 'video' : 'image',
            }
          : {}),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'conversations', convId), {
        lastMessagePreview: `Replied to story: ${reply}`.slice(0, 120),
        lastMessageSenderId: profile.uid,
        updatedAt: serverTimestamp(),
      });
      if (story.authorId !== profile.uid) {
        await addDoc(collection(db, 'notifications'), {
          recipientId: story.authorId,
          actorId: profile.uid,
          actorName: (profile.displayName || 'User').slice(0, 60),
          type: 'story',
          entityId: story.id,
          message: `${profile.displayName} replied to your story: "${reply.slice(0, 60)}"`,
          isRead: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      setStoryReplyText('');
      setStoryReplyFocused(false);
      showToast('Reply sent to DM!');
    } catch {
      showToast('Unable to send story reply.');
    } finally {
      setStoryReplySending(false);
    }
  };

  const handleToggleSaveReel = async (reel: Reel) => {
    const current = privateData?.savedReelIds || [];
    const exists = current.includes(reel.id);
    const next = exists ? current.filter((id) => id !== reel.id) : [reel.id, ...current].slice(0, 200);
    await updatePrivatePrefs({ savedReelIds: next });
    showToast(exists ? 'Removed from saved' : 'Reel saved!');
  };

  const handleRepostReel = async (reel: Reel) => {
    const current = privateData?.repostedReelIds || [];
    const exists = current.includes(reel.id);
    const next = exists ? current.filter((id) => id !== reel.id) : [reel.id, ...current].slice(0, 200);
    await updatePrivatePrefs({ repostedReelIds: next });
    await updateDoc(doc(db, 'reels', reel.id), {
      sharesCount: increment(exists ? -1 : 1),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    showToast(exists ? 'Repost removed' : 'Reposted to your profile!');
  };

  const handleToggleStoryLike = async (story: Story) => {
    if (!profile) return;
    const alreadyLiked = likedStoryIds.has(story.id);
    const ref = doc(db, 'stories', story.id, 'likes', profile.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await deleteDoc(ref);
        if ((story.likesCount || 0) > 0) {
          await updateDoc(doc(db, 'stories', story.id), { likesCount: increment(-1) }).catch(() => {});
        }
        setLikedStoryIds((prev) => {
          const next = new Set(prev);
          next.delete(story.id);
          return next;
        });
        setActiveStory((cur) =>
          cur && cur.id === story.id ? { ...cur, likesCount: Math.max(0, (cur.likesCount || 0) - 1) } : cur,
        );
      } else {
        await setDoc(ref, {
          userId: profile.uid,
          displayName: (profile.displayName || 'User').slice(0, 80),
          username: (profile.username || 'user').slice(0, 40),
          ...(profile.avatarUrl && profile.avatarUrl.length <= 160000 ? { avatarUrl: profile.avatarUrl } : {}),
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'stories', story.id), { likesCount: increment(1) }).catch(() => {});
        setLikedStoryIds((prev) => new Set(prev).add(story.id));
        setActiveStory((cur) =>
          cur && cur.id === story.id ? { ...cur, likesCount: (cur.likesCount || 0) + 1 } : cur,
        );
        if (story.authorId !== profile.uid) {
          addDoc(collection(db, 'notifications'), {
            recipientId: story.authorId,
            actorId: profile.uid,
            actorName: (profile.displayName || 'User').slice(0, 60),
            type: 'like',
            entityId: story.id,
            message: `${profile.displayName} liked your story.`.slice(0, 240),
            isRead: false,
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
      }
    } catch {
      showToast(alreadyLiked ? 'Could not unlike story.' : 'Could not like story.');
    }
  };

  const handleReactStoryEmoji = (story: Story, emoji: string) => {
    if (!profile || story.authorId === profile.uid) return;
    addDoc(collection(db, 'notifications'), {
      recipientId: story.authorId,
      actorId: profile.uid,
      actorName: (profile.displayName || 'User').slice(0, 60),
      type: 'like',
      entityId: story.id,
      message: `${profile.displayName} reacted ${emoji} to your story.`.slice(0, 240),
      isRead: false,
      createdAt: serverTimestamp(),
    })
      .then(() => showToast(`Sent ${emoji}`))
      .catch(() => {});
  };

  const handleOpenStoryInsights = async (story: Story) => {
    if (!profile || story.authorId !== profile.uid) return;
    setShowStoryInsights(true);
    setLoadingInsights(true);
    try {
      const [vSnap, lSnap] = await Promise.all([
        getDocs(query(collection(db, 'stories', story.id, 'viewers'), limit(100))),
        getDocs(query(collection(db, 'stories', story.id, 'likes'), limit(100))),
      ]);
      setStoryViewers(vSnap.docs.map((d) => d.data() as StoryReactionUser));
      setStoryLikers(lSnap.docs.map((d) => d.data() as StoryReactionUser));
    } catch {
      setStoryViewers([]);
      setStoryLikers([]);
    } finally {
      setLoadingInsights(false);
    }
  };

  const handleFollowToggle = async (target: PublicProfile) => {
    if (!profile) return;
    const edgeId = `${profile.uid}_${target.uid}`;
    const isFollowing = followingIds.includes(target.uid);
    try {
      if (isFollowing) {
        await deleteDoc(doc(db, 'follows', edgeId));
        setFollowingIds((prev) => prev.filter((id) => id !== target.uid));
        await updateDoc(doc(db, 'profiles', target.uid), {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'notifications'), {
          recipientId: target.uid,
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
        await setDoc(doc(db, 'follows', edgeId), {
          followerId: profile.uid,
          followingId: target.uid,
          status: target.isPrivate ? 'pending' : 'active',
          createdAt: serverTimestamp(),
        });
        setFollowingIds((prev) => [...prev, target.uid]);
        await updateDoc(doc(db, 'profiles', target.uid), {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        await addDoc(collection(db, 'notifications'), {
          recipientId: target.uid,
          actorId: profile.uid,
          actorName: profile.displayName,
          type: target.isPrivate ? 'follow_request' : 'follow',
          entityId: profile.uid,
          message: target.isPrivate
            ? `${profile.displayName} requested to follow you.`
            : `${profile.displayName} started following you.`,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `follows/${edgeId}`);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 xl:grid-cols-[minmax(0,680px)_300px] gap-8 justify-center">
      {/* Main Feed Column */}
      <div className="min-w-0 space-y-5">
        {/* Live Global Announcement Banner */}
        {announcementBanner && (
          <section className="rounded-2xl border border-[#C9A24B]/35 bg-[#C9A24B]/10 px-4 py-3 flex items-start gap-3">
            <Megaphone className="w-4 h-4 text-[#C9A24B] shrink-0 mt-0.5" />
            <p className="text-xs sm:text-sm font-medium text-neutral-900 dark:text-[#F6E6B4] leading-relaxed">
              {announcementBanner}
            </p>
          </section>
        )}

        {/* Easy One-Tap Quick Create Bar */}
        <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-3 grid grid-cols-3 gap-2">
          <button
            onClick={() => onOpenComposer('post')}
            className="h-11 rounded-xl bg-neutral-100 dark:bg-[#18181D] hover:bg-[#C9A24B]/15 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Layers className="w-4 h-4 text-[#C9A24B]" />
            New Post
          </button>
          <button
            onClick={() => onOpenComposer('story')}
            className="h-11 rounded-xl bg-neutral-100 dark:bg-[#18181D] hover:bg-[#C9A24B]/15 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <ImageIcon className="w-4 h-4 text-[#C9A24B]" />
            Add Story
          </button>
          <button
            onClick={() => onOpenComposer('reel')}
            className="h-11 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity"
          >
            <Film className="w-4 h-4" />
            Upload Reel
          </button>
        </section>

        {/* Stories Strip — Separate Ring per User */}
        <section className="flex items-center gap-4 overflow-x-auto pb-2">
          <button
            onClick={() => onOpenComposer('story')}
            className="flex flex-col items-center gap-1.5 shrink-0 group"
          >
            <div className="w-16 h-16 rounded-full border border-dashed border-[#C9A24B]/70 bg-white dark:bg-[#111114] flex items-center justify-center group-hover:bg-[#C9A24B]/10 transition-colors">
              <Plus className="w-5 h-5 text-[#C9A24B]" />
            </div>
            <span className="text-[11px] font-medium text-neutral-500 whitespace-nowrap">Add Story</span>
          </button>

          {storyGroups.map((group) => (
            <button
              key={group.authorId}
              onClick={() => openStoryAt(group.stories[0])}
              className="relative flex flex-col items-center gap-1.5 shrink-0"
            >
              <div
                className={`rounded-full p-[2px] ${
                  group.closeFriendsOnly ? 'bg-gradient-to-tr from-emerald-500 to-lime-400' : ''
                }`}
              >
                <Avatar
                  src={group.authorAvatarUrl}
                  name={group.authorDisplayName}
                  size="lg"
                  hasStoryRing={!group.closeFriendsOnly}
                />
              </div>
              {group.stories.length > 1 && (
                <span className="absolute -top-0.5 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-[#C9A24B] text-[#09090B] text-[10px] font-bold flex items-center justify-center border-2 border-[#F8F7F4] dark:border-[#09090B] tabular-nums">
                  {group.stories.length}
                </span>
              )}
              <span className="text-[11px] text-neutral-600 dark:text-neutral-300 truncate max-w-[68px]">
                {group.authorUsername}
              </span>
            </button>
          ))}
        </section>

        {/* Feed Filter Tabs */}
        <div className="flex items-center gap-1 border-b border-neutral-200 dark:border-neutral-800">
          {([
            { id: 'recommended', label: t('recommended') },
            { id: 'following', label: t('following') },
            { id: 'trending', label: t('trending') },
          ] as const).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#C9A24B] text-neutral-900 dark:text-[#E7C97A]'
                    : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Loading State */}
        {loading && (
          <div className="space-y-4">
            {[1, 2].map((i) => (
              <div key={i} className="h-64 rounded-2xl bg-neutral-200/60 dark:bg-[#111114] animate-pulse" />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loading && visibleEntries.length === 0 && (
          <div className="py-16 px-6 text-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114]">
            <h3 className="font-display text-3xl font-semibold mb-2">{t('noPostsYet')}</h3>
            <p className="text-sm text-neutral-500 max-w-sm mx-auto mb-6">{t('emptyFeedHint')}</p>
            <button
              onClick={() => onOpenComposer('post')}
              className="px-6 py-2.5 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold hover:opacity-95 transition-opacity"
            >
              {t('createPost')}
            </button>
          </div>
        )}

        {/* Merged Posts & Reels Cards */}
        <div className="space-y-6">
          {visibleEntries.map((entry) => {
            if (entry.kind === 'reel') {
              const reel = entry.reel;
              const liked = likedReelIds.has(reel.id);
              const burstKey = `reel:${reel.id}`;
              return (
                <article
                  key={burstKey}
                  onMouseEnter={() => markFeedViewOnce('reels', reel.id)}
                  className="rounded-2xl border border-neutral-200 dark:border-neutral-800/90 bg-white dark:bg-[#111114] overflow-hidden"
                >
                  <div className="flex items-center justify-between px-5 py-3.5">
                    <button
                      onClick={() => onViewProfile(reel.authorId)}
                      className="flex items-center gap-3 text-left min-w-0"
                    >
                      <Avatar src={reel.authorAvatarUrl} name={reel.authorDisplayName} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold truncate">{reel.authorDisplayName}</span>
                          {reel.authorIsGoldenStar && <GoldenStarBadge />}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                          <span>@{reel.authorUsername}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatRelativeTime(reel.createdAt)}</span>
                        </div>
                      </div>
                    </button>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#C9A24B]/15 text-[#A98230] dark:text-[#E7C97A] text-[10px] font-semibold shrink-0">
                      <Film className="w-3 h-3" /> Reel
                    </span>
                  </div>

                  {reel.caption && (
                    <p className="px-5 pb-3 text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {reel.caption}
                    </p>
                  )}

                  <div className="relative h-[460px] bg-black overflow-hidden">
                    <ReelMediaPlayer
                      mediaUrl={reel.mediaUrl}
                      coverUrl={reel.coverUrl}
                      mediaType={reel.mediaType}
                      audioUrl={reel.audioUrl}
                      audioTrack={reel.audioTrack}
                      audioTrackId={reel.audioTrackId}
                      durationSeconds={reel.durationSeconds}
                      isActive={playingFeedReelId === reel.id}
                      isPaused={playingFeedReelId !== reel.id}
                      isMuted={feedMuted}
                      onChangeMuted={setFeedMuted}
                      onTapSurface={() => {
                        markFeedViewOnce('reels', reel.id);
                        setPlayingFeedReelId((cur) => (cur === reel.id ? null : reel.id));
                      }}
                      onDoubleTapSurface={() => {
                        triggerHeartBurst(burstKey);
                        if (!liked) void handleToggleReelLike(reel);
                      }}
                      soundButtonClassName="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-black/60 border border-white/25 text-white flex items-center justify-center hover:bg-black/80"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20 pointer-events-none" />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPlayingFeedReelId(null);
                        setFullscreenTarget({ reel });
                      }}
                      aria-label="Open Reel Fullscreen"
                      title="Fullscreen"
                      className="absolute top-3 left-3 z-20 w-9 h-9 rounded-full bg-black/60 border border-white/25 text-white flex items-center justify-center hover:bg-black/80"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                    {playingFeedReelId !== reel.id && (
                      <button
                        onClick={() => {
                          markFeedViewOnce('reels', reel.id);
                          setPlayingFeedReelId(reel.id);
                        }}
                        aria-label="Play Reel with sound"
                        className="absolute inset-0 z-10 flex items-center justify-center bg-black/20"
                      >
                        <span className="w-14 h-14 rounded-full bg-black/65 border border-white/30 flex items-center justify-center text-white">
                          <Play className="w-6 h-6 fill-white ml-0.5" />
                        </span>
                      </button>
                    )}
                    <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-white text-[11px] pointer-events-none z-10">
                      <span className="inline-flex items-center gap-1.5 truncate max-w-[70%]">
                        {reel.audioTrack && (
                          <>
                            <Music2 className="w-3.5 h-3.5 text-[#E7C97A] shrink-0" />
                            <span className="truncate">{reel.audioTrack}</span>
                          </>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums bg-black/45 px-2 py-0.5 rounded-full">
                        <Eye className="w-3 h-3 text-[#E7C97A]" />
                        {formatCompactNumber(reel.viewsCount || 0)}
                      </span>
                    </div>
                    {heartBurstKey === burstKey && (
                      <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                        <Heart className="w-24 h-24 text-[#E7C97A] fill-[#E7C97A] drop-shadow-2xl animate-ping" />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between px-4 py-3 border-t border-neutral-100 dark:border-neutral-800/70">
                    <div className="flex items-center gap-1 sm:gap-2">
                      <div className="inline-flex items-center">
                        <button
                          onClick={() => handleToggleReelLike(reel)}
                          aria-label="Like reel"
                          className={`min-h-[40px] pl-2.5 pr-1 rounded-l-lg inline-flex items-center transition-colors ${
                            liked ? 'text-[#C9A24B]' : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                          }`}
                        >
                          <Heart className={`w-[18px] h-[18px] ${liked ? 'fill-[#C9A24B]' : ''}`} />
                        </button>
                        <button
                          onClick={() =>
                            setLikesViewsTarget({
                              entityType: 'reels',
                              entityId: reel.id,
                              likesCount: reel.likesCount || 0,
                              viewsCount: reel.viewsCount || 0,
                            })
                          }
                          title="View likes and views"
                          className="min-h-[40px] pl-1 pr-2.5 rounded-r-lg inline-flex items-center gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#C9A24B] transition-colors"
                        >
                          <span>Like</span>
                          {!privateData?.hideLikeCounts && (
                            <span className="tabular-nums text-neutral-500">· {formatCompactNumber(reel.likesCount)}</span>
                          )}
                        </button>
                      </div>

                      <button
                        onClick={() => setShareReel(reel)}
                        className="min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition-colors"
                        aria-label="Share reel"
                        title="Share, Save & Download"
                      >
                        <Share2 className="w-[17px] h-[17px]" />
                        <span>Share</span>
                      </button>
                    </div>

                    <button
                      onClick={() =>
                        setLikesViewsTarget({
                          entityType: 'reels',
                          entityId: reel.id,
                          likesCount: reel.likesCount || 0,
                          viewsCount: reel.viewsCount || 0,
                        })
                      }
                      className="min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-[#C9A24B] tabular-nums"
                      title="Views"
                    >
                      <Eye className="w-4 h-4" />
                      {formatCompactNumber(reel.viewsCount || 0)}
                    </button>
                  </div>
                </article>
              );
            }

            const post = entry.post;
            const liked = likedPostIds.has(post.id);
            const isMine = post.authorId === profile?.uid;
            const burstKey = `post:${post.id}`;
            return (
              <article
                key={burstKey}
                onMouseEnter={() => markFeedViewOnce('posts', post.id)}
                className="rounded-2xl border border-neutral-200 dark:border-neutral-800/90 bg-white dark:bg-[#111114] overflow-hidden"
              >
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-4">
                  <button
                    onClick={() => onViewProfile(post.authorId)}
                    className="flex items-center gap-3 text-left min-w-0"
                  >
                    <Avatar src={post.authorAvatarUrl} name={post.authorDisplayName} size="md" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold truncate">{post.authorDisplayName}</span>
                        {post.authorIsGoldenStar && (
                          <GoldenStarBadge verifiedIdentity={post.authorIdentityVerified} />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-neutral-500">
                        <span>@{post.authorUsername}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatRelativeTime(post.createdAt)}</span>
                        {post.location && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[140px]">{post.location}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {isMine ? (
                      <button
                        onClick={() => handleDeletePost(post)}
                        title="Delete post"
                        className="p-2 rounded-lg text-neutral-400 hover:text-red-500 hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        onClick={() => setReportTarget(post)}
                        title="Report post"
                        className="p-2 rounded-lg text-neutral-400 hover:text-[#C9A24B] hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors"
                      >
                        <Flag className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Caption */}
                {post.caption && (
                  <p className="px-5 pb-3.5 text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {post.caption}
                  </p>
                )}

                {/* Media (Photo or Video) with Fullscreen + Double-Tap Heart Burst */}
                {post.mediaUrls && post.mediaUrls.length > 0 && (
                  <div
                    onClick={() => markFeedViewOnce('posts', post.id)}
                    onDoubleClick={() => {
                      triggerHeartBurst(burstKey);
                      if (!liked) void handleToggleLike(post);
                    }}
                    className={`relative grid gap-0.5 bg-neutral-200 dark:bg-neutral-800 cursor-pointer select-none ${
                      post.mediaUrls.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {post.mediaUrls.map((url, idx) =>
                      isVideoMedia(url, post.postType === 'video' ? 'video' : undefined) ? (
                        <video
                          key={idx}
                          src={url}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-[520px] object-contain bg-black"
                        />
                      ) : (
                        <img
                          key={idx}
                          src={url}
                          alt={`Post media ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          onClick={() => setFullscreenTarget({ post })}
                          className="w-full max-h-[520px] object-cover bg-[#0D0D10]"
                        />
                      ),
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFullscreenTarget({ post });
                      }}
                      title="Open Fullscreen"
                      aria-label="Open Fullscreen"
                      className="absolute top-3 left-3 w-8 h-8 rounded-full bg-black/55 border border-white/25 text-white flex items-center justify-center hover:bg-black/80"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                    {heartBurstKey === burstKey && (
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <Heart className="w-24 h-24 text-[#E7C97A] fill-[#E7C97A] drop-shadow-2xl animate-ping" />
                      </div>
                    )}
                  </div>
                )}

                {/* Actions (Save & Download moved into Share sheet; Like label opens Likes & Views) */}
                <div className="flex items-center justify-between px-4 py-3 border-t border-neutral-100 dark:border-neutral-800/70">
                  <div className="flex items-center gap-1 sm:gap-2">
                    <div className="inline-flex items-center">
                      <button
                        onClick={() => handleToggleLike(post)}
                        aria-label="Like post"
                        className={`min-h-[40px] pl-2.5 pr-1 rounded-l-lg inline-flex items-center transition-colors ${
                          liked ? 'text-[#C9A24B]' : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-white'
                        }`}
                      >
                        <Heart className={`w-[18px] h-[18px] ${liked ? 'fill-[#C9A24B]' : ''}`} />
                      </button>
                      <button
                        onClick={() =>
                          setLikesViewsTarget({
                            entityType: 'posts',
                            entityId: post.id,
                            likesCount: post.likesCount || 0,
                            viewsCount: post.viewsCount || 0,
                          })
                        }
                        title="View likes and views"
                        className="min-h-[40px] pl-1 pr-2.5 rounded-r-lg inline-flex items-center gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#C9A24B] transition-colors"
                      >
                        <span>Like</span>
                        {!privateData?.hideLikeCounts && (
                          <span className="tabular-nums text-neutral-500">· {formatCompactNumber(post.likesCount)}</span>
                        )}
                      </button>
                    </div>

                    <button
                      onClick={() => setActivePostForComments(post)}
                      className="min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition-colors"
                    >
                      <MessageCircle className="w-[18px] h-[18px]" />
                      <span className="tabular-nums">{formatCompactNumber(post.commentsCount)}</span>
                    </button>

                    <button
                      onClick={() => handleRepost(post)}
                      className="min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition-colors"
                    >
                      <Repeat2 className="w-[18px] h-[18px]" />
                      <span className="tabular-nums">{formatCompactNumber(post.repostsCount)}</span>
                    </button>

                    <button
                      onClick={() => setSharePost(post)}
                      className="min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white transition-colors"
                      aria-label="Share, Save & Download"
                      title="Share, Save & Download"
                    >
                      <Share2 className="w-[17px] h-[17px]" />
                    </button>
                  </div>

                  <button
                    onClick={() =>
                      setLikesViewsTarget({
                        entityType: 'posts',
                        entityId: post.id,
                        likesCount: post.likesCount || 0,
                        viewsCount: post.viewsCount || 0,
                      })
                    }
                    className="min-h-[40px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-[#C9A24B] tabular-nums"
                    title="Views"
                  >
                    <Eye className="w-4 h-4" />
                    {formatCompactNumber(post.viewsCount || 0)}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Right Discovery Sidebar (Desktop) */}
      <aside className="hidden xl:block space-y-6">
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5">
          <h3 className="font-display text-xl font-semibold mb-4">Creators to Follow</h3>
          {suggested.length === 0 ? (
            <p className="text-xs text-neutral-500 leading-relaxed">
              As more members complete onboarding on STARKAR, verified and active creators will appear here.
            </p>
          ) : (
            <div className="space-y-3.5">
              {suggested.map((person) => {
                const isFollowing = followingIds.includes(person.uid);
                return (
                  <div key={person.uid} className="flex items-center justify-between gap-2">
                    <button
                      onClick={() => onViewProfile(person.uid)}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                    >
                      <Avatar src={person.avatarUrl} name={person.displayName} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-semibold truncate">{person.displayName}</span>
                          {person.isGoldenStar && <GoldenStarBadge verifiedIdentity={person.identityVerified} />}
                        </div>
                        <p className="text-[11px] text-neutral-500 truncate">@{person.username}</p>
                      </div>
                    </button>
                    <button
                      onClick={() => handleFollowToggle(person)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        isFollowing
                          ? 'border border-neutral-300 dark:border-neutral-700 text-neutral-500'
                          : 'gold-gradient-bg text-[#09090B]'
                      }`}
                    >
                      {isFollowing ? t('unfollow') : t('follow')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="text-xs text-neutral-500 px-2 space-y-1">
          <p>STARKAR · {t('tagline')}</p>
          <p>Privacy · Terms · Golden Star Policy</p>
        </div>
      </aside>

      {/* Story Viewer Modal (Segmented bars, Tap Left/Right, Likes, Reactions, Owner Swipe-Up Insights) */}
      {activeStory && (
        <div className="fixed inset-0 z-50 bg-black/92 flex items-center justify-center p-2 sm:p-4">
          <div
            onTouchStart={(e) => {
              storyTouchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              if (storyTouchStartYRef.current === null) return;
              const deltaY = storyTouchStartYRef.current - (e.changedTouches[0]?.clientY ?? 0);
              storyTouchStartYRef.current = null;
              if (deltaY > 55 && activeStory.authorId === profile?.uid) {
                void handleOpenStoryInsights(activeStory);
              }
            }}
            onClick={(e) => {
              if (showStoryInsights) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = (e.clientX - rect.left) / rect.width;
              handleStepStory(relX < 0.35 ? -1 : 1);
            }}
            className={`relative w-full max-w-sm h-[660px] max-h-[92vh] rounded-3xl overflow-hidden flex flex-col justify-between p-4 sm:p-5 border border-[#C9A24B]/30 cursor-pointer select-none ${
              activeStory.bgTheme === 'gold'
                ? 'bg-gradient-to-br from-[#523F16] via-[#261E0D] to-[#09090B]'
                : activeStory.bgTheme === 'velvet'
                ? 'bg-gradient-to-br from-[#231C2A] to-[#09090B]'
                : 'bg-[#0E0E11]'
            }`}
          >
            {activeStory.mediaUrl ? (
              activeStory.storyType === 'video' || isVideoMedia(activeStory.mediaUrl) || activeStory.audioUrl || activeStory.audioTrack ? (
                <div className="absolute inset-0 z-0">
                  <ReelMediaPlayer
                    mediaUrl={activeStory.mediaUrl}
                    mediaType={activeStory.storyType === 'video' || isVideoMedia(activeStory.mediaUrl) ? 'video' : 'image'}
                    audioUrl={activeStory.audioUrl}
                    audioTrack={activeStory.audioTrack}
                    durationSeconds={activeStory.durationSeconds}
                    isActive
                    isPaused={showStoryInsights || storyReplyFocused}
                    isMuted={storyMuted}
                    onChangeMuted={setStoryMuted}
                    soundButtonClassName="absolute top-20 right-4 z-20 w-9 h-9 rounded-full bg-black/55 border border-white/25 text-white flex items-center justify-center"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/15 to-black/65 pointer-events-none" />
                </div>
              ) : (
                <>
                  <img
                    src={activeStory.mediaUrl}
                    alt={activeStory.authorDisplayName}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/20 to-black/65 pointer-events-none" />
                </>
              )
            ) : null}

            {/* Top Segmented Progress Bars (ONLY THIS USER'S STORIES) + Header */}
            <div className="relative z-10 space-y-3" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-1">
                {activeStoryGroupList.map((s, idx) => (
                  <div key={s.id} className="h-[3px] flex-1 rounded-full bg-white/25 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        idx < activeStoryIndex
                          ? 'w-full bg-white'
                          : idx === activeStoryIndex
                          ? 'bg-[#E7C97A] transition-all duration-150'
                          : 'w-0'
                      }`}
                      style={idx === activeStoryIndex ? { width: `${storyProgress}%` } : undefined}
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  onClick={() => {
                    setActiveStory(null);
                    onViewProfile(activeStory.authorId);
                  }}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar src={activeStory.authorAvatarUrl} name={activeStory.authorDisplayName} size="sm" />
                  <div className="text-white min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <span className="truncate">{activeStory.authorDisplayName}</span>
                      {activeStory.authorIsGoldenStar && <GoldenStarBadge />}
                      {activeStory.closeFriendsOnly && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500 text-[9px] font-bold text-white uppercase shrink-0">
                          Close
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-300">
                      {formatRelativeTime(activeStory.createdAt)} · {activeStory.durationSeconds || 15}s
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => handleDownloadStory(activeStory)}
                    title="Download Story"
                    aria-label="Download Story"
                    className="p-2 rounded-full bg-black/45 text-white hover:bg-black/75"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      setActiveStory(null);
                      setShowStoryInsights(false);
                    }}
                    className="p-2 rounded-full bg-black/45 text-white hover:bg-black/75"
                    aria-label="Close story"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Subtle Desktop Left/Right Nav Arrows */}
            {activeStoryIndex > 0 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleStepStory(-1);
                }}
                aria-label="Previous story"
                className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/40 text-white items-center justify-center hover:bg-black/70"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            {activeStoryIndex < activeStoryGroupList.length - 1 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleStepStory(1);
                }}
                aria-label="Next story"
                className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-black/40 text-white items-center justify-center hover:bg-black/70"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            )}

            {/* Bottom Content + Reactions + Reply Input + Like + Owner Insights Trigger */}
            <div className="relative z-10 space-y-2.5" onClick={(e) => e.stopPropagation()}>
              {activeStory.textContent && (
                <p className="font-display text-2xl sm:text-3xl text-white text-center leading-snug drop-shadow">
                  {activeStory.textContent}
                </p>
              )}

              {activeStory.storyType === 'poll' && activeStory.pollOptions && (
                <div className="rounded-2xl bg-black/65 backdrop-blur-md border border-white/15 p-4 space-y-2.5">
                  <p className="text-sm font-medium text-white text-center mb-2">{activeStory.pollQuestion}</p>
                  {activeStory.pollOptions.map((opt, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleVoteStoryPoll(activeStory, idx)}
                      className="w-full py-2.5 px-4 rounded-lg bg-white/10 hover:bg-[#C9A24B]/30 text-white text-xs font-medium flex items-center justify-between transition-colors"
                    >
                      <span>{opt.label}</span>
                      <span className="font-mono tabular-nums text-[#E7C97A]">{opt.votes || 0}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Viewer Emoji Reaction Row + Reply Box + Heart Like Button */}
              {activeStory.authorId !== profile?.uid ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1 bg-black/50 backdrop-blur-md rounded-full px-2 py-1.5 border border-white/15 overflow-x-auto">
                      {STORY_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          onClick={() => handleReactStoryEmoji(activeStory, emoji)}
                          className="w-8 h-8 rounded-full hover:bg-white/15 text-base flex items-center justify-center transition-transform active:scale-125"
                          title={`React ${emoji}`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => void handleToggleStoryLike(activeStory)}
                      aria-label="Like story"
                      className={`h-11 px-3.5 rounded-full backdrop-blur-md border flex items-center gap-1.5 text-xs font-semibold transition-all shrink-0 ${
                        likedStoryIds.has(activeStory.id)
                          ? 'bg-red-500/25 border-red-400 text-red-300'
                          : 'bg-black/50 border-white/20 text-white hover:border-[#E7C97A]'
                      }`}
                    >
                      <Heart
                        className={`w-5 h-5 ${
                          likedStoryIds.has(activeStory.id) ? 'fill-red-500 text-red-500' : ''
                        }`}
                      />
                      <span className="tabular-nums">{activeStory.likesCount || 0}</span>
                    </button>
                  </div>

                  {/* Direct Story Reply Form */}
                  <form
                    onSubmit={(e) => void handleSendStoryReply(e, activeStory)}
                    className="flex items-center gap-2"
                  >
                    <input
                      value={storyReplyText}
                      onFocus={() => setStoryReplyFocused(true)}
                      onBlur={() => setStoryReplyFocused(false)}
                      onChange={(e) => setStoryReplyText(e.target.value)}
                      maxLength={300}
                      placeholder={`Reply to ${activeStory.authorDisplayName}...`}
                      className="flex-1 h-10 px-4 rounded-full bg-black/55 backdrop-blur-md border border-white/25 text-xs text-white placeholder:text-neutral-300 focus:outline-none focus:border-[#E7C97A]"
                    />
                    <button
                      type="submit"
                      disabled={storyReplySending || !storyReplyText.trim()}
                      className="h-10 px-4 rounded-full gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Reply
                    </button>
                  </form>
                </div>
              ) : (
                <button
                  onClick={() => void handleOpenStoryInsights(activeStory)}
                  className="w-full py-2.5 px-4 rounded-2xl bg-black/60 backdrop-blur-md border border-white/20 text-white flex items-center justify-between text-xs hover:bg-black/80 transition-colors"
                >
                  <span className="inline-flex items-center gap-2 font-medium tabular-nums">
                    <Eye className="w-4 h-4 text-[#E7C97A]" />
                    Seen by {activeStory.viewersCount || 0}
                    <span aria-hidden="true">·</span>
                    <Heart className="w-3.5 h-3.5 text-red-400 fill-red-400" />
                    {activeStory.likesCount || 0} Likes
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#E7C97A]">
                    Swipe up <ChevronUp className="w-3.5 h-3.5" />
                  </span>
                </button>
              )}

              <p className="text-[10px] text-neutral-300/80 text-center tabular-nums">
                {activeStoryIndex + 1}/{activeStoryGroupList.length} · {activeStory.viewersCount || 0} views · {activeStory.likesCount || 0} likes
              </p>
            </div>

            {/* Owner Swipe-Up Insights Drawer (Viewers & Likes) */}
            {showStoryInsights && activeStory.authorId === profile?.uid && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-x-0 bottom-0 h-[72%] z-30 rounded-t-3xl bg-[#111115]/98 text-white border-t border-[#C9A24B]/35 flex flex-col overflow-hidden"
              >
                <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold">Story Insights</h3>
                    <p className="text-[11px] text-neutral-400 tabular-nums">
                      Total {activeStory.viewersCount || 0} views · {activeStory.likesCount || 0} likes
                    </p>
                  </div>
                  <button
                    onClick={() => setShowStoryInsights(false)}
                    className="p-1.5 rounded-full hover:bg-white/10"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {loadingInsights ? (
                    <p className="text-xs text-neutral-400 text-center py-8">Loading viewers & likes...</p>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <h4 className="text-[11px] uppercase tracking-wider text-red-400 font-semibold flex items-center gap-1.5">
                          <Heart className="w-3.5 h-3.5 fill-red-400" />
                          Liked by ({storyLikers.length})
                        </h4>
                        {storyLikers.length === 0 ? (
                          <p className="text-xs text-neutral-500">No likes yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {storyLikers.map((u) => (
                              <button
                                key={`like-${u.userId}`}
                                onClick={() => {
                                  setActiveStory(null);
                                  onViewProfile(u.userId);
                                }}
                                className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/5 text-left"
                              >
                                <Avatar src={u.avatarUrl} name={u.displayName || u.username || 'User'} size="sm" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold truncate">{u.displayName || u.username || 'User'}</p>
                                  <p className="text-[10px] text-neutral-400 truncate">@{u.username || 'user'}</p>
                                </div>
                                <Heart className="w-4 h-4 text-red-500 fill-red-500 shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <h4 className="text-[11px] uppercase tracking-wider text-[#E7C97A] font-semibold flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5" />
                          Viewed by ({storyViewers.length})
                        </h4>
                        {storyViewers.length === 0 ? (
                          <p className="text-xs text-neutral-500">No viewers recorded yet.</p>
                        ) : (
                          <div className="space-y-2">
                            {storyViewers.map((u) => (
                              <button
                                key={`view-${u.userId}`}
                                onClick={() => {
                                  setActiveStory(null);
                                  onViewProfile(u.userId);
                                }}
                                className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/5 text-left"
                              >
                                <Avatar src={u.avatarUrl} name={u.displayName || u.username || 'User'} size="sm" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold truncate">{u.displayName || u.username || 'User'}</p>
                                  <p className="text-[10px] text-neutral-400 truncate">@{u.username || 'user'}</p>
                                </div>
                                <Eye className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Comments Drawer Modal */}
      {activePostForComments && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-lg max-h-[82vh] flex flex-col bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 rounded-t-2xl sm:rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
              <h3 className="font-display text-2xl font-semibold">Comments</h3>
              <button onClick={() => setActivePostForComments(null)} className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {comments.length === 0 ? (
                <p className="text-xs text-neutral-500 text-center py-8">No comments yet. Start the conversation.</p>
              ) : (
                comments.map((c) => {
                  const isMine = c.authorId === profile?.uid;
                  const editing = editingCommentId === c.id;
                  return (
                    <div key={c.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold">{c.authorDisplayName}</span>
                          {c.authorIsGoldenStar && <GoldenStarBadge />}
                          <span className="text-[11px] text-neutral-500">· {formatRelativeTime(c.createdAt)}</span>
                          {c.isEdited && <span className="text-[10px] text-neutral-400">(Edited)</span>}
                        </div>
                        {isMine && !editing && (
                          <button
                            onClick={() => {
                              setEditingCommentId(c.id);
                              setEditingCommentText(c.text);
                            }}
                            className="text-neutral-400 hover:text-[#C9A24B]"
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
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-[#18181D] text-xs"
                          />
                          <button onClick={() => handleSaveEditedComment(c.id)} className="text-[11px] font-semibold text-[#C9A24B]">Save</button>
                          <button onClick={() => setEditingCommentId(null)} className="text-[11px] text-neutral-500">Cancel</button>
                        </div>
                      ) : (
                        <p className="text-sm text-neutral-700 dark:text-neutral-300">{c.text}</p>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <form onSubmit={handleAddComment} className="flex items-center gap-2 p-4 border-t border-neutral-200 dark:border-neutral-800">
              <input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                maxLength={500}
                placeholder="Write a comment..."
                className="flex-1 h-10 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:border-[#C9A24B]"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-lg gold-gradient-bg text-[#09090B] flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">Report Content</h3>
            <p className="text-xs text-neutral-500">Reports are reviewed by human moderators with AI-assisted triage summaries.</p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
            >
              <option>Harassment or spam</option>
              <option>Impersonation</option>
              <option>Misleading or fraudulent content</option>
              <option>Violence or sensitive media</option>
              <option>Copyright infringement</option>
            </select>
            <div className="flex justify-end gap-2">
              <button onClick={() => setReportTarget(null)} className="px-4 py-2 text-xs text-neutral-500">Cancel</button>
              <button onClick={handleSubmitReport} className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold">Submit Report</button>
            </div>
          </div>
        </div>
      )}

      {/* Share Post Modal (Includes Save & Download) */}
      {sharePost && (
        <ShareSheetModal
          item={{
            kind: 'post',
            id: sharePost.id,
            authorUsername: sharePost.authorUsername,
            caption: sharePost.caption,
            mediaUrl: sharePost.mediaUrls?.[0],
            mediaType: sharePost.postType === 'video' || isVideoMedia(sharePost.mediaUrls?.[0]) ? 'video' : 'image',
          }}
          isSaved={savedSet.has(sharePost.id)}
          onToggleSave={() => handleToggleSave(sharePost)}
          isReposted={(privateData?.repostedPostIds || []).includes(sharePost.id)}
          onToggleRepost={() => handleRepost(sharePost)}
          onDownload={
            sharePost.mediaUrls?.[0]
              ? () => handleDownloadMedia(sharePost.mediaUrls![0], `starkar_post_${sharePost.id}`)
              : undefined
          }
          onShared={(msg) => showToast(msg)}
          onClose={() => setSharePost(null)}
        />
      )}

      {/* Share Reel Modal (Includes Save & Download) */}
      {shareReel && (
        <ShareSheetModal
          item={{
            kind: 'reel',
            id: shareReel.id,
            authorUsername: shareReel.authorUsername,
            caption: shareReel.caption,
            mediaUrl: shareReel.mediaUrl,
            coverUrl: shareReel.coverUrl,
            mediaType: shareReel.mediaType || (isVideoMedia(shareReel.mediaUrl) ? 'video' : 'image'),
          }}
          isSaved={(privateData?.savedReelIds || []).includes(shareReel.id)}
          onToggleSave={() => handleToggleSaveReel(shareReel)}
          isReposted={(privateData?.repostedReelIds || []).includes(shareReel.id)}
          onToggleRepost={() => handleRepostReel(shareReel)}
          onDownload={() => handleDownloadMedia(shareReel.mediaUrl, `starkar_reel_${shareReel.id}`)}
          onShared={(msg) => showToast(msg)}
          onClose={() => setShareReel(null)}
        />
      )}

      {/* Likes & Views Modal */}
      {likesViewsTarget && (
        <LikesViewsModal
          entityType={likesViewsTarget.entityType}
          entityId={likesViewsTarget.entityId}
          likesCount={likesViewsTarget.likesCount}
          viewsCount={likesViewsTarget.viewsCount}
          onViewProfile={(uid) => {
            setLikesViewsTarget(null);
            onViewProfile(uid);
          }}
          onClose={() => setLikesViewsTarget(null)}
        />
      )}

      {/* Fullscreen Media Player */}
      {fullscreenTarget && (
        <FullscreenMediaModal
          initialReel={fullscreenTarget.reel || null}
          initialPost={fullscreenTarget.post || null}
          onViewProfile={(uid) => {
            setFullscreenTarget(null);
            onViewProfile(uid);
          }}
          onClose={() => setFullscreenTarget(null)}
        />
      )}

      {toast && (
        <div className="fixed bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg bg-neutral-900 dark:bg-[#18181D] border border-[#C9A24B]/40 text-xs font-medium text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
