import { createHash } from 'node:crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../../lib/firebase-admin';
import type { AuthRequest } from '../../middleware/auth';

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
  hydratedFromStore: boolean;
}

const MAX_TRACKED_SUBJECTS = 10_000;
const SESSION_HEADER_RE = /^[A-Za-z0-9_-]{8,64}$/;
const FIRESTORE_TIMEOUT_MS = 1_500;
const FIRESTORE_BACKOFF_MS = 5 * 60_000;

const parseLimit = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

const getUtcDateInfo = (now = new Date()) => ({
  dateUtc: now.toISOString().slice(0, 10),
  resetAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)).toISOString()
});

const countWords = (text: string) => {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
};

const toQuotaDocId = (dateUtc: string, key: string) =>
  `${dateUtc}_${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('firestore-timeout')), ms);
    promise.then(
      (val) => { clearTimeout(timer); resolve(val); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

class UsageQuotaService {
  private readonly buckets = new Map<string, QuotaBucket>();
  private firestoreUnavailableUntil = 0;

  private canUseFirestore(): boolean {
    return Date.now() >= this.firestoreUnavailableUntil;
  }

  private markFirestoreUnavailable(err: unknown): void {
    const firstDrop = this.canUseFirestore();
    this.firestoreUnavailableUntil = Date.now() + FIRESTORE_BACKOFF_MS;
    if (firstDrop) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[UsageQuota] Firestore unavailable, using bounded in-memory fallback:', msg);
    }
  }

  resolveSubject(req: Request): { key: string; scope: 'user' | 'session'; limit: number } {
    const uid = typeof (req as AuthRequest).user?.uid === 'string' ? (req as AuthRequest).user!.uid.trim() : '';
    if (uid) return { key: `uid:${uid}`, scope: 'user', limit: parseLimit(process.env['DAILY_WORD_QUOTA_AUTH'], 30_000) };
    const rawSess = req.header('x-mam-session')?.trim() || '';
    const sessionTag = SESSION_HEADER_RE.test(rawSess) ? rawSess : 'anon';
    const ip = (req.ip || 'unknown').slice(0, 64);
    return { key: `sess:${ip}:${sessionTag}`, scope: 'session', limit: parseLimit(process.env['DAILY_WORD_QUOTA_GUEST'], 8_000) };
  }

  private pruneIfNeeded(todayUtc: string): void {
    if (this.buckets.size < MAX_TRACKED_SUBJECTS) return;
    for (const [k, v] of this.buckets) {
      if (v.dateUtc !== todayUtc) this.buckets.delete(k);
    }
    if (this.buckets.size >= MAX_TRACKED_SUBJECTS) {
      const oldest = this.buckets.keys().next().value;
      if (oldest) this.buckets.delete(oldest);
    }
  }

  private buildSnapshot(
    scope: 'user' | 'session',
    dateUtc: string,
    resetAt: string,
    usedWords: number,
    limit: number,
    persistence: 'firestore' | 'memory'
  ): QuotaSnapshot {
    return {
      scope,
      dateUtc,
      usedWords,
      dailyLimitWords: limit,
      remainingWords: Math.max(0, limit - usedWords),
      resetAt,
      persistence
    };
  }

  async getSnapshotAsync(req: Request): Promise<QuotaSnapshot> {
    const { key, scope, limit } = this.resolveSubject(req);
    const { dateUtc, resetAt } = getUtcDateInfo();
    const existing = this.buckets.get(key);
    if (existing && existing.dateUtc === dateUtc && existing.hydratedFromStore) {
      return this.buildSnapshot(scope, dateUtc, resetAt, existing.usedWords, limit, this.canUseFirestore() ? 'firestore' : 'memory');
    }

    let usedWords = existing && existing.dateUtc === dateUtc ? existing.usedWords : 0;
    let persistence: 'firestore' | 'memory' = 'memory';

    if (this.canUseFirestore()) {
      try {
        const docRef = adminDb.collection('usage_quotas').doc(toQuotaDocId(dateUtc, key));
        const snap = await withTimeout(docRef.get(), FIRESTORE_TIMEOUT_MS);
        persistence = 'firestore';
        if (snap.exists) {
          const remoteWords = Number(snap.data()?.['usedWords']);
          if (Number.isFinite(remoteWords) && remoteWords >= 0) {
            usedWords = Math.max(usedWords, Math.floor(remoteWords));
          }
        }
        this.pruneIfNeeded(dateUtc);
        this.buckets.set(key, { dateUtc, usedWords, hydratedFromStore: true });
      } catch (err) {
        this.markFirestoreUnavailable(err);
      }
    }

    return this.buildSnapshot(scope, dateUtc, resetAt, usedWords, limit, persistence);
  }

  recordWords(req: Request, words: number): QuotaSnapshot {
    const delta = Number.isFinite(words) && words > 0 ? Math.floor(words) : 0;
    const { key, scope, limit } = this.resolveSubject(req);
    const { dateUtc, resetAt } = getUtcDateInfo();
    this.pruneIfNeeded(dateUtc);

    const existing = this.buckets.get(key);
    const prevWords = existing && existing.dateUtc === dateUtc ? existing.usedWords : 0;
    const usedWords = prevWords + delta;
    this.buckets.set(key, { dateUtc, usedWords, hydratedFromStore: existing?.hydratedFromStore ?? false });

    if (delta > 0 && this.canUseFirestore()) {
      const docRef = adminDb.collection('usage_quotas').doc(toQuotaDocId(dateUtc, key));
      void withTimeout(
        docRef.set(
          {
            scope,
            dateUtc,
            dailyLimitWords: limit,
            usedWords: FieldValue.increment(delta),
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        ),
        FIRESTORE_TIMEOUT_MS
      ).catch((err) => this.markFirestoreUnavailable(err));
    }

    return this.buildSnapshot(scope, dateUtc, resetAt, usedWords, limit, this.canUseFirestore() ? 'firestore' : 'memory');
  }
}

export const usageQuotaService = new UsageQuotaService();

export async function usageQuotaWriteMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (req.method !== 'POST') { next(); return; }

  const snapshot = await usageQuotaService.getSnapshotAsync(req);
  if (snapshot.remainingWords <= 0) {
    const hint = snapshot.scope === 'session'
      ? ' بۆ کۆتای زیاتر بە ئەکاونتەکەت بچۆ ژوورەوە یان سبەینێ هەوڵ بدەرەوە.'
      : ' کۆتاکە سبەینێ کاتژمێر ٠٠:٠٠ UTC خۆکارانە نوێ دەبێتەوە.';
    res.status(429).json({
      success: false,
      code: 'DAILY_WORD_QUOTA_EXCEEDED',
      error: `کۆتای ڕۆژانەی وشەکانت تەواو بووە (${snapshot.usedWords}/${snapshot.dailyLimitWords} وشە).${hint}`,
      quota: snapshot
    });
    return;
  }

  let debited = false;
  let maxStreamWords = 0;
  const commitWords = (words: number) => {
    if (debited || words <= 0) return;
    debited = true;
    usageQuotaService.recordWords(req, words);
  };

  const origJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode < 400 && body && typeof body === 'object') {
      const rec = body as Record<string, unknown>;
      const text = typeof rec['text'] === 'string' ? rec['text'] : typeof rec['content'] === 'string' ? rec['content'] : '';
      commitWords(countWords(text));
    }
    return origJson(body);
  }) as Response['json'];

  const origWrite = res.write.bind(res);
  res.write = ((chunk: unknown, ...args: unknown[]) => {
    const str = typeof chunk === 'string' ? chunk : Buffer.isBuffer(chunk) ? chunk.toString('utf8') : '';
    if (str.includes('data:')) {
      for (const line of str.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const evt = JSON.parse(payload) as Record<string, unknown>;
          if (evt['status'] === 'completed') {
            const finalText = typeof evt['text'] === 'string' ? evt['text'] : typeof evt['content'] === 'string' ? evt['content'] : '';
            maxStreamWords = Math.max(maxStreamWords, countWords(finalText));
          } else if (evt['status'] === 'chunk') {
            const wc = Number(evt['wordCount']);
            if (Number.isFinite(wc)) maxStreamWords = Math.max(maxStreamWords, Math.floor(wc));
          }
        } catch { /* ignore partial frames */ }
      }
    }
    return (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
  }) as Response['write'];

  res.on('finish', () => { if (res.statusCode < 400 && maxStreamWords > 0) commitWords(maxStreamWords); });
  next();
}

export function createUsageQuotaRouter(): Router {
  const router = Router();
  router.get('/quota', async (req: Request, res: Response) => {
    const snapshot = await usageQuotaService.getSnapshotAsync(req);
    res.json({ success: true, ...snapshot });
  });
  return router;
}
