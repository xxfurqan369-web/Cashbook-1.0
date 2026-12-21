import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { initializeApp as initAdminApp, getApps as getAdminApps, getApp as getAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Strict compliance gates — remain false until legal, regulatory & merchant approvals
const PAID_DRAWS_ACTIVE = process.env.PAID_DRAWS_ACTIVE === 'true';
const WINNER_SELECTION_ACTIVE = process.env.WINNER_SELECTION_ACTIVE === 'true';

// Ephemeral fallback signing key when MEDIA_SIGNING_SECRET is not set in env (no hardcoded secrets)
const MEDIA_SIGNING_SECRET =
  process.env.MEDIA_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

// Isolated media upload directories
const UPLOADS_ROOT = path.resolve(__dirname, 'uploads');
const PUBLIC_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'public');
const PRIVATE_UPLOADS_DIR = path.join(UPLOADS_ROOT, 'private');
fs.mkdirSync(PUBLIC_UPLOADS_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_UPLOADS_DIR, { recursive: true });

// Server-side administrator allowlist (never driven by client-editable role fields)
const OWNER_ADMIN_EMAIL = 'xxfurqan369@gmail.com';
const ADMIN_EMAIL_ALLOWLIST = new Set<string>([
  OWNER_ADMIN_EMAIL,
  ...(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
]);

function getFirebaseProjectId(): string | null {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { projectId?: string };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    }
  } catch {
    // Fall back to env var
  }
  return process.env.FIREBASE_PROJECT_ID || null;
}

const firebaseProjectId = getFirebaseProjectId();
const adminApp = firebaseProjectId
  ? getAdminApps().length > 0
    ? getAdminApp()
    : initAdminApp({ projectId: firebaseProjectId })
  : null;
const adminAuth = adminApp ? getAdminAuth(adminApp) : null;

// Sliding-window in-memory rate limiter
const rateBuckets = new Map<string, number[]>();
function isRateLimited(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
  if (history.length >= maxRequests) {
    rateBuckets.set(key, history);
    return true;
  }
  history.push(now);
  rateBuckets.set(key, history);
  return false;
}

// Pakistani mobile normalization (+923XXXXXXXXX)
function normalizePkPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/[\s\-()]/g, '');
  if (/^\+923\d{9}$/.test(digits)) return digits;
  if (/^923\d{9}$/.test(digits)) return `+${digits}`;
  if (/^03\d{9}$/.test(digits)) return `+92${digits.slice(1)}`;
  if (/^3\d{9}$/.test(digits)) return `+92${digits}`;
  return null;
}

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const ALLOWED_MEDIA_MIME = new Map<string, { ext: string; maxBytes: number; kind: 'image' | 'video' | 'voice' }>([
  ['image/jpeg', { ext: 'jpg', maxBytes: 4 * 1024 * 1024, kind: 'image' }],
  ['image/png', { ext: 'png', maxBytes: 4 * 1024 * 1024, kind: 'image' }],
  ['image/webp', { ext: 'webp', maxBytes: 4 * 1024 * 1024, kind: 'image' }],
  ['video/mp4', { ext: 'mp4', maxBytes: 12 * 1024 * 1024, kind: 'video' }],
  ['video/webm', { ext: 'webm', maxBytes: 12 * 1024 * 1024, kind: 'video' }],
  ['video/quicktime', { ext: 'mov', maxBytes: 12 * 1024 * 1024, kind: 'video' }],
  ['audio/webm', { ext: 'webm', maxBytes: 4 * 1024 * 1024, kind: 'voice' }],
  ['audio/mp4', { ext: 'm4a', maxBytes: 4 * 1024 * 1024, kind: 'voice' }],
  ['audio/ogg', { ext: 'ogg', maxBytes: 4 * 1024 * 1024, kind: 'voice' }],
  ['audio/mpeg', { ext: 'mp3', maxBytes: 4 * 1024 * 1024, kind: 'voice' }],
]);

interface StoredMediaMeta {
  mediaId: string;
  mimeType: string;
  ext: string;
  kind: 'image' | 'video' | 'voice';
  scope: 'public' | 'private';
  uploaderUid: string;
  conversationId: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: string;
}

function signPrivateMedia(mediaId: string, expUnixSec: number): string {
  return crypto
    .createHmac('sha256', MEDIA_SIGNING_SECRET)
    .update(`${mediaId}.${expUnixSec}`)
    .digest('hex');
}

