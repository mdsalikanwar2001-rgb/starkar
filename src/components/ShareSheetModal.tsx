import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  Link2,
  Loader2,
  MessageCircle,
  PlusCircle,
  Repeat2,
  Search,
  Send,
  Share2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../lib/firebase';
import type { PublicProfile } from '../lib/types';
import { Avatar } from './BrandMark';

export interface SharePayload {
  kind: 'reel' | 'post';
  id: string;
  authorUsername: string;
  caption: string;
  mediaUrl?: string;
  coverUrl?: string;
  mediaType?: 'image' | 'video';
}

interface ShareSheetModalProps {
  item: SharePayload;
  isReposted?: boolean;
  isSaved?: boolean;
  onToggleRepost?: () => Promise<void> | void;
  onToggleSave?: () => Promise<void> | void;
  onDownload?: () => Promise<void> | void;
  onShared?: (msg: string) => void;
  onClose: () => void;
}

export function ShareSheetModal({
  item,
  isReposted = false,
  isSaved = false,
  onToggleRepost,
  onToggleSave,
  onDownload,
  onShared,
  onClose,
}: ShareSheetModalProps) {
  const { profile } = useAuth();
  const [users, setUsers] = useState<PublicProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [search, setSearch] = useState('');
  const [groupMode, setGroupMode] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [addingStory, setAddingStory] = useState(false);
  const [localToast, setLocalToast] = useState('');

  const shareUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/?${item.kind}=${item.id}`;
  }, [item.id, item.kind]);

  const shareText = useMemo(() => {
    const cleanCaption = (item.caption || '').trim().slice(0, 140);
    const label = item.kind === 'reel' ? 'Reel' : 'Post';
    return cleanCaption
      ? `Check out this ${label} by @${item.authorUsername} on STARKAR: "${cleanCaption}"\n${shareUrl}`
      : `Check out this ${label} by @${item.authorUsername} on STARKAR\n${shareUrl}`;
  }, [item, shareUrl]);

  const whatsappHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(shareText)}`,
    [shareText],
  );

  const notify = (msg: string) => {
    setLocalToast(msg);
    onShared?.(msg);
    setTimeout(() => setLocalToast(''), 2400);
  };

  useEffect(() => {
    if (!profile) return;
    setLoadingUsers(true);
    getDocs(query(collection(db, 'profiles'), where('status', '==', 'active'), limit(36)))
      .then((snap) => {
        const list = snap.docs
          .map((d) => d.data() as PublicProfile)
          .filter((p) => p.uid !== profile.uid);
        setUsers(list);
      })
      .catch(() => {})
      .finally(() => setLoadingUsers(false));
  }, [profile]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q),
    );
  }, [users, search]);

  const toggleUser = (uid: string) => {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const incrementReelShares = () => {
    if (item.kind === 'reel') {
      updateDoc(doc(db, 'reels', item.id), {
        sharesCount: increment(1),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const isRecentlyActive = (u: PublicProfile) => {
    const ts = u.updatedAt;
    if (!ts || typeof ts.toMillis !== 'function') return false;
    return Date.now() - ts.toMillis() < 24 * 60 * 60 * 1000;
  };

  const handleSendToSelected = async () => {
    if (!profile || selectedIds.length === 0 || sending) return;
    setSending(true);
    try {
      const msgBody = note.trim()
        ? note.trim().slice(0, 500)
        : `Shared ${item.kind === 'reel' ? 'Reel' : 'Post'} by @${item.authorUsername}`;

      const rawMedia = item.coverUrl || item.mediaUrl || '';
      const safeMediaUrl = rawMedia && rawMedia.length <= 180000 ? rawMedia : '';
      const sharedMeta = {
        sharedKind: item.kind,
        sharedEntityId: item.id,
        ...(safeMediaUrl ? { sharedMediaUrl: safeMediaUrl } : {}),
        ...(item.mediaType ? { sharedMediaType: item.mediaType } : {}),
        sharedAuthorUsername: (item.authorUsername || 'creator').slice(0, 40),
        sharedCaption: (item.caption || '').trim().slice(0, 240),
      };

      // Load user's existing conversations once to reuse direct chats
      const existingSnap = await getDocs(
        query(
          collection(db, 'conversations'),
          where('participantIds', 'array-contains', profile.uid),
          limit(40),
        ),
      );
      const existingConvs = existingSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as { type?: string; participantIds?: string[] }),
      }));

      if (groupMode && selectedIds.length > 1) {
        const participantIds = Array.from(new Set([profile.uid, ...selectedIds])).slice(0, 50);
        const title = (
          groupTitle.trim() ||
          users
            .filter((u) => selectedIds.includes(u.uid))
            .map((u) => u.displayName.split(' ')[0])
            .slice(0, 3)
            .join(', ') ||
          'Shared Group'
        ).slice(0, 80);

        const convRef = await addDoc(collection(db, 'conversations'), {
          type: 'group',
          title,
          isLocked: false,
          isHidden: false,
          chatTheme: 'gold',
          disappearingHours: 0,
          participantIds,
          createdBy: profile.uid,
          lastMessagePreview: `Shared ${item.kind} by @${item.authorUsername}`,
          lastMessageSenderId: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await addDoc(collection(db, 'conversations', convRef.id, 'messages'), {
          senderId: profile.uid,
          senderName: profile.displayName,
          text: msgBody,
          isEncrypted: false,
          messageType: 'text',
          isDeleted: false,
          ...sharedMeta,
          createdAt: serverTimestamp(),
        });
      } else {
        for (const targetUid of selectedIds) {
          const targetUser = users.find((u) => u.uid === targetUid);
          const match = existingConvs.find(
            (c) =>
              c.type === 'direct' &&
              Array.isArray(c.participantIds) &&
              c.participantIds.length === 2 &&
              c.participantIds.includes(targetUid),
          );

          let convId = match?.id;
          if (!convId) {
            const convRef = await addDoc(collection(db, 'conversations'), {
              type: 'direct',
              title: (targetUser?.displayName || 'Direct Chat').slice(0, 80),
              isLocked: false,
              isHidden: false,
              chatTheme: 'gold',
              disappearingHours: 0,
              participantIds: [profile.uid, targetUid],
              createdBy: profile.uid,
              lastMessagePreview: `Shared ${item.kind} by @${item.authorUsername}`,
              lastMessageSenderId: profile.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            convId = convRef.id;
          } else {
            await updateDoc(doc(db, 'conversations', convId), {
              lastMessagePreview: `Shared ${item.kind} by @${item.authorUsername}`,
              lastMessageSenderId: profile.uid,
              updatedAt: serverTimestamp(),
            });
          }

          await addDoc(collection(db, 'conversations', convId, 'messages'), {
            senderId: profile.uid,
            senderName: profile.displayName,
            text: msgBody,
            isEncrypted: false,
            messageType: 'text',
            isDeleted: false,
            ...sharedMeta,
            createdAt: serverTimestamp(),
          });
        }
      }

      incrementReelShares();
      notify(
        groupMode && selectedIds.length > 1
          ? `Shared to new group (${selectedIds.length} friends)`
          : `Sent to ${selectedIds.length} friend${selectedIds.length > 1 ? 's' : ''}`,
      );
      setTimeout(onClose, 500);
    } catch {
      notify('Could not send right now. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleAddToStory = async () => {
    if (!profile || addingStory) return;
    setAddingStory(true);
    try {
      const candidateImg = item.coverUrl || (item.mediaType !== 'video' ? item.mediaUrl : '');
      const hasValidPhoto = Boolean(candidateImg && candidateImg.length <= 180000);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const textContent = `${item.kind === 'reel' ? 'Reel' : 'Post'} by @${item.authorUsername}${item.caption ? ` — ${item.caption}` : ''}`.slice(0, 275);

      await addDoc(collection(db, 'stories'), {
        authorId: profile.uid,
        authorUsername: profile.username,
        authorDisplayName: profile.displayName,
        ...(profile.avatarUrl ? { authorAvatarUrl: profile.avatarUrl } : {}),
        authorIsGoldenStar: Boolean(profile.isGoldenStar),
        storyType: hasValidPhoto ? 'photo' : 'text',
        textContent,
        ...(hasValidPhoto ? { mediaUrl: candidateImg } : { bgTheme: 'obsidian' }),
        closeFriendsOnly: false,
        viewersCount: 0,
        expiresAt,
        createdAt: serverTimestamp(),
      });
      incrementReelShares();
      notify('Added to your Story!');
      setTimeout(onClose, 550);
    } catch {
      notify('Could not add to Story.');
    } finally {
      setAddingStory(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard?.writeText(shareUrl);
      incrementReelShares();
      notify('Link copied');
    } catch {
      notify('Copy blocked by browser');
    }
  };

  const handleNativeShare = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `STARKAR ${item.kind === 'reel' ? 'Reel' : 'Post'} by @${item.authorUsername}`,
          text: item.caption || `Watch this on STARKAR`,
          url: shareUrl,
        });
        incrementReelShares();
        notify('Shared!');
      } else {
        await navigator.clipboard?.writeText(shareText);
        incrementReelShares();
        notify('Share text & link copied');
      }
    } catch {
      // User cancelled native share sheet
    }
  };

  const handleWhatsAppStatus = async () => {
    try {
      await navigator.clipboard?.writeText(shareText);
    } catch {
      // ignore clipboard errors
    }
    incrementReelShares();
    notify('Copied for WhatsApp Status — paste in WhatsApp');
  };

  const handleDefaultDownload = () => {
    if (onDownload) {
      void onDownload();
      return;
    }
    const targetUrl = item.coverUrl || item.mediaUrl;
    if (!targetUrl) {
      notify('No downloadable media on this post');
      return;
    }
    try {
      const a = document.createElement('a');
      a.href = targetUrl;
      a.download = `starkar_${item.kind}_${item.id}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      notify('Download started');
    } catch {
      notify('Download blocked by source host');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-[420px] max-h-[82vh] flex flex-col rounded-t-[28px] sm:rounded-[28px] bg-white dark:bg-[#141418] text-neutral-900 dark:text-neutral-100 border-t sm:border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Handle */}
        <div className="pt-3 pb-2 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700" />
        </div>

        {/* Search Bar + Create Group Icon (matching screenshot) */}
        <div className="px-4 pb-3 flex items-center gap-2.5 shrink-0">
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              className="w-full h-10 pl-10 pr-3 rounded-2xl bg-neutral-100 dark:bg-[#1F1F25] text-sm focus:outline-none focus:ring-1 focus:ring-[#C9A24B]"
            />
          </div>
          <button
            onClick={() => setGroupMode((v) => !v)}
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              groupMode
                ? 'bg-[#C9A24B] text-[#09090B]'
                : 'bg-neutral-100 dark:bg-[#1F1F25] text-neutral-800 dark:text-neutral-100 hover:bg-neutral-200 dark:hover:bg-[#2A2A32]'
            }`}
            title={groupMode ? 'Exit group mode' : 'Create group & share'}
            aria-label="Create group chat"
          >
            {groupMode ? <Users className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
          </button>
        </div>

        {groupMode && (
          <div className="px-4 pb-3 shrink-0">
            <input
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              maxLength={60}
              placeholder="Group name (optional)"
              className="w-full h-9 px-3 rounded-xl bg-neutral-50 dark:bg-[#1B1B21] border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:border-[#C9A24B]"
            />
          </div>
        )}

        {/* 3-Column Recipients Grid (matching screenshot) */}
        <div className="flex-1 overflow-y-auto px-4 py-2 min-h-[200px]">
          {loadingUsers ? (
            <div className="py-12 flex items-center justify-center text-neutral-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-10 text-center text-xs text-neutral-500">
              {search.trim()
                ? 'No matching friends found.'
                : 'No other STARKAR users yet — share via Story, WhatsApp, or Copy link below.'}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-x-3 gap-y-5 pb-3">
              {filteredUsers.map((u) => {
                const selected = selectedIds.includes(u.uid);
                const active = isRecentlyActive(u);
                return (
                  <button
                    key={u.uid}
                    onClick={() => toggleUser(u.uid)}
                    className="flex flex-col items-center gap-1.5 text-center group"
                  >
                    <div className="relative">
                      <div
                        className={`rounded-full p-[2px] transition-all ${
                          selected ? 'ring-2 ring-[#C9A24B]' : ''
                        }`}
                      >
                        <Avatar src={u.avatarUrl} name={u.displayName || u.username} size="lg" />
                      </div>

                      {selected ? (
                        <span className="w-5 h-5 rounded-full bg-[#C9A24B] text-[#09090B] border-2 border-white dark:border-[#141418] flex items-center justify-center absolute -bottom-0.5 -right-0.5">
                          <Check className="w-3 h-3 stroke-[3]" />
                        </span>
                      ) : active ? (
                        <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#141418] absolute bottom-0 right-0" />
                      ) : null}
                    </div>
                    <span className="text-[11px] font-medium leading-tight max-w-full truncate px-1">
                      {u.displayName || u.username}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Send Bar when 1+ friends selected OR Bottom Action Row */}
        {selectedIds.length > 0 ? (
          <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5 bg-white dark:bg-[#141418] shrink-0">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={400}
              placeholder="Write a message..."
              className="w-full h-10 px-3.5 rounded-xl bg-neutral-100 dark:bg-[#1F1F25] text-sm focus:outline-none focus:ring-1 focus:ring-[#C9A24B]"
            />
            <button
              onClick={handleSendToSelected}
              disabled={sending}
              className="w-full h-11 rounded-xl gold-gradient-bg text-[#09090B] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {groupMode && selectedIds.length > 1
                ? `Create group & send (${selectedIds.length})`
                : selectedIds.length === 1
                  ? 'Send'
                  : `Send separately (${selectedIds.length})`}
            </button>
          </div>
        ) : (
          <div className="border-t border-neutral-200 dark:border-neutral-800 px-3 py-3.5 bg-white dark:bg-[#141418] shrink-0">
            <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1 px-1">
              {/* 1. Add to story */}
              <button
                onClick={handleAddToStory}
                disabled={addingStory}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
              >
                <span className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-[#1F1F25] flex items-center justify-center text-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-[#2A2A32] transition-colors">
                  {addingStory ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <PlusCircle className="w-5 h-5" />
                  )}
                </span>
                <span className="text-[11px] leading-tight text-center">Add to story</span>
              </button>

              {/* 2. Repost */}
              {onToggleRepost && (
                <button
                  onClick={async () => {
                    await onToggleRepost();
                    notify(isReposted ? 'Repost removed' : 'Reposted!');
                  }}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
                >
                  <span
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                      isReposted
                        ? 'bg-[#C9A24B] text-[#09090B]'
                        : 'bg-neutral-100 dark:bg-[#1F1F25] text-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-[#2A2A32]'
                    }`}
                  >
                    <Repeat2 className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] leading-tight text-center">
                    {isReposted ? 'Reposted' : 'Repost'}
                  </span>
                </button>
              )}

              {/* 3. WhatsApp (no window.open — direct anchor!) */}
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={incrementReelShares}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
              >
                <span className="w-12 h-12 rounded-full bg-[#25D366] text-white flex items-center justify-center hover:opacity-90 transition-opacity">
                  <MessageCircle className="w-5 h-5 fill-white/15" />
                </span>
                <span className="text-[11px] leading-tight text-center">WhatsApp</span>
              </a>

              {/* 4. WhatsApp Status */}
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void handleWhatsAppStatus()}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
              >
                <span className="w-12 h-12 rounded-full bg-[#25D366] text-white flex items-center justify-center hover:opacity-90 transition-opacity">
                  <span className="w-6 h-6 rounded-full border-2 border-dashed border-white flex items-center justify-center">
                    <PlusCircle className="w-3.5 h-3.5" />
                  </span>
                </span>
                <span className="text-[11px] leading-tight text-center">WhatsApp Status</span>
              </a>

              {/* 5. Native Share */}
              <button
                onClick={handleNativeShare}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
              >
                <span className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-[#1F1F25] flex items-center justify-center text-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-[#2A2A32] transition-colors">
                  <Share2 className="w-5 h-5" />
                </span>
                <span className="text-[11px] leading-tight text-center">Share</span>
              </button>

              {/* 6. Copy Link */}
              <button
                onClick={handleCopyLink}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
              >
                <span className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-[#1F1F25] flex items-center justify-center text-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-[#2A2A32] transition-colors">
                  <Link2 className="w-5 h-5" />
                </span>
                <span className="text-[11px] leading-tight text-center">Copy link</span>
              </button>

              {/* 7. Save / Bookmark */}
              {onToggleSave && (
                <button
                  onClick={async () => {
                    await onToggleSave();
                    notify(isSaved ? 'Removed from saved' : 'Saved!');
                  }}
                  className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
                >
                  <span
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                      isSaved
                        ? 'bg-[#C9A24B] text-[#09090B]'
                        : 'bg-neutral-100 dark:bg-[#1F1F25] text-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-[#2A2A32]'
                    }`}
                  >
                    <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-[#09090B]' : ''}`} />
                  </span>
                  <span className="text-[11px] leading-tight text-center">
                    {isSaved ? 'Saved' : 'Save'}
                  </span>
                </button>
              )}

              {/* 8. Download */}
              <button
                onClick={handleDefaultDownload}
                className="flex flex-col items-center gap-1.5 shrink-0 w-[68px]"
              >
                <span className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-[#1F1F25] flex items-center justify-center text-neutral-900 dark:text-white hover:bg-neutral-200 dark:hover:bg-[#2A2A32] transition-colors">
                  <Download className="w-5 h-5" />
                </span>
                <span className="text-[11px] leading-tight text-center">Download</span>
              </button>
            </div>
          </div>
        )}

        {localToast && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-full bg-neutral-900 text-white text-[11px] font-medium shadow-lg">
            {localToast}
          </div>
        )}

        <button
          onClick={onClose}
          aria-label="Close share sheet"
          className="absolute top-3 right-3.5 p-1.5 rounded-full text-neutral-400 hover:text-neutral-900 dark:hover:text-white hidden sm:flex"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
