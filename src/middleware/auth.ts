import type { Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';

export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'mdsalikanwar2001@gmail.com',
  'aakif70700@gmail.com',
];

export interface AuthUserPayload {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthUserPayload;
}

function getServerSupabase() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  const supabase = getServerSupabase();
  if (!supabase) {
    res.status(503).json({
      error: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Settings > Secrets.',
    });
    return;
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ error: 'Unauthorized: Invalid session token' });
      return;
    }
    req.user = {
      uid: data.user.id,
      email: (data.user.email || '').toLowerCase(),
      emailVerified: Boolean(data.user.email_confirmed_at),
    };
    next();
  } catch (err) {
    console.error('Supabase JWT verification failed:', err);
    res.status(401).json({ error: 'Unauthorized: Token verification failed' });
  }
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  await requireAuth(req, res, () => {
    const email = (req.user?.email || '').toLowerCase();
    if (!email || !BOOTSTRAPPED_ADMIN_EMAILS.includes(email)) {
      res.status(403).json({ error: 'Forbidden: Admin access required' });
      return;
    }
    next();
  });
};
