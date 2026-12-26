export interface VersionInfo {
  version: string;
  updateMessage?: string;
  releaseNotes?: string;
  build?: number;
  updatedAt?: string;
}

export const APP_VERSION = '1.0.1';
export const VERSION_STORAGE_KEY = 'starkar_app_version';

export function compareSemver(remote: string, local: string): number {
  const a = remote.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = local.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

/**
 * Returns the currently installed app version saved in localStorage.
 * Initializes localStorage with APP_VERSION on first launch.
 */
export function getCurrentStoredVersion(): string {
  if (typeof window === 'undefined') return APP_VERSION;
  try {
    const saved = window.localStorage.getItem(VERSION_STORAGE_KEY)?.trim();
    if (!saved) {
      window.localStorage.setItem(VERSION_STORAGE_KEY, APP_VERSION);
      return APP_VERSION;
    }
    return saved;
  } catch {
    return APP_VERSION;
  }
}

export function setStoredVersion(version: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VERSION_STORAGE_KEY, version.trim());
  } catch {
    // Ignore storage errors in restricted WebViews.
  }
}

export function isNewerVersion(remote: VersionInfo): boolean {
  if (!remote.version || !remote.version.trim()) return false;
  const current = getCurrentStoredVersion();
  const cmp = compareSemver(remote.version.trim(), current);
  if (cmp > 0) return true;
  if (cmp === 0) return false;
  return false;
}

/**
 * Fetches version.json from a relative path so it works seamlessly on
 * GitHub Pages (root or subpath), Android WebView, and preview environments.
 */
export async function fetchServerVersion(): Promise<VersionInfo | null> {
  try {
    const versionUrl = new URL('./version.json', window.location.href);
    versionUrl.searchParams.set('t', String(Date.now()));

    const res = await fetch(versionUrl.toString(), {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<VersionInfo>;
    if (!data || typeof data.version !== 'string' || !data.version.trim()) return null;

    const message =
      typeof data.updateMessage === 'string' && data.updateMessage.trim()
        ? data.updateMessage.trim()
        : typeof data.releaseNotes === 'string' && data.releaseNotes.trim()
          ? data.releaseNotes.trim()
          : 'New Update Available!';

    return {
      version: data.version.trim(),
      updateMessage: message,
      releaseNotes: message,
      build: typeof data.build === 'number' ? data.build : undefined,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Clears all Cache Storage entries and service workers, records the new version
 * in localStorage, and force-reloads the app while preserving Supabase Auth
 * sessions (starkar-supabase-auth / sb-* localStorage keys) so users stay logged in.
 */
export async function applyAppUpdate(
  updateServiceWorker?: (reloadPage?: boolean) => Promise<void>,
  nextVersion?: string
): Promise<void> {
  if (nextVersion) {
    setStoredVersion(nextVersion);
  }

  try {
    if (updateServiceWorker) {
      await updateServiceWorker(false);
    }
  } catch {
    // Continue cache cleanup even if SW update hook throws.
  }

  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Ignore Cache Storage errors in restricted WebViews.
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          try {
            await reg.update();
          } catch {
            // noop
          }
          try {
            await reg.unregister();
          } catch {
            // noop
          }
        })
      );
    }
  } catch {
    // Ignore SW errors in restricted WebViews.
  }

  try {
    window.sessionStorage.clear();
  } catch {
    // noop
  }

  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.set('u', String(Date.now()));
  window.location.replace(nextUrl.toString());
}
