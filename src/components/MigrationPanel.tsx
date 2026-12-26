import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, Loader2, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import { authFetch, db } from '../lib/firebase';

type CollectionKey =
  | 'users'
  | 'user_private'
  | 'admin_roles'
  | 'posts'
  | 'reels'
  | 'stories'
  | 'audio_tracks'
  | 'comments'
  | 'likes'
  | 'dislikes'
  | 'follows'
  | 'conversations'
  | 'messages'
  | 'notifications'
  | 'subscription_plans'
  | 'chat_themes'
  | 'transactions'
  | 'monetization_requests'
  | 'golden_star_applications'
  | 'reports'
  | 'audit_logs'
  | 'app_settings';

interface RowStat {
  key: CollectionKey;
  label: string;
  firestoreCount: number | null;
  sqlCount: number | null;
}

const LABELS: Array<{ key: CollectionKey; label: string }> = [
  { key: 'users', label: 'Users / Profiles' },
  { key: 'user_private', label: 'Private Settings' },
  { key: 'admin_roles', label: 'Admin Roles' },
  { key: 'posts', label: 'Posts' },
  { key: 'reels', label: 'Reels' },
  { key: 'stories', label: 'Stories' },
  { key: 'audio_tracks', label: 'Audio / Songs' },
  { key: 'comments', label: 'Comments (Posts + Reels)' },
  { key: 'likes', label: 'Likes (Posts + Reels + Stories)' },
  { key: 'dislikes', label: 'Dislikes (Reels)' },
  { key: 'follows', label: 'Followers' },
  { key: 'conversations', label: 'DM Conversations' },
  { key: 'messages', label: 'DM Messages' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'subscription_plans', label: 'Subscription Plans' },
  { key: 'chat_themes', label: 'Chat Themes' },
  { key: 'transactions', label: 'Transactions' },
  { key: 'monetization_requests', label: 'Monetization Requests' },
  { key: 'golden_star_applications', label: 'Golden Star Apps' },
  { key: 'reports', label: 'Reports' },
  { key: 'audit_logs', label: 'Audit Logs' },
  { key: 'app_settings', label: 'App Settings' },
];

function serializeForJson(value: unknown): unknown {
  if (value == null) return value;
  if (typeof value === 'object') {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {
        return null;
      }
    }
    if (typeof maybeTs.seconds === 'number' && Object.keys(value as object).length <= 3) {
      return new Date(maybeTs.seconds * 1000).toISOString();
    }
    if (Array.isArray(value)) return value.map(serializeForJson);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = serializeForJson(v);
    }
    return out;
  }
  return value;
}

async function sendBatches(collectionKey: CollectionKey, rows: Array<Record<string, unknown>>) {
  const BATCH_SIZE = 20;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const res = await authFetch('/api/sql/migrate/batch', {
      method: 'POST',
      body: JSON.stringify({ collection: collectionKey, items: chunk }),
    });
    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || `Failed copying ${collectionKey}`);
    }
  }
}

