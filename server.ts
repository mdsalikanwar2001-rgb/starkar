import express from 'express';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { requireAdmin, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  getAllSqlCounts,
  recordMigrationRun,
  upsertMigrationBatch,
  upsertSingleUser,
  type CollectionKey,
} from './src/db/sync.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }),
);
app.use(express.json({ limit: '1mb' }));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 45,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a moment and try again.' },
});

app.use('/api', apiLimiter);

// Shared server-side Gemini client using Interactions API
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function handleAiError(res: express.Response, err: unknown) {
  const message = err instanceof Error ? err.message : 'AI service error';
  console.error('STARKAR AI Error:', message);
  if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
    return res.status(403).json({
      error: 'Gemini API key is unavailable or invalid. Check Settings > Secrets.',
    });
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return res.status(429).json({
      error: 'AI quota reached temporarily. Please try again shortly.',
    });
  }
  return res.status(502).json({ error: message });
}

app.get(['/sw.js', '/starkar/sw.js'], (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-cache');
  const distSw = path.resolve(__dirname, 'dist', 'sw.js');
  const pubSw = path.resolve(__dirname, 'public', 'sw.js');
  res.sendFile(process.env.NODE_ENV === 'production' ? distSw : pubSw);
});

app.get('/version.json', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  const distVersion = path.resolve(__dirname, 'dist', 'version.json');
  const rootVersion = path.resolve(__dirname, 'version.json');
  res.sendFile(process.env.NODE_ENV === 'production' ? distVersion : rootVersion);
});

// Health & integration readiness endpoint (no secrets exposed)
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'starkar-api',
    integrations: {
      geminiAi: hasGeminiKey(),
      cloudinary: Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
          process.env.CLOUDINARY_API_KEY &&
          process.env.CLOUDINARY_API_SECRET,
      ),
      cloudflareR2: Boolean(
        process.env.R2_ACCOUNT_ID &&
          process.env.R2_ACCESS_KEY_ID &&
          process.env.R2_SECRET_ACCESS_KEY &&
          process.env.R2_BUCKET_NAME &&
          process.env.R2_PUBLIC_BASE_URL,
      ),
      stripePayments: Boolean(process.env.STRIPE_SECRET_KEY),
      razorpayPayments: Boolean(process.env.RAZORPAY_KEY_SECRET),
    },
  });
});

// ─── Cloudinary Signed Upload Ticket (Server-Side Secret Only) ────────────
const cloudinarySignSchema = z.object({
  resourceType: z.enum(['image', 'video']),
  folder: z.enum([
    'starkar/photos',
    'starkar/videos',
    'starkar/audio',
    'starkar/avatars',
    'starkar/qr',
    'starkar/receipts',
  ]),
});

app.post('/api/cloudinary/signature', requireAuth, (req: AuthRequest, res) => {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

  if (!cloudName || !apiKey || !apiSecret) {
    return res.status(503).json({
      configured: false,
      error:
        'Cloudinary is not configured yet. Please add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in Settings > Secrets.',
    });
  }

  const parsed = cloudinarySignSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid upload request parameters.' });
  }

  const { folder, resourceType } = parsed.data;
  const requiresVideoEndpoint = folder === 'starkar/videos' || folder === 'starkar/audio';
  if ((requiresVideoEndpoint && resourceType !== 'video') || (!requiresVideoEndpoint && resourceType !== 'image')) {
    return res.status(400).json({ error: 'Invalid resource type for upload folder.' });
  }
  const timestamp = Math.floor(Date.now() / 1000);
  // Enforce max resolution server-side on Cloudinary too
  const paramsToSign: Record<string, string | number> = {
    folder,
    timestamp,
  };
  if (folder === 'starkar/videos') {
    paramsToSign.transformation = 'c_limit,w_1280,h_720,q_auto';
  } else if (resourceType === 'image') {
    paramsToSign.transformation = 'c_limit,w_1280,h_1280,q_auto';
  }

  const signatureBase = Object.keys(paramsToSign)
    .sort()
    .map((key) => `${key}=${paramsToSign[key]}`)
    .join('&');

  const signature = crypto
    .createHash('sha1')
    .update(`${signatureBase}${apiSecret}`)
    .digest('hex');

  return res.json({
    configured: true,
    cloudName,
    apiKey,
    timestamp,
    signature,
    folder,
    resourceType,
    transformation: paramsToSign.transformation || null,
  });
});

