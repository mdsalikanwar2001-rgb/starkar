import React, { useEffect, useState } from 'react';
import { ChevronRight, Search, UserMinus, UserPlus } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import type { PublicProfile } from '../../lib/types';
import { Avatar } from '../BrandMark';

export type SettingsPage =
  | 'main'
  // Group 1: Accounts Centre
  | 'accounts_centre'
  | 'profiles'
  | 'personal_details'
  | 'password_security'
  | 'app_lock'
  | 'info_permissions'
  | 'ad_preferences'
  | 'payments'
  | 'account_ownership'
  // Group 2: How you use Starkar
  | 'saved'
  | 'archive'
  | 'your_activity'
  | 'notifications'
  | 'time_management'
  // Group 3: Who can see your content
  | 'account_privacy'
  | 'close_friends'
  | 'blocked'
  | 'story_location'
  | 'crossposting'
  // Group 4: How others can interact with you
  | 'messages_replies'
  | 'tags_mentions'
  | 'comments'
  | 'restricted'
  | 'limits'
  // Group 5: What you see
  | 'content_preferences'
  | 'muted'
  | 'like_counts'
  // Group 6: Your app and media
  | 'media_quality'
  | 'data_usage'
  | 'language'
  | 'accessibility'
  | 'browser_settings'
  | 'archiving_downloading'
  | 'app_permissions'
  | 'appearance'
  // Group 7: More & Help
  | 'help'
  | 'about';

export function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[12px] font-semibold text-neutral-500 dark:text-neutral-400 px-1 mb-1">
      {children}
    </p>
  );
}

export function SettingRow({
  icon: Icon,
  label,
  subtitle,
  value,
  onClick,
  danger = false,
  accent = false,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  subtitle?: string;
  value?: string;
  onClick: () => void;
  danger?: boolean;
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full py-3 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-900/70 transition-colors"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        <Icon
          className={`w-[22px] h-[22px] shrink-0 stroke-[1.7] ${
            danger
              ? 'text-red-600 dark:text-red-400'
              : accent
              ? 'text-[#C9A24B]'
              : 'text-neutral-900 dark:text-neutral-100'
          }`}
        />
        <div className="min-w-0">
          <p
            className={`text-[14px] leading-snug ${
              danger
                ? 'font-medium text-red-600 dark:text-red-400'
                : 'font-normal text-neutral-900 dark:text-neutral-100'
            }`}
          >
            {label}
          </p>
          {subtitle && (
            <p className="text-[12px] text-neutral-500 dark:text-neutral-400 leading-snug mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {value && (
          <span className="text-[12px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
            {value}
          </span>
        )}
        <ChevronRight className="w-4 h-4 text-neutral-400" />
      </div>
    </button>
  );
}

export function ToggleRow({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="py-3 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-[14px] font-normal text-neutral-900 dark:text-neutral-100">{label}</p>
        {description && (
          <p className="text-[12px] text-neutral-500 dark:text-neutral-400 leading-snug mt-0.5">
            {description}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full shrink-0 transition-colors disabled:opacity-50 ${
          checked ? 'bg-neutral-900 dark:bg-[#C9A24B]' : 'bg-neutral-300 dark:bg-neutral-700'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function RadioGroup<T extends string>({
  title,
  description,
  value,
  options,
  onChange,
}: {
  title: string;
  description?: string;
  value: T;
  options: Array<{ value: T; label: string; hint?: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="space-y-2 py-2">
      <div>
        <p className="text-[14px] font-semibold text-neutral-900 dark:text-neutral-100">{title}</p>
        {description && (
          <p className="text-[12px] text-neutral-500 dark:text-neutral-400 mt-0.5">{description}</p>
        )}
      </div>
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80 border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#111115] hover:bg-neutral-50 dark:hover:bg-neutral-900"
            >
              <div>
                <p className="text-[14px] text-neutral-900 dark:text-neutral-100">{opt.label}</p>
                {opt.hint && <p className="text-[12px] text-neutral-500">{opt.hint}</p>}
              </div>
              <span
                className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  active ? 'border-neutral-900 dark:border-[#C9A24B]' : 'border-neutral-300 dark:border-neutral-600'
                }`}
              >
                {active && <span className="w-2.5 h-2.5 rounded-full bg-neutral-900 dark:bg-[#C9A24B]" />}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function UserListPicker({
  currentUid,
  selectedIds,
  onSaveIds,
  emptyLabel,
  actionLabel = 'Add',
  removeLabel = 'Remove',
  description,
}: {
  currentUid: string;
  selectedIds: string[];
  onSaveIds: (nextIds: string[]) => Promise<void>;
  emptyLabel: string;
  actionLabel?: string;
  removeLabel?: string;
  description?: string;
}) {
  const [search, setSearch] = useState('');
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getDocs(query(collection(db, 'profiles'), where('status', '==', 'active'), limit(80)))
      .then((snap) => {
        if (cancelled) return;
        const rows: PublicProfile[] = [];
        snap.forEach((d) => {
          const data = d.data() as PublicProfile;
          if (data.uid !== currentUid) rows.push(data);
        });
        setProfiles(rows);
      })
      .catch(() => {
        if (!cancelled) setProfiles([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUid]);

  const selectedSet = new Set(selectedIds);
  const filtered = profiles.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.displayName.toLowerCase().includes(q) || p.username.toLowerCase().includes(q)
    );
  });

  const selectedList = filtered.filter((p) => selectedSet.has(p.uid));
  const otherList = filtered.filter((p) => !selectedSet.has(p.uid));

  const toggle = async (uid: string) => {
    setBusyUid(uid);
    try {
      const next = selectedSet.has(uid)
        ? selectedIds.filter((id) => id !== uid)
        : [...selectedIds, uid];
      await onSaveIds(next);
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-4">
      {description && (
        <p className="text-[12px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
          {description}
        </p>
      )}
      <div className="relative">
        <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search people"
          className="w-full h-10 pl-10 pr-4 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm focus:outline-none focus:ring-1 focus:ring-neutral-400"
        />
      </div>

      {loading ? (
        <p className="text-xs text-neutral-500 text-center py-6">Loading accounts...</p>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1">
            <p className="text-[12px] font-semibold text-neutral-500">
              Selected ({selectedList.length})
            </p>
            {selectedList.length === 0 ? (
              <p className="text-xs text-neutral-500 py-3">{emptyLabel}</p>
            ) : (
              selectedList.map((p) => (
                <div key={p.uid} className="flex items-center justify-between gap-3 py-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={p.avatarUrl} name={p.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{p.displayName}</p>
                      <p className="text-xs text-neutral-500 truncate">@{p.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyUid === p.uid}
                    onClick={() => void toggle(p.uid)}
                    className="h-8 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-semibold inline-flex items-center gap-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    {removeLabel}
                  </button>
                </div>
              ))
            )}
          </div>

          {otherList.length > 0 && (
            <div className="space-y-1 border-t border-neutral-100 dark:border-neutral-800 pt-3">
              <p className="text-[12px] font-semibold text-neutral-500">Accounts</p>
              {otherList.slice(0, 25).map((p) => (
                <div key={p.uid} className="flex items-center justify-between gap-3 py-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={p.avatarUrl} name={p.displayName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{p.displayName}</p>
                      <p className="text-xs text-neutral-500 truncate">@{p.username}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyUid === p.uid}
                    onClick={() => void toggle(p.uid)}
                    className="h-8 px-3 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold inline-flex items-center gap-1 hover:opacity-90 shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {actionLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
