import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'mdsalikanwar2001@gmail.com';
export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'mdsalikanwar2001@gmail.com',
  'aakif70700@gmail.com',
];

let clientInstance: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient> | null = null;
let configError: string | null = null;

function isSecretKey(key: string): boolean {
  if (!key) return false;
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(normalized)) as { role?: string };
      if (payload.role === 'service_role') return true;
    } catch {
      // Ignore malformed JWT payloads
    }
  }
  return false;
}

function isValidSupabaseUrl(url: string): boolean {
  if (!url) return false;
  if (/PASTE-KARO-YAHA|your-project|example\.supabase\.co/i.test(url)) return false;
  return /^https:\/\/[a-z0-9-]{20,}\.supabase\.co\/?$/i.test(url);
}

function readBuildTimeConfig(): { url: string; anonKey: string; error: string | null } {
  const url = ((import.meta.env?.VITE_SUPABASE_URL as string | undefined) || '').trim();
  const anonKey = ((import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined) || '').trim();
  if (!url && !anonKey) {
    return { url: '', anonKey: '', error: null };
  }
  if (!isValidSupabaseUrl(url)) {
    return {
      url: '',
      anonKey: '',
      error:
        'VITE_SUPABASE_URL is invalid (Supabase project URL must be https://<20-char-project-id>.supabase.co). Copy exact Project URL from Supabase Dashboard → Settings → API.',
    };
  }
  if (!anonKey || isSecretKey(anonKey)) {
    return {
      url: '',
      anonKey: '',
      error: isSecretKey(anonKey)
        ? 'Secret Key (sb_secret_...) cannot be used in the Frontend. Use VITE_SUPABASE_ANON_KEY (Publishable Key).'
        : 'Missing VITE_SUPABASE_ANON_KEY (Publishable Key).',
    };
  }
  return { url, anonKey, error: null };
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

// Initialize synchronously immediately if valid Vite env vars are baked in
const initialCfg = readBuildTimeConfig();
if (initialCfg.url && initialCfg.anonKey) {
  clientInstance = buildSupabaseClient(initialCfg.url, initialCfg.anonKey);
} else if (initialCfg.error) {
  configError = initialCfg.error;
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
    const apiUrl = (data.url || '').trim();
    const apiKey = (data.anonKey || '').trim();
    if (!res.ok || !data.configured || !isValidSupabaseUrl(apiUrl) || !apiKey || isSecretKey(apiKey)) {
      const msg =
        data.error ||
        buildCfg.error ||
        'Missing or invalid VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in Secrets.';
      configError = msg;
      throw new Error(msg);
    }

    clientInstance = buildSupabaseClient(apiUrl, apiKey);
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
