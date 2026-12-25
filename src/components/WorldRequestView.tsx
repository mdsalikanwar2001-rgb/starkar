import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  Crown,
  LogOut,
  Mic,
  MicOff,
  Send,
  Smile,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import type {
  PresenceDoc,
  WorldMode,
  WorldRoom,
  WorldRoomMember,
  WorldRoomMessage,
  WorldRoomSignal,
} from '../lib/types';
import { Avatar, FourFriendsIcon } from './BrandMark';

interface WorldRequestViewProps {
  activeRoomId: string | null;
  onChangeRoom: (roomId: string | null) => void;
  onViewProfile?: (uid: string) => void;
}

const MODE_OPTIONS: Array<{ mode: WorldMode; title: string; subtitle: string; maxMembers: number }> = [
  { mode: 'duo', title: 'DUO', subtitle: '2 Members', maxMembers: 2 },
  { mode: 'trio', title: 'TRIO', subtitle: '3 Members', maxMembers: 3 },
  { mode: 'squad', title: 'SQUAD', subtitle: '4 Members', maxMembers: 4 },
];

const QUICK_EMOJIS = ['😂', '🔥', '❤️', '👏', '😎', '🤝', '🎉', '👍', '😮', '💯', '🙌', '✨'];

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function RemoteAudio({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline className="hidden" />;
}

export function WorldRequestView({
  activeRoomId,
  onChangeRoom,
  onViewProfile,
}: WorldRequestViewProps) {
  const { profile } = useAuth();
  const [selectedMode, setSelectedMode] = useState<WorldMode>('duo');
  const [creating, setCreating] = useState(false);
  const [lobbyError, setLobbyError] = useState('');

  // Active room state
  const [room, setRoom] = useState<WorldRoom | null>(null);
  const [members, setMembers] = useState<WorldRoomMember[]>([]);
  const [messages, setMessages] = useState<WorldRoomMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [showEmoji, setShowEmoji] = useState(false);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'voice'>('chat');
  const [roomNotice, setRoomNotice] = useState('');
  const [followingMap, setFollowingMap] = useState<Record<string, boolean>>({});
  const [followBusy, setFollowBusy] = useState<string | null>(null);

  // Invite online followers modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [loadingFollowers, setLoadingFollowers] = useState(false);
  const [onlineFollowers, setOnlineFollowers] = useState<PresenceDoc[]>([]);
  const [invitedUids, setInvitedUids] = useState<Set<string>>(() => new Set());

  // WebRTC voice state
  const [micOn, setMicOn] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [micPermission, setMicPermission] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown');
  const [voiceError, setVoiceError] = useState('');
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const processedSignalsRef = useRef<Set<string>>(new Set());
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const isLeader = Boolean(room && profile?.uid && room.leaderId === profile.uid);

  // Clean up all WebRTC peer connections and mic stream
  const stopVoice = useCallback(async (updateDocFlag = true) => {
    peersRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // Ignore close errors
      }
    });
    peersRef.current.clear();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    processedSignalsRef.current.clear();
    setRemoteStreams({});
    setMicOn(false);
    setIsMuted(false);

    if (updateDocFlag && activeRoomId && profile?.uid) {
      await updateDoc(doc(db, 'world_rooms', activeRoomId, 'members', profile.uid), {
        micOn: false,
        isMuted: false,
      }).catch(() => {});
    }
  }, [activeRoomId, profile?.uid]);

  // Clean up voice on unmount or room change
  useEffect(() => {
    return () => {
      void stopVoice(false);
    };
  }, [activeRoomId, stopVoice]);

  // Check live microphone permission status when Voice tab opens
  useEffect(() => {
    if (activeTab !== 'voice') return;
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      setMicPermission('unknown');
      return;
    }
    let mounted = true;
    navigator.permissions
      .query({ name: 'microphone' as PermissionName })
      .then((status) => {
        if (!mounted) return;
        setMicPermission(status.state as 'granted' | 'prompt' | 'denied');
        status.onchange = () => {
          if (mounted) {
            setMicPermission(status.state as 'granted' | 'prompt' | 'denied');
          }
        };
      })
      .catch(() => {
        if (mounted) setMicPermission('unknown');
      });
    return () => {
      mounted = false;
    };
  }, [activeTab]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!roomNotice) return;
    const t = window.setTimeout(() => setRoomNotice(''), 3000);
    return () => window.clearTimeout(t);
  }, [roomNotice]);

  // Listen to active room, members, and messages
  useEffect(() => {
    if (!activeRoomId || !profile?.uid) {
      setRoom(null);
      setMembers([]);
      setMessages([]);
      return;
    }

    const roomUnsub = onSnapshot(
      doc(db, 'world_rooms', activeRoomId),
      (snap) => {
        if (!snap.exists()) {
          void stopVoice(false);
          setRoomNotice('Room band ho gaya hai.');
          onChangeRoom(null);
          return;
        }
        const data = { ...(snap.data() as WorldRoom), id: snap.id };
        if (data.status === 'closed') {
          void stopVoice(false);
          setRoomNotice('Leader ne room band kar diya.');
          onChangeRoom(null);
          return;
        }
        if (data.kickedIds?.includes(profile.uid)) {
          void stopVoice(false);
          setRoomNotice('Leader ne aapko group se nikal diya.');
          onChangeRoom(null);
          return;
        }
        setRoom(data);
      },
      () => {
        setRoomNotice('Room connection error.');
      }
    );

    const membersUnsub = onSnapshot(
      collection(db, 'world_rooms', activeRoomId, 'members'),
      (snap) => {
        const list: WorldRoomMember[] = [];
        snap.forEach((d) => {
          list.push(d.data() as WorldRoomMember);
        });
        setMembers(list);
      },
      () => {}
    );

    const msgsUnsub = onSnapshot(
      query(
        collection(db, 'world_rooms', activeRoomId, 'messages'),
        orderBy('createdAt', 'asc'),
        limit(100)
      ),
      (snap) => {
        const list: WorldRoomMessage[] = [];
        snap.forEach((d) => {
          list.push({ ...(d.data() as WorldRoomMessage), id: d.id });
        });
        setMessages(list);
      },
      () => {}
    );

    return () => {
      roomUnsub();
      membersUnsub();
      msgsUnsub();
    };
  }, [activeRoomId, profile?.uid, onChangeRoom, stopVoice]);

  // Check follow status for other room members
  useEffect(() => {
    if (!profile?.uid || members.length === 0) return;
    let cancelled = false;
    const checkFollows = async () => {
      const others = members.filter((m) => m.uid !== profile.uid);
      const next: Record<string, boolean> = {};
      await Promise.all(
        others.map(async (m) => {
          try {
            const snap = await getDoc(doc(db, 'follows', `${profile.uid}_${m.uid}`));
            next[m.uid] = snap.exists();
          } catch {
            next[m.uid] = false;
          }
        })
      );
      if (!cancelled) setFollowingMap(next);
    };
    void checkFollows();
    return () => {
      cancelled = true;
    };
  }, [members, profile?.uid]);

  // Helper to create or retrieve an RTCPeerConnection
  const getOrCreatePeer = useCallback(
    (peerUid: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          if (localStreamRef.current) {
            pc.addTrack(track, localStreamRef.current);
          }
        });
      }

      pc.onicecandidate = (evt) => {
        if (evt.candidate && activeRoomId && profile?.uid) {
          void addDoc(collection(db, 'world_rooms', activeRoomId, 'signals'), {
            fromUid: profile.uid,
            toUid: peerUid,
            kind: 'ice',
            payload: JSON.stringify(evt.candidate.toJSON()),
            createdAt: serverTimestamp(),
          }).catch(() => {});
        }
      };

      pc.ontrack = (evt) => {
        const [stream] = evt.streams;
        if (stream) {
          setRemoteStreams((prev) => ({ ...prev, [peerUid]: stream }));
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
          peersRef.current.delete(peerUid);
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[peerUid];
            return next;
          });
        }
      };

      peersRef.current.set(peerUid, pc);
      return pc;
    },
    [activeRoomId, profile?.uid]
  );

  // Incoming WebRTC signals listener (strictly filtered by toUid to match Firestore rules)
  useEffect(() => {
    if (!activeRoomId || !profile?.uid) return;
    if (!room?.memberIds?.includes(profile.uid)) return;

    const q = query(
      collection(db, 'world_rooms', activeRoomId, 'signals'),
      where('toUid', '==', profile.uid)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const sigId = change.doc.id;
          if (processedSignalsRef.current.has(sigId)) return;
          processedSignalsRef.current.add(sigId);

          const sig = change.doc.data() as WorldRoomSignal;
          void (async () => {
            try {
              const pc = getOrCreatePeer(sig.fromUid);
              const parsed = JSON.parse(sig.payload);
              if (sig.kind === 'offer') {
                await pc.setRemoteDescription(new RTCSessionDescription(parsed));
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                await addDoc(collection(db, 'world_rooms', activeRoomId, 'signals'), {
                  fromUid: profile.uid,
                  toUid: sig.fromUid,
                  kind: 'answer',
                  payload: JSON.stringify(answer),
                  createdAt: serverTimestamp(),
                });
              } else if (sig.kind === 'answer') {
                if (pc.signalingState === 'have-local-offer') {
                  await pc.setRemoteDescription(new RTCSessionDescription(parsed));
                }
              } else if (sig.kind === 'ice') {
                await pc.addIceCandidate(new RTCIceCandidate(parsed));
              }
            } catch {
              // Ignore transient WebRTC race conditions
            } finally {
              void deleteDoc(doc(db, 'world_rooms', activeRoomId, 'signals', sigId)).catch(() => {});
            }
          })();
        });
      },
      () => {}
    );

    return () => unsub();
  }, [activeRoomId, profile?.uid, room?.memberIds, getOrCreatePeer]);

  // Turn Mic On/Off and initiate WebRTC offers to current room members
  const handleToggleMic = async () => {
    if (!activeRoomId || !profile?.uid) return;
    setVoiceError('');
    if (micOn) {
      await stopVoice(true);
      return;
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setVoiceError('Aapke browser me Mic support available nahi hai.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      setMicPermission('granted');
      setMicOn(true);
      setIsMuted(false);

      await updateDoc(doc(db, 'world_rooms', activeRoomId, 'members', profile.uid), {
        micOn: true,
        isMuted: false,
      }).catch(() => {});

      const others = members.filter((m) => m.uid !== profile.uid);
      for (const m of others) {
        try {
          const pc = getOrCreatePeer(m.uid);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await addDoc(collection(db, 'world_rooms', activeRoomId, 'signals'), {
            fromUid: profile.uid,
            toUid: m.uid,
            kind: 'offer',
            payload: JSON.stringify(offer),
            createdAt: serverTimestamp(),
          });
        } catch {
          // Continue negotiating remaining peers
        }
      }
    } catch (err) {
      const e = err as { name?: string; message?: string };
      if (e?.name === 'NotFoundError' || e?.name === 'DevicesNotFoundError') {
        setVoiceError('Is device me microphone nahi mila. Headset ya mic connect karke try karein.');
      } else if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') {
        setMicPermission('denied');
        const policyBlocked = (e?.message || '').toLowerCase().includes('policy');
        setVoiceError(
          policyBlocked
            ? 'Preview window me mic block hai. App ko naye tab me khol kar ya address bar se Mic permission Allow karein.'
            : 'Mic blocked hai. Browser address bar ke lock/settings icon → Permissions → Microphone → Allow select karein, phir dobara Mic On dabayein.'
        );
      } else {
        setVoiceError('Mic start nahi ho saka. Browser me Microphone Allow karke retry karein.');
      }
    }
  };

  const handleToggleMute = async () => {
    if (!activeRoomId || !profile?.uid || !localStreamRef.current) return;
    const nextMuted = !isMuted;
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
    await updateDoc(doc(db, 'world_rooms', activeRoomId, 'members', profile.uid), {
      isMuted: nextMuted,
    }).catch(() => {});
  };

  // Send World Request & open Group Room as Leader
  const handleCreateWorldRequest = async () => {
    if (!profile?.uid) return;
    setLobbyError('');
    setCreating(true);
    try {
      const option = MODE_OPTIONS.find((o) => o.mode === selectedMode) || MODE_OPTIONS[0];
      const roomRef = doc(collection(db, 'world_rooms'));
      const roomId = roomRef.id;

      await setDoc(roomRef, {
        leaderId: profile.uid,
        mode: option.mode,
        maxMembers: option.maxMembers,
        memberIds: [profile.uid],
        kickedIds: [],
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'world_rooms', roomId, 'members', profile.uid), {
        uid: profile.uid,
        displayName: (profile.displayName || 'Creator').slice(0, 60),
        username: (profile.username || 'user').slice(0, 30),
        avatarUrl: profile.avatarUrl || '',
        isMuted: false,
        micOn: false,
        joinedAt: serverTimestamp(),
      });

      const expiresAt = new Date(Date.now() + 3 * 60 * 1000).toISOString();
      await addDoc(collection(db, 'world_requests'), {
        roomId,
        leaderId: profile.uid,
        senderId: profile.uid,
        senderName: (profile.displayName || 'Creator').slice(0, 60),
        senderUsername: (profile.username || 'user').slice(0, 30),
        senderAvatarUrl: profile.avatarUrl || '',
        mode: option.mode,
        maxMembers: option.maxMembers,
        scope: 'world',
        acceptedBy: [profile.uid],
        rejectedBy: [],
        status: 'open',
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      onChangeRoom(roomId);
    } catch {
      setLobbyError('World Request send nahi ho saka. Kripya dubara try karein.');
    } finally {
      setCreating(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomId || !profile?.uid) return;
    const text = chatText.trim();
    if (!text) return;
    setSendingMsg(true);
    try {
      await addDoc(collection(db, 'world_rooms', activeRoomId, 'messages'), {
        senderId: profile.uid,
        senderName: (profile.displayName || 'Creator').slice(0, 60),
        senderAvatarUrl: profile.avatarUrl || '',
        text: text.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      setChatText('');
      setShowEmoji(false);
    } catch {
      setRoomNotice('Message send nahi ho saka.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleKick = async (targetUid: string) => {
    if (!activeRoomId || !room || !isLeader || targetUid === profile?.uid) return;
    try {
      await updateDoc(doc(db, 'world_rooms', activeRoomId), {
        memberIds: arrayRemove(targetUid),
        kickedIds: arrayUnion(targetUid),
        updatedAt: serverTimestamp(),
      });
      await deleteDoc(doc(db, 'world_rooms', activeRoomId, 'members', targetUid)).catch(() => {});
      const pc = peersRef.current.get(targetUid);
      if (pc) {
        pc.close();
        peersRef.current.delete(targetUid);
      }
      setRemoteStreams((prev) => {
        const next = { ...prev };
        delete next[targetUid];
        return next;
      });
      setRoomNotice('Member ko group se nikal diya gaya.');
    } catch {
      setRoomNotice('Kick failed. Dubara try karein.');
    }
  };

  const handleToggleFollow = async (target: WorldRoomMember) => {
    if (!profile?.uid || target.uid === profile.uid) return;
    setFollowBusy(target.uid);
    const followRef = doc(db, 'follows', `${profile.uid}_${target.uid}`);
    const already = Boolean(followingMap[target.uid]);
    try {
      if (already) {
        await deleteDoc(followRef);
        await updateDoc(doc(db, 'profiles', profile.uid), {
          followingCount: increment(-1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(doc(db, 'profiles', target.uid), {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        setFollowingMap((prev) => ({ ...prev, [target.uid]: false }));
      } else {
        await setDoc(followRef, {
          followerId: profile.uid,
          followingId: target.uid,
          status: 'active',
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'profiles', profile.uid), {
          followingCount: increment(1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await updateDoc(doc(db, 'profiles', target.uid), {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await addDoc(collection(db, 'notifications'), {
          recipientId: target.uid,
          actorId: profile.uid,
          actorName: (profile.displayName || 'Creator').slice(0, 60),
          type: 'follow',
          message: `${profile.displayName || 'Someone'} started following you from World Request.`,
          isRead: false,
          createdAt: serverTimestamp(),
        }).catch(() => {});
        setFollowingMap((prev) => ({ ...prev, [target.uid]: true }));
      }
    } catch {
      setRoomNotice('Follow action update nahi ho saka.');
    } finally {
      setFollowBusy(null);
    }
  };

  const handleLeaveOrClose = async () => {
    if (!activeRoomId || !profile?.uid) return;
    await stopVoice(false);
    try {
      if (isLeader) {
        await updateDoc(doc(db, 'world_rooms', activeRoomId), {
          status: 'closed',
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(doc(db, 'world_rooms', activeRoomId), {
          memberIds: arrayRemove(profile.uid),
          updatedAt: serverTimestamp(),
        });
        await deleteDoc(doc(db, 'world_rooms', activeRoomId, 'members', profile.uid)).catch(() => {});
      }
    } catch {
      // Ignore cleanup errors
    } finally {
      onChangeRoom(null);
    }
  };

  // Load online followers for Invite modal (available to ALL room members)
  const openInviteModal = async () => {
    if (!profile?.uid || !room) return;
    setShowInviteModal(true);
    setLoadingFollowers(true);
    try {
      const followersSnap = await getDocs(
        query(
          collection(db, 'follows'),
          where('followingId', '==', profile.uid),
          limit(50)
        )
      );
      const followerIds = new Set<string>();
      followersSnap.forEach((d) => {
        const fid = d.data()?.followerId as string | undefined;
        if (fid && !room.memberIds?.includes(fid)) followerIds.add(fid);
      });

      const presenceSnap = await getDocs(
        query(collection(db, 'presence'), where('isOnline', '==', true), limit(50))
      );
      const cutoff = Date.now() - 3 * 60 * 1000;
      const list: PresenceDoc[] = [];
      presenceSnap.forEach((d) => {
        const p = d.data() as PresenceDoc;
        const lastMs = p.lastActiveAt?.toMillis?.() ?? 0;
        if (followerIds.has(p.uid) && lastMs >= cutoff) {
          list.push(p);
        }
      });
      setOnlineFollowers(list);
    } catch {
      setOnlineFollowers([]);
    } finally {
      setLoadingFollowers(false);
    }
  };

  const handleInviteFollower = async (target: PresenceDoc) => {
    if (!profile?.uid || !room || !activeRoomId) return;
    try {
      const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString();
      await addDoc(collection(db, 'world_requests'), {
        roomId: activeRoomId,
        leaderId: room.leaderId,
        senderId: profile.uid,
        senderName: (profile.displayName || 'Creator').slice(0, 60),
        senderUsername: (profile.username || 'user').slice(0, 30),
        senderAvatarUrl: profile.avatarUrl || '',
        mode: room.mode,
        maxMembers: room.maxMembers,
        scope: 'invite',
        targetUserIds: [target.uid],
        acceptedBy: [],
        rejectedBy: [],
        status: 'open',
        expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setInvitedUids((prev) => {
        const next = new Set(prev);
        next.add(target.uid);
        return next;
      });
    } catch {
      setRoomNotice('Invite bheja nahi ja saka.');
    }
  };

  const sortedMembers = useMemo(() => {
    if (!room) return members;
    return [...members].sort((a, b) => {
      if (a.uid === room.leaderId) return -1;
      if (b.uid === room.leaderId) return 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [members, room]);

  // ── Lobby View ─────────────────────────────────────────────────────────────
  if (!activeRoomId || !room) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-8 lg:py-12">
        <div className="text-center mb-8">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-[#C9A24B]/12 border border-[#C9A24B]/35 text-[#B38728] dark:text-[#E7C97A] flex items-center justify-center">
            <FourFriendsIcon className="w-9 h-9" />
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight mb-2">
            World Request
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Group size choose karein aur sare online users ko live request bhejein.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mb-7">
          {MODE_OPTIONS.map((opt) => {
            const active = selectedMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => setSelectedMode(opt.mode)}
                className={`p-5 rounded-2xl border text-center transition-all ${
                  active
                    ? 'border-[#C9A24B] bg-[#C9A24B]/12 shadow-lg shadow-[#C9A24B]/10'
                    : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111115] hover:border-[#C9A24B]/50'
                }`}
              >
                <div
                  className={`w-11 h-11 mx-auto mb-3 rounded-xl flex items-center justify-center ${
                    active
                      ? 'gold-gradient-bg text-[#09090B]'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Users className="w-5 h-5" />
                </div>
                <p className="text-lg font-bold tracking-wide">{opt.title}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {opt.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        {(lobbyError || roomNotice) && (
          <p className="mb-4 text-xs text-center text-[#B38728] dark:text-[#E7C97A] bg-[#C9A24B]/10 border border-[#C9A24B]/30 rounded-xl px-4 py-2.5">
            {lobbyError || roomNotice}
          </p>
        )}

        <button
          type="button"
          disabled={creating}
          onClick={() => void handleCreateWorldRequest()}
          className="w-full h-12 rounded-xl gold-gradient-bg text-[#09090B] text-sm font-bold tracking-wide flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition-opacity"
        >
          <FourFriendsIcon className="w-5 h-5" />
          {creating ? 'Sending Request...' : 'Send World Request'}
        </button>
      </div>
    );
  }

  // ── Active Group Room View ─────────────────────────────────────────────────
  return (
    <div className="max-w-4xl mx-auto px-4 py-5 lg:py-7 space-y-5">
      {/* Hidden audio elements for remote WebRTC peers */}
      {Object.entries(remoteStreams).map(([uid, stream]) => (
        <RemoteAudio key={uid} stream={stream} />
      ))}

      {/* Room Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#111115] border border-neutral-200 dark:border-neutral-800 px-4 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#C9A24B]/15 text-[#B38728] dark:text-[#E7C97A] flex items-center justify-center shrink-0">
            <FourFriendsIcon className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold uppercase tracking-wide">
                {room.mode} Room
              </h1>
              <span className="text-xs font-mono text-neutral-500">
                {sortedMembers.length}/{room.maxMembers}
              </span>
            </div>
            <p className="text-xs text-neutral-500 truncate">
              {isLeader ? 'You are the Group Leader' : 'Group Voice & Text Chat'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void openInviteModal()}
            className="h-9 px-3 rounded-lg border border-[#C9A24B]/50 text-[#9B731E] dark:text-[#E7C97A] text-xs font-semibold flex items-center gap-1.5 hover:bg-[#C9A24B]/10 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Invite Followers
          </button>
          <button
            type="button"
            onClick={() => void handleLeaveOrClose()}
            className="h-9 px-3 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1.5 hover:bg-red-500/10 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            {isLeader ? 'End Room' : 'Leave'}
          </button>
        </div>
      </div>

      {roomNotice && (
        <div className="text-xs text-center text-[#9B731E] dark:text-[#E7C97A] bg-[#C9A24B]/10 border border-[#C9A24B]/30 rounded-xl px-3.5 py-2">
          {roomNotice}
        </div>
      )}

      {/* Members Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {sortedMembers.map((member) => {
          const memberIsLeader = member.uid === room.leaderId;
          const isMe = member.uid === profile?.uid;
          const isFollowing = Boolean(followingMap[member.uid]);
          return (
            <div
              key={member.uid}
              className="rounded-2xl bg-white dark:bg-[#111115] border border-neutral-200 dark:border-neutral-800 p-3.5 flex items-center justify-between gap-3"
            >
              <button
                type="button"
                onClick={() => onViewProfile?.(member.uid)}
                className="flex items-center gap-3 min-w-0 flex-1 text-left"
              >
                <Avatar
                  src={member.avatarUrl}
                  name={member.displayName}
                  size="md"
                  hasStoryRing={member.micOn && !member.isMuted}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-semibold truncate">{member.displayName}</p>
                    {memberIsLeader && (
                      <span
                        title="Group Leader"
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#C9A24B]/15 text-[#9B731E] dark:text-[#E7C97A] text-[10px] font-bold shrink-0"
                      >
                        <Crown className="w-3 h-3" />
                        Leader
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-neutral-500">
                    <span className="truncate">@{member.username}</span>
                    <span>·</span>
                    <span
                      className={
                        member.micOn
                          ? member.isMuted
                            ? 'text-amber-500'
                            : 'text-emerald-500'
                          : 'text-neutral-400'
                      }
                    >
                      {member.micOn ? (member.isMuted ? 'Muted' : 'Mic On') : 'Mic Off'}
                    </span>
                  </div>
                </div>
              </button>

              {!isMe && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={followBusy === member.uid}
                    onClick={() => void handleToggleFollow(member)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors ${
                      isFollowing
                        ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
                        : 'gold-gradient-bg text-[#09090B]'
                    }`}
                  >
                    {isFollowing ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        Following
                      </>
                    ) : (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        Follow
                      </>
                    )}
                  </button>
                  {isLeader && (
                    <button
                      type="button"
                      onClick={() => void handleKick(member.uid)}
                      title="Kick Member"
                      className="h-8 px-2.5 rounded-lg border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-semibold flex items-center gap-1 hover:bg-red-500/10"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      KICK
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Empty waiting slots */}
        {Array.from({ length: Math.max(0, room.maxMembers - sortedMembers.length) }).map((_, i) => (
          <div
            key={`slot-${i}`}
            className="rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-800 p-3.5 flex items-center gap-3 text-neutral-400"
          >
            <div className="w-10 h-10 rounded-full border border-dashed border-neutral-300 dark:border-neutral-700 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <span className="text-xs">Waiting for player...</span>
          </div>
        ))}
      </div>

      {/* Chat / Mic Tabs */}
      <div className="rounded-2xl bg-white dark:bg-[#111115] border border-neutral-200 dark:border-neutral-800 overflow-hidden">
        <div className="grid grid-cols-2 border-b border-neutral-200 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className={`h-11 text-xs font-bold tracking-wide uppercase transition-colors ${
              activeTab === 'chat'
                ? 'text-[#9B731E] dark:text-[#E7C97A] border-b-2 border-[#C9A24B] bg-[#C9A24B]/[0.06]'
                : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
            }`}
          >
            Text Chat
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('voice')}
            className={`h-11 text-xs font-bold tracking-wide uppercase transition-colors ${
              activeTab === 'voice'
                ? 'text-[#9B731E] dark:text-[#E7C97A] border-b-2 border-[#C9A24B] bg-[#C9A24B]/[0.06]'
                : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
            }`}
          >
            Mic / Voice Chat
          </button>
        </div>

        {activeTab === 'chat' ? (
          <div className="flex flex-col h-[360px]">
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.length === 0 ? (
                <p className="text-xs text-center text-neutral-500 py-10">
                  Abhi koi message nahi hai. Pehla message ya emoji bhejein!
                </p>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderId === profile?.uid;
                  return (
                    <div key={msg.id} className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                      {!mine && (
                        <Avatar src={msg.senderAvatarUrl} name={msg.senderName} size="xs" />
                      )}
                      <div
                        className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-sm ${
                          mine
                            ? 'gold-gradient-bg text-[#09090B] font-medium'
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100'
                        }`}
                      >
                        {!mine && (
                          <p className="text-[10px] font-semibold opacity-70 mb-0.5">
                            {msg.senderName}
                          </p>
                        )}
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {showEmoji && (
              <div className="px-3 py-2 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap gap-1.5 bg-neutral-50 dark:bg-[#0D0D11]">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setChatText((prev) => `${prev}${em}`)}
                    className="w-8 h-8 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800 text-lg flex items-center justify-center"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => void handleSendMessage(e)}
              className="p-3 border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => setShowEmoji((v) => !v)}
                aria-label="Toggle emoji picker"
                className="w-10 h-10 rounded-xl border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 flex items-center justify-center hover:border-[#C9A24B]"
              >
                <Smile className="w-5 h-5" />
              </button>
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                maxLength={1000}
                placeholder="Type a message..."
                className="flex-1 h-10 px-3.5 rounded-xl bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
              />
              <button
                type="submit"
                disabled={sendingMsg || !chatText.trim()}
                className="h-10 px-4 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                Send
              </button>
            </form>
          </div>
        ) : (
          <div className="p-6 flex flex-col items-center justify-center text-center gap-4 min-h-[260px]">
            <div
              className={`w-20 h-20 rounded-full flex items-center justify-center border-2 transition-all ${
                micOn && !isMuted
                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-500'
                  : micOn && isMuted
                  ? 'border-amber-500 bg-amber-500/15 text-amber-500'
                  : 'border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
              }`}
            >
              {micOn && !isMuted ? <Mic className="w-9 h-9" /> : <MicOff className="w-9 h-9" />}
            </div>

            <div>
              <p className="text-sm font-semibold">
                {micOn ? (isMuted ? 'Mic Muted' : 'Voice Chat Live') : 'Voice Chat Off'}
              </p>
              <p className="text-xs text-neutral-500 mt-1">
                {Object.keys(remoteStreams).length} active audio connection(s)
              </p>
              {!micOn && micPermission !== 'unknown' && (
                <p
                  className={`text-[11px] mt-1 font-medium ${
                    micPermission === 'granted'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : micPermission === 'denied'
                      ? 'text-red-500'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  Permission: {micPermission === 'granted' ? 'Allowed' : micPermission === 'denied' ? 'Blocked (Allow in browser settings)' : 'Tap Mic On to allow'}
                </p>
              )}
            </div>

            {voiceError && (
              <div className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/25 rounded-xl px-3.5 py-2.5 max-w-sm leading-relaxed space-y-1.5">
                <p>{voiceError}</p>
                {micPermission === 'denied' && (
                  <p className="text-[11px] text-neutral-600 dark:text-neutral-300">
                    Chrome/Android: Upar URL bar ke left icon → Permissions → Microphone → Allow.
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => void handleToggleMic()}
                className={`h-11 px-5 rounded-xl text-xs font-bold flex items-center gap-2 transition-opacity ${
                  micOn
                    ? 'border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10'
                    : 'gold-gradient-bg text-[#09090B] hover:opacity-95'
                }`}
              >
                {micOn ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {micOn ? 'Mic Off' : 'Mic On'}
              </button>

              {micOn && (
                <button
                  type="button"
                  onClick={() => void handleToggleMute()}
                  className="h-11 px-5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-bold flex items-center gap-2 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  {isMuted ? <VolumeX className="w-4 h-4 text-amber-500" /> : <Volume2 className="w-4 h-4 text-emerald-500" />}
                  {isMuted ? 'Unmute' : 'Mute'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Invite Online Followers Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#121216] border border-neutral-200 dark:border-neutral-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Invite Online Followers</h2>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="p-1.5 rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingFollowers ? (
              <p className="text-xs text-center text-neutral-500 py-8">Loading online followers...</p>
            ) : onlineFollowers.length === 0 ? (
              <p className="text-xs text-center text-neutral-500 py-8">
                Abhi aapke koi followers online nahi hain.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2.5">
                {onlineFollowers.map((f) => {
                  const invited = invitedUids.has(f.uid);
                  return (
                    <div
                      key={f.uid}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={f.avatarUrl} name={f.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{f.displayName}</p>
                          <p className="text-[11px] text-emerald-500">Online · @{f.username}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={invited}
                        onClick={() => void handleInviteFollower(f)}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold shrink-0 ${
                          invited
                            ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                            : 'gold-gradient-bg text-[#09090B]'
                        }`}
                      >
                        {invited ? 'Invited' : 'Send Invite'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