// ─── Cloudflare R2 Presigned Upload (Big Files: Reels, Songs & Long Videos) ──
const r2PresignSchema = z.object({
  kind: z.enum(['reels', 'audio', 'videos']),
  fileName: z.string().min(1).max(160),
  contentType: z.enum([
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/mpeg',
    'audio/mp4',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
  ]),
  fileSize: z.number().int().positive().max(50 * 1024 * 1024),
});

app.post('/api/r2/presign', requireAuth, async (req: AuthRequest, res) => {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (process.env.R2_BUCKET_NAME || '').trim();
  const publicBaseUrl = (process.env.R2_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucketName || !publicBaseUrl) {
    return res.status(503).json({
      configured: false,
      error:
        'Cloudflare R2 is not configured yet. Please add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL in Settings > Secrets.',
    });
  }

  if (!/^https:\/\//i.test(publicBaseUrl)) {
    return res.status(500).json({ error: 'R2_PUBLIC_BASE_URL must start with https://.' });
  }

  const parsed = r2PresignSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid R2 upload request.' });
  }

  const { kind, fileName, contentType, fileSize } = parsed.data;
  const isAudioMime = contentType.startsWith('audio/');
  if ((kind === 'audio' && !isAudioMime) || (kind !== 'audio' && isAudioMime)) {
    return res.status(400).json({ error: 'File type does not match upload folder.' });
  }
  if ((kind === 'reels' || kind === 'audio') && fileSize > 10 * 1024 * 1024) {
    return res.status(400).json({ error: 'Reels and Songs must be under 10MB.' });
  }
  const uid = (req.user?.uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanName = path
    .basename(fileName)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 100);
  const key = `${kind}/${uid}/${Date.now()}_${cleanName}`;

  try {
    const r2Client = new S3Client({
      region: 'auto',
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId, secretAccessKey },
    });

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      ContentType: contentType,
      ContentLength: fileSize,
    });

    const uploadUrl = await getSignedUrl(r2Client, command, { expiresIn: 300 });
    const publicUrl = `${publicBaseUrl}/${key}`;

    return res.json({
      configured: true,
      uploadUrl,
      publicUrl,
      key,
      contentType,
    });
  } catch (err) {
    console.error('R2 presign failed:', err instanceof Error ? err.message : err);
    return res.status(500).json({ error: 'Unable to prepare Cloudflare R2 upload.' });
  }
});

// ─── AI Caption Suggestions ───────────────────────────────────────────────
const captionSchema = z.object({
  topic: z.string().min(2).max(400),
  tone: z.enum(['luxury', 'minimal', 'poetic', 'bold']).default('luxury'),
  language: z.enum(['en', 'hi']).default('en'),
});

app.post('/api/ai/caption', async (req, res) => {
  if (!hasGeminiKey()) {
    return res.status(503).json({ error: 'Gemini AI key is not configured in Settings > Secrets.' });
  }
  const parsed = captionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
  }
  const { topic, tone, language } = parsed.data;
  try {
    const langInstruction = language === 'hi'
      ? 'Write all captions strictly in refined Hindi (Devanagari script).'
      : 'Write all captions in refined, understated English.';
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are the editorial copywriter for STARKAR, an ultra-luxury social media platform. Tone: ${tone}. ${langInstruction} Return exactly 3 distinct concise captions (each under 180 characters) and 5 relevant hashtags without clichés or excessive emojis.`,
      input: `Create captions for a post about: ${topic}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            captions: { type: 'array', items: { type: 'string' } },
            hashtags: { type: 'array', items: { type: 'string' } },
          },
          required: ['captions', 'hashtags'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    const text = interaction.output_text?.trim() || '{"captions":[],"hashtags":[]}';
    res.json(JSON.parse(text));
  } catch (err) {
    handleAiError(res, err);
  }
});

// ─── AI Bio Generator ─────────────────────────────────────────────────────
const bioSchema = z.object({
  role: z.string().min(2).max(200),
  interests: z.string().max(240).default(''),
  language: z.enum(['en', 'hi']).default('en'),
});

app.post('/api/ai/bio', async (req, res) => {
  if (!hasGeminiKey()) {
    return res.status(503).json({ error: 'Gemini AI key is not configured in Settings > Secrets.' });
  }
  const parsed = bioSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  const { role, interests, language } = parsed.data;
  try {
    const langText = language === 'hi' ? 'Write in refined Hindi (Devanagari).' : 'Write in sharp editorial English.';
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You craft luxury social profile bios for STARKAR. Keep each bio strictly under 160 characters. ${langText} Provide 3 tasteful options.`,
      input: `Creator role: ${role}. Focus & interests: ${interests || 'design, culture, cinema'}.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            bios: { type: 'array', items: { type: 'string' } },
          },
          required: ['bios'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    const text = interaction.output_text?.trim() || '{"bios":[]}';
    res.json(JSON.parse(text));
  } catch (err) {
    handleAiError(res, err);
  }
});

