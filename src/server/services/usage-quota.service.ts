import { createHash } from 'node:crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { adminDb } from '../../lib/firebase-admin';
import type { AuthRequest } from '../../middleware/auth';
import { aiRequestQuotaService } from './ai-request-quota.service';

export interface QuotaSnapshot {
  scope: 'user' | 'session';
  dateUtc: string;
  usedWords: number;
  dailyLimitWords: number;
  remainingWords: number;
  resetAt: string;
  persistence: 'firestore' | 'memory';
}

interface QuotaBucket {
  dateUtc: string;
  usedWords: number;
}

interface QuotaReservation {
  key: string;
  scope: 'user' | 'session';
  dateUtc: string;
  resetAt: string;
  limit: number;
  reservedWords: number;
  persistence: 'firestore' | 'memory';
}

interface ReservationResult {
  allowed: boolean;
  snapshot: QuotaSnapshot;
  reservation?: QuotaReservation;
}

const MAX_TRACKED_SUBJECTS = 10_000;
const FIRESTORE_TIMEOUT_MS = 1_500;

const parseLimit = (raw: string | undefined, fallback: number, maximum: number): number => {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? Math.min(n, maximum) : fallback;
};

const getUtcDateInfo = (now = new Date()) => ({
  dateUtc: now.toISOString().slice(0, 10),
  resetAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString()
});

const countWords = (text: string): number => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).filter(Boolean).length : 0;
};

