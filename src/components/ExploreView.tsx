import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { formatCompactNumber } from '../lib/media';
import type { Post, PublicProfile } from '../lib/types';
import { Avatar, GoldenStarBadge } from './BrandMark';

export function ExploreView({ onViewProfile }: { onViewProfile: (uid: string) => void }) {
  const [searchText, setSearchText] = useState('');
  const [category, setCategory] = useState<'all' | 'creators' | 'posts' | 'verified'>('all');
  const [profiles, setProfiles] = useState<PublicProfile[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      getDocs(query(collection(db, 'profiles'), where('status', '==', 'active'), limit(40))),
      getDocs(query(collection(db, 'posts'), where('status', '==', 'published'), orderBy('createdAt', 'desc'), limit(40))),
    ])
      .then(([profSnap, postSnap]) => {
        setProfiles(profSnap.docs.map((d) => d.data() as PublicProfile));
        setPosts(postSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) })));
      })
      .finally(() => setLoading(false));
  }, []);

  const q = searchText.trim().toLowerCase();

  const matchedProfiles = profiles.filter((p) => {
    if (category === 'verified' && !p.isGoldenStar) return false;
    if (!q) return true;
    return (
      p.displayName.toLowerCase().includes(q) ||
      p.username.toLowerCase().includes(q) ||
      (p.bio || '').toLowerCase().includes(q)
    );
  });

  const matchedPosts = posts.filter((post) => {
    if (!q) return true;
    return (
      post.caption.toLowerCase().includes(q) ||
      post.authorUsername.toLowerCase().includes(q) ||
      (post.hashtags || []).some((h) => h.includes(q))
    );
  });

  const trendingTags = Array.from(
    posts.reduce((acc, post) => {
      (post.hashtags || []).forEach((tag) => acc.set(tag, (acc.get(tag) || 0) + 1));
      return acc;
    }, new Map<string, number>()),
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);

  const handleSearchCommit = (term: string) => {
    const clean = term.trim();
    if (clean && !history.includes(clean)) {
      setHistory((prev) => [clean, ...prev].slice(0, 6));
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="space-y-4">
        <h1 className="font-display text-4xl font-semibold">Explore STARKAR</h1>
        <div className="relative">
          <Search className="w-4 h-4 text-neutral-400 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearchCommit(searchText)}
            placeholder="Search creators, hashtags, locations..."
            className="w-full h-12 pl-11 pr-4 rounded-xl bg-white dark:bg-[#111114] border border-neutral-200 dark:border-neutral-800 text-sm focus:outline-none focus:border-[#C9A24B]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-neutral-200/70 dark:bg-[#18181D] rounded-lg">
            {([
              { id: 'all', label: 'All' },
              { id: 'creators', label: 'Creators' },
              { id: 'verified', label: 'Golden Star' },
              { id: 'posts', label: 'Posts' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setCategory(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  category === tab.id
                    ? 'bg-white dark:bg-[#0B0B0E] text-neutral-900 dark:text-[#E7C97A] shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {history.length > 0 && (
            <div className="flex items-center gap-2 text-xs text-neutral-500">
              <span>Recent:</span>
              {history.map((h) => (
                <button key={h} onClick={() => setSearchText(h)} className="hover:text-[#C9A24B]">
                  {h}
                </button>
              ))}
              <button onClick={() => setHistory([])} className="underline ml-1">Clear</button>
            </div>
          )}
        </div>
      </div>

      {trendingTags.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-neutral-500">Trending Topics</h2>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {trendingTags.map(([tag, count]) => (
              <button
                key={tag}
                onClick={() => { setSearchText(tag); handleSearchCommit(tag); }}
                className="text-neutral-800 dark:text-neutral-200 hover:text-[#C9A24B] transition-colors"
              >
                <span className="font-medium">{tag}</span>
                <span className="text-xs text-neutral-500 ml-1.5 tabular-nums">{count}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-neutral-200/60 dark:bg-[#111114] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {(category === 'all' || category === 'creators' || category === 'verified') && (
            <section className="space-y-4">
              <h2 className="font-display text-2xl font-semibold">
                {category === 'verified' ? 'Golden Star Directory' : 'Creators'}
              </h2>
              {matchedProfiles.length === 0 ? (
                <p className="text-sm text-neutral-500">No creators match this filter yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {matchedProfiles.map((p) => (
                    <button
                      key={p.uid}
                      onClick={() => onViewProfile(p.uid)}
                      className="text-left p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] hover:border-[#C9A24B]/60 transition-colors flex items-center gap-3.5"
                    >
                      <Avatar src={p.avatarUrl} name={p.displayName} size="lg" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold truncate">{p.displayName}</span>
                          {p.isGoldenStar && <GoldenStarBadge verifiedIdentity={p.identityVerified} />}
                        </div>
                        <p className="text-xs text-neutral-500 truncate">@{p.username}</p>
                        <p className="text-[11px] text-neutral-500 mt-1 tabular-nums">
                          {formatCompactNumber(p.followersCount)} followers · {formatCompactNumber(p.postsCount)} posts
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {(category === 'all' || category === 'posts') && (
            <section className="space-y-4">
              <h2 className="font-display text-2xl font-semibold">Visual Discover</h2>
              {matchedPosts.length === 0 ? (
                <p className="text-sm text-neutral-500">No published posts match this query yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {matchedPosts.map((post) => (
                    <div
                      key={post.id}
                      onClick={() => onViewProfile(post.authorId)}
                      className="group cursor-pointer rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#111114] overflow-hidden"
                    >
                      {post.mediaUrls?.[0] ? (
                        <div className="aspect-[4/3] overflow-hidden bg-[#0D0D10]">
                          <img
                            src={post.mediaUrls[0]}
                            alt={post.caption}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                          />
                        </div>
                      ) : (
                        <div className="aspect-[4/3] p-5 flex items-center justify-center bg-gradient-to-br from-[#161512] to-[#0B0B0D] text-neutral-100">
                          <p className="font-display text-xl text-center line-clamp-4">{post.caption}</p>
                        </div>
                      )}
                      <div className="p-3.5 flex items-center justify-between text-xs">
                        <span className="font-medium truncate">@{post.authorUsername}</span>
                        <span className="text-neutral-500 tabular-nums shrink-0">{formatCompactNumber(post.likesCount)} likes</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
