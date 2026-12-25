import { useEffect, useState, useCallback } from 'react';
import { WifiOff, RefreshCw, Sparkles, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';
import {
  applyAppUpdate,
  fetchServerVersion,
  getCurrentStoredVersion,
  isNewerVersion,
  type VersionInfo,
} from '../lib/appVersion';

interface UpdatePromptEvent extends Event {
  detail?: VersionInfo | null;
}

export const STARKAR_UPDATE_EVENT = 'starkar:update-available';

export function AppRuntimeGuards() {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [updateInfo, setUpdateInfo] = useState<VersionInfo | null>(null);
  const [swNeedsRefresh, setSwNeedsRefresh] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [updateSWFn, setUpdateSWFn] = useState<
    ((reloadPage?: boolean) => Promise<void>) | undefined
  >(undefined);

  const checkVersion = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    // Ensure initial version is persisted in localStorage on first launch.
    getCurrentStoredVersion();
    const remote = await fetchServerVersion();
    if (remote && isNewerVersion(remote)) {
      setUpdateInfo(remote);
      setDismissedVersion((prev) => (prev === remote.version ? prev : null));
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      void checkVersion();
    };
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [checkVersion]);

  useEffect(() => {
    const swUpdater = registerSW({
      immediate: true,
      onNeedRefresh() {
        setSwNeedsRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          window.setInterval(() => {
            if (navigator.onLine) {
              void registration.update();
            }
          }, 30 * 60 * 1000);
        }
      },
    });
    setUpdateSWFn(() => swUpdater);
  }, []);

  useEffect(() => {
    void checkVersion();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkVersion();
      }
    };
    const handleFocus = () => {
      void checkVersion();
    };
    const handleManualUpdateEvent = (e: Event) => {
      const custom = e as UpdatePromptEvent;
      if (custom.detail) {
        setUpdateInfo(custom.detail);
        setDismissedVersion(null);
      } else {
        setSwNeedsRefresh(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener(STARKAR_UPDATE_EVENT, handleManualUpdateEvent);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener(STARKAR_UPDATE_EVENT, handleManualUpdateEvent);
    };
  }, [checkVersion]);

  const activeUpdateKey = updateInfo
    ? updateInfo.version
    : swNeedsRefresh
      ? 'sw-refresh'
      : null;

  const showUpdatePopup =
    Boolean(activeUpdateKey) &&
    dismissedVersion !== activeUpdateKey &&
    !isOffline;

  const handleUpdateNow = async () => {
    setIsUpdating(true);
    await applyAppUpdate(updateSWFn, updateInfo?.version);
  };

  const currentVersion = getCurrentStoredVersion();

  return (
    <>
      {isOffline && (
        <div
          role="status"
          aria-live="assertive"
          className="safe-top fixed inset-x-0 top-0 z-[190] flex items-center justify-center gap-2 border-b border-amber-400/40 bg-zinc-950/95 px-4 py-2 text-xs font-semibold text-amber-300 shadow-lg backdrop-blur-md"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>You are offline</span>
        </div>
      )}

      {showUpdatePopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New Update Available! Update Now"
          className="fixed inset-0 z-[185] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-amber-500/40 bg-zinc-950 p-6 text-white shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
            <div className="pointer-events-none absolute -top-16 -right-16 h-40 w-40 rounded-full bg-amber-500/15 blur-3xl" />

            <button
              type="button"
              onClick={() => setDismissedVersion(activeUpdateKey)}
              disabled={isUpdating}
              className="absolute top-4 right-4 rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-900 hover:text-white disabled:opacity-40"
              aria-label="Close update notice"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 text-black shadow-lg shadow-amber-500/20">
              <Sparkles className="h-6 w-6" />
            </div>

            <h2 className="mt-4 text-lg font-bold tracking-tight text-white">
              New Update Available! Update Now
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-300">
              {updateInfo?.updateMessage ||
                'A newer version of STARKAR is ready with the latest improvements and fixes.'}
            </p>
            {updateInfo?.version && (
              <p className="mt-2 inline-block rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                v{currentVersion} → v{updateInfo.version}
              </p>
            )}

            <div className="mt-5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setDismissedVersion(activeUpdateKey)}
                disabled={isUpdating}
                className="flex-1 rounded-xl border border-zinc-800 bg-zinc-900 py-2.5 text-sm font-semibold text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-50"
              >
                Later
              </button>
              <button
                type="button"
                onClick={() => void handleUpdateNow()}
                disabled={isUpdating}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-black transition hover:bg-amber-400 active:scale-[0.98] disabled:opacity-70"
              >
                <RefreshCw className={`h-4 w-4 ${isUpdating ? 'animate-spin' : ''}`} />
                <span>{isUpdating ? 'Updating...' : 'Update Now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
