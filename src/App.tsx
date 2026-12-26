import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthFlow } from './components/AuthFlow';
import { AppShell } from './components/AppShell';
import { ComposerModal } from './components/ComposerModal';
import { FeedView } from './components/FeedView';
import { ExploreView } from './components/ExploreView';
import { ReelsView } from './components/ReelsView';
import { ProfileView } from './components/ProfileView';
import { MessagesView } from './components/MessagesView';
import { NotificationsView } from './components/NotificationsView';
import { SubscriptionsView } from './components/SubscriptionsView';
import { GoldenStarView } from './components/GoldenStarView';
import { CreatorStudioView } from './components/CreatorStudioView';
import { SettingsView } from './components/SettingsView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AppLockGate } from './components/AppLockGate';
import { WorldRequestView } from './components/WorldRequestView';
import { WorldRequestPopup } from './components/WorldRequestPopup';
import { SplashScreen } from './components/SplashScreen';
import { AppRuntimeGuards } from './components/AppRuntimeGuards';
import type { NavRoute } from './lib/types';

interface StarkarHistoryState {
  starkarRoute: NavRoute;
  viewedProfileUid: string | null;
}

declare global {
  interface Window {
    STARKAR_HANDLE_BACK?: () => boolean;
  }
}

const ACTIVE_ROUTE_KEY = 'starkar_active_route';
const VALID_ROUTES = new Set<NavRoute>([
  'feed',
  'explore',
  'reels',
  'world_request',
  'messages',
  'notifications',
  'profile',
  'subscriptions',
  'golden_star',
  'creator_studio',
  'settings',
  'admin',
]);

