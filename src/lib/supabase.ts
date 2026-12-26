import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'mdsalikanwar2001@gmail.com';
export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'mdsalikanwar2001@gmail.com',
  'aakif70700@gmail.com',
];

let clientInstance: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient> | null = null;
let configError: string | null = null;

function readBuildTimeConfig(): { url: string; anonKey: string } {
  const url = ((import.meta.env?.VITE_SUPABASE_URL as string | undefined) || '').trim();
  const anonKey = ((import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined) || '').trim();
  return { url, anonKey };
}

function buildSupabaseClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
      storage: typeof window !== 'undefined' ? window.localStorage : undefined,
      storageKey: 'starkar-supabase-auth',
    },
    realtime: {
      params: { eventsPerSecond: 10 },
    },
  });
}

// Initialize synchronously immediately if Vite env vars are baked in (e.g. GitHub Pages builds)
const initialCfg = readBuildTimeConfig();
if (initialCfg.url && initialCfg.anonKey) {
  clientInstance = buildSupabaseClient(initialCfg.url, initialCfg.anonKey);
}

export function getSupabaseConfigError(): string | null {
  return configError;
}

export function getSupabaseSync(): SupabaseClient | null {
  return clientInstance;
}

/**
 * Ensures the Supabase client is initialized (uses Vite build env first, then /api/supabase/config
 * so server-injected Secrets work immediately in preview without rebuilding).
 */
export async function ensureSupabase(): Promise<SupabaseClient> {
  if (clientInstance) return clientInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const buildCfg = readBuildTimeConfig();
    if (buildCfg.url && buildCfg.anonKey) {
      clientInstance = buildSupabaseClient(buildCfg.url, buildCfg.anonKey);
      configError = null;
      return clientInstance;
    }

    const res = await fetch('/api/supabase/config', { cache: 'no-store' });
    const data = (await res.json().catch(() => ({}))) as {
      configured?: boolean;
      url?: string;
      anonKey?: string;
      error?: string;
    };
    if (!res.ok || !data.configured || !data.url || !data.anonKey) {
      const msg =
        data.error ||
        'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in Settings > Secrets.';
      configError = msg;
      throw new Error(msg);
    }

    clientInstance = buildSupabaseClient(data.url.trim(), data.anonKey.trim());
    configError = null;
    return clientInstance;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

/**
 * Sends an authenticated request to STARKAR's Express API using the user's Supabase JWT.
 */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const supabase = await ensureSupabase();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('User must be signed in.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