function verifyPrivateSignature(mediaId: string, expStr: string, sigStr: string): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  if (!/^[a-f0-9]{64}$/.test(sigStr)) return false;
  const expected = signPrivateMedia(mediaId, exp);
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(sigStr, 'hex'));
}

function streamMediaFile(req: Request, res: Response, filePath: string, mimeType: string): void {
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Media not found.' });
    return;
  }
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  const rangeHeader = req.header('range');

  res.setHeader('Content-Type', mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');

  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(totalSize - 1, Number(match[2])) : totalSize - 1;
      if (start >= 0 && end >= start && end < totalSize) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(end - start + 1));
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }
  }

  res.setHeader('Content-Length', String(totalSize));
  fs.createReadStream(filePath).pipe(res);
}

interface PaymentProviderDescriptor {
  id: 'JazzCash' | 'Easypaisa' | 'SadaPay' | 'NayaPay' | 'Raast' | 'BankTransfer';
  name: string;
  rail: string;
  settlementWindow: string;
  status: 'awaiting_merchant_approval' | 'configured_inactive';
  credentialsPresent: boolean;
  webhookEndpoint: string;
  requiredEnvVars: string[];
  integrationNote: string;
}

function getPaymentProviders(): PaymentProviderDescriptor[] {
  const hasJazzCash = Boolean(
    process.env.JAZZCASH_MERCHANT_ID &&
    process.env.JAZZCASH_PASSWORD &&
    process.env.JAZZCASH_INTEGRITY_SALT
  );
  const hasEasypaisa = Boolean(
    process.env.EASYPAISA_STORE_ID &&
    process.env.EASYPAISA_HASH_KEY
  );
  const hasSadaPay = Boolean(
    process.env.SADAPAY_API_KEY &&
    process.env.SADAPAY_WEBHOOK_SECRET
  );
  const hasNayaPay = Boolean(
    process.env.NAYAPAY_MERCHANT_ID &&
    process.env.NAYAPAY_WEBHOOK_SECRET
  );
  const hasRaast = Boolean(process.env.RAAST_PARTICIPANT_ID);
  const hasBankIbft = Boolean(process.env.BANK_IBFT_API_KEY);

  return [
    {
      id: 'JazzCash',
      name: 'JazzCash',
      rail: 'Mobile Wallet & MWALLET API',
      settlementWindow: 'Instant Authorization · T+1 Settlement',
      status: hasJazzCash ? 'configured_inactive' : 'awaiting_merchant_approval',
      credentialsPresent: hasJazzCash,
      webhookEndpoint: '/api/payments/webhook/jazzcash',
      requiredEnvVars: ['JAZZCASH_MERCHANT_ID', 'JAZZCASH_PASSWORD', 'JAZZCASH_INTEGRITY_SALT'],
      integrationNote: 'Requires approved JazzCash Merchant Account and HMAC-SHA256 SecureHash verification.',
    },
    {
      id: 'Easypaisa',
      name: 'Easypaisa',
      rail: 'Mobile Account & Hosted Checkout',
      settlementWindow: 'Instant Authorization · T+1 Settlement',
      status: hasEasypaisa ? 'configured_inactive' : 'awaiting_merchant_approval',
      credentialsPresent: hasEasypaisa,
      webhookEndpoint: '/api/payments/webhook/easypaisa',
      requiredEnvVars: ['EASYPAISA_STORE_ID', 'EASYPAISA_HASH_KEY'],
      integrationNote: 'Requires Easypaisa Merchant Store ID and AES/HMAC request hash approval.',
    },
    {
      id: 'SadaPay',
      name: 'SadaPay Business',
      rail: 'Payment Link & Webhook Rail',
      settlementWindow: 'Real-Time Settlement',
      status: hasSadaPay ? 'configured_inactive' : 'awaiting_merchant_approval',
      credentialsPresent: hasSadaPay,
      webhookEndpoint: '/api/payments/webhook/sadapay',
      requiredEnvVars: ['SADAPAY_API_KEY', 'SADAPAY_WEBHOOK_SECRET'],
      integrationNote: 'Requires SadaPay Business API onboarding and signed webhook secret verification.',
    },
    {
      id: 'NayaPay',
      name: 'NayaPay Business',
      rail: 'Merchant QR & Wallet API',
      settlementWindow: 'Real-Time Settlement',
      status: hasNayaPay ? 'configured_inactive' : 'awaiting_merchant_approval',
      credentialsPresent: hasNayaPay,
      webhookEndpoint: '/api/payments/webhook/nayapay',
      requiredEnvVars: ['NAYAPAY_MERCHANT_ID', 'NAYAPAY_WEBHOOK_SECRET'],
      integrationNote: 'Requires NayaPay Arc Merchant onboarding and callback signature validation.',
    },
    {
      id: 'Raast',
      name: 'Raast',
      rail: 'State Bank Instant Payment System',
      settlementWindow: 'Instant Interbank',
      status: hasRaast ? 'configured_inactive' : 'awaiting_merchant_approval',
      credentialsPresent: hasRaast,
      webhookEndpoint: '/api/payments/webhook/raast',
      requiredEnvVars: ['RAAST_PARTICIPANT_ID'],
      integrationNote: 'Requires sponsoring bank / EMI partner integration for Raast dynamic QR & RTP.',
    },
    {
      id: 'BankTransfer',
      name: 'Pakistani Bank IBFT',
      rail: '1Link / IBFT Corporate Account',
      settlementWindow: 'Same-Day Reconciliation',
      status: hasBankIbft ? 'configured_inactive' : 'awaiting_merchant_approval',
      credentialsPresent: hasBankIbft,
      webhookEndpoint: '/api/payments/webhook/bank',
      requiredEnvVars: ['BANK_IBFT_API_KEY'],
      integrationNote: 'Requires corporate Pakistani bank account with automated 1Link reconciliation feed.',
    },
  ];
}