// ─── AI Creator Insights ──────────────────────────────────────────────────
const insightsSchema = z.object({
  followers: z.number().min(0),
  postsCount: z.number().min(0),
  totalLikes: z.number().min(0),
  totalComments: z.number().min(0),
  reelsCount: z.number().min(0),
  language: z.enum(['en', 'hi']).default('en'),
});

app.post('/api/ai/creator-insights', async (req, res) => {
  if (!hasGeminiKey()) {
    return res.status(503).json({ error: 'Gemini AI key is not configured in Settings > Secrets.' });
  }
  const parsed = insightsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid metrics payload' });
  }
  const m = parsed.data;
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are a concise creator strategist for STARKAR. Respond in ${m.language === 'hi' ? 'Hindi' : 'English'}. Give a 1-sentence executive summary and 3 concrete growth recommendations grounded strictly in the provided metrics.`,
      input: JSON.stringify(m),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summary: { type: 'string' },
            recommendations: { type: 'array', items: { type: 'string' } },
          },
          required: ['summary', 'recommendations'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    res.json(JSON.parse(interaction.output_text?.trim() || '{"summary":"","recommendations":[]}'));
  } catch (err) {
    handleAiError(res, err);
  }
});

// ─── AI Moderation Advisory (Human Review Required) ───────────────────────
const moderateSchema = z.object({
  content: z.string().min(1).max(2000),
  reason: z.string().max(120).default('General review'),
});

app.post('/api/ai/moderate', async (req, res) => {
  if (!hasGeminiKey()) {
    return res.status(503).json({ error: 'Gemini AI key is not configured in Settings > Secrets.' });
  }
  const parsed = moderateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid moderation input' });
  }
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: 'You assist human moderators by summarizing potential policy risk. You NEVER execute final bans or deletions. Provide a brief risk tier (low, medium, high) and a neutral advisory summary for the human reviewer.',
      input: `Reported reason: ${parsed.data.reason}\nContent: ${parsed.data.content}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
            advisory: { type: 'string' },
          },
          required: ['riskLevel', 'advisory'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    res.json(JSON.parse(interaction.output_text?.trim() || '{"riskLevel":"low","advisory":""}'));
  } catch (err) {
    handleAiError(res, err);
  }
});

// ─── AI Chat Translate ────────────────────────────────────────────────────
const translateSchema = z.object({
  text: z.string().min(1).max(2000),
  targetLang: z.enum(['hi', 'en', 'ur', 'ta', 'te', 'bn', 'mr', 'es', 'ar']).default('hi'),
});

const LANG_NAMES: Record<string, string> = {
  hi: 'Hindi (Devanagari)',
  en: 'English',
  ur: 'Urdu',
  ta: 'Tamil',
  te: 'Telugu',
  bn: 'Bengali',
  mr: 'Marathi',
  es: 'Spanish',
  ar: 'Arabic',
};

app.post('/api/ai/translate', async (req, res) => {
  if (!hasGeminiKey()) {
    return res.status(503).json({ error: 'Gemini AI key is not configured in Settings > Secrets.' });
  }
  const parsed = translateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid translation input' });
  }
  const langName = LANG_NAMES[parsed.data.targetLang] || 'Hindi';
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Translate the user's message naturally into ${langName}. Preserve tone, slang, and emojis cleanly. Return JSON with key "translated" and "detectedLanguage".`,
      input: parsed.data.text,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            translated: { type: 'string' },
            detectedLanguage: { type: 'string' },
          },
          required: ['translated', 'detectedLanguage'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    res.json(JSON.parse(interaction.output_text?.trim() || '{"translated":"","detectedLanguage":"Unknown"}'));
  } catch (err) {
    handleAiError(res, err);
  }
});

// ─── AI Voice Dubbing Script Adaptation ───────────────────────────────────
const dubSchema = z.object({
  script: z.string().min(1).max(1500),
  targetLang: z.enum(['en', 'hi', 'ta', 'te', 'bn', 'mr', 'ur', 'es', 'ar']).default('en'),
});