const toQuotaDocId = (dateUtc: string, key: string): string =>
  `${dateUtc}_${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('firestore-timeout')), ms);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

class UsageQuotaService {
  private readonly buckets = new Map<string, QuotaBucket>();

  private usesDurableStore(): boolean {
    return String(process.env['NODE_ENV'] || '').toLowerCase() === 'production' ||
      process.env['AI_QUOTA_PERSISTENCE'] === 'firestore';
  }

  resolveSubject(req: Request): { key: string; scope: 'user' | 'session'; limit: number } {
    const uid = typeof (req as AuthRequest).user?.uid === 'string'
      ? (req as AuthRequest).user!.uid.trim()
      : '';
    if (uid) {
      return {
        key: `uid:${uid}`,
        scope: 'user',
        limit: parseLimit(process.env['DAILY_WORD_QUOTA_AUTH'], 30_000, 100_000)
      };
    }

    // A caller-controlled X-Mam-Session value is not a trustworthy quota identity.
    // Guest word quota is therefore keyed to the server-observed client IP.
    const ip = (req.ip || 'unknown').slice(0, 128);
    return {
      key: `ip:${ip}`,
      scope: 'session',
      limit: parseLimit(process.env['DAILY_WORD_QUOTA_GUEST'], 8_000, 25_000)
    };
  }

  private pruneIfNeeded(todayUtc: string): void {
    if (this.buckets.size < MAX_TRACKED_SUBJECTS) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.dateUtc !== todayUtc) this.buckets.delete(key);
    }
    if (this.buckets.size >= MAX_TRACKED_SUBJECTS) {
      const oldest = this.buckets.keys().next().value;
      if (oldest) this.buckets.delete(oldest);
    }
  }

  private snapshot(
    scope: 'user' | 'session',
    dateUtc: string,
    resetAt: string,
    usedWords: number,
    limit: number,
    persistence: 'firestore' | 'memory'
  ): QuotaSnapshot {
    return {
      scope, dateUtc, usedWords, dailyLimitWords: limit,
      remainingWords: Math.max(0, limit - usedWords), resetAt, persistence
    };
  }

  async getSnapshotAsync(req: Request): Promise<QuotaSnapshot> {
    const { key, scope, limit } = this.resolveSubject(req);
    const { dateUtc, resetAt } = getUtcDateInfo();

    if (this.usesDurableStore()) {
      const ref = adminDb.collection('usage_quotas').doc(toQuotaDocId(dateUtc, key));
      const snap = await withTimeout(ref.get(), FIRESTORE_TIMEOUT_MS);
      const remoteWords = Number(snap.data()?.['usedWords'] || 0);
      const usedWords = Number.isFinite(remoteWords) ? Math.max(0, Math.floor(remoteWords)) : 0;
      return this.snapshot(scope, dateUtc, resetAt, usedWords, limit, 'firestore');
    }

    const local = this.buckets.get(key);
    const usedWords = local?.dateUtc === dateUtc ? local.usedWords : 0;
    return this.snapshot(scope, dateUtc, resetAt, usedWords, limit, 'memory');
  }

  async reserveWords(req: Request, requestedWords: number): Promise<ReservationResult> {
    const { key, scope, limit } = this.resolveSubject(req);
    const { dateUtc, resetAt } = getUtcDateInfo();
    const reserve = Math.max(1, Math.floor(requestedWords));

    if (this.usesDurableStore()) {
      const ref = adminDb.collection('usage_quotas').doc(toQuotaDocId(dateUtc, key));
      const result = await withTimeout(adminDb.runTransaction(async transaction => {
        const snap = await transaction.get(ref);
        const storedDate = typeof snap.data()?.['dateUtc'] === 'string' ? snap.data()?.['dateUtc'] : '';
        const rawUsed = storedDate === dateUtc ? Number(snap.data()?.['usedWords']) || 0 : 0;
        const usedWords = Math.max(0, Math.floor(rawUsed));
        const allowed = usedWords + reserve <= limit;
        const nextUsed = allowed ? usedWords + reserve : usedWords;

        if (allowed) {
          transaction.set(ref, {
            scope, dateUtc, dailyLimitWords: limit, usedWords: nextUsed,
            updatedAt: new Date().toISOString(),
            expireAt: new Date(Date.parse(resetAt) + 30 * 24 * 60 * 60 * 1000)
          }, { merge: true });
        }
        return { allowed, usedWords: nextUsed };
      }), FIRESTORE_TIMEOUT_MS);

      const current = this.snapshot(scope, dateUtc, resetAt, result.usedWords, limit, 'firestore');
      return {
        allowed: result.allowed,
        snapshot: current,
        reservation: result.allowed
          ? { key, scope, dateUtc, resetAt, limit, reservedWords: reserve, persistence: 'firestore' }
          : undefined
      };
    }

    this.pruneIfNeeded(dateUtc);
    const existing = this.buckets.get(key);
    const usedBefore = existing?.dateUtc === dateUtc ? existing.usedWords : 0;
    const allowed = usedBefore + reserve <= limit;
    const usedWords = allowed ? usedBefore + reserve : usedBefore;
    if (allowed) this.buckets.set(key, { dateUtc, usedWords });
    return {
      allowed,
      snapshot: this.snapshot(scope, dateUtc, resetAt, usedWords, limit, 'memory'),
      reservation: allowed
        ? { key, scope, dateUtc, resetAt, limit, reservedWords: reserve, persistence: 'memory' }
        : undefined
    };
  }

  async settleReservation(reservation: QuotaReservation, actualWords: number): Promise<void> {
    const actual = Number.isFinite(actualWords)
      ? Math.max(0, Math.floor(actualWords))
      : reservation.reservedWords;

    if (reservation.persistence === 'firestore') {
      const ref = adminDb.collection('usage_quotas').doc(
        toQuotaDocId(reservation.dateUtc, reservation.key)
      );
      await withTimeout(adminDb.runTransaction(async transaction => {
        const snap = await transaction.get(ref);
        const current = Math.max(0, Math.floor(Number(snap.data()?.['usedWords']) || 0));
        const withoutReservation = Math.max(0, current - reservation.reservedWords);
        const nextUsed = withoutReservation + actual;
        transaction.set(ref, {
          scope: reservation.scope,
          dateUtc: reservation.dateUtc,
          dailyLimitWords: reservation.limit,
          usedWords: nextUsed,
          updatedAt: new Date().toISOString(),
          expireAt: new Date(Date.parse(reservation.resetAt) + 30 * 24 * 60 * 60 * 1000)
        }, { merge: true });
      }), FIRESTORE_TIMEOUT_MS);
      return;
    }

    const current = this.buckets.get(reservation.key);
    if (!current || current.dateUtc !== reservation.dateUtc) return;
    const withoutReservation = Math.max(0, current.usedWords - reservation.reservedWords);
    this.buckets.set(reservation.key, {
      dateUtc: reservation.dateUtc,
      usedWords: Math.min(reservation.limit, withoutReservation + actual)
    });
  }
}

export const usageQuotaService = new UsageQuotaService();

function requestedWordReservation(req: Request): { words: number; error?: string } {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const subsection = body['subSection'] && typeof body['subSection'] === 'object'
    ? body['subSection'] as Record<string, unknown>
    : {};
  const candidates = [
    body['targetWordCount'], body['targetWords'], body['maxOutputWords'], body['requestedWords'],
    subsection['targetWordCount'], subsection['targetWords'], subsection['wordCount']
  ];
  const requested = candidates
    .map(value => Number(value))
    .find(value => Number.isSafeInteger(value) && value > 0);
  const maximum = parseLimit(process.env['DAILY_WORD_QUOTA_MAX_REQUEST_WORDS'], 5_000, 5_000);
  const fallback = parseLimit(process.env['DAILY_WORD_QUOTA_RESERVE_WORDS'], 1_500, maximum);
  const words = Math.floor(requested ?? fallback);
  if (words > maximum) {
    return { words, error: `The requested output reservation exceeds the per-request limit of ${maximum} words.` };
  }
  return { words };
}

export async function usageQuotaWriteMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.method !== 'POST') {
    next();
    return;
  }

  const requested = requestedWordReservation(req);
  if (requested.error) {
    res.status(413).json({
      success: false,
      code: 'DAILY_WORD_REQUEST_LIMIT_EXCEEDED',
      error: requested.error
    });
    return;
  }

  let reserved: ReservationResult;
  try {
    reserved = await usageQuotaService.reserveWords(req, requested.words);
  } catch (error) {
    console.error('[UsageQuota] Unable to reserve daily word budget:', error);
    res.status(503).json({
      success: false,
      code: 'WORD_QUOTA_STORE_UNAVAILABLE',
      error: 'داتابەیسی پاراستنی کۆتای وشە بەردەست نییە؛ بۆ ڕێگری لە بەکارهێنانی ناهەڵسەنگێندراو داواکارییەکە ڕاگیرا.'
    });
    return;
  }

  if (!reserved.allowed || !reserved.reservation) {
    const snapshot = reserved.snapshot;
    const hint = snapshot.scope === 'session'
      ? ' بۆ کۆتای زیاتر بە ئەکاونتەکەت بچۆ ژوورەوە یان سبەینێ هەوڵ بدەرەوە.'
      : ' کۆتاکە سبەینێ کاتژمێر ٠٠:٠٠ UTC خۆکارانە نوێ دەبێتەوە.';
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((Date.parse(snapshot.resetAt) - Date.now()) / 1000))));
    res.status(429).json({
      success: false,
      code: 'DAILY_WORD_QUOTA_EXCEEDED',
      error: `کۆتای ڕۆژانەی وشەکانت بەس نییە بۆ ئەم داواکارییە (${snapshot.usedWords}/${snapshot.dailyLimitWords} وشە). ${hint}`,
      quota: snapshot
    });
    return;
  }

  const reservation = reserved.reservation;
  res.setHeader('X-Word-Quota-Reserved', String(reservation.reservedWords));
  let observedOutputWords = 0;

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (body && typeof body === 'object') {
      const record = body as Record<string, unknown>;
      const text = typeof record['text'] === 'string'
        ? record['text']
        : typeof record['content'] === 'string'
          ? record['content']
          : '';
      observedOutputWords = Math.max(observedOutputWords, countWords(text));
    }
    return originalJson(body);
  }) as Response['json'];

  const originalWrite = res.write.bind(res);
  res.write = ((chunk: unknown, ...args: unknown[]) => {
    const value = typeof chunk === 'string'
      ? chunk
      : Buffer.isBuffer(chunk)
        ? chunk.toString('utf8')
        : '';
    for (const line of value.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const event = JSON.parse(payload) as Record<string, unknown>;
        if (event['status'] === 'completed') {
          const finalText = typeof event['text'] === 'string'
            ? event['text']
            : typeof event['content'] === 'string'
              ? event['content']
              : '';
          observedOutputWords = Math.max(observedOutputWords, countWords(finalText));
        } else if (event['status'] === 'chunk') {
          const words = Number(event['wordCount']);
          if (Number.isFinite(words)) observedOutputWords = Math.max(observedOutputWords, Math.floor(words));
        }
      } catch {
        // Ignore partial SSE frames; completed output is counted when its full event arrives.
      }
    }
    return (originalWrite as (...args: unknown[]) => boolean)(chunk, ...args);
  }) as Response['write'];

  res.once('finish', () => {
    // Local validation/auth failures release the reservation. Provider failures and
    // disconnects retain it conservatively because the upstream request may have cost tokens.
    const mayRelease = res.statusCode === 400 || res.statusCode === 401 ||
      res.statusCode === 403 || res.statusCode === 404 || res.statusCode === 413 ||
      res.statusCode === 422;
    const chargedWords = mayRelease
      ? 0
      : res.statusCode < 400
        ? observedOutputWords
        : reservation.reservedWords;

    void usageQuotaService.settleReservation(reservation, chargedWords).catch(error => {
      console.error('[UsageQuota] Failed to settle word reservation; full reservation remains charged:', error);
    });
  });

  next();
}

export function createUsageQuotaRouter(): Router {
  const router = Router();
  router.get('/ai-quota', async (req: Request, res: Response) => {
    try {
      const snapshot = await aiRequestQuotaService.getSnapshot(req);
      if (String(process.env['NODE_ENV'] || '').toLowerCase() === 'production' && snapshot.persistence !== 'firestore') {
        res.status(503).json({ success: false, code: 'AI_QUOTA_STORE_UNAVAILABLE' });
        return;
      }
      res.json({ success: true, ...snapshot });
    } catch (error) {
      console.error('[AiRequestQuota] Unable to read daily AI credit quota:', error);
      res.status(503).json({ success: false, code: 'AI_QUOTA_STORE_UNAVAILABLE' });
    }
  });

  router.get('/quota', async (req: Request, res: Response) => {
    try {
      const snapshot = await usageQuotaService.getSnapshotAsync(req);
      if (String(process.env['NODE_ENV'] || '').toLowerCase() === 'production' && snapshot.persistence !== 'firestore') {
        res.status(503).json({ success: false, code: 'WORD_QUOTA_STORE_UNAVAILABLE' });
        return;
      }
      res.json({ success: true, ...snapshot });
    } catch (error) {
      console.error('[UsageQuota] Unable to read daily quota:', error);
      res.status(503).json({ success: false, code: 'WORD_QUOTA_STORE_UNAVAILABLE' });
    }
  });
  return router;
}
