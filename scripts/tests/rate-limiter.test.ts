import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import {
  InMemoryRateLimitStore,
  authenticatedRateLimiterMiddleware,
  getRateLimitStore,
  rateLimiterMiddleware,
  resetRateLimitStore,
  setRateLimitStore,
  type RateLimitEntry,
  type RateLimitStore
} from '../../src/server/middleware/rate-limiter.middleware.js';
import {
  PostgresRateLimitStore,
  configureRateLimitStoreFromEnv,
  type PgPoolLike
} from '../../src/server/middleware/postgres-rate-limit-store.js';

interface InvocationResult {
  statusCode?: number;
  headers: Map<string, string>;
  body?: Record<string, unknown>;
  nextCalled: boolean;
}

function createMockRes(result: InvocationResult): Response {
  const response = {
    setHeader(name: string, value: string) {
      result.headers.set(name, value);
    },
    status(code: number) {
      result.statusCode = code;
      return response;
    },
    json(body: Record<string, unknown>) {
      result.body = body;
      return response;
    }
  };
  return response as unknown as Response;
}

function invokeSync(
  middleware: (req: Request, res: Response, next: () => void) => void,
  path: string,
  ip: string,
  uid?: string
): InvocationResult {
  const result: InvocationResult = {
    headers: new Map<string, string>(),
    nextCalled: false
  };
  const request = {
    method: 'POST',
    path,
    ip,
    ...(uid ? { user: { uid } } : {})
  } as unknown as Request;
  middleware(request, createMockRes(result), () => {
    result.nextCalled = true;
  });
  return result;
}

test('Rate limiter applies 20-per-minute IP budget and sets Retry-After on HTTP 429', () => {
  resetRateLimitStore();
  let last: InvocationResult | undefined;
  for (let i = 0; i < 21; i += 1) {
    last = invokeSync(rateLimiterMiddleware, '/writing/grounded_generate', '198.51.100.219');
  }
  assert.equal(last?.statusCode, 429);
  assert.equal(last?.nextCalled, false);
  assert.equal(last?.headers.has('Retry-After'), true);
  assert.ok(Number(last?.body?.retryAfterSeconds) > 0);
});

test('Authenticated rate limiter applies 30-per-minute user budget on AI routes', () => {
  resetRateLimitStore();
  let last: InvocationResult | undefined;
  for (let i = 0; i < 31; i += 1) {
    last = invokeSync(
      authenticatedRateLimiterMiddleware,
      '/writing/grounded_generate',
      '198.51.100.220',
      'phase4-rate-test-user'
    );
  }
  assert.equal(last?.statusCode, 429);
  assert.equal(last?.nextCalled, false);
  assert.equal(last?.headers.has('Retry-After'), true);
});

test('setRateLimitStore plugs in an async external RateLimitStore cleanly', async () => {
  const counts = new Map<string, number>();
  const asyncStore: RateLimitStore = {
    async increment(key: string, windowMs: number): Promise<RateLimitEntry> {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return { count: next, resetAt: Date.now() + windowMs };
    }
  };
  setRateLimitStore(asyncStore);
  assert.equal(getRateLimitStore(), asyncStore);

  try {
    let last: InvocationResult | undefined;
    for (let i = 0; i < 21; i += 1) {
      const result: InvocationResult = { headers: new Map(), nextCalled: false };
      await new Promise<void>((resolve) => {
        const req = { method: 'POST', path: '/writing/grounded_generate', ip: '203.0.113.10' } as unknown as Request;
        const res = createMockRes(result);
        const origJson = res.json.bind(res);
        res.json = ((body: Record<string, unknown>) => {
          const out = origJson(body);
          resolve();
          return out;
        }) as Response['json'];
        rateLimiterMiddleware(req, res, () => {
          result.nextCalled = true;
          resolve();
        });
      });
      last = result;
    }
    assert.equal(last?.statusCode, 429);
    assert.equal(last?.nextCalled, false);
    assert.equal(last?.headers.has('Retry-After'), true);
  } finally {
    resetRateLimitStore();
    assert.ok(getRateLimitStore() instanceof InMemoryRateLimitStore);
  }
});

