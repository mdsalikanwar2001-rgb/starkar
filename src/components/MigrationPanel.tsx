import React, { useEffect, useState } from 'react';
import { CheckCircle2, Database, RefreshCw, AlertTriangle } from 'lucide-react';
import { collection, db, getDocs } from '../lib/db';

const TRACKED_COLLECTIONS = [
  { key: 'profiles', label: 'Profiles / Users' },
  { key: 'posts', label: 'Posts' },
  { key: 'reels', label: 'Reels' },
  { key: 'stories', label: 'Stories' },
  { key: 'audio_tracks', label: 'Audio / Songs' },
  { key: 'follows', label: 'Follows' },
  { key: 'notifications', label: 'Notifications' },
  { key: 'conversations', label: 'Conversations' },
];

export function MigrationPanel() {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const refreshCounts = async () => {
    setLoading(true);
    setError('');
    try {
      const next: Record<string, number> = {};
      await Promise.all(
        TRACKED_COLLECTIONS.map(async (c) => {
          const snap = await getDocs(collection(db, c.key));
          next[c.key] = snap.size;
        }),
      );
      setCounts(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read Supabase Postgres tables.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshCounts();
  }, []);

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#C9A24B]/15 text-[#C9A24B] flex items-center justify-center">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold">Supabase Postgres Database</h2>
            <p className="text-[11px] text-neutral-500">
              Data &amp; URLs only — all media files (Songs, Reels, Photos) are stored strictly in Cloudinary.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshCounts()}
          disabled={loading}
          className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs font-medium inline-flex items-center gap-1.5 hover:border-[#C9A24B] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Counts
        </button>
      </div>

      {error && (
        <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {TRACKED_COLLECTIONS.map((c) => (
          <div
            key={c.key}
            className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#18181D] p-3"
          >
            <p className="text-[11px] text-neutral-500 truncate">{c.label}</p>
            <p className="text-lg font-semibold font-mono tabular-nums mt-0.5">
              {counts[c.key] ?? '—'}
            </p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>
          Run <code className="font-mono font-semibold">supabase/schema.sql</code> once in your Supabase SQL Editor to create <code className="font-mono">app_documents</code>, Realtime, RLS policies, and URL views.
        </span>
      </div>
    </div>
  );
}
