import { Pool, type PoolConfig } from 'pg';
import {
  InMemoryRateLimitStore,
  getRateLimitStore,
  setRateLimitStore,
  type RateLimitEntry,
  type RateLimitStore
} from './rate-limiter.middleware';

export interface PgQueryResultRow {
  count?: number | string;
  reset_at?: number | string;
}

export interface PgPoolLike {
  query(text: string, values?: unknown[]): Promise<{ rows: PgQueryResultRow[] }>;
  on?(event: 'error', listener: (err: Error) => void): unknown;
  end?(): Promise<void>;
}

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits (reset_at);
`;

const UPSERT_RATE_LIMIT_SQL = `
INSERT INTO rate_limits (key, count, reset_at)
VALUES ($1, 1, $2)
ON CONFLICT (key) DO UPDATE SET
  count = CASE WHEN rate_limits.reset_at <= $3 THEN 1 ELSE rate_limits.count + 1 END,
  reset_at = CASE WHEN rate_limits.reset_at <= $3 THEN $2 ELSE rate_limits.reset_at END
RETURNING count, reset_at;
`;

const CLEANUP_EXPIRED_SQL = `DELETE FROM rate_limits WHERE reset_at <= $1;`;

export interface PostgresRateLimitStoreOptions {
  fallbackStore?: RateLimitStore;
  cleanupIntervalOps?: number;
  now?: () => number;
}

/**
 * Shared PostgreSQL-backed RateLimitStore for multi-instance Cloud Run deployments.
 * Uses an atomic INSERT ... ON CONFLICT DO UPDATE upsert and degrades gracefully
 * to an InMemoryRateLimitStore if PostgreSQL is unreachable.
 */
export class PostgresRateLimitStore implements RateLimitStore {
  private readonly fallbackStore: RateLimitStore;
  private readonly cleanupIntervalOps: number;
  private readonly now: () => number;
  private ensureTablePromise: Promise<void> | null = null;
  private opCount = 0;
  private lastWarnAt = 0;

  constructor(
    private readonly pool: PgPoolLike,
    options: PostgresRateLimitStoreOptions = {}
  ) {
    this.fallbackStore = options.fallbackStore ?? new InMemoryRateLimitStore();
    this.cleanupIntervalOps = options.cleanupIntervalOps ?? 500;
    this.now = options.now ?? (() => Date.now());
  }

  private async ensureSchema(): Promise<void> {
    if (!this.ensureTablePromise) {
      this.ensureTablePromise = this.pool
        .query(CREATE_TABLE_SQL)
        .then(() => undefined)
        .catch((err: unknown) => {
          this.ensureTablePromise = null;
          throw err;
        });
    }
    await this.ensureTablePromise;
  }

  private warnOncePerMinute(err: unknown): void {
    const now = this.now();
    if (now - this.lastWarnAt < 60_000) return;
    this.lastWarnAt = now;
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[RateLimiter] PostgreSQL store unavailable, falling back to memory: ${message}`);
  }

  async increment(key: string, windowMs: number): Promise<RateLimitEntry> {
    const currentNow = this.now();
    const nextResetAt = currentNow + windowMs;

    try {
      await this.ensureSchema();
      const result = await this.pool.query(UPSERT_RATE_LIMIT_SQL, [key, nextResetAt, currentNow]);
      const row = result.rows[0];
      const count = Number(row?.count ?? 1);
      const resetAt = Number(row?.reset_at ?? nextResetAt);

      this.opCount += 1;
      if (this.cleanupIntervalOps > 0 && this.opCount % this.cleanupIntervalOps === 0) {
        void this.pool.query(CLEANUP_EXPIRED_SQL, [currentNow]).catch(() => undefined);
      }

      return {
        count: Number.isFinite(count) ? count : 1,
        resetAt: Number.isFinite(resetAt) ? resetAt : nextResetAt
      };
    } catch (err: unknown) {
      this.warnOncePerMinute(err);
      return this.fallbackStore.increment(key, windowMs);
    }
  }
}

export interface ConfigureRateLimitStoreOptions {
  databaseUrl?: string;
  createPool?: (config: PoolConfig) => PgPoolLike;
  fallbackStore?: RateLimitStore;
}

export function configureRateLimitStoreFromEnv(options: ConfigureRateLimitStoreOptions = {}): {
  mode: 'postgres' | 'memory';
  store: RateLimitStore;
} {
  const databaseUrl = (options.databaseUrl ?? process.env['DATABASE_URL'] ?? '').trim();
  if (!databaseUrl) {
    const existing = getRateLimitStore();
    return { mode: 'memory', store: existing };
  }

  try {
    const poolConfig: PoolConfig = {
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 3_000
    };
    const pool = options.createPool ? options.createPool(poolConfig) : new Pool(poolConfig);
    pool.on?.('error', (err: Error) => {
      console.warn(`[RateLimiter] PostgreSQL pool idle error: ${err.message}`);
    });
    const pgStore = new PostgresRateLimitStore(pool, {
      fallbackStore: options.fallbackStore
    });
    setRateLimitStore(pgStore);
    return { mode: 'postgres', store: pgStore };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[RateLimiter] Failed to initialize PostgreSQL pool, keeping memory store: ${message}`);
    return { mode: 'memory', store: getRateLimitStore() };
  }
}
