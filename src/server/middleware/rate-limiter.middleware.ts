import { Request, Response, NextFunction } from 'express';

export interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export class RateLimitStoreCapacityError extends Error {
  constructor(message = 'Rate limit store capacity exceeded') {
    super(message);
    this.name = 'RateLimitStoreCapacityError';
  }
}

/**
 * Pluggable rate-limit counter backend.
 * Implementations may return synchronously (in-memory) or asynchronously (PostgreSQL / Redis).
 */
export interface RateLimitStore {
  increment(key: string, windowMs: number): RateLimitEntry | Promise<RateLimitEntry>;
}

const RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_MAX_REQUESTS = 120;
const AI_MAX_REQUESTS = 20;
const AUTHENTICATED_MAX_REQUESTS = 90;
const AUTHENTICATED_AI_MAX_REQUESTS = 30;
const MAX_TRACKED_CLIENTS = 20_000;

/**
 * Default single-instance store with bounded client tracking and expired-bucket eviction.
 * For multi-instance Cloud Run deployments, plug in a shared PostgreSQL or Redis store via `setRateLimitStore(...)`.
 */
export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, RateLimitEntry>();

  constructor(private readonly maxTrackedClients = MAX_TRACKED_CLIENTS) {}

  increment(key: string, windowMs: number): RateLimitEntry {
    const now = Date.now();
    const existing = this.buckets.get(key);

    if (existing && now < existing.resetAt) {
      existing.count += 1;
      return existing;
    }

    if (!existing && this.buckets.size >= this.maxTrackedClients) {
      for (const [trackedKey, entry] of this.buckets) {
        if (now >= entry.resetAt) {
          this.buckets.delete(trackedKey);
        }
      }
      if (this.buckets.size >= this.maxTrackedClients) {
        throw new RateLimitStoreCapacityError();
      }
    }

    const fresh: RateLimitEntry = { count: 1, resetAt: now + windowMs };
    this.buckets.set(key, fresh);
    return fresh;
  }

  clear(): void {
    this.buckets.clear();
  }
}

const defaultInMemoryStore = new InMemoryRateLimitStore();
let activeRateLimitStore: RateLimitStore =
  (globalThis as { RATE_LIMIT_STORE?: RateLimitStore }).RATE_LIMIT_STORE ?? defaultInMemoryStore;

/**
 * Registers a shared RateLimitStore (e.g., PostgreSQL or Redis) for multi-instance Cloud Run deployments.
 */
export function setRateLimitStore(store: RateLimitStore): void {
  activeRateLimitStore = store;
}

export function getRateLimitStore(): RateLimitStore {
  return activeRateLimitStore;
}

export function resetRateLimitStore(): void {
  defaultInMemoryStore.clear();
  activeRateLimitStore = defaultInMemoryStore;
}

export function isAiPath(path: string): boolean {
  const normalized = path.toLocaleLowerCase();

  return (
    normalized.startsWith('/ai-tools/') ||
    normalized === '/agents/run' ||
    normalized.startsWith('/platform/') ||
    normalized.startsWith('/library/search') ||
    normalized.startsWith('/library/ocr') ||
    normalized.startsWith('/gemini-sources/') ||
    normalized.startsWith('/multi-agent/') ||
    // This nested route retrieves external full text and invokes evidence-grounded generation.
    normalized === '/writing/grounded_generate' ||
    normalized === '/refine' ||
    normalized.startsWith('/platform/multi-agent-orchestrate') ||
    normalized === '/generate_chapter' ||
    normalized === '/deep_research_agent' ||
    normalized === '/multi_agent_pipeline' ||
    normalized === '/grounded_generate' ||
    normalized === '/semantic_database_search' ||
    normalized === '/multi_academic_search' ||
    normalized.startsWith('/ai_') ||
    normalized.startsWith('/research_') ||
    normalized.startsWith('/citation_') ||
    normalized.startsWith('/fact_') ||
    normalized.startsWith('/plagiarism_') ||
    normalized.startsWith('/kurdish_') ||
    normalized.startsWith('/construct_') ||
    normalized.startsWith('/analyze_') ||
    normalized.startsWith('/harvard_') ||
    normalized.startsWith('/simulate_') ||
    normalized.startsWith('/export_') ||
    normalized.startsWith('/external-integrations/test-')
  );
}

function getLimit(path: string): number {
  return isAiPath(path) ? AI_MAX_REQUESTS : DEFAULT_MAX_REQUESTS;
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
  return typeof value === 'object' && value !== null && typeof (value as Promise<T>).then === 'function';
}

function applyRateOutcome(
  entry: RateLimitEntry,
  maxRequests: number,
  res: Response,
  next: NextFunction,
  tooManyMessage: string
): void {
  if (entry.count > maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      success: false,
      error: tooManyMessage,
      retryAfterSeconds
    });
    return;
  }
  next();
}

function handleStoreFailure(err: unknown, res: Response, next: NextFunction, capacityMessage: string): void {
  if (err instanceof RateLimitStoreCapacityError) {
    res.status(503).json({ success: false, error: capacityMessage });
    return;
  }
  // Fail open if an external shared store experiences a transient outage unless capacity-bounded.
  next();
}

function evaluateRateLimit(
  key: string,
  maxRequests: number,
  res: Response,
  next: NextFunction,
  tooManyMessage: string,
  capacityMessage: string
): void {
  try {
    const result = activeRateLimitStore.increment(key, RATE_LIMIT_WINDOW_MS);
    if (isPromiseLike(result)) {
      result
        .then((entry) => applyRateOutcome(entry, maxRequests, res, next, tooManyMessage))
        .catch((err: unknown) => handleStoreFailure(err, res, next, capacityMessage));
      return;
    }
    applyRateOutcome(result, maxRequests, res, next, tooManyMessage);
  } catch (err: unknown) {
    handleStoreFailure(err, res, next, capacityMessage);
  }
}

export function rateLimiterMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'OPTIONS') {
    next();
    return;
  }
  const clientIp = req.ip || 'anonymous';
  const maxRequests = getLimit(req.path);
  const aiRequest = isAiPath(req.path);
  const rateKey = aiRequest ? `${clientIp}:ai-global` : `${clientIp}:default:${req.path}`;

  evaluateRateLimit(
    rateKey,
    maxRequests,
    res,
    next,
    'داواکارییەکانت زۆرن. تکایە دوای کەمێک هەوڵ بدەرەوە.',
    'خزمەتگوزاری کاتییەکەی rate limiter ـەکە پڕە؛ تکایە دواتر هەوڵ بدەرەوە.'
  );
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

  const aiRequest = isAiPath(req.path);
  const key = `uid:${uid}:${aiRequest ? 'ai' : 'default'}`;
  const maxRequests = aiRequest ? AUTHENTICATED_AI_MAX_REQUESTS : AUTHENTICATED_MAX_REQUESTS;

  evaluateRateLimit(
    key,
    maxRequests,
    res,
    next,
    'ژمارەی داواکارییەکانی ئەکاونتەکەت زۆرە. تکایە دواتر هەوڵ بدەرەوە.',
    'خزمەتگوزاریی سنووردارکردنی داواکارییەکان لە کاتییەوە بەردەست نییە. دواتر هەوڵ بدەرەوە.'
  );
}
