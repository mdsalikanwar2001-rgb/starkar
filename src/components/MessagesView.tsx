import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  Palette,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { decryptLockMessage, encryptLockMessage, hashLockPin } from '../lib/crypto';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { formatRelativeTime } from '../lib/media';
import type { ChatMessage, Conversation, CustomChatTheme, PublicProfile } from '../lib/types';
import { Avatar } from './BrandMark';

interface MessagesViewProps {
  preselectUid?: string | null;
  preselectName?: string | null;
  onClearPreselect?: () => void;
}

type ChatThemeKey = string;

interface ResolvedChatTheme {
  id: string;
  label: string;
  swatch: string;
  mineBubble: string;
  sendBtn: string;
  headerAccent: string;
  selectedRow: string;
  tintBg: string;
  isCustom?: boolean;
  bubbleBgHex?: string;
  bubbleTextHex?: string;
  tintBgHex?: string;
}

const CHAT_THEMES: Record<
  ChatThemeKey,
  {
    label: string;
    swatch: string;
    mineBubble: string;
    sendBtn: string;
    headerAccent: string;
    selectedRow: string;
    tintBg: string;
  }
> = {
  gold: {
    label: 'Royal Gold',
    swatch: '#C9A24B',
    mineBubble: 'bg-[#C9A24B] text-[#09090B]',
    sendBtn: 'gold-gradient-bg text-[#09090B]',
    headerAccent: 'text-[#C9A24B]',
    selectedRow: 'bg-[#C9A24B]/10',
    tintBg: 'bg-transparent',
  },
  midnight: {
    label: 'Midnight Blue',
    swatch: '#3B82F6',
    mineBubble: 'bg-blue-600 text-white',
    sendBtn: 'bg-blue-600 hover:bg-blue-500 text-white',
    headerAccent: 'text-blue-500',
    selectedRow: 'bg-blue-500/10',
    tintBg: 'bg-blue-500/[0.03]',
  },
  emerald: {
    label: 'Emerald',
    swatch: '#10B981',
    mineBubble: 'bg-emerald-600 text-white',
    sendBtn: 'bg-emerald-600 hover:bg-emerald-500 text-white',
    headerAccent: 'text-emerald-500',
    selectedRow: 'bg-emerald-500/10',
    tintBg: 'bg-emerald-500/[0.03]',
  },
  rose: {
    label: 'Velvet Rose',
    swatch: '#E11D48',
    mineBubble: 'bg-rose-600 text-white',
    sendBtn: 'bg-rose-600 hover:bg-rose-500 text-white',
    headerAccent: 'text-rose-500',
    selectedRow: 'bg-rose-500/10',
    tintBg: 'bg-rose-500/[0.03]',
  },
  violet: {
    label: 'Imperial Violet',
    swatch: '#7C3AED',
    mineBubble: 'bg-violet-600 text-white',
    sendBtn: 'bg-violet-600 hover:bg-violet-500 text-white',
    headerAccent: 'text-violet-500',
    selectedRow: 'bg-violet-500/10',
    tintBg: 'bg-violet-500/[0.03]',
  },
  slate: {
    label: 'Graphite Slate',
    swatch: '#64748B',
    mineBubble: 'bg-slate-700 text-white dark:bg-slate-600',
    sendBtn: 'bg-slate-700 hover:bg-slate-600 text-white',
    headerAccent: 'text-slate-500',
    selectedRow: 'bg-slate-500/10',
    tintBg: 'bg-slate-500/[0.03]',
  },
};

const TRANSLATE_LANGS = [
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'en', label: 'English' },
  { code: 'ur', label: 'اردو (Urdu)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'bn', label: 'বাংলা (Bengali)' },
  { code: 'mr', label: 'मराठी (Marathi)' },
  { code: 'es', label: 'Español' },
  { code: 'ar', label: 'العربية' },
] as const;

