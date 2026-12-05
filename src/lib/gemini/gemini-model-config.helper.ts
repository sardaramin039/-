import { ThinkingLevel } from '@google/genai';

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

const RETIRED_OR_UNAVAILABLE_MODEL_PATTERN =
  /^(?:models\/)?(?:gemini-1\.\d|gemini-2\.0|gemini-2\.5|gemini-pro$|gemini-3\.1-pro|gemini-3\.8-flash)/i;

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

  if (cleanModel.includes('3.1-flash-lite') && cleaned['thinkingConfig'] && typeof cleaned['thinkingConfig'] === 'object') {
    const tc = { ...(cleaned['thinkingConfig'] as Record<string, unknown>) };
    delete tc['thinkingBudget'];
    if (!tc['thinkingLevel']) {
      tc['thinkingLevel'] = ThinkingLevel.LOW;
    }
    cleaned['thinkingConfig'] = tc;
  }

  return cleaned;
}
