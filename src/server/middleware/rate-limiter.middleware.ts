import { Request, Response, NextFunction } from 'express';
import { isAiPath } from '../policies/ai-request-policy';

// Process-local burst protection. Durable daily usage is enforced separately by
// ai-request-quota.service.ts; multi-instance deployments must not rely on this map.
type RateState = { count: number; lastReset: number };

const rateLimitMap = new Map<string, RateState>();
const authenticatedRateLimitMap = new Map<string, RateState>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 120;
const AI_MAX_REQUESTS = 20;
const AUTHENTICATED_MAX_REQUESTS = 90;
const AUTHENTICATED_AI_MAX_REQUESTS = 30;
const MAX_TRACKED_CLIENTS = 10_000;

function pruneExpired(map: Map<string, RateState>, now: number): void {
  for (const [key, info] of map) {
    if (now - info.lastReset >= RATE_LIMIT_WINDOW_MS) map.delete(key);
  }
}

function rejectBusyLimiter(res: Response): void {
  res.status(503).json({
    success: false,
    code: 'RATE_LIMITER_CAPACITY_EXCEEDED',
    error: 'خزمەتگوزاریی سنووردارکردنی داواکارییەکان لە کاتییەوە بەردەست نییە. دواتر هەوڵ بدەرەوە.'
  });
}

export function rateLimiterMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }

  const now = Date.now();
  const clientIp = req.ip || 'anonymous';
  const aiRequest = isAiPath(req.path);
  const key = aiRequest ? `${clientIp}:ai-global` : `${clientIp}:default:${req.path}`;
  const limit = aiRequest ? AI_MAX_REQUESTS : DEFAULT_MAX_REQUESTS;

  if (!rateLimitMap.has(key) && rateLimitMap.size >= MAX_TRACKED_CLIENTS) {
    pruneExpired(rateLimitMap, now);
  }
  if (!rateLimitMap.has(key) && rateLimitMap.size >= MAX_TRACKED_CLIENTS) {
    rejectBusyLimiter(res);
    return;
  }

  const current = rateLimitMap.get(key);
  if (!current || now - current.lastReset >= RATE_LIMIT_WINDOW_MS) {
    rateLimitMap.set(key, { count: 1, lastReset: now });
    next();
    return;
  }

  if (current.count >= limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - current.lastReset)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      success: false,
      code: 'RATE_LIMIT_EXCEEDED',
      error: 'داواکارییەکانت زۆرن. تکایە دوای کەمێک هەوڵ بدەرەوە.',
      retryAfterSeconds
    });
    return;
  }

  current.count++;
  next();
}

export function authenticatedRateLimiterMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }

  const user = (req as Request & { user?: { uid?: string } }).user;
  const uid = typeof user?.uid === 'string' ? user.uid.trim() : '';
  if (!uid) {
    next();
    return;
  }

  const now = Date.now();
  const aiRequest = isAiPath(req.path);
  const key = `uid:${uid}:${aiRequest ? 'ai' : 'default'}`;
  const limit = aiRequest ? AUTHENTICATED_AI_MAX_REQUESTS : AUTHENTICATED_MAX_REQUESTS;

  if (!authenticatedRateLimitMap.has(key) && authenticatedRateLimitMap.size >= MAX_TRACKED_CLIENTS) {
    pruneExpired(authenticatedRateLimitMap, now);
  }
  if (!authenticatedRateLimitMap.has(key) && authenticatedRateLimitMap.size >= MAX_TRACKED_CLIENTS) {
    rejectBusyLimiter(res);
    return;
  }

  const current = authenticatedRateLimitMap.get(key);
  if (!current || now - current.lastReset >= RATE_LIMIT_WINDOW_MS) {
    authenticatedRateLimitMap.set(key, { count: 1, lastReset: now });
    next();
    return;
  }

  if (current.count >= limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - current.lastReset)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      success: false,
      code: 'AUTHENTICATED_RATE_LIMIT_EXCEEDED',
      error: 'ژمارەی داواکارییەکانی ئەکاونتەکەت زۆرە. تکایە دواتر هەوڵ بدەرەوە.',
      retryAfterSeconds
    });
    return;
  }

  current.count++;
  next();
}