export function MessagesView({ preselectUid, preselectName, onClearPreselect }: MessagesViewProps) {
  const { profile, privateData, updatePrivatePrefs } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [msgText, setMsgText] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  // Lock Chat PIN state (held in memory only, never persisted in plaintext)
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockedConvIds, setUnlockedConvIds] = useState<Record<string, string>>({});

  // Feature #11: Custom Chat Theme picker + dynamic catalog themes
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [customThemes, setCustomThemes] = useState<CustomChatTheme[]>([]);

  // Feature #16: Hidden Chat Vault state
  const [showHiddenVault, setShowHiddenVault] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [showVaultPinModal, setShowVaultPinModal] = useState(false);
  const [vaultPinInput, setVaultPinInput] = useState('');
  const [vaultPinError, setVaultPinError] = useState('');

  // Feature #20: AI Chat Translate state
  const [translateTarget, setTranslateTarget] = useState<string>('hi');
  const [translatingIds, setTranslatingIds] = useState<Record<string, boolean>>({});
  const [translatedMap, setTranslatedMap] = useState<
    Record<string, { text: string; detectedLanguage: string; lang: string }>
  >({});

  const [showNewModal, setShowNewModal] = useState(false);
  const [directory, setDirectory] = useState<PublicProfile[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, PublicProfile>>({});
  const fetchedUidsRef = React.useRef<Set<string>>(new Set());
  const creatingDirectRef = React.useRef<Set<string>>(new Set());
  const [newTitle, setNewTitle] = useState('');
  const [newIsGroup, setNewIsGroup] = useState(false);
  const [newIsLocked, setNewIsLocked] = useState(false);
  const [newDisappearHrs, setNewDisappearHrs] = useState(0);
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  useEffect(() => {
    if (!profile) {
      setConversations([]);
      setMessages([]);
      setActiveConvId(null);
      return;
    }
    const uid = profile.uid;
    setConversations([]);
    setMessages([]);
    setActiveConvId(null);
    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', uid),
      orderBy('updatedAt', 'desc'),
      limit(40),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }))
          .filter((c) => Array.isArray(c.participantIds) && c.participantIds.includes(uid));
        setConversations(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations'),
    );
    return unsub;
  }, [profile?.uid]);

  useEffect(() => {
    if (!profile) return;
    getDocs(query(collection(db, 'chat_themes'), where('isActive', '==', true), limit(40)))
      .then((snap) => {
        setCustomThemes(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomChatTheme, 'id'>) })),
        );
      })
      .catch(() => {});
  }, [profile]);

  // Load real participant profiles (avatar, displayName, @username, online status)
  useEffect(() => {
    if (!profile || conversations.length === 0) return;
    const missing = new Set<string>();
    conversations.forEach((c) => {
      c.participantIds.forEach((uid) => {
        if (uid !== profile.uid && !fetchedUidsRef.current.has(uid)) {
          missing.add(uid);
          fetchedUidsRef.current.add(uid);
        }
      });
    });
    if (missing.size === 0) return;
    Promise.all(
      Array.from(missing).map(async (uid) => {
        try {
          const snap = await getDoc(doc(db, 'profiles', uid));
          return snap.exists() ? (snap.data() as PublicProfile) : null;
        } catch {
          return null;
        }
      }),
    ).then((loaded) => {
      const next: Record<string, PublicProfile> = {};
      loaded.forEach((p) => {
        if (p?.uid) next[p.uid] = p;
      });
      if (Object.keys(next).length > 0) {
        setProfilesMap((prev) => ({ ...prev, ...next }));
      }
    });
  }, [conversations, profile]);

  const activeConv = useMemo(() => {
    if (!profile || !activeConvId) return null;
    const found = conversations.find((c) => c.id === activeConvId) || null;
    if (!found || !Array.isArray(found.participantIds) || !found.participantIds.includes(profile.uid)) {
      return null;
    }
    return found;
  }, [conversations, activeConvId, profile]);

  // Immediately open or create 1:1 DM when clicking "Message" on a profile
  useEffect(() => {
    if (!profile || !preselectUid) return;
    const existing = conversations.find(
      (c) =>
        c.type === 'direct' &&
        Array.isArray(c.participantIds) &&
        c.participantIds.length === 2 &&
        c.participantIds.includes(profile.uid) &&
        c.participantIds.includes(preselectUid),
    );
    if (existing) {
      if (existing.isHidden && !vaultUnlocked) {
        setShowVaultPinModal(true);
      } else {
        setActiveConvId(existing.id);
      }
      onClearPreselect?.();
      return;
    }
    if (creatingDirectRef.current.has(preselectUid)) return;
    creatingDirectRef.current.add(preselectUid);
    onClearPreselect?.();
    const fallbackTitle = (preselectName || 'Direct Chat').slice(0, 80);
    addDoc(collection(db, 'conversations'), {
      type: 'direct',
      title: fallbackTitle,
      isLocked: false,
      isHidden: false,
      chatTheme: 'gold',
      disappearingHours: 0,
      participantIds: [profile.uid, preselectUid],
      createdBy: profile.uid,
      lastMessagePreview: 'Conversation started',
      lastMessageSenderId: profile.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
      .then((ref) => {
        setShowHiddenVault(false);
        setActiveConvId(ref.id);
      })
      .catch((err) => {
        creatingDirectRef.current.delete(preselectUid);
        handleFirestoreError(err, OperationType.CREATE, 'conversations');
      });
  }, [preselectUid, preselectName, conversations, profile, onClearPreselect, vaultUnlocked]);

  useEffect(() => {
    if (!showNewModal || !profile) return;
    getDocs(query(collection(db, 'profiles'), where('status', '==', 'active'), limit(30)))
      .then((snap) => {
        setDirectory(snap.docs.map((d) => d.data() as PublicProfile).filter((p) => p.uid !== profile.uid));
      })
      .catch(() => {});
  }, [showNewModal, profile]);

  useEffect(() => {
    if (!activeConvId || !profile || !activeConv) {
      setMessages([]);
      return;
    }
    setTranslatedMap({});
    setShowThemePicker(false);
    const q = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) })));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `conversations/${activeConvId}/messages`),
    );
    return unsub;
  }, [activeConvId, activeConv?.id, profile?.uid]);

  // Mark active conversation as read in privateData.lastReadMap
  useEffect(() => {
    if (!profile || !activeConvId || !activeConv) return;
    const updatedMs =
      activeConv.updatedAt && typeof activeConv.updatedAt.toMillis === 'function'
        ? activeConv.updatedAt.toMillis()
        : 0;
    const prevRead = privateData?.lastReadMap?.[activeConvId] || 0;
    if (updatedMs > prevRead && activeConv.lastMessageSenderId !== profile.uid) {
      const nextMap = { ...(privateData?.lastReadMap || {}), [activeConvId]: Date.now() + 2000 };
      void updatePrivatePrefs({ lastReadMap: nextMap });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId, activeConv?.updatedAt?.seconds, profile?.uid]);

  // Decrypt Lock Chat messages in-memory whenever unlocked PIN matches
  useEffect(() => {
    if (!activeConv || !activeConv.isLocked) {
      setDecryptedMap({});
      return;
    }
    const pin = unlockedConvIds[activeConv.id];
    if (!pin) return;

    let cancelled = false;
    Promise.all(
      messages
        .filter((m) => !m.isDeleted && m.isEncrypted && m.ciphertext && m.iv)
        .map(async (m) => {
          const plain = await decryptLockMessage(m.ciphertext!, m.iv!, pin, activeConv.id);
          return [m.id, plain ?? '[Wrong passphrase or unreadable ciphertext]'] as const;
        }),
    ).then((pairs) => {
      if (!cancelled) {
        setDecryptedMap(Object.fromEntries(pairs));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeConv, messages, unlockedConvIds]);

  const handleCreateConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const participants = Array.from(new Set([profile.uid, ...selectedParticipantIds])).slice(0, 50);
    try {
      const ref = await addDoc(collection(db, 'conversations'), {
        type: newIsGroup || participants.length > 2 ? 'group' : 'direct',
        title: (newTitle.trim() || (newIsGroup ? 'Private Circle' : 'Direct Conversation')).slice(0, 80),
        isLocked: newIsLocked,
        isHidden: false,
        chatTheme: 'gold',
        disappearingHours: Number(newDisappearHrs) || 0,
        participantIds: participants,
        createdBy: profile.uid,
        lastMessagePreview: newIsLocked ? 'Encrypted conversation created' : 'Conversation started',
        lastMessageSenderId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setShowNewModal(false);
      setNewTitle('');
      setSelectedParticipantIds([]);
      setNewIsLocked(false);
      setShowHiddenVault(false);
      setActiveConvId(ref.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'conversations');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activeConv || !msgText.trim()) return;
    const raw = msgText.trim().slice(0, 2000);
    setNotice('');

    try {
      if (activeConv.isLocked) {
        const pin = unlockedConvIds[activeConv.id];
        if (!pin) {
          setNotice('Unlock this conversation with its passphrase before sending encrypted messages.');
          return;
        }
        const { ciphertext, iv } = await encryptLockMessage(raw, pin, activeConv.id);
        await addDoc(collection(db, 'conversations', activeConv.id, 'messages'), {
          senderId: profile.uid,
          senderName: profile.displayName,
          text: '',
          ciphertext,
          iv,
          isEncrypted: true,
          messageType: 'text',
          isDeleted: false,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'conversations', activeConv.id), {
          lastMessagePreview: 'Encrypted message',
          lastMessageSenderId: profile.uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'conversations', activeConv.id, 'messages'), {
          senderId: profile.uid,
          senderName: profile.displayName,
          text: raw,
          isEncrypted: false,
          messageType: 'text',
          isDeleted: false,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'conversations', activeConv.id), {
          lastMessagePreview: raw.slice(0, 120),
          lastMessageSenderId: profile.uid,
          updatedAt: serverTimestamp(),
        });
      }
      setMsgText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `conversations/${activeConv.id}/messages`);
    }
  };

  // Feature #14: Delete for Everyone (revokes text/ciphertext for all participants)
  const handleDeleteForEveryone = async (msg: ChatMessage) => {
    if (!activeConv || msg.senderId !== profile?.uid) return;
    try {
      await updateDoc(doc(db, 'conversations', activeConv.id, 'messages', msg.id), {
        isDeleted: true,
        text: 'This message was deleted',
        ciphertext: '',
        iv: '',
      });
      const isLatest = messages[messages.length - 1]?.id === msg.id;
      if (isLatest) {
        await updateDoc(doc(db, 'conversations', activeConv.id), {
          lastMessagePreview: 'This message was deleted',
          updatedAt: serverTimestamp(),
        });
      }
      showToast('Deleted for everyone');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `conversations/${activeConv.id}/messages/${msg.id}`);
    }
  };

  const handlePermanentDeleteMsg = async (msgId: string) => {
    if (!activeConv) return;
    try {
      await deleteDoc(doc(db, 'conversations', activeConv.id, 'messages', msgId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `conversations/${activeConv.id}/messages/${msgId}`);
    }
  };

  // Feature #11: Update Custom Chat Theme
  const handleSetChatTheme = async (themeKey: ChatThemeKey) => {
    if (!activeConv) return;
    try {
      await updateDoc(doc(db, 'conversations', activeConv.id), {
        chatTheme: themeKey,
        updatedAt: serverTimestamp(),
      });
      setShowThemePicker(false);
      showToast(`Chat theme set to ${allThemesMap[themeKey]?.label || themeKey}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `conversations/${activeConv.id}`);
    }
  };

  // Feature #16: Hide / Unhide chat into PIN-locked Hidden Vault
  const handleToggleHideChat = async () => {
    if (!activeConv) return;
    const nextHidden = !activeConv.isHidden;
    try {
      await updateDoc(doc(db, 'conversations', activeConv.id), {
        isHidden: nextHidden,
        updatedAt: serverTimestamp(),
      });
      if (nextHidden) {
        setActiveConvId(null);
        showToast('Chat moved to Hidden Vault');
      } else {
        setShowHiddenVault(false);
        showToast('Chat restored to inbox');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `conversations/${activeConv.id}`);
    }
  };

  const handleOpenHiddenVault = () => {
    if (showHiddenVault) {
      setShowHiddenVault(false);
      return;
    }
    if (vaultUnlocked) {
      setShowHiddenVault(true);
      return;
    }
    setVaultPinInput('');
    setVaultPinError('');
    setShowVaultPinModal(true);
  };

  const handleVerifyOrSetVaultPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const pin = vaultPinInput.trim();
    if (pin.length < 4) {
      setVaultPinError('Enter at least 4 digits/characters.');
      return;
    }
    const hashed = await hashLockPin(pin, profile.uid);
    if (!privateData?.lockChatPinHash) {
      await updatePrivatePrefs({ lockChatPinHash: hashed });
      setVaultUnlocked(true);
      setShowHiddenVault(true);
      setShowVaultPinModal(false);
      setVaultPinInput('');
      showToast('Hidden Vault PIN created & unlocked');
      return;
    }
    if (hashed !== privateData.lockChatPinHash) {
      setVaultPinError('Incorrect Vault PIN. Try again.');
      return;
    }
    setVaultUnlocked(true);
    setShowHiddenVault(true);
    setShowVaultPinModal(false);
    setVaultPinInput('');
  };

  // Feature #20: Translate incoming message via Gemini AI (/api/ai/translate)
  const handleTranslateMsg = async (msgId: string, sourceText: string) => {
    if (!sourceText || sourceText === 'Decrypting...' || sourceText.startsWith('[Wrong passphrase')) {
      return;
    }
    setTranslatingIds((prev) => ({ ...prev, [msgId]: true }));
    setNotice('');
    try {
      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: sourceText, targetLang: translateTarget }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error || 'Translation unavailable right now.');
        return;
      }
      setTranslatedMap((prev) => ({
        ...prev,
        [msgId]: {
          text: data.translated || '',
          detectedLanguage: data.detectedLanguage || '',
          lang: translateTarget,
        },
      }));
    } catch {
      setNotice('Could not reach translation service. Please try again.');
    } finally {
      setTranslatingIds((prev) => {
        const next = { ...prev };
        delete next[msgId];
        return next;
      });
    }
  };

  const allThemesMap = useMemo(() => {
    const map: Record<string, ResolvedChatTheme> = {};
    Object.entries(CHAT_THEMES).forEach(([id, t]) => {
      map[id] = { id, ...t };
    });
    customThemes.forEach((ct) => {
      map[ct.id] = {
        id: ct.id,
        label: ct.label,
        swatch: ct.swatch,
        mineBubble: '',
        sendBtn: '',
        headerAccent: '',
        selectedRow: '',
        tintBg: '',
        isCustom: true,
        bubbleBgHex: ct.bubbleBg,
        bubbleTextHex: ct.bubbleText,
        tintBgHex: ct.tintBg || undefined,
      };
    });
    return map;
  }, [customThemes]);

  const isLockedAndClosed = Boolean(activeConv?.isLocked && !unlockedConvIds[activeConv.id]);
  const activeTheme: ResolvedChatTheme =
    allThemesMap[activeConv?.chatTheme || 'gold'] || allThemesMap.gold;

  const getOtherUser = (c: Conversation): PublicProfile | null => {
    if (!profile || c.type !== 'direct') return null;
    const otherId = c.participantIds.find((id) => id !== profile.uid);
    return otherId ? profilesMap[otherId] || null : null;
  };

  const isUserOnline = (u: PublicProfile | null): boolean => {
    if (!u || u.showActivityStatus === false) return false;
    const ts = u.updatedAt;
    if (!ts || typeof ts.toMillis !== 'function') return false;
    return Date.now() - ts.toMillis() < 24 * 60 * 60 * 1000;
  };

  const isConvUnread = (c: Conversation): boolean => {
    if (!profile || !c.lastMessageSenderId || c.lastMessageSenderId === profile.uid) return false;
    if (activeConvId === c.id) return false;
    const updatedMs =
      c.updatedAt && typeof c.updatedAt.toMillis === 'function' ? c.updatedAt.toMillis() : 0;
    const readMs = privateData?.lastReadMap?.[c.id] || 0;
    return updatedMs > readMs;
  };

  const hiddenCount = conversations.filter(
    (c) => profile && Array.isArray(c.participantIds) && c.participantIds.includes(profile.uid) && c.isHidden,
  ).length;
  const visibleConversations = conversations.filter((c) => {
    if (!profile || !Array.isArray(c.participantIds) || !c.participantIds.includes(profile.uid)) return false;
    const matchesVault = showHiddenVault ? Boolean(c.isHidden) : !c.isHidden;
    const other = getOtherUser(c);
    const label = `${c.title || ''} ${other?.displayName || ''} ${other?.username || ''}`.toLowerCase();
    const matchesSearch = !searchTerm.trim() || label.includes(searchTerm.toLowerCase());
    return matchesVault && matchesSearch;
  });

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-6">
      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-medium shadow-lg">
          {toast}
        </div>
      )}

      <div className="h-[calc(100vh-148px)] min-h-[560px] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] grid grid-cols-1 md:grid-cols-[310px_1fr] overflow-hidden">
        {/* Conversation List */}
        <aside
          className={`border-r border-neutral-200 dark:border-neutral-800 flex flex-col min-h-0 ${
            activeConv ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-display text-2xl font-semibold">
                {showHiddenVault ? 'Hidden Vault' : 'Messages'}
              </h1>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={handleOpenHiddenVault}
                  className={`p-2 rounded-lg border text-xs inline-flex items-center gap-1 transition-colors ${
                    showHiddenVault
                      ? 'border-[#C9A24B] bg-[#C9A24B]/15 text-[#A98230] dark:text-[#E7C97A]'
                      : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-[#C9A24B]'
                  }`}
                  title={showHiddenVault ? 'Back to inbox' : 'Open PIN-locked Hidden Vault'}
                >
                  {showHiddenVault ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  {hiddenCount > 0 && (
                    <span className="text-[10px] font-semibold tabular-nums">{hiddenCount}</span>
                  )}
                </button>
                <button
                  onClick={() => setShowNewModal(true)}
                  className="p-2 rounded-lg gold-gradient-bg text-[#09090B]"
                  title="New conversation"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {showHiddenVault && (
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#C9A24B]/10 border border-[#C9A24B]/30 text-[11px]">
                <span className="text-[#A98230] dark:text-[#E7C97A] font-medium">
                  Vault unlocked
                </span>
                <button
                  onClick={() => {
                    setVaultUnlocked(false);
                    setShowHiddenVault(false);
                    if (activeConv?.isHidden) setActiveConvId(null);
                  }}
                  className="underline hover:opacity-80"
                >
                  Lock Vault
                </button>
              </div>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={showHiddenVault ? 'Search hidden chats...' : 'Search chats...'}
                className="w-full h-9 pl-8 pr-3 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:border-[#C9A24B]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
            {visibleConversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-neutral-500 space-y-3">
                <p>
                  {showHiddenVault
                    ? 'No hidden chats yet. Open any chat and tap the eye icon to hide it here.'
                    : 'No conversations yet.'}
                </p>
                {!showHiddenVault && (
                  <button
                    onClick={() => setShowNewModal(true)}
                    className="text-[#C9A24B] font-medium hover:underline"
                  >
                    Start a direct or Lock Chat
                  </button>
                )}
              </div>
            ) : (
              visibleConversations.map((c) => {
                const selected = activeConv?.id === c.id;
                const rowTheme = allThemesMap[c.chatTheme || 'gold'] || allThemesMap.gold;
                const other = getOtherUser(c);
                const unread = isConvUnread(c);
                const online = isUserOnline(other);
                const displayLabel = other?.displayName || c.title || 'Direct Chat';
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      setActiveConvId(c.id);
                      setNotice('');
                      if (unread && privateData) {
                        void updatePrivatePrefs({
                          lastReadMap: { ...(privateData.lastReadMap || {}), [c.id]: Date.now() + 2000 },
                        });
                      }
                    }}
                    style={
                      selected && rowTheme.isCustom
                        ? { backgroundColor: `${rowTheme.swatch}1A` }
                        : undefined
                    }
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-start gap-3 ${
                      selected
                        ? rowTheme.isCustom
                          ? ''
                          : rowTheme.selectedRow
                        : 'hover:bg-neutral-50 dark:hover:bg-[#18181D]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      {other ? (
                        <Avatar src={other.avatarUrl} name={other.displayName || other.username} size="md" />
                      ) : (
                        <div
                          className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-[#1D1D22] flex items-center justify-center"
                          style={{ color: rowTheme.swatch }}
                        >
                          {c.isLocked ? (
                            <Lock className="w-4 h-4" />
                          ) : c.type === 'group' ? (
                            <Users className="w-4 h-4" />
                          ) : (
                            <ShieldCheck className="w-4 h-4" />
                          )}
                        </div>
                      )}
                      {online && !c.isHidden && (
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#111114] absolute bottom-0 right-0" />
                      )}
                      {c.isHidden && (
                        <span className="w-3.5 h-3.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 flex items-center justify-center absolute -bottom-0.5 -right-0.5">
                          <EyeOff className="w-2 h-2" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-xs truncate ${unread ? 'font-bold text-neutral-900 dark:text-white' : 'font-semibold'}`}>
                          {displayLabel}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] text-neutral-500">{formatRelativeTime(c.updatedAt)}</span>
                          {unread && <span className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" aria-label="Unread message" />}
                        </div>
                      </div>
                      {other?.username && (
                        <p className="text-[10px] text-[#C9A24B] truncate">@{other.username}</p>
                      )}
                      <p className={`text-[11px] truncate mt-0.5 ${unread ? 'font-semibold text-neutral-800 dark:text-neutral-100' : 'text-neutral-500'}`}>
                        {c.isLocked ? 'AES-GCM Lock Chat' : c.lastMessagePreview || 'No messages yet'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Active Conversation Pane */}
        <section
          style={activeTheme.isCustom && activeTheme.tintBgHex ? { backgroundColor: activeTheme.tintBgHex } : undefined}
          className={`flex flex-col min-h-0 ${!activeConv ? 'hidden md:flex' : 'flex'} ${activeTheme.tintBg}`}
        >
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <Lock className="w-10 h-10 text-[#C9A24B] mb-3" />
              <h2 className="font-display text-3xl font-semibold mb-1">Private Real-Time Messaging</h2>
              <p className="text-xs text-neutral-500 max-w-sm leading-relaxed">
                Start a direct message, custom-themed circle, hidden vault chat, or AES-GCM Lock Chat with instant AI translation.
              </p>
            </div>
          ) : (
            <>
              <header className="px-4 sm:px-5 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 relative bg-white/70 dark:bg-[#111114]/80 backdrop-blur-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => setActiveConvId(null)}
                    className="md:hidden p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  {(() => {
                    const activeOther = getOtherUser(activeConv);
                    const activeOnline = isUserOnline(activeOther);
                    return (
                      <div className="flex items-center gap-2.5 min-w-0">
                        {activeOther && (
                          <div className="relative shrink-0">
                            <Avatar src={activeOther.avatarUrl} name={activeOther.displayName || activeOther.username} size="sm" />
                            {activeOnline && (
                              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#111114] absolute -bottom-0.5 -right-0.5" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            {!activeOther && (
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: activeTheme.swatch }}
                              />
                            )}
                            <h2 className="text-sm font-semibold truncate">
                              {activeOther?.displayName || activeConv.title || 'Conversation'}
                            </h2>
                            {activeConv.isLocked && (
                              <Lock
                                className={`w-3.5 h-3.5 shrink-0 ${activeTheme.headerAccent}`}
                                style={activeTheme.isCustom ? { color: activeTheme.swatch } : undefined}
                              />
                            )}
                          </div>
                          <p className="text-[11px] text-neutral-500 truncate">
                            {activeOther?.username ? `@${activeOther.username}` : `${activeConv.participantIds.length} participants`}
                            {activeOnline ? ' · Active' : ''}
                            {activeConv.disappearingHours > 0 ? ` · ${activeConv.disappearingHours}h timer` : ''}
                            {activeConv.isHidden ? ' · Hidden Vault' : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Feature #20: Translate target language selector */}
                  <select
                    value={translateTarget}
                    onChange={(e) => setTranslateTarget(e.target.value)}
                    title="Translate target language"
                    className="hidden sm:block h-8 px-2 rounded-lg bg-neutral-100 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-[11px] focus:outline-none focus:border-[#C9A24B]"
                  >
                    {TRANSLATE_LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>

                  {/* Feature #11: Custom Chat Theme Picker */}
                  <button
                    onClick={() => setShowThemePicker((v) => !v)}
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:border-[#C9A24B] transition-colors"
                    title="Custom chat theme"
                  >
                    <Palette
                      className={`w-3.5 h-3.5 ${activeTheme.headerAccent}`}
                      style={activeTheme.isCustom ? { color: activeTheme.swatch } : undefined}
                    />
                  </button>

                  {/* Feature #16: Hide / Unhide Chat Lock */}
                  <button
                    onClick={handleToggleHideChat}
                    className={`p-2 rounded-lg border transition-colors ${
                      activeConv.isHidden
                        ? 'border-[#C9A24B] text-[#C9A24B]'
                        : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-[#C9A24B]'
                    }`}
                    title={activeConv.isHidden ? 'Unhide chat (return to inbox)' : 'Hide chat in PIN Vault'}
                  >
                    {activeConv.isHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>

                  {activeConv.isLocked && unlockedConvIds[activeConv.id] && (
                    <button
                      onClick={() => {
                        const next = { ...unlockedConvIds };
                        delete next[activeConv.id];
                        setUnlockedConvIds(next);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs inline-flex items-center gap-1 hover:border-[#C9A24B]"
                    >
                      <Lock className="w-3 h-3" />
                      <span className="hidden sm:inline">Re-lock</span>
                    </button>
                  )}
                </div>

                {/* Theme Swatch Popover */}
                {showThemePicker && (
                  <div className="absolute right-4 top-14 z-30 w-56 rounded-xl bg-white dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 shadow-xl p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold">Chat color theme</span>
                      <button onClick={() => setShowThemePicker(false)}>
                        <X className="w-3.5 h-3.5 text-neutral-500" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 max-h-60 overflow-y-auto">
                      {Object.values(allThemesMap).map((item) => {
                        const isSelected = (activeConv.chatTheme || 'gold') === item.id;
                        return (
                          <button
                            key={item.id}
                            onClick={() => handleSetChatTheme(item.id)}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-[11px] text-left transition-colors ${
                              isSelected
                                ? 'border-[#C9A24B] bg-[#C9A24B]/10 font-semibold'
                                : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                            }`}
                          >
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.swatch }}
                            />
                            <span className="truncate">{item.label.split(' ')[0]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </header>

              {isLockedAndClosed ? (
                <div className="flex-1 flex items-center justify-center p-6">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (unlockPin.trim().length < 4) {
                        setNotice('Enter a passphrase of at least 4 characters.');
                        return;
                      }
                      setUnlockedConvIds((prev) => ({ ...prev, [activeConv.id]: unlockPin.trim() }));
                      setUnlockPin('');
                      setNotice('');
                    }}
                    className="w-full max-w-sm rounded-2xl border border-[#C9A24B]/30 bg-neutral-50 dark:bg-[#16161B] p-6 space-y-4 text-center"
                  >
                    <KeyRound className="w-8 h-8 text-[#C9A24B] mx-auto" />
                    <h3 className="font-display text-2xl font-semibold">STARKAR Lock Chat</h3>
                    <p className="text-xs text-neutral-500 leading-relaxed">
                      Enter the shared passphrase to decrypt messages locally using Web Crypto AES-GCM 256-bit. Your passphrase is never stored on STARKAR servers.
                    </p>
                    <input
                      type="password"
                      value={unlockPin}
                      onChange={(e) => setUnlockPin(e.target.value)}
                      placeholder="Enter passphrase or PIN"
                      className="w-full h-11 px-3.5 rounded-lg bg-white dark:bg-[#0B0B0E] border border-neutral-200 dark:border-neutral-800 text-sm text-center focus:outline-none focus:border-[#C9A24B]"
                    />
                    {notice && <p className="text-xs text-red-500">{notice}</p>}
                    <button
                      type="submit"
                      className="w-full h-10 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Unlock Conversation
                    </button>
                  </form>
                </div>
              ) : (
                <>
                  <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
                    {messages.length === 0 ? (
                      <p className="text-xs text-neutral-500 text-center py-12">Send the first message.</p>
                    ) : (
                      messages.map((m) => {
                        const mine = m.senderId === profile?.uid;
                        const content = m.isDeleted
                          ? 'This message was deleted'
                          : m.isEncrypted
                            ? decryptedMap[m.id] || 'Decrypting...'
                            : m.text || '';
                        const tr = translatedMap[m.id];
                        const isTranslating = Boolean(translatingIds[m.id]);

                        return (
                          <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                            <div
                              style={
                                mine && !m.isDeleted && activeTheme.isCustom
                                  ? {
                                      backgroundColor: activeTheme.bubbleBgHex,
                                      color: activeTheme.bubbleTextHex,
                                    }
                                  : undefined
                              }
                              className={`group max-w-[82%] sm:max-w-[76%] rounded-2xl px-4 py-2.5 text-sm ${
                                m.isDeleted
                                  ? 'bg-neutral-100/80 dark:bg-[#19191F] text-neutral-400 italic border border-dashed border-neutral-300 dark:border-neutral-700'
                                  : mine
                                    ? `${activeTheme.mineBubble} rounded-br-sm`
                                    : 'bg-neutral-100 dark:bg-[#1A1A20] text-neutral-900 dark:text-neutral-100 rounded-bl-sm'
                              }`}
                            >
                              {!mine && !m.isDeleted && (
                                <p className="text-[10px] font-semibold opacity-70 mb-0.5">{m.senderName}</p>
                              )}

                              {/* Rich Shared Reel / Post Cover Preview Card */}
                              {!m.isDeleted && (m.sharedMediaUrl || m.sharedKind) && (
                                <div className="mb-2 rounded-xl overflow-hidden bg-black/85 text-white border border-white/15 w-[220px] sm:w-[240px]">
                                  {m.sharedMediaUrl ? (
                                    <div className="relative aspect-[4/3] bg-black">
                                      <img
                                        src={m.sharedMediaUrl}
                                        alt={m.sharedCaption || 'Shared media'}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover"
                                      />
                                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />
                                      <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-[10px] font-semibold">
                                        {m.sharedKind === 'reel' ? (
                                          <><Film className="w-3 h-3 text-[#E7C97A]" /> Reel</>
                                        ) : (
                                          <><ImageIcon className="w-3 h-3 text-[#E7C97A]" /> Post</>
                                        )}
                                      </span>
                                      {m.sharedKind === 'reel' && (
                                        <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                          <span className="w-10 h-10 rounded-full bg-black/60 border border-white/40 flex items-center justify-center">
                                            <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                                          </span>
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="px-3 py-2.5 bg-white/5 flex items-center gap-2 text-[11px] font-semibold text-[#E7C97A]">
                                      {m.sharedKind === 'reel' ? <Film className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
                                      <span>Shared {m.sharedKind === 'reel' ? 'Reel' : 'Post'}</span>
                                    </div>
                                  )}
                                  <div className="px-3 py-2 space-y-0.5">
                                    {m.sharedAuthorUsername && (
                                      <p className="text-[11px] font-semibold text-[#E7C97A]">@{m.sharedAuthorUsername}</p>
                                    )}
                                    {m.sharedCaption && (
                                      <p className="text-[11px] text-neutral-200 line-clamp-2 leading-snug">{m.sharedCaption}</p>
                                    )}
                                  </div>
                                </div>
                              )}

                              <p className="break-words leading-relaxed flex items-center gap-1.5">
                                {m.isDeleted && <Ban className="w-3.5 h-3.5 shrink-0" />}
                                <span>{content}</span>
                              </p>

                              {/* Inline Translated Output (#20) */}
                              {tr?.text && !m.isDeleted && (
                                <div className="mt-2 pt-2 border-t border-black/10 dark:border-white/15 text-xs opacity-95 space-y-0.5">
                                  <p className="text-[10px] uppercase tracking-wider opacity-65">
                                    {tr.detectedLanguage ? `${tr.detectedLanguage} → ` : ''}
                                    {TRANSLATE_LANGS.find((l) => l.code === tr.lang)?.label || tr.lang}
                                  </p>
                                  <p className="leading-relaxed">{tr.text}</p>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2.5 mt-1 px-1 text-[10px] text-neutral-500">
                              <span>{formatRelativeTime(m.createdAt)}</span>
                              {m.isEncrypted && !m.isDeleted && <span>· Encrypted</span>}

                              {/* Feature #20: Translate button for non-deleted incoming/readable messages */}
                              {!m.isDeleted && !mine && content && (
                                <button
                                  onClick={() => handleTranslateMsg(m.id, content)}
                                  disabled={isTranslating}
                                  className="inline-flex items-center gap-1 hover:text-[#C9A24B] disabled:opacity-50"
                                  title="Translate message"
                                >
                                  {isTranslating ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Languages className="w-3 h-3" />
                                  )}
                                  <span>{tr ? 'Re-translate' : `Translate (${translateTarget.toUpperCase()})`}</span>
                                </button>
                              )}

                              {/* Feature #14: Delete for Everyone */}
                              {mine && !m.isDeleted && (
                                <button
                                  onClick={() => handleDeleteForEveryone(m)}
                                  className="inline-flex items-center gap-1 hover:text-red-500"
                                  title="Delete for everyone"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete for all</span>
                                </button>
                              )}
                              {mine && m.isDeleted && (
                                <button
                                  onClick={() => handlePermanentDeleteMsg(m.id)}
                                  className="hover:text-red-500"
                                  title="Remove permanently"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {notice && <p className="px-5 pb-2 text-xs text-red-500">{notice}</p>}

                  <form
                    onSubmit={handleSendMessage}
                    className="p-3 sm:p-4 border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2 bg-white/80 dark:bg-[#111114]"
                  >
                    <input
                      value={msgText}
                      onChange={(e) => setMsgText(e.target.value)}
                      maxLength={2000}
                      placeholder={activeConv.isLocked ? 'Write an encrypted message...' : 'Write a message...'}
                      className="flex-1 h-11 px-4 rounded-xl bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
                    />
                    <button
                      type="submit"
                      style={
                        activeTheme.isCustom
                          ? {
                              backgroundColor: activeTheme.bubbleBgHex,
                              color: activeTheme.bubbleTextHex,
                            }
                          : undefined
                      }
                      className={`h-11 px-5 rounded-xl flex items-center justify-center transition-colors ${activeTheme.sendBtn}`}
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </>
              )}
            </>
          )}
        </section>
      </div>

      {/* Feature #16: Hidden Chat Vault PIN Modal */}
      {showVaultPinModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleVerifyOrSetVaultPin}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 text-center"
          >
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowVaultPinModal(false)}>
                <X className="w-4 h-4 text-neutral-500" />
              </button>
            </div>
            <EyeOff className="w-9 h-9 text-[#C9A24B] mx-auto" />
            <h2 className="font-display text-2xl font-semibold">
              {privateData?.lockChatPinHash ? 'Unlock Hidden Vault' : 'Set Hidden Vault PIN'}
            </h2>
            <p className="text-xs text-neutral-500 leading-relaxed">
              {privateData?.lockChatPinHash
                ? 'Enter your Lock Chat PIN to reveal hidden conversations.'
                : 'Create a 4+ character PIN (stored hashed) to lock and hide private conversations.'}
            </p>
            <input
              type="password"
              value={vaultPinInput}
              onChange={(e) => {
                setVaultPinInput(e.target.value);
                setVaultPinError('');
              }}
              placeholder="Enter Vault PIN"
              autoFocus
              className="w-full h-11 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-sm text-center focus:outline-none focus:border-[#C9A24B]"
            />
            {vaultPinError && <p className="text-xs text-red-500">{vaultPinError}</p>}
            <button
              type="submit"
              className="w-full h-10 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold"
            >
              {privateData?.lockChatPinHash ? 'Unlock Vault' : 'Create PIN & Open'}
            </button>
          </form>
        </div>
      )}

      {/* New Conversation Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">New Conversation</h2>
              <button onClick={() => setShowNewModal(false)} className="p-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-900">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateConversation} className="space-y-4">
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                maxLength={80}
                placeholder="Conversation title (e.g., Creative Vault)"
                className="w-full h-10 px-3.5 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs"
              />

              <div className="space-y-2 max-h-36 overflow-y-auto border border-neutral-200 dark:border-neutral-800 rounded-lg p-2">
                {directory.length === 0 ? (
                  <p className="text-[11px] text-neutral-500 p-2">You can also create a private self-vault Lock Chat right now.</p>
                ) : (
                  directory.map((p) => {
                    const checked = selectedParticipantIds.includes(p.uid);
                    return (
                      <label key={p.uid} className="flex items-center justify-between px-2.5 py-2 rounded hover:bg-neutral-100 dark:hover:bg-[#1A1A20] text-xs cursor-pointer">
                        <span>{p.displayName} <span className="text-neutral-500">@{p.username}</span></span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedParticipantIds((prev) => [...prev, p.uid]);
                            else setSelectedParticipantIds((prev) => prev.filter((id) => id !== p.uid));
                          }}
                          className="accent-[#C9A24B]"
                        />
                      </label>
                    );
                  })
                )}
              </div>

              <label className="flex items-center justify-between text-xs p-3 rounded-lg border border-neutral-200 dark:border-neutral-800 cursor-pointer">
                <span>Enable STARKAR Lock Chat (AES-GCM 256)</span>
                <input type="checkbox" checked={newIsLocked} onChange={(e) => setNewIsLocked(e.target.checked)} className="accent-[#C9A24B]" />
              </label>

              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-500">Disappearing timer (hours, 0 = off)</span>
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={newDisappearHrs}
                  onChange={(e) => setNewDisappearHrs(Number(e.target.value))}
                  className="w-20 h-9 px-2 rounded-lg bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-right tabular-nums"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowNewModal(false)} className="px-4 py-2 text-xs text-neutral-500">Cancel</button>
                <button type="submit" className="px-5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold">Create Chat</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