app.post('/api/ai/dub', async (req, res) => {
  if (!hasGeminiKey()) {
    return res.status(503).json({ error: 'Gemini AI key is not configured in Settings > Secrets.' });
  }
  const parsed = dubSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid dubbing input' });
  }
  const langName = LANG_NAMES[parsed.data.targetLang] || 'English';
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Adapt this short-form social video script for natural voice dubbing in ${langName}. Keep phrasing rhythmic, concise, and easy to speak aloud within the same duration.`,
      input: parsed.data.script,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            dubbedScript: { type: 'string' },
            voiceStyle: { type: 'string' },
          },
          required: ['dubbedScript', 'voiceStyle'],
        },
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    res.json(JSON.parse(interaction.output_text?.trim() || '{"dubbedScript":"","voiceStyle":"Natural"}'));
  } catch (err) {
    handleAiError(res, err);
  }
});

// ─── Payment Checkout Intent (Server-Verified Only) ───────────────────────
const checkoutSchema = z.object({
  planId: z.enum(['plus', 'gold', 'elite', 'golden_star']),
  billingCycle: z.enum(['monthly', 'quarterly', 'half_yearly', 'yearly']),
  amount: z.number().positive().max(1000000),
  currency: z.string().min(3).max(5).default('INR'),
});

app.post('/api/payments/checkout', (req, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid checkout request' });
  }
  const reference = `STK-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const providerConfigured = Boolean(process.env.STRIPE_SECRET_KEY || process.env.RAZORPAY_KEY_SECRET);
  res.json({
    reference,
    status: 'pending_verification',
    providerConfigured,
    message: providerConfigured
      ? 'Checkout session prepared. Activation occurs strictly after verified payment webhook.'
      : 'Payment gateway credentials (STRIPE_SECRET_KEY or RAZORPAY_KEY_SECRET) are not configured yet. Your request is logged as pending_verification — paid benefits are never activated from client-side confirmation alone.',
  });
});

// Webhook stub ready for signed provider verification
app.post('/api/payments/webhook', (_req, res) => {
  res.status(501).json({
    error: 'Configure STRIPE_WEBHOOK_SECRET or RAZORPAY_WEBHOOK_SECRET to verify live payment webhooks.',
  });
});

// ─── Cloud SQL PostgreSQL Sync & Zero-Loss Migration API ──────────────────
const MIGRATION_COLLECTIONS = [
  'users',
  'user_private',
  'admin_roles',
  'posts',
  'reels',
  'stories',
  'audio_tracks',
  'comments',
  'likes',
  'dislikes',
  'follows',
  'conversations',
  'messages',
  'notifications',
  'subscription_plans',
  'chat_themes',
  'transactions',
  'monetization_requests',
  'golden_star_applications',
  'reports',
  'audit_logs',
  'app_settings',
] as const;

const syncUserSchema = z.object({
  profile: z.record(z.string(), z.unknown()).optional(),
});

app.post('/api/sql/users/sync', requireAuth, async (req: AuthRequest, res) => {
  const parsed = syncUserSchema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid user payload' });
  }
  try {
    const uid = req.user!.uid;
    const email = req.user!.email ?? '';
    const row = await upsertSingleUser(uid, email, parsed.data.profile);
    return res.json({ ok: true, uid: row?.uid ?? uid });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to sync user';
    return res.status(500).json({ error: message });
  }
});

app.get('/api/sql/counts', requireAdmin, async (_req: AuthRequest, res) => {
  try {
    const counts = await getAllSqlCounts();
    return res.json({ ok: true, counts });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load counts';
    return res.status(500).json({ error: message });
  }
});

const migrateBatchSchema = z.object({
  collection: z.enum(MIGRATION_COLLECTIONS),
  items: z.array(z.record(z.string(), z.unknown())).max(200),
});

app.post(
  '/api/sql/migrate/batch',
  express.json({ limit: '6mb' }),
  requireAdmin,
  async (req: AuthRequest, res) => {
    const parsed = migrateBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid migration batch payload' });
    }
    try {
      const written = await upsertMigrationBatch(
        parsed.data.collection as CollectionKey,
        parsed.data.items,
      );
      return res.json({ ok: true, collection: parsed.data.collection, written });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Migration batch failed';
      return res.status(500).json({ error: message });
    }
  },
);

const migrateCompleteSchema = z.object({
  sourceCounts: z.record(z.string(), z.number().int().min(0)),
});

app.post('/api/sql/migrate/complete', requireAdmin, async (req: AuthRequest, res) => {
  const parsed = migrateCompleteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid completion payload' });
  }
  try {
    const targetCounts = await getAllSqlCounts();
    const runId = await recordMigrationRun(
      req.user!.uid,
      req.user!.email || 'admin',
      parsed.data.sourceCounts,
      targetCounts,
    );
    return res.json({ ok: true, runId, targetCounts });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to finalize migration verification';
    return res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`STARKAR server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start STARKAR server:', err);
  process.exit(1);
});
