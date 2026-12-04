import { createHash } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { adminDb } from '../../lib/firebase-admin';
import type { AuthRequest } from '../../middleware/auth';
import { getAiRequestCredits, getAiRequestLimits, isAiPath, requiresAuthenticatedAiAccess, validateAiRequestShape } from '../policies/ai-request-policy';

interface AiQuotaDecision {
  allowed: boolean;
  scope: 'user' | 'ip';
  usedCredits: number;
  limitCredits: number;
  remainingCredits: number;
  resetAt: string;
  persistence: 'firestore' | 'memory';
}

interface MemoryBucket {
  dateUtc: string;
  usedCredits: number;
  touchedAt: number;
}

const MAX_MEMORY_SUBJECTS = 10_000;
const FIRESTORE_TIMEOUT_MS = 1_500;

function getUtcWindow(now = new Date()): { dateUtc: string; resetAt: string } {
  return {
    dateUtc: now.toISOString().slice(0, 10),
    resetAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString()
  };
}

function subjectFor(req: Request): { key: string; scope: 'user' | 'ip' } {
  const uid = typeof (req as AuthRequest).user?.uid === 'string'
    ? (req as AuthRequest).user!.uid.trim()
    : '';
  if (uid) return { key: `uid:${uid}`, scope: 'user' };
  // Do not trust a caller-controlled session header for daily quota identity.
  // The per-IP limiter still applies to guests and prevents easy header rotation.
  return { key: `ip:${(req.ip || 'unknown').slice(0, 128)}`, scope: 'ip' };
}