function getInitialRoute(): NavRoute {
  if (typeof window === 'undefined') return 'feed';
  try {
    const saved = window.localStorage.getItem(ACTIVE_ROUTE_KEY) as NavRoute | null;
    if (saved && VALID_ROUTES.has(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'feed';
}

function StarkarApp() {
  const { authReady, profileLoaded, firebaseUser, profile, needsProfileSetup, isAdmin } = useAuth();
  const [splashTimerDone, setSplashTimerDone] = useState(false);
  const [route, setRoute] = useState<NavRoute>(getInitialRoute);
  const [viewedProfileUid, setViewedProfileUid] = useState<string | null>(null);
  const [composerMode, setComposerMode] = useState<'post' | 'story' | 'reel' | null>(null);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [chatPreselect, setChatPreselect] = useState<{ uid: string; name: string } | null>(null);
  const [creatorInitialTab, setCreatorInitialTab] = useState<'home' | 'monetization'>('home');
  const [activeWorldRoomId, setActiveWorldRoomId] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_ROUTE_KEY, route);
    } catch {
      // ignore
    }
  }, [route]);

  const routeStackRef = useRef<StarkarHistoryState[]>([
    { starkarRoute: getInitialRoute(), viewedProfileUid: null },
  ]);
  const isPoppingRef = useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSplashTimerDone(true), 1100);
    return () => window.clearTimeout(timer);
  }, []);

  const pushHistoryRoute = useCallback(
    (nextRoute: NavRoute, nextProfileUid: string | null) => {
      const top = routeStackRef.current[routeStackRef.current.length - 1];
      if (top && top.starkarRoute === nextRoute && top.viewedProfileUid === nextProfileUid) {
        return;
      }
      const nextState: StarkarHistoryState = {
        starkarRoute: nextRoute,
        viewedProfileUid: nextProfileUid,
      };
      routeStackRef.current.push(nextState);
      if (routeStackRef.current.length > 40) {
        routeStackRef.current = routeStackRef.current.slice(-40);
      }
      try {
        window.history.pushState(nextState, '');
      } catch {
        // Ignore restricted WebView history errors.
      }
    },
    []
  );

  const navigateTo = useCallback(
    (nextRoute: NavRoute, nextProfileUid: string | null = null) => {
      if (nextRoute === 'creator_studio') setCreatorInitialTab('home');
      setViewedProfileUid(nextProfileUid);
      setRoute(nextRoute);
      pushHistoryRoute(nextRoute, nextProfileUid);
    },
    [pushHistoryRoute]
  );

  const goBackInApp = useCallback((): boolean => {
    if (composerMode) {
      setComposerMode(null);
      return true;
    }
    if (route === 'world_request' && activeWorldRoomId) {
      setActiveWorldRoomId(null);
      return true;
    }
    if (routeStackRef.current.length > 1) {
      routeStackRef.current.pop();
      const prev = routeStackRef.current[routeStackRef.current.length - 1];
      setViewedProfileUid(prev.viewedProfileUid);
      setRoute(prev.starkarRoute);
      return true;
    }
    if (route !== 'feed') {
      routeStackRef.current = [{ starkarRoute: 'feed', viewedProfileUid: null }];
      setViewedProfileUid(null);
      setRoute('feed');
      return true;
    }
    return false;
  }, [activeWorldRoomId, composerMode, route]);

  useEffect(() => {
    try {
      const initialState: StarkarHistoryState = {
        starkarRoute: 'feed',
        viewedProfileUid: null,
      };
      window.history.replaceState(initialState, '');
    } catch {
      // Ignore restricted WebView history errors.
    }

    const handlePopState = (event: PopStateEvent) => {
      if (isPoppingRef.current) return;
      isPoppingRef.current = true;
      const state = event.state as Partial<StarkarHistoryState> | null;

      if (composerMode) {
        setComposerMode(null);
        try {
          window.history.pushState(
            { starkarRoute: route, viewedProfileUid },
            ''
          );
        } catch {
          // noop
        }
        isPoppingRef.current = false;
        return;
      }

      if (state && state.starkarRoute) {
        if (routeStackRef.current.length > 1) {
          routeStackRef.current.pop();
        }
        setViewedProfileUid(state.viewedProfileUid ?? null);
        setRoute(state.starkarRoute);
      } else {
        const handled = goBackInApp();
        if (handled) {
          try {
            window.history.pushState(
              { starkarRoute: 'feed', viewedProfileUid: null },
              ''
            );
          } catch {
            // noop
          }
        }
      }
      isPoppingRef.current = false;
    };

    window.addEventListener('popstate', handlePopState);
    window.STARKAR_HANDLE_BACK = () => {
      const handled = goBackInApp();
      if (handled) {
        const top = routeStackRef.current[routeStackRef.current.length - 1];
        try {
          window.history.replaceState(top, '');
        } catch {
          // noop
        }
      }
      return handled;
    };

    return () => {
      window.removeEventListener('popstate', handlePopState);
      delete window.STARKAR_HANDLE_BACK;
    };
  }, [composerMode, goBackInApp, route, viewedProfileUid]);

  const isCheckingSession = !authReady || (Boolean(firebaseUser) && !profileLoaded);
  const showSplash = isCheckingSession || !splashTimerDone;

  // Never show Login/Signup before onAuthStateChanged & profile lookup finish
  if (isCheckingSession) {
    return (
      <>
        <SplashScreen visible={true} />
        <AppRuntimeGuards />
      </>
    );
  }

  if (!firebaseUser || needsProfileSetup || !profile) {
    return (
      <>
        <SplashScreen visible={showSplash} />
        <AppRuntimeGuards />
        <AuthFlow />
      </>
    );
  }

  const handleViewProfile = (uid: string) => {
    navigateTo('profile', uid);
  };

  const handleNavigate = (nextRoute: NavRoute) => {
    navigateTo(nextRoute, nextRoute === 'profile' ? null : viewedProfileUid);
  };

  const handleOpenMonetization = () => {
    setCreatorInitialTab('monetization');
    setRoute('creator_studio');
    pushHistoryRoute('creator_studio', null);
  };

  const handleStartMessage = (uid: string, name: string) => {
    setChatPreselect({ uid, name });
    navigateTo('messages', null);
  };

  return (
    <>
      <SplashScreen visible={showSplash} />
      <AppRuntimeGuards />
      <AppLockGate>
        <AppShell
          activeRoute={route}
          onNavigate={handleNavigate}
          onOpenComposer={() => setComposerMode('post')}
          unreadAlerts={unreadAlerts}
        >
        {route === 'feed' && (
          <FeedView
            onOpenComposer={(mode = 'post') => setComposerMode(mode)}
            onViewProfile={handleViewProfile}
          />
        )}
        {route === 'explore' && <ExploreView onViewProfile={handleViewProfile} />}
        {route === 'reels' && (
          <ReelsView
            onOpenComposer={() => setComposerMode('reel')}
            onViewProfile={handleViewProfile}
            onBack={() => {
              if (!goBackInApp()) navigateTo('feed', null);
            }}
          />
        )}
        {route === 'world_request' && (
          <WorldRequestView
            activeRoomId={activeWorldRoomId}
            onChangeRoom={setActiveWorldRoomId}
            onViewProfile={handleViewProfile}
          />
        )}
        {route === 'messages' && (
          <MessagesView
            preselectUid={chatPreselect?.uid}
            preselectName={chatPreselect?.name}
            onClearPreselect={() => setChatPreselect(null)}
          />
        )}
        {route === 'notifications' && (
          <NotificationsView onUnreadChange={setUnreadAlerts} />
        )}
        {route === 'profile' && (
          <ProfileView
            targetUid={viewedProfileUid}
            onStartMessage={handleStartMessage}
            onNavigate={handleNavigate}
            onOpenComposer={(mode) => setComposerMode(mode)}
          />
        )}
        {route === 'subscriptions' && <SubscriptionsView />}
        {route === 'golden_star' && <GoldenStarView />}
        {route === 'creator_studio' && (
          <CreatorStudioView
            initialTab={creatorInitialTab}
            onBack={() => {
              if (!goBackInApp()) navigateTo('profile', null);
            }}
            onNavigate={handleNavigate}
          />
        )}
        {route === 'settings' && (
          <SettingsView
            onNavigate={handleNavigate}
            onOpenMonetization={handleOpenMonetization}
            onBack={() => {
              if (!goBackInApp()) navigateTo('profile', null);
            }}
          />
        )}
        {route === 'admin' && (isAdmin ? (
          <AdminDashboardView />
        ) : (
          <FeedView
            onOpenComposer={(mode = 'post') => setComposerMode(mode)}
            onViewProfile={handleViewProfile}
          />
        ))}

        {composerMode && (
          <ComposerModal
            initialMode={composerMode}
            onClose={() => setComposerMode(null)}
            onNavigate={handleNavigate}
          />
        )}
        <WorldRequestPopup
          currentRoomId={activeWorldRoomId}
          onJoinedRoom={(roomId) => {
            setActiveWorldRoomId(roomId);
            navigateTo('world_request', null);
          }}
        />
        </AppShell>
      </AppLockGate>
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <StarkarApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}