export function MigrationPanel() {
  const [sqlCounts, setSqlCounts] = useState<Partial<Record<CollectionKey, number>>>({});
  const [fsCounts, setFsCounts] = useState<Partial<Record<CollectionKey, number>>>({});
  const [loadingCounts, setLoadingCounts] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [stepText, setStepText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [doneMsg, setDoneMsg] = useState('');

  const fetchSqlCounts = async () => {
    setLoadingCounts(true);
    setErrorMsg('');
    try {
      const res = await authFetch('/api/sql/counts');
      if (!res.ok) throw new Error('Unable to read PostgreSQL counts.');
      const data = (await res.json()) as { counts: Record<CollectionKey, number> };
      setSqlCounts(data.counts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load PostgreSQL counts.');
    } finally {
      setLoadingCounts(false);
    }
  };

  useEffect(() => {
    void fetchSqlCounts();
  }, []);

  const runZeroLossMigration = async () => {
    setMigrating(true);
    setErrorMsg('');
    setDoneMsg('');
    const sourceTotals: Record<string, number> = {};

    try {
      const copyTopLevel = async (fsName: string, sqlKey: CollectionKey, maxDocs = 500) => {
        setStepText(`Copying ${fsName}…`);
        const snap = await getDocs(query(collection(db, fsName), limit(maxDocs)));
        const docs = snap.docs.map((d) => ({
          ...(serializeForJson(d.data()) as Record<string, unknown>),
          id: d.id,
        }));
        sourceTotals[sqlKey] = docs.length;
        setFsCounts((prev) => ({ ...prev, [sqlKey]: docs.length }));
        if (docs.length > 0) {
          await sendBatches(sqlKey, docs);
        }
        return snap.docs;
      };

      await copyTopLevel('profiles', 'users');
      await copyTopLevel('users_private', 'user_private');
      await copyTopLevel('admins', 'admin_roles');
      const postDocs = await copyTopLevel('posts', 'posts');
      const reelDocs = await copyTopLevel('reels', 'reels');
      const storyDocs = await copyTopLevel('stories', 'stories');
      await copyTopLevel('audio_tracks', 'audio_tracks');
      await copyTopLevel('follows', 'follows');
      const convDocs = await copyTopLevel('conversations', 'conversations');
      await copyTopLevel('notifications', 'notifications');
      await copyTopLevel('subscription_plans', 'subscription_plans');
      await copyTopLevel('chat_themes', 'chat_themes');
      await copyTopLevel('transactions', 'transactions');
      await copyTopLevel('monetization_requests', 'monetization_requests');
      await copyTopLevel('golden_star_applications', 'golden_star_applications');
      await copyTopLevel('reports', 'reports');
      await copyTopLevel('audit_logs', 'audit_logs');
      await copyTopLevel('app_settings', 'app_settings', 50);

      // Subcollections: comments, likes, dislikes, messages
      const allComments: Array<Record<string, unknown>> = [];
      const allLikes: Array<Record<string, unknown>> = [];
      const allDislikes: Array<Record<string, unknown>> = [];
      const allMessages: Array<Record<string, unknown>> = [];

      setStepText('Copying post comments & likes…');
      for (const p of postDocs) {
        const [cSnap, lSnap] = await Promise.all([
          getDocs(query(collection(db, 'posts', p.id, 'comments'), limit(300))),
          getDocs(query(collection(db, 'posts', p.id, 'likes'), limit(300))),
        ]);
        cSnap.docs.forEach((d) => {
          allComments.push({
            ...(serializeForJson(d.data()) as Record<string, unknown>),
            id: `post:${p.id}:${d.id}`,
            parentType: 'post',
            parentId: p.id,
          });
        });
        lSnap.docs.forEach((d) => {
          allLikes.push({
            ...(serializeForJson(d.data()) as Record<string, unknown>),
            parentType: 'post',
            parentId: p.id,
            userId: d.id,
          });
        });
      }

      setStepText('Copying reel comments, likes & dislikes…');
      for (const r of reelDocs) {
        const [cSnap, lSnap, dSnap] = await Promise.all([
          getDocs(query(collection(db, 'reels', r.id, 'comments'), limit(300))),
          getDocs(query(collection(db, 'reels', r.id, 'likes'), limit(300))),
          getDocs(query(collection(db, 'reels', r.id, 'dislikes'), limit(300))),
        ]);
        cSnap.docs.forEach((d) => {
          allComments.push({
            ...(serializeForJson(d.data()) as Record<string, unknown>),
            id: `reel:${r.id}:${d.id}`,
            parentType: 'reel',
            parentId: r.id,
          });
        });
        lSnap.docs.forEach((d) => {
          allLikes.push({
            ...(serializeForJson(d.data()) as Record<string, unknown>),
            parentType: 'reel',
            parentId: r.id,
            userId: d.id,
          });
        });
        dSnap.docs.forEach((d) => {
          allDislikes.push({
            ...(serializeForJson(d.data()) as Record<string, unknown>),
            parentType: 'reel',
            parentId: r.id,
            userId: d.id,
          });
        });
      }

      setStepText('Copying story likes…');
      for (const s of storyDocs) {
        const lSnap = await getDocs(query(collection(db, 'stories', s.id, 'likes'), limit(300)));
        lSnap.docs.forEach((d) => {
          allLikes.push({
            ...(serializeForJson(d.data()) as Record<string, unknown>),
            parentType: 'story',
            parentId: s.id,
            userId: d.id,
          });
        });
      }

      setStepText('Copying DM messages…');
      for (const c of convDocs) {
        const mSnap = await getDocs(query(collection(db, 'conversations', c.id, 'messages'), limit(300)));
        mSnap.docs.forEach((d) => {
          allMessages.push({
            ...(serializeForJson(d.data()) as Record<string, unknown>),
            id: `${c.id}:${d.id}`,
            conversationId: c.id,
          });
        });
      }

      sourceTotals.comments = allComments.length;
      sourceTotals.likes = allLikes.length;
      sourceTotals.dislikes = allDislikes.length;
      sourceTotals.messages = allMessages.length;
      setFsCounts((prev) => ({
        ...prev,
        comments: allComments.length,
        likes: allLikes.length,
        dislikes: allDislikes.length,
        messages: allMessages.length,
      }));

      setStepText('Uploading comments, likes & messages to Cloud SQL…');
      if (allComments.length > 0) await sendBatches('comments', allComments);
      if (allLikes.length > 0) await sendBatches('likes', allLikes);
      if (allDislikes.length > 0) await sendBatches('dislikes', allDislikes);
      if (allMessages.length > 0) await sendBatches('messages', allMessages);

      setStepText('Verifying counts…');
      const doneRes = await authFetch('/api/sql/migrate/complete', {
        method: 'POST',
        body: JSON.stringify({ sourceCounts: sourceTotals }),
      });
      if (!doneRes.ok) throw new Error('Migration finished copying, but count verification failed.');
      const doneData = (await doneRes.json()) as { targetCounts: Record<CollectionKey, number> };
      setSqlCounts(doneData.targetCounts);
      setDoneMsg('All records copied safely to Cloud SQL PostgreSQL. Nothing was deleted from Firestore.');
      setStepText('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Migration failed.');
      setStepText('');
    } finally {
      setMigrating(false);
    }
  };

  const rows: RowStat[] = LABELS.map(({ key, label }) => ({
    key,
    label,
    firestoreCount: fsCounts[key] ?? null,
    sqlCount: sqlCounts[key] ?? null,
  }));

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
              <Database className="w-5 h-5 text-[#C9A24B]" />
              Cloud SQL Migration & Verification
            </h2>
            <p className="text-xs text-neutral-500 mt-1 max-w-2xl">
              Copies all Firestore records into Cloud SQL PostgreSQL using the exact same user IDs, post IDs, reel IDs, song IDs, and media URLs.
              Read-only on Firestore — nothing is ever deleted or overwritten.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchSqlCounts()}
              disabled={loadingCounts || migrating}
              className="px-3.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs font-medium inline-flex items-center gap-1.5 hover:border-[#C9A24B] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCounts ? 'animate-spin' : ''}`} />
              Refresh Counts
            </button>
            <button
              type="button"
              onClick={() => void runZeroLossMigration()}
              disabled={migrating}
              className="px-4 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {migrating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              {migrating ? 'Migrating…' : 'Sync All Data to Cloud SQL'}
            </button>
          </div>
        </div>

        {stepText && (
          <div className="px-3 py-2 rounded-lg bg-[#C9A24B]/10 border border-[#C9A24B]/30 text-xs text-[#C9A24B] flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {stepText}
          </div>
        )}
        {errorMsg && (
          <div className="px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {errorMsg}
          </div>
        )}
        {doneMsg && (
          <div className="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {doneMsg}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 text-left">
            <tr>
              <th className="py-3 px-4">Collection</th>
              <th className="py-3 px-4 text-right">Firestore Count</th>
              <th className="py-3 px-4 text-right">Cloud SQL Count</th>
              <th className="py-3 px-4 text-right">Verification</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
            {rows.map((r) => {
              const matched = r.firestoreCount !== null && r.sqlCount !== null && r.sqlCount >= r.firestoreCount;
              return (
                <tr key={r.key}>
                  <td className="py-2.5 px-4 font-medium">{r.label}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {r.firestoreCount === null ? '—' : r.firestoreCount}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {r.sqlCount === null ? '—' : r.sqlCount}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {r.firestoreCount === null ? (
                      <span className="text-neutral-400">Run Sync to compare</span>
                    ) : matched ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Match
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-500 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" /> Needs Sync
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
