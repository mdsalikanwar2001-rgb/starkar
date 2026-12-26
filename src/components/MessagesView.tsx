import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Check,
  Edit2,
  Eye,
  EyeOff,
  Film,
  Forward,
  Image as ImageIcon,
  KeyRound,
  Languages,
  Lock,
  MoreHorizontal,
  Palette,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Unlock,
  UserX,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  arrayUnion,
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
import { formatRelativeTime, isVideoMedia } from '../lib/media';
import type { ChatMessage, Conversation, CustomChatTheme, PublicProfile } from '../lib/types';
import { Avatar } from './BrandMark';
import { FullscreenMediaModal, type FullscreenLookup } from './FullscreenMediaModal';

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
  const [inboxFilter, setInboxFilter] = useState<'all' | 'direct' | 'group'>('all');

  // Lock Chat PIN state (held in memory only, never persisted in plaintext)
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockedConvIds, setUnlockedConvIds] = useState<Record<string, string>>({});

  // Feature #11: Custom Chat Theme picker + 3-Dot DM Header Menu
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [customThemes, setCustomThemes] = useState<CustomChatTheme[]>([]);

  // Feature #16: Hidden Chat Vault state
  const [showHiddenVault, setShowHiddenVault] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [showVaultPinModal, setShowVaultPinModal] = useState(false);
  const [vaultPinInput, setVaultPinInput] = useState('');
  const [vaultPinError, setVaultPinError] = useState('');

  // Feature #20: AI Chat Translate + Hold Message Action Sheet + Edit + Forward + Fullscreen Player
  const [translateTarget, setTranslateTarget] = useState<string>('hi');
  const [translatingIds, setTranslatingIds] = useState<Record<string, boolean>>({});
  const [translatedMap, setTranslatedMap] = useState<
    Record<string, { text: string; detectedLanguage: string; lang: string }>
  >({});
  const [actionMsg, setActionMsg] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<{ id: string; text: string } | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [fullscreenLookup, setFullscreenLookup] = useState<FullscreenLookup | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);

  const [showNewModal, setShowNewModal] = useState(false);
  const [directory, setDirectory] = useState<PublicProfile[]>([]);
  const [profilesMap, setProfilesMap] = useState<Record<string, PublicProfile>>({});
  const fetchedUidsRef = useRef<Set<string>>(new Set());
  const creatingDirectRef = useRef<Set<string>>(new Set());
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
    setShowChatMenu(false);
    setActionMsg(null);
    setEditingMsg(null);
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

  // Delete for You (hides message only for current user)
  const handleDeleteForYou = async (msg: ChatMessage) => {
    if (!activeConv || !profile) return;
    try {
      await updateDoc(doc(db, 'conversations', activeConv.id, 'messages', msg.id), {
        hiddenForIds: arrayUnion(profile.uid),
      });
      showToast('Message deleted for you');
    } catch {
      showToast('Unable to hide message.');
    }
  };

  // Edit Message (sender only)
  const handleSaveEditedMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !editingMsg || !profile) return;
    const clean = editingMsg.text.trim().slice(0, 2000);
    if (!clean) return;
    try {
      await updateDoc(doc(db, 'conversations', activeConv.id, 'messages', editingMsg.id), {
        text: clean,
        isEdited: true,
      });
      const isLatest = messages[messages.length - 1]?.id === editingMsg.id;
      if (isLatest) {
        await updateDoc(doc(db, 'conversations', activeConv.id), {
          lastMessagePreview: clean.slice(0, 120),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      setEditingMsg(null);
      showToast('Message updated');
    } catch {
      showToast('Unable to edit message.');
    }
  };

  // Forward Message to another DM or Group
  const handleForwardToConversation = async (targetConv: Conversation, msg: ChatMessage) => {
    if (!profile) return;
    const sourceText = msg.isEncrypted
      ? decryptedMap[msg.id] || msg.text || 'Forwarded message'
      : msg.text || '';
    try {
      await addDoc(collection(db, 'conversations', targetConv.id, 'messages'), {
        senderId: profile.uid,
        senderName: profile.displayName,
        text: sourceText ? `Forwarded: ${sourceText}`.slice(0, 2000) : 'Forwarded media',
        isEncrypted: false,
        messageType: 'text',
        isDeleted: false,
        ...(msg.sharedKind ? { sharedKind: msg.sharedKind } : {}),
        ...(msg.sharedEntityId ? { sharedEntityId: msg.sharedEntityId } : {}),
        ...(msg.sharedAuthorUsername ? { sharedAuthorUsername: msg.sharedAuthorUsername } : {}),
        ...(msg.sharedCaption ? { sharedCaption: msg.sharedCaption } : {}),
        ...(msg.sharedMediaUrl ? { sharedMediaUrl: msg.sharedMediaUrl } : {}),
        ...(msg.sharedMediaType ? { sharedMediaType: msg.sharedMediaType } : {}),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'conversations', targetConv.id), {
        lastMessagePreview: (sourceText || `Forwarded ${msg.sharedKind || 'message'}`).slice(0, 120),
        lastMessageSenderId: profile.uid,
        updatedAt: serverTimestamp(),
      });
      setForwardMsg(null);
      showToast(`Forwarded to ${getOtherUser(targetConv)?.displayName || targetConv.title || 'chat'}`);
    } catch {
      showToast('Unable to forward message.');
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
    const matchesType =
      inboxFilter === 'all'
        ? c.type === 'direct' || c.type === 'group'
        : inboxFilter === 'direct'
          ? c.type === 'direct'
          : c.type === 'group';
    const other = getOtherUser(c);
    const label = `${c.title || ''} ${other?.displayName || ''} ${other?.username || ''}`.toLowerCase();
    const matchesSearch = !searchTerm.trim() || label.includes(searchTerm.toLowerCase());
    return matchesVault && matchesType && matchesSearch;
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

            {/* Strictly User-to-User Messages & Groups Filter (No Posts/Reels feed here) */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-neutral-100 dark:bg-[#18181D] text-[11px] font-medium">
              {([
                { id: 'all', label: 'All' },
                { id: 'direct', label: 'Messages' },
                { id: 'group', label: 'Groups' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setInboxFilter(tab.id)}
                  className={`py-1.5 rounded-md transition-colors ${
                    inboxFilter === tab.id
                      ? 'bg-white dark:bg-[#23232A] text-neutral-900 dark:text-[#E7C97A] shadow-sm font-semibold'
                      : 'text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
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
                  {/* Feature #11: Custom Chat Theme Picker */}
                  <button
                    onClick={() => {
                      setShowChatMenu(false);
                      setShowThemePicker((v) => !v);
                    }}
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:border-[#C9A24B] transition-colors"
                    title="Custom chat theme"
                  >
                    <Palette
                      className={`w-3.5 h-3.5 ${activeTheme.headerAccent}`}
                      style={activeTheme.isCustom ? { color: activeTheme.swatch } : undefined}
                    />
                  </button>

                  {/* 3-Dot Menu inside every DM (Contains Hide Chat, Translate Language, Re-lock) */}
                  <button
                    onClick={() => {
                      setShowThemePicker(false);
                      setShowChatMenu((v) => !v);
                    }}
                    aria-label="Conversation options"
                    title="Chat Options"
                    className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-[#C9A24B] transition-colors"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </div>

                {/* 3-Dot DM Menu Popover */}
                {showChatMenu && (
                  <div className="absolute right-4 top-14 z-30 w-60 rounded-xl bg-white dark:bg-[#16161B] border border-neutral-200 dark:border-neutral-800 shadow-xl p-2 space-y-1">
                    <button
                      onClick={() => {
                        setShowChatMenu(false);
                        void handleToggleHideChat();
                      }}
                      className="w-full px-3 py-2.5 rounded-lg text-left text-xs font-medium hover:bg-neutral-100 dark:hover:bg-[#1F1F26] flex items-center gap-2.5"
                    >
                      {activeConv.isHidden ? (
                        <><Eye className="w-4 h-4 text-[#C9A24B]" /><span>Unhide Chat (Restore)</span></>
                      ) : (
                        <><EyeOff className="w-4 h-4 text-[#C9A24B]" /><span>Hide Chat</span></>
                      )}
                    </button>

                    <button
                      onClick={() => {
                        setShowChatMenu(false);
                        setShowThemePicker(true);
                      }}
                      className="w-full px-3 py-2.5 rounded-lg text-left text-xs font-medium hover:bg-neutral-100 dark:hover:bg-[#1F1F26] flex items-center gap-2.5"
                    >
                      <Palette className="w-4 h-4 text-[#C9A24B]" />
                      <span>Chat Color Theme</span>
                    </button>

                    {activeConv.isLocked && unlockedConvIds[activeConv.id] && (
                      <button
                        onClick={() => {
                          setShowChatMenu(false);
                          const next = { ...unlockedConvIds };
                          delete next[activeConv.id];
                          setUnlockedConvIds(next);
                        }}
                        className="w-full px-3 py-2.5 rounded-lg text-left text-xs font-medium hover:bg-neutral-100 dark:hover:bg-[#1F1F26] flex items-center gap-2.5"
                      >
                        <Lock className="w-4 h-4 text-[#C9A24B]" />
                        <span>Re-lock Conversation</span>
                      </button>
                    )}

                    <div className="px-3 py-2 border-t border-neutral-100 dark:border-neutral-800 space-y-1">
                      <span className="text-[10px] uppercase tracking-wider text-neutral-500">Default Translate Language</span>
                      <select
                        value={translateTarget}
                        onChange={(e) => setTranslateTarget(e.target.value)}
                        className="w-full h-8 px-2 rounded-lg bg-neutral-100 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-[11px] focus:outline-none focus:border-[#C9A24B]"
                      >
                        {TRANSLATE_LANGS.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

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
                    {messages.filter((m) => !(profile && m.hiddenForIds?.includes(profile.uid))).length === 0 ? (
                      <p className="text-xs text-neutral-500 text-center py-12">Send the first message.</p>
                    ) : (
                      messages
                        .filter((m) => !(profile && m.hiddenForIds?.includes(profile.uid)))
                        .map((m) => {
                          const mine = m.senderId === profile?.uid;
                          const content = m.isDeleted
                            ? 'This message was deleted'
                            : m.isEncrypted
                              ? decryptedMap[m.id] || 'Decrypting...'
                              : m.text || '';
                          const tr = translatedMap[m.id];
                          const sharedIsVideo = isVideoMedia(m.sharedMediaUrl, m.sharedMediaType);

                          const cancelHold = () => {
                            if (holdTimerRef.current) {
                              window.clearTimeout(holdTimerRef.current);
                              holdTimerRef.current = null;
                            }
                          };

                          return (
                            <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                              <div
                                onPointerDown={() => {
                                  if (m.isDeleted) return;
                                  holdTriggeredRef.current = false;
                                  cancelHold();
                                  holdTimerRef.current = window.setTimeout(() => {
                                    holdTriggeredRef.current = true;
                                    setActionMsg(m);
                                  }, 420);
                                }}
                                onPointerUp={cancelHold}
                                onPointerLeave={cancelHold}
                                onPointerCancel={cancelHold}
                                onPointerMove={cancelHold}
                                onContextMenu={(e) => {
                                  if (m.isDeleted) return;
                                  e.preventDefault();
                                  setActionMsg(m);
                                }}
                                style={
                                  mine && !m.isDeleted && activeTheme.isCustom
                                    ? {
                                        backgroundColor: activeTheme.bubbleBgHex,
                                        color: activeTheme.bubbleTextHex,
                                      }
                                    : undefined
                                }
                                title={m.isDeleted ? undefined : 'Hold message for actions (Delete, Edit, Translate, Forward)'}
                                className={`group max-w-[82%] sm:max-w-[76%] rounded-2xl px-4 py-2.5 text-sm select-none ${
                                  m.isDeleted
                                    ? 'bg-neutral-100/80 dark:bg-[#19191F] text-neutral-400 italic border border-dashed border-neutral-300 dark:border-neutral-700'
                                    : mine
                                      ? `${activeTheme.mineBubble} rounded-br-sm cursor-pointer`
                                      : 'bg-neutral-100 dark:bg-[#1A1A20] text-neutral-900 dark:text-neutral-100 rounded-bl-sm cursor-pointer'
                                }`}
                              >
                                {!mine && !m.isDeleted && (
                                  <p className="text-[10px] font-semibold opacity-70 mb-0.5">{m.senderName}</p>
                                )}

                                {/* Clickable Shared Reel / Post Preview Card -> Opens Fullscreen Player */}
                                {!m.isDeleted && (m.sharedMediaUrl || m.sharedKind) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (holdTriggeredRef.current) return;
                                      setFullscreenLookup({
                                        kind: m.sharedKind || 'reel',
                                        entityId: m.sharedEntityId || '',
                                        fallbackMediaUrl: m.sharedMediaUrl,
                                        fallbackMediaType: sharedIsVideo ? 'video' : 'image',
                                        fallbackAuthorUsername: m.sharedAuthorUsername,
                                        fallbackCaption: m.sharedCaption,
                                      });
                                    }}
                                    className="mb-2 block text-left rounded-xl overflow-hidden bg-black/85 text-white border border-white/15 w-[220px] sm:w-[240px] hover:border-[#C9A24B] transition-colors"
                                  >
                                    {m.sharedMediaUrl ? (
                                      <div className="relative aspect-[4/3] bg-black">
                                        {sharedIsVideo ? (
                                          <video
                                            src={m.sharedMediaUrl}
                                            muted
                                            playsInline
                                            preload="metadata"
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          <img
                                            src={m.sharedMediaUrl}
                                            alt={m.sharedCaption || 'Shared media'}
                                            referrerPolicy="no-referrer"
                                            className="w-full h-full object-cover"
                                          />
                                        )}
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20" />
                                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-[10px] font-semibold">
                                          {m.sharedKind === 'reel' ? (
                                            <><Film className="w-3 h-3 text-[#E7C97A]" /> Reel</>
                                          ) : (
                                            <><ImageIcon className="w-3 h-3 text-[#E7C97A]" /> Post</>
                                          )}
                                        </span>
                                        {(m.sharedKind === 'reel' || sharedIsVideo) && (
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
                                        <span>Tap to view {m.sharedKind === 'reel' ? 'Reel' : 'Post'}</span>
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
                                  </button>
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

                              <div className="flex items-center gap-2 mt-1 px-1 text-[10px] text-neutral-500">
                                <span>{formatRelativeTime(m.createdAt)}</span>
                                {m.isEdited && !m.isDeleted && <span>· Edited</span>}
                                {m.isEncrypted && !m.isDeleted && <span>· Encrypted</span>}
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

                  {editingMsg ? (
                    <form
                      onSubmit={handleSaveEditedMessage}
                      className="p-3 sm:p-4 border-t border-[#C9A24B]/40 bg-[#C9A24B]/10 space-y-2"
                    >
                      <div className="flex items-center justify-between text-[11px] text-[#C9A24B] font-semibold">
                        <span className="inline-flex items-center gap-1">
                          <Edit2 className="w-3 h-3" /> Editing message
                        </span>
                        <button type="button" onClick={() => setEditingMsg(null)} className="text-neutral-500 hover:text-neutral-900 dark:hover:text-white">
                          Cancel
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          value={editingMsg.text}
                          onChange={(e) => setEditingMsg((cur) => (cur ? { ...cur, text: e.target.value } : cur))}
                          maxLength={2000}
                          autoFocus
                          className="flex-1 h-11 px-4 rounded-xl bg-white dark:bg-[#18181D] border border-[#C9A24B] text-sm focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="h-11 px-4 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Check className="w-4 h-4" /> Save
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form
                      onSubmit={handleSendMessage}
                      className="p-3 sm:p-4 border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2 bg-white/80 dark:bg-[#111114]"
                    >
                      <input
                        value={msgText}
                        onChange={(e) => setMsgText(e.target.value)}
                        maxLength={2000}
                        placeholder={activeConv.isLocked ? 'Write an encrypted message...' : 'Write a message... (hold any bubble for options)'}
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
                  )}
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

      {/* Long-Press Message Action Sheet: Delete for you, Delete for everyone, Edit, Translate, Forward */}
      {actionMsg && (
        <div
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActionMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 p-5 space-y-2.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
              <p className="text-xs font-medium text-neutral-500 truncate pr-4">
                {actionMsg.isEncrypted
                  ? decryptedMap[actionMsg.id] || 'Encrypted message'
                  : actionMsg.text || (actionMsg.sharedKind ? `Shared ${actionMsg.sharedKind}` : 'Message')}
              </p>
              <button onClick={() => setActionMsg(null)} className="p-1 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800">
                <X className="w-4 h-4" />
              </button>
            </div>

            {actionMsg.senderId === profile?.uid && !actionMsg.isEncrypted && !actionMsg.isDeleted && (
              <button
                onClick={() => {
                  setEditingMsg({ id: actionMsg.id, text: actionMsg.text || '' });
                  setActionMsg(null);
                }}
                className="w-full py-3 px-4 rounded-xl bg-neutral-100 dark:bg-[#1C1C22] hover:bg-[#C9A24B]/15 text-sm font-medium flex items-center gap-3"
              >
                <Edit2 className="w-4 h-4 text-[#C9A24B]" />
                Edit
              </button>
            )}

            {!actionMsg.isDeleted && (
              <button
                onClick={() => {
                  const contentText = actionMsg.isEncrypted
                    ? decryptedMap[actionMsg.id] || ''
                    : actionMsg.text || '';
                  if (contentText) void handleTranslateMsg(actionMsg.id, contentText);
                  setActionMsg(null);
                }}
                disabled={Boolean(translatingIds[actionMsg.id])}
                className="w-full py-3 px-4 rounded-xl bg-neutral-100 dark:bg-[#1C1C22] hover:bg-[#C9A24B]/15 text-sm font-medium flex items-center justify-between"
              >
                <span className="flex items-center gap-3">
                  <Languages className="w-4 h-4 text-[#C9A24B]" />
                  Translate ({translateTarget.toUpperCase()})
                </span>
              </button>
            )}

            {!actionMsg.isDeleted && (
              <button
                onClick={() => {
                  setForwardMsg(actionMsg);
                  setActionMsg(null);
                }}
                className="w-full py-3 px-4 rounded-xl bg-neutral-100 dark:bg-[#1C1C22] hover:bg-[#C9A24B]/15 text-sm font-medium flex items-center gap-3"
              >
                <Forward className="w-4 h-4 text-[#C9A24B]" />
                Forward
              </button>
            )}

            <button
              onClick={() => {
                void handleDeleteForYou(actionMsg);
                setActionMsg(null);
              }}
              className="w-full py-3 px-4 rounded-xl bg-neutral-100 dark:bg-[#1C1C22] hover:bg-red-500/10 text-sm font-medium flex items-center gap-3 text-amber-600 dark:text-amber-400"
            >
              <UserX className="w-4 h-4" />
              Delete for you
            </button>

            {actionMsg.senderId === profile?.uid && !actionMsg.isDeleted && (
              <button
                onClick={() => {
                  void handleDeleteForEveryone(actionMsg);
                  setActionMsg(null);
                }}
                className="w-full py-3 px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-sm font-medium flex items-center gap-3 text-red-500"
              >
                <Trash2 className="w-4 h-4" />
                Delete for everyone
              </button>
            )}
          </div>
        </div>
      )}

      {/* Forward Message Picker Modal */}
      {forwardMsg && (
        <div
          className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setForwardMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[75vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <h3 className="font-display text-xl font-semibold">Forward Message</h3>
              <button onClick={() => setForwardMsg(null)} className="p-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {conversations
                .filter((c) => !c.isHidden)
                .map((conv) => {
                  const other = getOtherUser(conv);
                  const title = other?.displayName || conv.title || 'Chat';
                  return (
                    <button
                      key={conv.id}
                      onClick={() => void handleForwardToConversation(conv, forwardMsg)}
                      className="w-full flex items-center justify-between gap-3 p-3 rounded-xl hover:bg-neutral-100 dark:hover:bg-[#1D1D24] text-left transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {other ? (
                          <Avatar src={other.avatarUrl} name={other.displayName} size="sm" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-[#C9A24B]/15 text-[#C9A24B] flex items-center justify-center">
                            <Users className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{title}</p>
                          <p className="text-[11px] text-neutral-500 truncate">
                            {other?.username ? `@${other.username}` : `${conv.participantIds.length} members`}
                          </p>
                        </div>
                      </div>
                      <span className="px-3 py-1.5 rounded-lg gold-gradient-bg text-[#09090B] text-[11px] font-semibold">
                        Send
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Media Player for DM shared Reels / Posts */}
      {fullscreenLookup && (
        <FullscreenMediaModal
          lookup={fullscreenLookup}
          onClose={() => setFullscreenLookup(null)}
        />
      )}
    </div>
  );
}
