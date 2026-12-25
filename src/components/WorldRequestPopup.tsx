import { useEffect, useMemo, useRef, useState } from 'react';
import {
  arrayUnion,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import type { WorldMode, WorldRequest, WorldRoom } from '../lib/types';
import { Avatar } from './BrandMark';

interface WorldRequestPopupProps {
  currentRoomId: string | null;
  onJoinedRoom: (roomId: string) => void;
}

const MODE_LABEL: Record<WorldMode, string> = {
  duo: 'DUO',
  trio: 'TRIO',
  squad: 'SQUAD',
};

export function WorldRequestPopup({ currentRoomId, onJoinedRoom }: WorldRequestPopupProps) {
  const { profile } = useAuth();
  const [requests, setRequests] = useState<WorldRequest[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string>('');
  const heartbeatRef = useRef<number | null>(null);

  // Global online presence heartbeat (pauses when tab is hidden)
  useEffect(() => {
    if (!profile?.uid) return;
    const presenceRef = doc(db, 'presence', profile.uid);

    const writePresence = (isOnline: boolean) => {
      void setDoc(
        presenceRef,
        {
          uid: profile.uid,
          displayName: (profile.displayName || 'Creator').slice(0, 60),
          username: (profile.username || 'user').slice(0, 30),
          avatarUrl: profile.avatarUrl || '',
          isOnline,
          lastActiveAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {
        // Silent best-effort presence update
      });
    };

    const startHeartbeat = () => {
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      if (document.visibilityState === 'visible') {
        writePresence(true);
        heartbeatRef.current = window.setInterval(() => {
          if (document.visibilityState === 'visible') writePresence(true);
        }, 45000);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        startHeartbeat();
      } else {
        if (heartbeatRef.current) {
          window.clearInterval(heartbeatRef.current);
          heartbeatRef.current = null;
        }
        writePresence(false);
      }
    };

    const handlePageHide = () => writePresence(false);

    startHeartbeat();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      if (heartbeatRef.current) window.clearInterval(heartbeatRef.current);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      writePresence(false);
    };
  }, [profile?.uid, profile?.displayName, profile?.username, profile?.avatarUrl]);

  // Listen for open World Requests & invites in real time
  useEffect(() => {
    if (!profile?.uid) {
      setRequests([]);
      return;
    }

    const q = query(
      collection(db, 'world_requests'),
      where('status', '==', 'open'),
      limit(20)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: WorldRequest[] = [];
        snap.forEach((d) => {
          rows.push({ ...(d.data() as WorldRequest), id: d.id });
        });
        rows.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        setRequests(rows);
      },
      () => {
        // Ignore listener hiccups silently
      }
    );

    return () => unsub();
  }, [profile?.uid]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const activeRequest = useMemo(() => {
    if (!profile?.uid) return null;
    const nowIso = new Date().toISOString();
    return (
      requests.find((req) => {
        if (dismissedIds.has(req.id)) return false;
        if (req.senderId === profile.uid) return false;
        if (req.roomId && req.roomId === currentRoomId) return false;
        if (req.expiresAt && req.expiresAt <= nowIso) return false;
        if (req.acceptedBy?.includes(profile.uid)) return false;
        if (req.rejectedBy?.includes(profile.uid)) return false;
        if (req.scope === 'invite') {
          return Array.isArray(req.targetUserIds) && req.targetUserIds.includes(profile.uid);
        }
        return true;
      }) || null
    );
  }, [requests, profile?.uid, dismissedIds, currentRoomId]);

  const dismissLocal = (id: string) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  const handleReject = async (req: WorldRequest) => {
    if (!profile?.uid) return;
    dismissLocal(req.id);
    try {
      await updateDoc(doc(db, 'world_requests', req.id), {
        rejectedBy: arrayUnion(profile.uid),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Already dismissed locally
    }
  };

  const handleAccept = async (req: WorldRequest) => {
    if (!profile?.uid) return;
    setBusyId(req.id);
    try {
      const roomRef = doc(db, 'world_rooms', req.roomId);
      const roomSnap = await getDoc(roomRef);
      if (!roomSnap.exists()) {
        dismissLocal(req.id);
        setToast('Ye room ab band ho chuka hai.');
        return;
      }
      const room = roomSnap.data() as WorldRoom;
      if (room.status !== 'active') {
        dismissLocal(req.id);
        setToast('Ye room ab band ho chuka hai.');
        return;
      }
      if (room.kickedIds?.includes(profile.uid)) {
        dismissLocal(req.id);
        setToast('Leader ne aapko is room se remove kar diya hai.');
        return;
      }
      const alreadyIn = room.memberIds?.includes(profile.uid);
      if (!alreadyIn && (room.memberIds?.length ?? 0) >= room.maxMembers) {
        dismissLocal(req.id);
        setToast('Room full ho chuka hai.');
        return;
      }

      if (!alreadyIn) {
        await updateDoc(roomRef, {
          memberIds: arrayUnion(profile.uid),
          updatedAt: serverTimestamp(),
        });
      }

      await setDoc(doc(db, 'world_rooms', req.roomId, 'members', profile.uid), {
        uid: profile.uid,
        displayName: (profile.displayName || 'Creator').slice(0, 60),
        username: (profile.username || 'user').slice(0, 30),
        avatarUrl: profile.avatarUrl || '',
        isMuted: false,
        micOn: false,
        joinedAt: serverTimestamp(),
      });

      const nextCount = alreadyIn ? room.memberIds.length : (room.memberIds?.length ?? 0) + 1;
      await updateDoc(doc(db, 'world_requests', req.id), {
        acceptedBy: arrayUnion(profile.uid),
        ...(nextCount >= room.maxMembers ? { status: 'full' } : {}),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-critical status sync
      });

      dismissLocal(req.id);
      onJoinedRoom(req.roomId);
    } catch {
      dismissLocal(req.id);
      setToast('Room join nahi ho saka. Shayad room full ya close ho gaya.');
    } finally {
      setBusyId(null);
    }
  };

  if (!activeRequest && !toast) return null;

  return (
    <div className="fixed bottom-20 right-3 lg:bottom-5 lg:right-5 z-50 flex flex-col items-end gap-2 pointer-events-none">
      {toast && (
        <div className="pointer-events-auto rounded-xl bg-neutral-900 text-neutral-100 border border-[#C9A24B]/40 px-3.5 py-2 text-xs shadow-lg max-w-[260px]">
          {toast}
        </div>
      )}

      {activeRequest && (
        <div
          role="dialog"
          aria-label="World Request"
          className="pointer-events-auto w-[264px] rounded-2xl bg-white dark:bg-[#121216] border border-[#C9A24B]/50 shadow-2xl shadow-black/40 p-3.5"
        >
          <div className="flex items-center gap-3 mb-3">
            <Avatar
              src={activeRequest.senderAvatarUrl}
              name={activeRequest.senderName}
              size="md"
              hasStoryRing
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-50 truncate">
                {activeRequest.senderName}
              </p>
              <p className="text-xs font-semibold tracking-wider text-[#B38728] dark:text-[#E7C97A]">
                {MODE_LABEL[activeRequest.mode] || 'SQUAD'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busyId === activeRequest.id}
              onClick={() => void handleAccept(activeRequest)}
              className="h-9 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-bold tracking-wide hover:opacity-95 disabled:opacity-60 transition-opacity"
            >
              {busyId === activeRequest.id ? '...' : 'ACCEPT'}
            </button>
            <button
              type="button"
              disabled={busyId === activeRequest.id}
              onClick={() => void handleReject(activeRequest)}
              className="h-9 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-bold tracking-wide hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-60 transition-colors"
            >
              REJECT
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
