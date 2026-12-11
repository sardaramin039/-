export interface SequentialKeySelection {
  key: string;
  index: number;
  total: number;
}

export interface KeySlotHealth {
  slot: number;
  inCooldown: boolean;
  cooldownRemainingMs: number;
  disqualified?: boolean;
}

export interface KeyRotationStatus {
  keyCount: number;
  nextIndex: number;
  nextSlot: number;
  cooldownCount: number;
  disqualifiedCount?: number;
  mode: 'sequential-round-robin';
  slots: KeySlotHealth[];
}

const RATE_LIMIT_COOLDOWN_MS = 45_000;
const AUTH_ERROR_COOLDOWN_MS = 180_000;

export class GeminiKeyRotator {
  private cursor = 0;
  private lastSnapshot = '';
  private readonly cooldowns = new Map<string, number>();
  private readonly scopedCooldowns = new Map<string, number>();
  private readonly disqualified = new Set<string>();

  private scopeKey(key: string, scope: string): string {
    return `${scope}\u0000${key}`;
  }

  public sync(keys: string[]): void {
    const clean = keys.filter(Boolean);
    const snapshot = clean.join('\u0000');
    if (snapshot !== this.lastSnapshot) {
      this.lastSnapshot = snapshot;
      if (clean.length === 0 || this.cursor >= clean.length) {
        this.cursor = 0;
      }
      const validSet = new Set(clean);
      for (const cachedKey of this.cooldowns.keys()) {
        if (!validSet.has(cachedKey)) this.cooldowns.delete(cachedKey);
      }
      for (const scoped of this.scopedCooldowns.keys()) {
        const sep = scoped.indexOf('\u0000');
        const rawKey = sep >= 0 ? scoped.slice(sep + 1) : scoped;
        if (!validSet.has(rawKey)) this.scopedCooldowns.delete(scoped);
      }
      for (const badKey of this.disqualified) {
        if (!validSet.has(badKey)) this.disqualified.delete(badKey);
      }
    }
  }

  public reset(keys: string[] = []): void {
    this.cursor = 0;
    this.lastSnapshot = keys.filter(Boolean).join('\u0000');
    this.cooldowns.clear();
    this.scopedCooldowns.clear();
    this.disqualified.clear();
  }

  public isKeyDisqualified(key: string): boolean {
    return Boolean(key) && this.disqualified.has(key);
  }

  public isKeyInCooldown(key: string, now = Date.now(), scope?: string): boolean {
    if (!key) return false;
    if (this.disqualified.has(key)) return true;
    const until = this.cooldowns.get(key) ?? 0;
    if (until > now) return true;
    if (until > 0) this.cooldowns.delete(key);
    if (scope) {
      const sk = this.scopeKey(key, scope);
      const scopedUntil = this.scopedCooldowns.get(sk) ?? 0;
      if (scopedUntil > now) return true;
      if (scopedUntil > 0) this.scopedCooldowns.delete(sk);
    }
    return false;
  }

  public acquireSequentialKey(
    keys: string[],
    excludeIndices?: ReadonlySet<number>,
    now = Date.now(),
    scope?: string
  ): SequentialKeySelection | null {
    const clean = keys.filter(Boolean);
    if (clean.length === 0) return null;
    this.sync(clean);
    this.pruneExpiredCooldowns(now);

    const start = this.cursor % clean.length;

    // Pass 1: healthy keys (not excluded, not disqualified, not in global or scoped cooldown)
    for (let offset = 0; offset < clean.length; offset++) {
      const idx = (start + offset) % clean.length;
      if (excludeIndices?.has(idx)) continue;
      if (this.disqualified.has(clean[idx])) continue;
      const until = this.cooldowns.get(clean[idx]) ?? 0;
      if (until > now) continue;
      if (scope && (this.scopedCooldowns.get(this.scopeKey(clean[idx], scope)) ?? 0) > now) continue;
      this.cursor = (idx + 1) % clean.length;
      return { key: clean[idx], index: idx, total: clean.length };
    }

    // Pass 2: non-disqualified keys even if in temporary cooldown (prevents rate-limit deadlock)
    for (let offset = 0; offset < clean.length; offset++) {
      const idx = (start + offset) % clean.length;
      if (excludeIndices?.has(idx)) continue;
      if (this.disqualified.has(clean[idx])) continue;
      this.cursor = (idx + 1) % clean.length;
      return { key: clean[idx], index: idx, total: clean.length };
    }

    // Pass 3: every non-excluded key was disqualified; fall back to any non-excluded key
    for (let offset = 0; offset < clean.length; offset++) {
      const idx = (start + offset) % clean.length;
      if (excludeIndices?.has(idx)) continue;
      this.cursor = (idx + 1) % clean.length;
      return { key: clean[idx], index: idx, total: clean.length };
    }

    const fallbackIdx = start;
    this.cursor = (fallbackIdx + 1) % clean.length;
    return { key: clean[fallbackIdx], index: fallbackIdx, total: clean.length };
  }