test('PostgresRateLimitStore initializes table once and uses atomic upsert RETURNING count, reset_at', async () => {
  const executedQueries: Array<{ sql: string; values?: unknown[] }> = [];
  const rows = new Map<string, { count: number; reset_at: number }>();
  let clock = 1_700_000_000_000;

  const mockPool: PgPoolLike = {
    async query(sql: string, values?: unknown[]) {
      executedQueries.push({ sql, values });
      if (sql.includes('CREATE TABLE IF NOT EXISTS rate_limits')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO rate_limits')) {
        const key = String(values?.[0]);
        const nextReset = Number(values?.[1]);
        const now = Number(values?.[2]);
        const current = rows.get(key);
        const updated =
          !current || current.reset_at <= now
            ? { count: 1, reset_at: nextReset }
            : { count: current.count + 1, reset_at: current.reset_at };
        rows.set(key, updated);
        return { rows: [{ count: String(updated.count), reset_at: String(updated.reset_at) }] };
      }
      return { rows: [] };
    }
  };

  const store = new PostgresRateLimitStore(mockPool, { now: () => clock });
  const r1 = await store.increment('198.51.100.1:ai-global', 60_000);
  const r2 = await store.increment('198.51.100.1:ai-global', 60_000);
  assert.equal(r1.count, 1);
  assert.equal(r1.resetAt, 1_700_000_060_000);
  assert.equal(r2.count, 2);
  assert.equal(r2.resetAt, 1_700_000_060_000);

  clock += 61_000;
  const r3 = await store.increment('198.51.100.1:ai-global', 60_000);
  assert.equal(r3.count, 1);
  assert.equal(r3.resetAt, 1_700_000_121_000);

  const schemaQueries = executedQueries.filter((q) => q.sql.includes('CREATE TABLE IF NOT EXISTS rate_limits'));
  assert.equal(schemaQueries.length, 1);
});

test('PostgresRateLimitStore degrades gracefully to InMemoryRateLimitStore when DB is unavailable', async () => {
  const failingPool: PgPoolLike = {
    async query() {
      throw new Error('ECONNREFUSED 127.0.0.1:5432');
    }
  };

  const fallback = new InMemoryRateLimitStore();
  const store = new PostgresRateLimitStore(failingPool, {
    fallbackStore: fallback,
    now: () => 1_700_000_000_000
  });

  const first = await store.increment('203.0.113.50:ai-global', 60_000);
  assert.equal(first.count, 1);
  const second = await store.increment('203.0.113.50:ai-global', 60_000);
  assert.equal(second.count, 2);
});

test('configureRateLimitStoreFromEnv wires PostgresRateLimitStore only when DATABASE_URL is set', () => {
  resetRateLimitStore();
  try {
    const memoryOutcome = configureRateLimitStoreFromEnv({ databaseUrl: '' });
    assert.equal(memoryOutcome.mode, 'memory');
    assert.ok(getRateLimitStore() instanceof InMemoryRateLimitStore);

    let capturedConnectionString = '';
    const pgOutcome = configureRateLimitStoreFromEnv({
      databaseUrl: 'postgres://user:pass@localhost:5432/mam',
      createPool: (config) => {
        capturedConnectionString = String(config.connectionString ?? '');
        return {
          async query() {
            return { rows: [] };
          },
          on() {
            return undefined;
          }
        };
      }
    });
    assert.equal(pgOutcome.mode, 'postgres');
    assert.equal(capturedConnectionString, 'postgres://user:pass@localhost:5432/mam');
    assert.ok(getRateLimitStore() instanceof PostgresRateLimitStore);
  } finally {
    resetRateLimitStore();
  }
});
