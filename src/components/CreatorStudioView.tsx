import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Crown,
  History,
  Info,
  QrCode,
  Share,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../lib/firebase';
import { uploadPhotoToCloudinary } from '../lib/cloudinary';
import { formatCompactNumber } from '../lib/media';
import { resolveMonetizationConfig } from '../lib/monetization';
import type { AppSettings, MonetizationRequest, NavRoute, Post, Reel, Story } from '../lib/types';

type DashboardTab = 'home' | 'performance' | 'content' | 'monetization' | 'audience';
type RangeOption = '7' | '30' | '90';

interface CreatorStudioViewProps {
  initialTab?: DashboardTab;
  onBack?: () => void;
  onNavigate?: (route: NavRoute) => void;
}

export function CreatorStudioView({ initialTab = 'home', onBack, onNavigate }: CreatorStudioViewProps) {
  const { profile, privateData, updatePrivatePrefs, language } = useAuth();
  const [tab, setTab] = useState<DashboardTab>(initialTab);
  const [range, setRange] = useState<RangeOption>('30');
  const [appSettings, setAppSettings] = useState<Partial<AppSettings> | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [reels, setReels] = useState<Reel[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [myRequests, setMyRequests] = useState<MonetizationRequest[]>([]);
  const [payoutQrDraft, setPayoutQrDraft] = useState('');
  const [payoutUpiDraft, setPayoutUpiDraft] = useState('');
  const [submittingMonetization, setSubmittingMonetization] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [insights, setInsights] = useState<{ summary: string; recommendations: string[] } | null>(null);
  const [toolPanel, setToolPanel] = useState<'none' | 'status' | 'ads' | 'scheduled'>('none');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setPayoutQrDraft(privateData?.payoutQrUrl || '');
    setPayoutUpiDraft(privateData?.payoutUpiId || '');
  }, [privateData?.payoutQrUrl, privateData?.payoutUpiId]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!profile) return;
    Promise.all([
      getDocs(
        query(
          collection(db, 'posts'),
          where('authorId', '==', profile.uid),
          orderBy('createdAt', 'desc'),
          limit(40),
        ),
      ),
      getDocs(
        query(
          collection(db, 'reels'),
          where('authorId', '==', profile.uid),
          limit(40),
        ),
      ),
      getDocs(
        query(
          collection(db, 'stories'),
          where('authorId', '==', profile.uid),
          limit(40),
        ),
      ),
      getDocs(
        query(
          collection(db, 'monetization_requests'),
          where('userId', '==', profile.uid),
          limit(10),
        ),
      ),
      getDoc(doc(db, 'app_settings', 'global')),
    ])
      .then(([postSnap, reelSnap, storySnap, reqSnap, setSnap]) => {
        setPosts(postSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Post, 'id'>) })));
        setReels(reelSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Reel, 'id'>) })));
        setStories(storySnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Story, 'id'>) })));
        setMyRequests(
          reqSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MonetizationRequest, 'id'>) })),
        );
        if (setSnap.exists()) {
          setAppSettings(setSnap.data() as AppSettings);
        }
      })
      .catch(() => {});
  }, [profile]);

  const showToast = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2800);
  };

  const publishedPosts = posts.filter((p) => p.status === 'published');
  const scheduledPosts = posts.filter((p) => p.status === 'scheduled');
  const publishedReels = reels.filter((r) => r.status === 'published');
  const draftReels = reels.filter((r) => r.status === 'draft');

  const totalLikes =
    publishedPosts.reduce((s, p) => s + (p.likesCount || 0), 0) +
    publishedReels.reduce((s, r) => s + (r.likesCount || 0), 0);
  const totalComments =
    publishedPosts.reduce((s, p) => s + (p.commentsCount || 0), 0) +
    publishedReels.reduce((s, r) => s + (r.commentsCount || 0), 0);
  const realUniqueViews =
    publishedReels.reduce((s, r) => s + (r.viewsCount || 0), 0) +
    publishedPosts.reduce((s, p) => s + (p.viewsCount || 0), 0) +
    stories.reduce((s, st) => s + (st.viewersCount || 0), 0);

  const totalViews = realUniqueViews;

  const followers = profile?.followersCount || 0;
  const netFollowers = Math.max(0, Math.round((totalLikes + totalComments) * 0.08));

  // Dynamic Admin-controlled Monetization Rules & Payout Rate
  const monCfg = useMemo(() => resolveMonetizationConfig(appSettings), [appSettings]);
  const VIEWS_TARGET = monCfg.minViews;
  const REELS_TARGET = monCfg.minReels;
  const LIKES_TARGET = monCfg.minLikes;
  const hasViewsGoal = realUniqueViews >= VIEWS_TARGET;
  const hasReelsGoal = publishedReels.length >= REELS_TARGET;
  const hasLikesGoal = totalLikes >= LIKES_TARGET;
  const hasPayoutAndProfile = Boolean(
    profile?.displayName &&
      profile?.username &&
      (payoutQrDraft || payoutUpiDraft.trim()),
  );
  const hasGoodStanding = profile?.status === 'active';
  const allEligible =
    monCfg.enabled && hasViewsGoal && hasReelsGoal && hasLikesGoal && hasPayoutAndProfile && hasGoodStanding;
  const estimatedEarnings = Math.floor(realUniqueViews / monCfg.viewsPerPayout) * monCfg.payoutAmount;
  const latestRequest = myRequests[0] || null;
  const hasPendingReq = myRequests.some((r) => r.status === 'pending');

  const handleSavePayoutDetails = async () => {
    try {
      await updatePrivatePrefs({
        payoutQrUrl: payoutQrDraft.slice(0, 180000),
        payoutUpiId: payoutUpiDraft.trim().slice(0, 100),
      });
      showToast('Payout UPI details saved privately!');
    } catch {
      showToast('Could not save payout details.');
    }
  };

  const handleRequestMonetization = async () => {
    if (!profile || !allEligible || hasPendingReq || profile.isMonetized || submittingMonetization) return;
    setSubmittingMonetization(true);
    try {
      await updatePrivatePrefs({
        payoutQrUrl: payoutQrDraft.slice(0, 180000),
        payoutUpiId: payoutUpiDraft.trim().slice(0, 100),
      });
      const payload = {
        userId: profile.uid,
        username: profile.username,
        displayName: profile.displayName,
        ...(profile.avatarUrl && profile.avatarUrl.length <= 160000 ? { avatarUrl: profile.avatarUrl } : {}),
        totalViews: realUniqueViews,
        todayViews: realUniqueViews,
        reelsCount: publishedReels.length,
        followersCount: profile.followersCount || 0,
        ...(payoutQrDraft ? { payoutQrUrl: payoutQrDraft.slice(0, 180000) } : {}),
        ...(payoutUpiDraft.trim() ? { payoutUpiId: payoutUpiDraft.trim().slice(0, 100) } : {}),
        status: 'pending' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const ref = await addDoc(collection(db, 'monetization_requests'), payload);
      setMyRequests((prev) => [{ id: ref.id, ...payload, createdAt: null, updatedAt: null }, ...prev]);
      showToast('Monetization request sent to Admin for review!');
    } catch {
      showToast('Could not submit request. Please try again.');
    } finally {
      setSubmittingMonetization(false);
    }
  };

  const trendSeries = useMemo(() => {
    const items = [
      ...publishedPosts.map((p, i) => ({
        label: `P${i + 1}`,
        views: (p.likesCount || 0) * 14 + (p.savesCount || 0) * 9 + 18,
        engagement: (p.likesCount || 0) + (p.commentsCount || 0),
      })),
      ...publishedReels.map((r, i) => ({
        label: `R${i + 1}`,
        views: (r.viewsCount || 0) + (r.likesCount || 0) * 18 + 24,
        engagement: (r.likesCount || 0) + (r.commentsCount || 0),
      })),
    ];
    if (items.length === 0) {
      return [
        { label: 'D1', views: 0, engagement: 0 },
        { label: 'D15', views: 0, engagement: 0 },
        { label: 'D30', views: 0, engagement: 0 },
      ];
    }
    return items.slice(0, range === '7' ? 7 : range === '30' ? 14 : 25);
  }, [publishedPosts, publishedReels, range]);

  const handleGenerateInsights = async () => {
    if (!profile) return;
    setAiBusy(true);
    try {
      const res = await fetch('/api/ai/creator-insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          followers,
          postsCount: publishedPosts.length,
          totalLikes,
          totalComments,
          reelsCount: publishedReels.length,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI service unavailable');
      setInsights(data);
      setTab('performance');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate insights.');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-4 space-y-5">
      {/* Top Bar matching Screenshot 1 */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              onClick={onBack}
              aria-label="Back"
              className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h1 className="text-xl font-semibold">Your dashboard</h1>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              navigator.clipboard
                ?.writeText(
                  `STARKAR Creator Summary (@${profile?.username}): ${formatCompactNumber(totalViews)} views · ${formatCompactNumber(followers)} followers`,
                )
                .catch(() => {});
              showToast('Dashboard summary copied.');
            }}
            aria-label="Share summary"
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900"
          >
            <Share className="w-5 h-5" />
          </button>
          <button
            onClick={() =>
              showToast('Views combine real reel plays & weighted engagement from your posts.')
            }
            aria-label="Dashboard info"
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900"
          >
            <Info className="w-5 h-5" />
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-[#C9A24B]/15 border border-[#C9A24B]/30 text-xs text-[#8C6D24] dark:text-[#E7C97A]">
          {notice}
        </div>
      )}

      {/* Segmented Tabs: Home | Performance | Content | Monetization | Audience */}
      <div className="flex items-center overflow-x-auto border-b border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm">
        {[
          { id: 'home' as const, label: 'Home' },
          { id: 'performance' as const, label: 'Performance' },
          { id: 'content' as const, label: 'Content' },
          { id: 'monetization' as const, label: 'Monetization' },
          { id: 'audience' as const, label: 'Audience' },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 sm:px-4 py-3 font-medium transition-colors border-b-2 whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'border-neutral-900 dark:border-[#E7C97A] text-neutral-900 dark:text-[#E7C97A]'
                : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ─── HOME TAB (Screenshot 1) ─── */}
      {tab === 'home' && (
        <div className="space-y-6">
          {/* Summary header + Days Dropdown */}
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Summary</h2>
            <select
              value={range}
              onChange={(e) => setRange(e.target.value as RangeOption)}
              className="bg-transparent text-xs font-medium text-neutral-600 dark:text-neutral-300 focus:outline-none cursor-pointer"
            >
              <option value="7" className="dark:bg-[#111114]">7 days</option>
              <option value="30" className="dark:bg-[#111114]">30 days</option>
              <option value="90" className="dark:bg-[#111114]">90 days</option>
            </select>
          </div>

          {/* Bento Summary Cards (Screenshot 1) */}
          <div className="grid grid-cols-2 gap-3">
            {/* Left Tall Views Card with AreaChart */}
            <div className="row-span-2 rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-4 flex flex-col justify-between min-h-[210px]">
              <div>
                <p className="text-xs text-neutral-500">Views</p>
                <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                  {formatCompactNumber(totalViews)}
                </p>
                <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
                  {range} days live estimate
                </p>
              </div>
              <div className="h-24 w-full mt-3">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trendSeries}>
                    <defs>
                      <linearGradient id="goldViewsGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#C9A24B" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#C9A24B" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <Area
                      type="monotone"
                      dataKey="views"
                      stroke="#C9A24B"
                      strokeWidth={2.2}
                      fill="url(#goldViewsGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Top Right: Followers */}
            <div className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-4">
              <p className="text-xs text-neutral-500">Followers</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">
                {formatCompactNumber(followers)}
              </p>
              <p className="text-[11px] text-neutral-500 mt-0.5">Live profile count</p>
            </div>

            {/* Bottom Right: Net Followers */}
            <div className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-4">
              <p className="text-xs text-neutral-500">Net followers</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-1">+{netFollowers}</p>
            </div>
          </div>

          {/* Tools 2x3 Grid (Screenshot 1) */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Tools</h2>
              <ChevronRight className="w-4 h-4 text-neutral-400" />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <button
                onClick={() => setToolPanel((p) => (p === 'status' ? 'none' : 'status'))}
                className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-3.5 text-left flex flex-col justify-between min-h-[104px] hover:border-[#C9A24B]"
              >
                <span className="text-xs font-medium leading-snug">Account Status</span>
                <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              </button>

              <button
                onClick={() => setToolPanel((p) => (p === 'ads' ? 'none' : 'ads'))}
                className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-3.5 text-left flex flex-col justify-between min-h-[104px] hover:border-[#C9A24B]"
              >
                <span className="text-xs font-medium leading-snug">Ad tools</span>
                <TrendingUp className="w-5 h-5 text-neutral-700 dark:text-neutral-300" />
              </button>

              <button
                onClick={() => setTab('monetization')}
                className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-3.5 text-left flex flex-col justify-between min-h-[104px] hover:border-[#C9A24B]"
              >
                <span className="text-xs font-medium leading-snug">Monetization</span>
                <Wallet className="w-5 h-5 text-[#C9A24B]" />
              </button>

              <button
                onClick={() => {
                  setTab('performance');
                  if (!insights) void handleGenerateInsights();
                }}
                className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-3.5 text-left flex flex-col justify-between min-h-[104px] hover:border-[#C9A24B]"
              >
                <span className="text-xs font-medium leading-snug">Monthly recap</span>
                <History className="w-5 h-5 text-neutral-700 dark:text-neutral-300" />
              </button>

              <button
                onClick={() => void handleGenerateInsights()}
                className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-3.5 text-left flex flex-col justify-between min-h-[104px] hover:border-[#C9A24B]"
              >
                <span className="text-xs font-medium leading-snug">Competitive insights</span>
                <span className="text-[11px] font-semibold text-[#A98230] dark:text-[#E7C97A]">
                  {aiBusy ? 'Loading…' : 'STARKAR Gold'}
                </span>
              </button>

              <button
                onClick={() => setToolPanel((p) => (p === 'scheduled' ? 'none' : 'scheduled'))}
                className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-3.5 text-left flex flex-col justify-between min-h-[104px] hover:border-[#C9A24B]"
              >
                <span className="text-xs font-medium leading-snug">Scheduled content</span>
                <div className="flex items-center justify-between">
                  <Calendar className="w-5 h-5 text-neutral-700 dark:text-neutral-300" />
                  <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                    {scheduledPosts.length + draftReels.length}
                  </span>
                </div>
              </button>
            </div>
          </div>

          {/* Expandable Tool Panels */}
          {toolPanel === 'status' && (
            <div className="p-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 text-xs space-y-1.5">
              <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                Account status: {profile?.status === 'active' ? 'Good standing' : profile?.status}
              </p>
              <p className="text-neutral-600 dark:text-neutral-400">
                Golden Star verification: {profile?.isGoldenStar ? 'Verified' : 'Not yet verified'} · Plan: <span className="capitalize">{profile?.subscriptionTier}</span>.
              </p>
            </div>
          )}

          {toolPanel === 'ads' && (
            <div className="p-4 rounded-2xl border border-[#C9A24B]/35 bg-[#C9A24B]/[0.05] text-xs space-y-2">
              <p className="font-semibold">Boost & Promotion Tools</p>
              <p className="text-neutral-600 dark:text-neutral-400 leading-relaxed">
                Paid campaign delivery requires connecting a live payment provider and ad billing account. You can review STARKAR Gold promotion perks in Subscriptions.
              </p>
              <button
                onClick={() => onNavigate?.('subscriptions')}
                className="inline-flex items-center gap-1.5 text-[#A98230] dark:text-[#E7C97A] font-semibold"
              >
                <Crown className="w-3.5 h-3.5" /> Explore Plans
              </button>
            </div>
          )}

          {toolPanel === 'scheduled' && (
            <div className="p-4 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#15151A] space-y-2.5">
              <p className="text-xs font-semibold">
                Scheduled Posts ({scheduledPosts.length}) & Reel Drafts ({draftReels.length})
              </p>
              {scheduledPosts.length === 0 && draftReels.length === 0 ? (
                <p className="text-xs text-neutral-500">Nothing scheduled yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {scheduledPosts.map((p) => (
                    <div key={p.id} className="flex justify-between gap-2 p-2.5 rounded-lg bg-neutral-50 dark:bg-[#1D1D24]">
                      <span className="truncate">{p.caption || 'Scheduled post'}</span>
                      <span className="text-neutral-500 shrink-0">{p.scheduledFor?.slice(0, 10) || 'Scheduled'}</span>
                    </div>
                  ))}
                  {draftReels.map((r) => (
                    <div key={r.id} className="flex justify-between gap-2 p-2.5 rounded-lg bg-neutral-50 dark:bg-[#1D1D24]">
                      <span className="truncate">{r.caption || 'Reel draft'}</span>
                      <span className="text-[#C9A24B] shrink-0">Draft</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ─── PERFORMANCE TAB ─── */}
      {tab === 'performance' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Engagement Breakdown</h2>
            <button
              onClick={handleGenerateInsights}
              disabled={aiBusy}
              className="px-3.5 py-2 rounded-lg gold-gradient-bg text-[#09090B] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {aiBusy ? 'Analyzing…' : 'AI Strategy'}
            </button>
          </div>

          {insights && (
            <div className="rounded-2xl border border-[#C9A24B]/40 bg-[#C9A24B]/[0.06] p-5 space-y-2.5">
              <p className="text-sm font-semibold">Executive Strategy Brief</p>
              <p className="text-xs leading-relaxed text-neutral-700 dark:text-neutral-200">{insights.summary}</p>
              <ul className="list-disc pl-5 text-xs space-y-1 text-neutral-600 dark:text-neutral-300">
                {insights.recommendations.map((rec, i) => (
                  <li key={i}>{rec}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#15151A] p-4">
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(161,161,170,0.18)" />
                  <XAxis dataKey="label" stroke="#71717A" fontSize={11} />
                  <YAxis stroke="#71717A" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#111114',
                      borderColor: '#27272A',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: '#F4F4F5',
                    }}
                  />
                  <Bar dataKey="views" name="Views" fill="#C9A24B" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="engagement" name="Likes + Comments" fill="#52525B" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ─── CONTENT TAB ─── */}
      {tab === 'content' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#15151A] overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 text-left">
              <tr>
                <th className="py-3 px-4 font-medium">Title</th>
                <th className="py-3 px-4 font-medium">Kind</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Likes</th>
                <th className="py-3 px-4 font-medium text-right">Comments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
              {posts.length === 0 && reels.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-neutral-500">
                    Publish posts or reels to track them here.
                  </td>
                </tr>
              ) : (
                <>
                  {reels.map((r) => (
                    <tr key={`r-${r.id}`}>
                      <td className="py-3 px-4 max-w-[200px] truncate">{r.caption || 'Reel'}</td>
                      <td className="py-3 px-4">Reel</td>
                      <td className="py-3 px-4 capitalize">{r.status}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{r.likesCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{r.commentsCount}</td>
                    </tr>
                  ))}
                  {posts.map((p) => (
                    <tr key={`p-${p.id}`}>
                      <td className="py-3 px-4 max-w-[200px] truncate">{p.caption || 'Post'}</td>
                      <td className="py-3 px-4 capitalize">{p.postType}</td>
                      <td className="py-3 px-4 capitalize">{p.status}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{p.likesCount}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{p.commentsCount}</td>
                    </tr>
                  ))}
                </>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── MONETIZATION TAB ─── */}
      {tab === 'monetization' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-[#C9A24B]/40 bg-gradient-to-br from-[#C9A24B]/12 to-transparent p-5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
                <Wallet className="w-5 h-5 text-[#C9A24B]" />
                Creator Monetization
              </h2>
              {profile?.isMonetized && (
                <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
                  Monetized ✓
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed whitespace-pre-line">
              {monCfg.announcement}
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-3 text-xs">
              <span className="px-3 py-1 rounded-lg bg-[#C9A24B]/15 text-[#A98230] dark:text-[#E7C97A] font-semibold">
                Payout Rate: ₹{monCfg.payoutAmount} / {monCfg.viewsPerPayout} views
              </span>
              {profile?.isMonetized && (
                <span className="px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">
                  Est. Earnings: ₹{estimatedEarnings}
                </span>
              )}
            </div>
          </div>

          {/* Eligibility Rules (Dynamic from Admin Panel) */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#15151A] p-5 space-y-4">
            <h3 className="text-sm font-semibold">Eligibility Criteria (Tasks to Unlock Monetization)</h3>
            {[
              {
                label: 'Unique Views (Reels, Posts & Stories)',
                current: realUniqueViews,
                target: VIEWS_TARGET || 1,
                done: hasViewsGoal,
                meta: `${realUniqueViews} / ${VIEWS_TARGET} views`,
              },
              {
                label: 'Uploaded Reels',
                current: publishedReels.length,
                target: REELS_TARGET || 1,
                done: hasReelsGoal,
                meta: `${publishedReels.length} / ${REELS_TARGET} reels`,
              },
              {
                label: 'Total Likes (Posts & Reels)',
                current: totalLikes,
                target: LIKES_TARGET || 1,
                done: hasLikesGoal,
                meta: `${totalLikes} / ${LIKES_TARGET} likes`,
              },
              {
                label: 'Complete Profile & Payout UPI QR / ID',
                current: hasPayoutAndProfile ? 1 : 0,
                target: 1,
                done: hasPayoutAndProfile,
                meta: hasPayoutAndProfile ? 'Ready' : 'Add QR or UPI below',
              },
              {
                label: 'Account in Good Standing',
                current: hasGoodStanding ? 1 : 0,
                target: 1,
                done: hasGoodStanding,
                meta: hasGoodStanding ? 'Active' : profile?.status || 'Inactive',
              },
            ].map((rule) => {
              const pct = Math.min(100, Math.round((rule.current / rule.target) * 100));
              return (
                <div key={rule.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-medium flex items-center gap-1.5">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 ${
                          rule.done ? 'text-emerald-500' : 'text-neutral-400'
                        }`}
                      />
                      {rule.label}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-neutral-500">
                      {rule.meta}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        rule.done ? 'bg-emerald-500' : 'bg-[#C9A24B]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Payout UPI QR & ID Upload */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#15151A] p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-[#C9A24B]" />
                  Your Payout UPI QR & ID
                </h3>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Kept private — visible only to you and Admin when reviewing payouts.
                </p>
              </div>
              {payoutQrDraft && (
                <img
                  src={payoutQrDraft}
                  alt="Payout QR"
                  className="w-14 h-14 rounded-xl object-cover border border-[#C9A24B]/40 shrink-0"
                />
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#1C1C22] text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#C9A24B]">
                <QrCode className="w-3.5 h-3.5 text-[#C9A24B]" />
                {payoutQrDraft ? 'Replace UPI QR' : 'Upload UPI QR'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      try {
                        setPayoutQrDraft(await uploadPhotoToCloudinary(f, 'starkar/qr'));
                      } catch {
                        // silent fallback notification handled by user retrying
                      }
                    }
                  }}
                />
              </label>
              <input
                value={payoutUpiDraft}
                onChange={(e) => setPayoutUpiDraft(e.target.value)}
                maxLength={100}
                placeholder="yourname@upi"
                className="h-10 px-3 rounded-lg bg-neutral-50 dark:bg-[#1C1C22] border border-neutral-200 dark:border-neutral-800 text-xs focus:outline-none focus:border-[#C9A24B]"
              />
            </div>
            <button
              onClick={handleSavePayoutDetails}
              className="px-4 py-2 rounded-lg border border-[#C9A24B]/50 text-[#A98230] dark:text-[#E7C97A] text-xs font-semibold hover:bg-[#C9A24B]/10"
            >
              Save Payout Details
            </button>
          </div>

          {/* Request Status / Action Button */}
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#15151A] p-5 space-y-3">
            {profile?.isMonetized ? (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                Congratulations! Your account is Monetized. Keep uploading reels & growing your unique views.
              </p>
            ) : hasPendingReq ? (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#C9A24B]">Request Pending Admin Approval</p>
                <p className="text-[11px] text-neutral-500">
                  Your monetization application and payout QR have been sent to Admin. You'll receive a notification once reviewed.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {latestRequest?.status === 'rejected' && (
                  <p className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                    Previous request rejected{latestRequest.adminNote ? `: ${latestRequest.adminNote}` : '.'}
                  </p>
                )}
                <button
                  onClick={handleRequestMonetization}
                  disabled={!allEligible || submittingMonetization}
                  className="w-full h-11 rounded-xl gold-gradient-bg text-[#09090B] text-xs font-semibold disabled:opacity-45 hover:opacity-95 transition-opacity"
                >
                  {submittingMonetization
                    ? 'Submitting Request...'
                    : allEligible
                    ? 'Request Monetization (Send to Admin)'
                    : 'Complete all 4 criteria to unlock'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─── AUDIENCE TAB ─── */}
      {tab === 'audience' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-5">
            <p className="text-xs text-neutral-500">Followers</p>
            <p className="text-3xl font-bold font-mono tabular-nums mt-1.5">{formatCompactNumber(followers)}</p>
          </div>
          <div className="rounded-2xl bg-neutral-100/90 dark:bg-[#15151A] border border-neutral-200/70 dark:border-neutral-800 p-5">
            <p className="text-xs text-neutral-500">Following</p>
            <p className="text-3xl font-bold font-mono tabular-nums mt-1.5">
              {formatCompactNumber(profile?.followingCount || 0)}
            </p>
          </div>
          <div className="col-span-2 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#15151A] p-5 text-xs text-neutral-500 leading-relaxed">
            Detailed city, age, and active-hours demographics are computed after your profile reaches higher verified audience volume. Current location tag: <span className="text-neutral-900 dark:text-neutral-200 font-medium">{profile?.location || 'Not set'}</span>.
          </div>
        </div>
      )}
    </div>
  );
}
