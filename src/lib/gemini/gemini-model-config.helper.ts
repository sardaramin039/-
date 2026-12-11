import { ThinkingLevel } from '@google/genai';

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.8-flash';

export const DEFAULT_GEMINI_MODEL_FALLBACK_CHAIN = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.5-flash'
] as const;

export const FAST_GEMINI_MODEL_FALLBACK_CHAIN = [
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-4-hydrogen'
] as const;

const RETIRED_OR_UNAVAILABLE_MODEL_PATTERN =
  /^(?:models\/)?(?:gemini-1\.\d|gemini-2\.0|gemini-2\.5|gemini-pro$|gemini-3\.1-pro)/i;

const MODEL_OUTAGE_COOLDOWN_MS = 45_000;
const modelCooldowns = new Map<string, number>();

export function markModelTemporarilyUnavailable(model: string, ttlMs = MODEL_OUTAGE_COOLDOWN_MS): void {
  const clean = String(model || '').replace(/^models\//, '').trim();
  if (!clean) return;
  modelCooldowns.set(clean, Date.now() + ttlMs);
}

export function clearModelOutageCooldown(model: string): void {
  const clean = String(model || '').replace(/^models\//, '').trim();
  if (clean) modelCooldowns.delete(clean);
}

export function resetModelOutageCooldowns(): void {
  modelCooldowns.clear();
}

export function isModelTemporarilyUnavailable(model: string, now = Date.now()): boolean {
  const clean = String(model || '').replace(/^models\//, '').trim();
  const until = modelCooldowns.get(clean) ?? 0;
  if (until <= now) {
    if (until > 0) modelCooldowns.delete(clean);
    return false;
  }
  return true;
}

export function isGemini4Model(model: string): boolean {
  return /^(?:models\/)?gemini-4-/i.test(String(model || '').trim());
}

export function normalizeGeminiModel(requestedModel?: string, preferFast = false): string {
  const cleaned = String(requestedModel || '').replace(/^models\//, '').trim();
  const fallback = preferFast ? DEFAULT_GEMINI_FALLBACK_MODEL : DEFAULT_GEMINI_PRIMARY_MODEL;
  if (!cleaned) return fallback;
  if (RETIRED_OR_UNAVAILABLE_MODEL_PATTERN.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

export function getOrderedModelFallbackChain(requestedModel?: string, preferFast = false): string[] {
  const primary = normalizeGeminiModel(requestedModel, preferFast);
  const baseChain = preferFast ? FAST_GEMINI_MODEL_FALLBACK_CHAIN : DEFAULT_GEMINI_MODEL_FALLBACK_CHAIN;
  const deduped = Array.from(new Set([primary, ...baseChain].filter(Boolean)));
  const now = Date.now();
  const healthy = deduped.filter((m) => !isModelTemporarilyUnavailable(m, now));
  const cooled = deduped.filter((m) => isModelTemporarilyUnavailable(m, now));
  return [...healthy, ...cooled];
}

export function isInvalidApiKeyError(err: unknown): boolean {
  const message = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const status = Number(
    (err as { status?: number; statusCode?: number; code?: number })?.status ??
    (err as { statusCode?: number })?.statusCode ??
    (err as { code?: number })?.code
  );
  return (
    message.includes('api_key_invalid') ||
    message.includes('api_key_expired') ||
    message.includes('api key not valid') ||
    message.includes('invalid api key') ||
    message.includes('api key expired') ||
    (status === 400 && message.includes('key'))
  );
}

export function isKeyQuotaOrAuthError(err: unknown): boolean {
  if (isInvalidApiKeyError(err)) return true;
  const message = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const status = Number(
    (err as { status?: number; statusCode?: number; code?: number })?.status ??
    (err as { statusCode?: number })?.statusCode ??
    (err as { code?: number })?.code
  );
  if ([401, 403, 429].includes(status)) return true;
  return /429|401|403|resource_exhausted|quota|rate limit|permission_denied/.test(message);
}

export function isModelOutageOrUnsupportedError(err: unknown): boolean {
  const message = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const status = Number(
    (err as { status?: number; statusCode?: number; code?: number })?.status ??
    (err as { statusCode?: number })?.statusCode ??
    (err as { code?: number })?.code
  );
  if ([404, 503, 504].includes(status)) return true;
  return /503|504|404|unavailable|high demand|overloaded|not found|deprecated|retired|not supported|empty stream output|empty model response|demand|timed out|timeout/.test(
    message
  );
}

export function isModelFallbackEligibleError(err: unknown): boolean {
  return isModelOutageOrUnsupportedError(err) || isKeyQuotaOrAuthError(err);
}

export function sanitizeGeminiConfigForModel(
  model: string,
  config?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!config || typeof config !== 'object') return config;
  const cleaned: Record<string, unknown> = { ...config };
  const cleanModel = String(model || '').replace(/^models\//, '').trim();

  if (Array.isArray(cleaned['tools']) && cleaned['tools'].length > 0) {
    delete cleaned['responseMimeType'];
    delete cleaned['responseSchema'];
  }

  if (isGemini4Model(cleanModel)) {
    delete cleaned['temperature'];
    delete cleaned['topP'];
    delete cleaned['topK'];
    delete cleaned['presencePenalty'];
    delete cleaned['frequencyPenalty'];
    delete cleaned['candidateCount'];

    if (cleaned['thinkingConfig'] && typeof cleaned['thinkingConfig'] === 'object') {
      const tc = { ...(cleaned['thinkingConfig'] as Record<string, unknown>) };
      const budget = Number(tc['thinkingBudget']);
      delete tc['thinkingBudget'];
      if (!tc['thinkingLevel']) {
        tc['thinkingLevel'] = Number.isFinite(budget) && budget <= 2048
          ? ThinkingLevel.LOW
          : ThinkingLevel.MEDIUM;
      } else if (String(tc['thinkingLevel']).toUpperCase() === 'MINIMAL') {
        tc['thinkingLevel'] = ThinkingLevel.LOW;
      }
      cleaned['thinkingConfig'] = tc;
    }
    return cleaned;
  }

  if (cleanModel.includes('flash-lite')) {
    delete cleaned['presencePenalty'];
    delete cleaned['frequencyPenalty'];
    if (cleaned['thinkingConfig'] && typeof cleaned['thinkingConfig'] === 'object') {
      const tc = { ...(cleaned['thinkingConfig'] as Record<string, unknown>) };
      delete tc['thinkingBudget'];
      if (!tc['thinkingLevel']) {
        tc['thinkingLevel'] = ThinkingLevel.LOW;
      }
      cleaned['thinkingConfig'] = tc;
    }
  }

  return cleaned;
}