function documentId(subject: string, dateUtc: string): string {
  const digest = createHash('sha256').update(subject).digest('hex').slice(0, 32);
  return `${dateUtc}_${digest}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('firestore-timeout')), ms);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

function expiryDate(resetAt: string): Date {
  return new Date(Date.parse(resetAt) + 30 * 24 * 60 * 60 * 1000);
}

class AiRequestQuotaService {
  private readonly memory = new Map<string, MemoryBucket>();

  private consumeMemory(
    subject: string,
    scope: 'user' | 'ip',
    dateUtc: string,
    resetAt: string,
    credits: number,
    limit: number
  ): AiQuotaDecision {
    const now = Date.now();
    if (this.memory.size >= MAX_MEMORY_SUBJECTS && !this.memory.has(subject)) {
      for (const [key, bucket] of this.memory) {
        if (bucket.dateUtc !== dateUtc || now - bucket.touchedAt > 86_400_000) this.memory.delete(key);
      }
    }
    if (this.memory.size >= MAX_MEMORY_SUBJECTS && !this.memory.has(subject)) {
      return {
        allowed: false, scope, usedCredits: limit, limitCredits: limit, remainingCredits: 0,
        resetAt, persistence: 'memory'
      };
    }

    const current = this.memory.get(subject);
    const used = current?.dateUtc === dateUtc ? current.usedCredits : 0;
    const allowed = used + credits <= limit;
    const nextUsed = allowed ? used + credits : used;
    this.memory.set(subject, { dateUtc, usedCredits: nextUsed, touchedAt: now });
    return {
      allowed, scope, usedCredits: nextUsed, limitCredits: limit,
      remainingCredits: Math.max(0, limit - nextUsed), resetAt, persistence: 'memory'
    };
  }

  async getSnapshot(req: Request, now = new Date()): Promise<{
    scope: 'user' | 'ip';
    usedCredits: number;
    dailyLimitCredits: number;
    remainingCredits: number;
    resetAt: string;
    persistence: 'firestore' | 'memory';
  }> {
    const { key, scope } = subjectFor(req);
    const { dateUtc, resetAt } = getUtcWindow(now);
    const limits = getAiRequestLimits();
    const limit = scope === 'user' ? limits.authenticated : limits.guest;
    const production = String(process.env['NODE_ENV'] || '').toLowerCase() === 'production';
    const useFirestore = production || process.env['AI_QUOTA_PERSISTENCE'] === 'firestore';

    let usedCredits = 0;
    let persistence: 'firestore' | 'memory' = 'memory';
    if (useFirestore) {
      const snapshot = await withTimeout(adminDb.collection('ai_request_quotas').doc(documentId(key, dateUtc)).get(), FIRESTORE_TIMEOUT_MS);
      const data = snapshot.exists ? snapshot.data() : undefined;
      const storedDate = typeof data?.['dateUtc'] === 'string' ? data['dateUtc'] : '';
      const rawUsed = storedDate === dateUtc ? Number(data?.['usedCredits']) || 0 : 0;
      usedCredits = Math.max(0, Math.floor(rawUsed));
      persistence = 'firestore';
    } else {
      const current = this.memory.get(key);
      usedCredits = current?.dateUtc === dateUtc ? current.usedCredits : 0;
    }

    return {
      scope,
      usedCredits,
      dailyLimitCredits: limit,
      remainingCredits: Math.max(0, limit - usedCredits),
      resetAt,
      persistence
    };
  }

  async consume(req: Request, now = new Date()): Promise<AiQuotaDecision> {
    const { key, scope } = subjectFor(req);
    const { dateUtc, resetAt } = getUtcWindow(now);
    const limits = getAiRequestLimits();
    const limit = scope === 'user' ? limits.authenticated : limits.guest;
    const credits = getAiRequestCredits(req.path, req.body);
    const production = String(process.env['NODE_ENV'] || '').toLowerCase() === 'production';
    const useFirestore = production || process.env['AI_QUOTA_PERSISTENCE'] === 'firestore';

    if (!useFirestore) {
      return this.consumeMemory(key, scope, dateUtc, resetAt, credits, limit);
    }

    const ref = adminDb.collection('ai_request_quotas').doc(documentId(key, dateUtc));
    try {
      return await withTimeout(adminDb.runTransaction(async transaction => {
        const snapshot = await transaction.get(ref);
        const data = snapshot.exists ? snapshot.data() : undefined;
        const storedDate = typeof data?.['dateUtc'] === 'string' ? data['dateUtc'] : '';
        const usedBefore = storedDate === dateUtc ? Number(data?.['usedCredits']) || 0 : 0;
        const usedCredits = Math.max(0, Math.floor(usedBefore));
        const allowed = usedCredits + credits <= limit;
        const nextUsed = allowed ? usedCredits + credits : usedCredits;

        if (allowed) {
          transaction.set(ref, {
            scope,
            dateUtc,
            usedCredits: nextUsed,
            limitCredits: limit,
            updatedAt: new Date().toISOString(),
            expireAt: expiryDate(resetAt)
          }, { merge: true });
        }

        return {
          allowed, scope, usedCredits: nextUsed, limitCredits: limit,
          remainingCredits: Math.max(0, limit - nextUsed), resetAt, persistence: 'firestore' as const
        };
      }), FIRESTORE_TIMEOUT_MS);
    } catch (error) {
      if (!production && process.env['AI_QUOTA_PERSISTENCE'] !== 'firestore') {
        return this.consumeMemory(key, scope, dateUtc, resetAt, credits, limit);
      }
      throw error;
    }
  }
}

export const aiRequestQuotaService = new AiRequestQuotaService();

export async function aiRequestQuotaMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (req.method !== 'POST' || !isAiPath(req.path)) {
    next();
    return;
  }

  const uid = (req as AuthRequest).user?.uid;
  if (requiresAuthenticatedAiAccess(req.path) && !uid) {
    res.status(401).json({
      success: false,
      code: 'AI_AUTHENTICATION_REQUIRED',
      error: 'ئەم ڕێڕەوەی AI پێویستی بە چوونەژوورەوە و ناسنامەی پشتڕاستکراو هەیە.'
    });
    return;
  }

  const shapeError = validateAiRequestShape(req.path, req.body);
  if (shapeError) {
    res.status(413).json({ success: false, code: 'AI_REQUEST_LIMIT_EXCEEDED', error: shapeError });
    return;
  }

  try {
    const decision = await aiRequestQuotaService.consume(req);
    res.setHeader('X-AI-Quota-Limit', String(decision.limitCredits));
    res.setHeader('X-AI-Quota-Remaining', String(decision.remainingCredits));
    res.setHeader('X-AI-Quota-Reset', decision.resetAt);

    if (!decision.allowed) {
      const retryAfter = Math.max(1, Math.ceil((Date.parse(decision.resetAt) - Date.now()) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        success: false,
        code: 'AI_DAILY_CREDIT_LIMIT_EXCEEDED',
        error: 'کۆتای ڕۆژانەی بەکارهێنانی بریکارەکانی ژیریی دەستکرد تەواو بووە. پاش نوێبوونەوەی کۆتا دووبارە هەوڵ بدەرەوە.',
        quota: {
          scope: decision.scope,
          usedCredits: decision.usedCredits,
          dailyLimitCredits: decision.limitCredits,
          remainingCredits: decision.remainingCredits,
          resetAt: decision.resetAt,
          persistence: decision.persistence
        }
      });
      return;
    }

    if (String(process.env['NODE_ENV'] || '').toLowerCase() === 'production' && decision.persistence !== 'firestore') {
      res.status(503).json({
        success: false,
        code: 'AI_QUOTA_PERSISTENCE_UNAVAILABLE',
        error: 'سیستەمی پاراستنی کۆتای بەکارهێنان بەردەست نییە؛ بۆ پاراستنی خەرجی API داواکارییەکە ڕاگیرا.'
      });
      return;
    }

    next();
  } catch (error) {
    console.error('[AiRequestQuota] Durable quota reservation failed:', error);
    res.status(503).json({
      success: false,
      code: 'AI_QUOTA_STORE_UNAVAILABLE',
      error: 'داتابەیسی کۆنتڕۆڵی بەکارهێنان بەردەست نییە؛ بۆ ڕێگری لە خەرجی نەخوازراو داواکارییەکە ڕاگیرا.'
    });
  }
}