  public peekKeyAt(keys: string[], index: number): string | undefined {
    const clean = keys.filter(Boolean);
    if (clean.length === 0) return undefined;
    const normalized = ((index % clean.length) + clean.length) % clean.length;
    return clean[normalized];
  }

  public markKeyCooldown(key: string, errorOrStatus: unknown, now = Date.now(), scope?: string): void {
    if (!key) return;
    const err = errorOrStatus as { status?: number; statusCode?: number; code?: number; message?: string };
    const status = typeof errorOrStatus === 'number'
      ? errorOrStatus
      : Number(err?.status ?? err?.statusCode ?? err?.code);
    const msg = (err?.message || String(errorOrStatus || '')).toLowerCase();

    if (
      msg.includes('api_key_invalid') ||
      msg.includes('api_key_expired') ||
      msg.includes('api key not valid') ||
      msg.includes('invalid api key') ||
      msg.includes('api key expired') ||
      (status === 400 && msg.includes('key'))
    ) {
      this.disqualified.add(key);
      this.cooldowns.delete(key);
      return;
    }
    if (status === 401 || status === 403 || msg.includes('permission_denied')) {
      this.cooldowns.set(key, now + AUTH_ERROR_COOLDOWN_MS);
      return;
    }
    if (status === 429 || msg.includes('429') || msg.includes('quota') || msg.includes('resource_exhausted') || msg.includes('rate limit')) {
      if (scope && scope.trim().length > 0) {
        this.scopedCooldowns.set(this.scopeKey(key, scope.trim()), now + RATE_LIMIT_COOLDOWN_MS);
      } else {
        this.cooldowns.set(key, now + RATE_LIMIT_COOLDOWN_MS);
      }
    }
  }

  public clearKeyCooldown(key: string, scope?: string): void {
    if (!key) return;
    this.cooldowns.delete(key);
    this.disqualified.delete(key);
    if (scope && scope.trim().length > 0) {
      this.scopedCooldowns.delete(this.scopeKey(key, scope.trim()));
    }
  }

  public getStatus(keys: string[], now = Date.now()): KeyRotationStatus {
    const clean = keys.filter(Boolean);
    this.sync(clean);
    this.pruneExpiredCooldowns(now);
    const nextIndex = clean.length > 0 ? this.cursor % clean.length : 0;
    const slots: KeySlotHealth[] = clean.map((k, idx) => {
      const disqualified = this.disqualified.has(k);
      const until = this.cooldowns.get(k) ?? 0;
      const remaining = disqualified ? AUTH_ERROR_COOLDOWN_MS : Math.max(0, until - now);
      return {
        slot: idx + 1,
        inCooldown: disqualified || remaining > 0,
        cooldownRemainingMs: remaining,
        disqualified
      };
    });
    return {
      keyCount: clean.length,
      nextIndex,
      nextSlot: clean.length > 0 ? nextIndex + 1 : 0,
      cooldownCount: slots.filter((s) => s.inCooldown).length,
      disqualifiedCount: slots.filter((s) => s.disqualified).length,
      mode: 'sequential-round-robin',
      slots
    };
  }

  private pruneExpiredCooldowns(now: number): void {
    for (const [key, until] of this.cooldowns.entries()) {
      if (until <= now) this.cooldowns.delete(key);
    }
    for (const [scopedKey, until] of this.scopedCooldowns.entries()) {
      if (until <= now) this.scopedCooldowns.delete(scopedKey);
    }
  }
}

export const geminiKeyRotator = new GeminiKeyRotator();