const VALID_WEBHOOK_PROVIDERS = new Set([
  'jazzcash',
  'easypaisa',
  'sadapay',
  'nayapay',
  'raast',
  'bank',
]);

async function verifyBearerToken(req: Request): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const authHeader = req.header('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !adminAuth) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(match[1]);
    return {
      uid: decoded.uid,
      email: (decoded.email || '').trim().toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=()');
    next();
  });

  // Large JSON limit strictly for /api/media/upload (video/voice base64 up to ~17MB encoded)
  app.use('/api/media/upload', express.json({ limit: '18mb' }));
  app.use(express.json({ limit: '64kb' }));

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'Cashbook' });
  });

  // Explicit compliance and activation status
  app.get('/api/compliance/status', (_req: Request, res: Response) => {
    res.json({
      service: 'Cashbook',
      paidDrawsActive: PAID_DRAWS_ACTIVE,
      winnerSelectionActive: WINNER_SELECTION_ACTIVE,
      paymentMode: PAID_DRAWS_ACTIVE ? 'live_authorized' : 'architecture_ready_inactive',
      smsGatewayConfigured: Boolean(process.env.SMS_GATEWAY_PROVIDER && process.env.SMS_GATEWAY_API_KEY),
      regulatoryNotice:
        'Paid prize-draw entries and automated winner selection remain inactive until legal, regulatory, and authorized Pakistani payment-provider approvals are formally granted.',
    });
  });

  // Server-side Firebase ID token verification for authorized administrator access
  const verifyAdminRequest = async (req: Request, res: Response): Promise<void> => {
    const clientKey = `admin_verify:${req.ip || 'unknown'}`;
    if (isRateLimited(clientKey, 30, 60_000)) {
      res.status(429).json({
        authorized: false,
        error: 'Too many verification attempts. Please wait a moment.',
      });
      return;
    }

    const authHeader = req.header('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      res.status(401).json({
        authorized: false,
        error: 'Missing authentication token. Please sign in with the authorized administrator Google account.',
      });
      return;
    }

    if (!adminAuth) {
      res.status(503).json({
        authorized: false,
        error: 'Server token verification is not configured.',
      });
      return;
    }

    try {
      const decoded = await adminAuth.verifyIdToken(match[1]);
      const email = (decoded.email || '').trim().toLowerCase();
      const emailVerified = Boolean(decoded.email_verified);

      if (!emailVerified) {
        res.status(403).json({
          authorized: false,
          email,
          error: 'Your Google email address must be verified before administrator access can be granted.',
        });
        return;
      }

      if (!ADMIN_EMAIL_ALLOWLIST.has(email)) {
        res.status(403).json({
          authorized: false,
          email,
          error: 'Access denied. This account is not on the authorized Cashbook administrator allowlist.',
        });
        return;
      }

      res.status(200).json({
        authorized: true,
        verifiedByServer: true,
        uid: decoded.uid,
        email,
        isOwner: email === OWNER_ADMIN_EMAIL,
        role: email === OWNER_ADMIN_EMAIL ? 'owner_admin' : 'admin',
      });
    } catch {
      res.status(401).json({
        authorized: false,
        error: 'Invalid or expired sign-in session. Please sign in again.',
      });
    }
  };

  app.post('/api/admin/verify', (req: Request, res: Response) => {
    void verifyAdminRequest(req, res);
  });

  app.get('/api/admin/session-check', (req: Request, res: Response) => {
    void verifyAdminRequest(req, res);
  });

  // Strict Owner-Only verification endpoint for financial & monetization controls
  app.post('/api/owner/verify', async (req: Request, res: Response) => {
    const user = await verifyBearerToken(req);
    if (!user || !user.emailVerified || user.email !== OWNER_ADMIN_EMAIL) {
      res.status(403).json({
        authorized: false,
        isOwner: false,
        error: 'Owner-only permission required for financial and manual payment controls.',
      });
      return;
    }
    res.status(200).json({
      authorized: true,
      isOwner: true,
      uid: user.uid,
      email: user.email,
      role: 'owner',
    });
  });

  // Protected backup metadata endpoint
  app.get('/api/admin/backup-meta', async (req: Request, res: Response) => {
    const user = await verifyBearerToken(req);
    if (!user || !user.emailVerified || !ADMIN_EMAIL_ALLOWLIST.has(user.email)) {
      res.status(403).json({ error: 'Authorized administrator access required.' });
      return;
    }
    const pubFiles = fs.existsSync(PUBLIC_UPLOADS_DIR) ? fs.readdirSync(PUBLIC_UPLOADS_DIR).length : 0;
    const privFiles = fs.existsSync(PRIVATE_UPLOADS_DIR) ? fs.readdirSync(PRIVATE_UPLOADS_DIR).length : 0;
    res.json({
      service: 'Cashbook',
      projectId: firebaseProjectId,
      publicMediaFiles: Math.floor(pubFiles / 2),
      privateMediaFiles: Math.floor(privFiles / 2),
      backupAdvice:
        'For production recovery, schedule automated daily Firestore exports to a dedicated Cloud Storage bucket and retain encrypted offsite backups.',
      checkedAt: new Date().toISOString(),
    });
  });

  // Authenticated media upload (supports images, videos <= 60s, and voice messages <= 60s)
  app.post('/api/media/upload', async (req: Request, res: Response) => {
    const user = await verifyBearerToken(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in to upload media.' });
      return;
    }

    const clientKey = `media:${user.uid}`;
    if (isRateLimited(clientKey, 20, 60_000)) {
      res.status(429).json({ error: 'Upload rate limit reached. Please wait a minute before uploading again.' });
      return;
    }

    const { dataUrl, mimeType, durationSec, scope, conversationId } = req.body ?? {};
    const safeScope: 'public' | 'private' = scope === 'private' ? 'private' : 'public';
    const rawMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';
    const spec = ALLOWED_MEDIA_MIME.get(rawMime);

    if (!spec) {
      res.status(400).json({ error: 'Unsupported media format. Use JPEG/PNG/WebP images, MP4/WebM/MOV videos, or WebM/MP4/OGG/MP3 voice clips.' });
      return;
    }

    const numericDuration = Number(durationSec || 0);
    if ((spec.kind === 'video' || spec.kind === 'voice') && (!Number.isFinite(numericDuration) || numericDuration > 60)) {
      res.status(400).json({ error: 'Videos and voice messages must be 60 seconds or shorter.' });
      return;
    }

    if (typeof dataUrl !== 'string' || !dataUrl.includes(';base64,')) {
      res.status(400).json({ error: 'Invalid media payload.' });
      return;
    }

    if (safeScope === 'private') {
      if (typeof conversationId !== 'string' || !conversationId.includes(user.uid)) {
        res.status(403).json({ error: 'Unauthorized conversation scope for private media upload.' });
        return;
      }
    }

    const base64Part = dataUrl.slice(dataUrl.indexOf(';base64,') + 8);
    const buffer = Buffer.from(base64Part, 'base64');
    if (buffer.length === 0 || buffer.length > spec.maxBytes) {
      res.status(400).json({
        error: `Media exceeds maximum allowed size (${Math.round(spec.maxBytes / (1024 * 1024))} MB).`,
      });
      return;
    }

    const mediaId = crypto.randomUUID();
    const targetDir = safeScope === 'private' ? PRIVATE_UPLOADS_DIR : PUBLIC_UPLOADS_DIR;
    const binPath = path.join(targetDir, `${mediaId}.${spec.ext}`);
    const metaPath = path.join(targetDir, `${mediaId}.json`);

    const meta: StoredMediaMeta = {
      mediaId,
      mimeType: rawMime,
      ext: spec.ext,
      kind: spec.kind,
      scope: safeScope,
      uploaderUid: user.uid,
      conversationId: typeof conversationId === 'string' ? conversationId.slice(0, 128) : '',
      durationSec: Math.min(60, Math.max(0, Math.round(numericDuration))),
      sizeBytes: buffer.length,
      createdAt: new Date().toISOString(),
    };

    try {
      fs.writeFileSync(binPath, buffer);
      fs.writeFileSync(metaPath, JSON.stringify(meta));
    } catch {
      res.status(500).json({ error: 'Failed to store uploaded media.' });
      return;
    }

    if (safeScope === 'private') {
      // Signed URL valid for 7 days for conversation participants
      const exp = Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
      const sig = signPrivateMedia(mediaId, exp);
      res.status(201).json({
        mediaId,
        kind: spec.kind,
        durationSec: meta.durationSec,
        url: `/api/media/private/${mediaId}?exp=${exp}&sig=${sig}`,
      });
      return;
    }

    res.status(201).json({
      mediaId,
      kind: spec.kind,
      durationSec: meta.durationSec,
      url: `/api/media/public/${mediaId}`,
    });
  });

  // Public social media streaming
  app.get('/api/media/public/:mediaId', (req: Request, res: Response) => {
    const mediaId = String(req.params.mediaId || '');
    if (!UUID_PATTERN.test(mediaId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }
    const metaPath = path.join(PUBLIC_UPLOADS_DIR, `${mediaId}.json`);
    if (!fs.existsSync(metaPath)) {
      res.status(404).json({ error: 'Media not found.' });
      return;
    }
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredMediaMeta;
    const binPath = path.join(PUBLIC_UPLOADS_DIR, `${mediaId}.${meta.ext}`);
    streamMediaFile(req, res, binPath, meta.mimeType);
  });

  // Private message media streaming — strictly guarded by HMAC signature
  app.get('/api/media/private/:mediaId', (req: Request, res: Response) => {
    const mediaId = String(req.params.mediaId || '');
    const exp = String(req.query.exp || '');
    const sig = String(req.query.sig || '');
    if (!UUID_PATTERN.test(mediaId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }
    if (!verifyPrivateSignature(mediaId, exp, sig)) {
      res.status(403).json({ error: 'Access denied. Invalid or expired private media signature.' });
      return;
    }
    const metaPath = path.join(PRIVATE_UPLOADS_DIR, `${mediaId}.json`);
    if (!fs.existsSync(metaPath)) {
      res.status(404).json({ error: 'Media not found.' });
      return;
    }
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as StoredMediaMeta;
    const binPath = path.join(PRIVATE_UPLOADS_DIR, `${mediaId}.${meta.ext}`);
    streamMediaFile(req, res, binPath, meta.mimeType);
  });

  // Payment architecture provider directory
  app.get('/api/payments/providers', (_req: Request, res: Response) => {
    res.json({
      paidDrawsActive: PAID_DRAWS_ACTIVE,
      providers: getPaymentProviders(),
    });
  });

  // Payment initiation gate — strictly refuses real/fake charges while approvals are pending
  app.post('/api/payments/initiate', (req: Request, res: Response) => {
    const clientKey = `pay:${req.ip || 'unknown'}`;
    if (isRateLimited(clientKey, 15, 60_000)) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }

    const { prizeId, provider } = req.body ?? {};
    const validProviderIds = new Set(['JazzCash', 'Easypaisa', 'SadaPay', 'NayaPay', 'Raast', 'BankTransfer']);
    if (typeof prizeId !== 'string' || !/^[a-zA-Z0-9_\-]{1,128}$/.test(prizeId)) {
      res.status(400).json({ error: 'Invalid prize identifier.' });
      return;
    }
    if (typeof provider !== 'string' || !validProviderIds.has(provider)) {
      res.status(400).json({ error: 'Unsupported payment provider.' });
      return;
    }

    if (!PAID_DRAWS_ACTIVE) {
      res.status(503).json({
        status: 'inactive_pending_approval',
        provider,
        prizeId,
        charged: false,
        message:
          'Paid prize-draw transactions are currently inactive until authorized merchant onboarding and regulatory approvals are complete. No amount has been charged.',
      });
      return;
    }

    res.status(503).json({
      status: 'merchant_adapter_required',
      provider,
      charged: false,
      message: `Live ${provider} merchant adapter must be enabled with signed production credentials before processing.`,
    });
  });

  // Webhook endpoint stub for future signed merchant callbacks
  app.post('/api/payments/webhook/:provider', (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    if (!VALID_WEBHOOK_PROVIDERS.has(provider)) {
      res.status(404).json({ error: 'Unknown payment webhook provider.' });
      return;
    }
    if (!PAID_DRAWS_ACTIVE) {
      res.status(503).json({
        status: 'webhook_inactive',
        provider,
        message: 'Payment webhooks are inactive pending merchant approval.',
      });
      return;
    }
    const signature = req.header('x-signature') || req.header('x-hmac-signature');
    if (!signature) {
      res.status(401).json({ error: 'Missing webhook HMAC signature.' });
      return;
    }
    res.status(501).json({
      status: 'verification_adapter_pending',
      provider,
      message: 'Configure provider HMAC verification adapter prior to accepting live webhooks.',
    });
  });

  // Pakistani mobile OTP validation & rate-limited endpoint (never returns or logs fake OTPs)
  app.post('/api/otp/request', (req: Request, res: Response) => {
    const clientKey = `otp:${req.ip || 'unknown'}`;
    if (isRateLimited(clientKey, 5, 60_000)) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait one minute before trying again.',
      });
      return;
    }

    const normalizedPhone = normalizePkPhone(req.body?.phone);
    if (!normalizedPhone) {
      res.status(400).json({
        error: 'Please enter a valid Pakistani mobile number (for example: 0300-1234567 or +923001234567).',
      });
      return;
    }

    const gatewayConfigured = Boolean(
      process.env.SMS_GATEWAY_PROVIDER && process.env.SMS_GATEWAY_API_KEY
    );

    if (!gatewayConfigured) {
      res.status(200).json({
        normalizedPhone,
        configured: false,
        status: 'gateway_not_configured',
        otpDispatched: false,
        message:
          'Your Pakistani mobile number format is valid. Live SMS OTP delivery is inactive in this environment until an authorized SMS gateway provider is configured.',
      });
      return;
    }

    res.status(503).json({
      normalizedPhone,
      configured: true,
      status: 'adapter_pending',
      otpDispatched: false,
      message: 'Connect your SMS gateway dispatch adapter to send live OTP codes.',
    });
  });

  app.post('/api/otp/verify', (req: Request, res: Response) => {
    const clientKey = `otp_verify:${req.ip || 'unknown'}`;
    if (isRateLimited(clientKey, 10, 60_000)) {
      res.status(429).json({
        error: 'Too many verification attempts. Please wait one minute before trying again.',
      });
      return;
    }

    const normalizedPhone = normalizePkPhone(req.body?.phone);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!normalizedPhone) {
      res.status(400).json({ error: 'Invalid Pakistani mobile number.' });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Please enter a valid 6-digit OTP code.' });
      return;
    }

    const gatewayConfigured = Boolean(
      process.env.SMS_GATEWAY_PROVIDER && process.env.SMS_GATEWAY_API_KEY
    );
    if (!gatewayConfigured) {
      res.status(503).json({
        verified: false,
        status: 'gateway_not_configured',
        error:
          'SMS OTP verification is inactive until an authorized Pakistani SMS gateway is configured. No code has been accepted.',
      });
      return;
    }

    res.status(503).json({
      verified: false,
      status: 'adapter_pending',
      error: 'Connect your SMS gateway verification adapter before validating live codes.',
    });
  });

  // Never serve unknown /api/* routes with SPA index.html
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Frontend middleware
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.ENABLE_HMR === 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.resolve(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  // Global error handler — avoid leaking stack traces
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Server error:', err.message);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cashbook server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Cashbook server:', err);
  process.exit(1);
});
