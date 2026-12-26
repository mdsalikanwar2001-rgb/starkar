import React, { useEffect, useState } from 'react';
import { Eye, Heart, Loader2, X } from 'lucide-react';
import { collection, doc, getDoc, getDocs, limit, query } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatCompactNumber } from '../lib/media';
import type { PublicProfile } from '../lib/types';
import { Avatar } from './BrandMark';

interface ReactionPerson {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl?: string;
}

interface LikesViewsModalProps {
  entityType: 'posts' | 'reels';
  entityId: string;
  likesCount: number;
  viewsCount: number;
  onViewProfile?: (uid: string) => void;
  onClose: () => void;
}

export function LikesViewsModal({
  entityType,
  entityId,
  likesCount,
  viewsCount,
  onViewProfile,
  onClose,
}: LikesViewsModalProps) {
  const [tab, setTab] = useState<'likes' | 'views'>('likes');
  const [loading, setLoading] = useState(true);
  const [likers, setLikers] = useState<ReactionPerson[]>([]);
  const [viewers, setViewers] = useState<ReactionPerson[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const loadData = async () => {
      try {
        const [likesSnap, viewersSnap] = await Promise.all([
          getDocs(query(collection(db, entityType, entityId, 'likes'), limit(40))),
          getDocs(query(collection(db, entityType, entityId, 'viewers'), limit(40))),
        ]);

        const rawViewerList: ReactionPerson[] = viewersSnap.docs.map((d) => {
          const data = d.data() as {
            userId?: string;
            displayName?: string;
            username?: string;
            avatarUrl?: string;
          };
          return {
            userId: data.userId || d.id,
            displayName: data.displayName || 'User',
            username: data.username || 'user',
            avatarUrl: data.avatarUrl,
          };
        });

        const likerIds = likesSnap.docs.map((d) => (d.data() as { userId?: string }).userId || d.id);
        const viewerByUid = new Map(rawViewerList.map((v) => [v.userId, v]));

        const resolvedLikers = await Promise.all(
          likerIds.map(async (uid): Promise<ReactionPerson> => {
            const cached = viewerByUid.get(uid);
            if (cached) return cached;
            try {
              const pSnap = await getDoc(doc(db, 'profiles', uid));
              if (pSnap.exists()) {
                const p = pSnap.data() as PublicProfile;
                return {
                  userId: uid,
                  displayName: p.displayName || p.username || 'User',
                  username: p.username || 'user',
                  avatarUrl: p.avatarUrl,
                };
              }
            } catch {
              // ignore profile fetch error
            }
            return { userId: uid, displayName: 'STARKAR Member', username: uid.slice(0, 8) };
          }),
        );

        if (!cancelled) {
          setLikers(resolvedLikers);
          setViewers(rawViewerList);
        }
      } catch {
        if (!cancelled) {
          setLikers([]);
          setViewers([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadData();
    return () => {
      cancelled = true;
    };
  }, [entityType, entityId]);

  const activeList = tab === 'likes' ? likers : viewers;

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[78vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#121216] text-neutral-900 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-800 overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <h3 className="font-display text-xl font-semibold">Likes & Views</h3>
            <p className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
              {formatCompactNumber(likesCount)} likes · {formatCompactNumber(viewsCount)} views
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-2.5 px-5 pt-3.5 pb-2">
          <button
            onClick={() => setTab('likes')}
            className={`p-3 rounded-xl border text-left transition-colors ${
              tab === 'likes'
                ? 'border-[#C9A24B] bg-[#C9A24B]/10'
                : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#18181D]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C9A24B]">
              <Heart className="w-4 h-4 fill-[#C9A24B]" />
              Likes
            </div>
            <p className="text-xl font-bold tabular-nums mt-1">{formatCompactNumber(likesCount)}</p>
          </button>

          <button
            onClick={() => setTab('views')}
            className={`p-3 rounded-xl border text-left transition-colors ${
              tab === 'views'
                ? 'border-[#C9A24B] bg-[#C9A24B]/10'
                : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#18181D]'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C9A24B]">
              <Eye className="w-4 h-4" />
              Views
            </div>
            <p className="text-xl font-bold tabular-nums mt-1">{formatCompactNumber(viewsCount)}</p>
          </button>
        </div>

        {/* Users List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2 min-h-[180px]">
          {loading ? (
            <div className="py-12 flex items-center justify-center text-neutral-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : activeList.length === 0 ? (
            <p className="py-12 text-center text-xs text-neutral-500">
              {tab === 'likes' ? 'No likes yet.' : 'No views recorded yet.'}
            </p>
          ) : (
            activeList.map((person) => (
              <button
                key={`${tab}-${person.userId}`}
                onClick={() => {
                  onClose();
                  onViewProfile?.(person.userId);
                }}
                className="w-full flex items-center justify-between gap-3 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-[#1A1A20] text-left transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={person.avatarUrl} name={person.displayName} size="sm" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{person.displayName}</p>
                    <p className="text-[11px] text-neutral-500 truncate">@{person.username}</p>
                  </div>
                </div>
                {tab === 'likes' ? (
                  <Heart className="w-4 h-4 text-[#C9A24B] fill-[#C9A24B] shrink-0" />
                ) : (
                  <Eye className="w-4 h-4 text-neutral-400 shrink-0" />
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
