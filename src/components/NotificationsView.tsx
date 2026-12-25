import { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { formatRelativeTime } from '../lib/media';
import type { NotificationItem } from '../lib/types';

export function NotificationsView({ onUnreadChange }: { onUnreadChange?: (count: number) => void }) {
  const { profile } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profile) return;
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', profile.uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }));
        setItems(list);
        onUnreadChange?.(list.filter((n) => !n.isRead).length);
        setLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
    );
    return unsub;
  }, [profile, onUnreadChange]);

  const markAllRead = async () => {
    const unread = items.filter((i) => !i.isRead);
    if (!unread.length) return;
    const batch = writeBatch(db);
    unread.forEach((n) => batch.update(doc(db, 'notifications', n.id), { isRead: true }));
    await batch.commit();
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-4xl font-semibold">Alerts</h1>
        {items.some((i) => !i.isRead) && (
          <button
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C9A24B] hover:underline"
          >
            <CheckCheck className="w-4 h-4" />
            Mark all read
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="h-16 rounded-xl bg-neutral-200/60 dark:bg-[#111114] animate-pulse" />)}
        </div>
      ) : items.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114]">
          <Bell className="w-8 h-8 text-[#C9A24B] mx-auto mb-3" />
          <p className="text-sm text-neutral-500">All caught up. Real-time likes, comments, follows, and security alerts appear here.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] divide-y divide-neutral-100 dark:divide-neutral-800/80 overflow-hidden">
          {items.map((n) => (
            <button
              key={n.id}
              onClick={() => {
                if (!n.isRead) {
                  updateDoc(doc(db, 'notifications', n.id), { isRead: true }).catch(() => {});
                }
              }}
              className={`w-full text-left px-5 py-4 flex items-start justify-between gap-4 transition-colors ${
                n.isRead ? 'opacity-75' : 'bg-[#C9A24B]/[0.06]'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <p className="text-sm leading-snug">{n.message}</p>
                <div className="text-[11px] text-neutral-500 capitalize">
                  {n.type.replace('_', ' ')} · {formatRelativeTime(n.createdAt)}
                </div>
              </div>
              {!n.isRead && <span className="text-[11px] font-medium text-[#C9A24B] shrink-0">Unread</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
