const AI_PATH_PREFIXES = [
  '/gemini',
  '/ai-tools',
  '/agents',
  '/platform',
  '/library/ocr',
  '/library/search',
  '/chatgpt-sources',
  '/multi-agent',
  '/multi_agent_',
  '/scholarly-evidence',
  '/writing',
  '/research-methods-lab',
  '/deep_research_',
  '/generate_chapter',
  '/grounded_generate',
  '/refine',
  '/semantic_database_search',
  '/multi_academic_search',
  '/ai_',
  '/research_',
  '/citation_',
  '/fact_',
  '/plagiarism_',
  '/kurdish_',
  '/construct_',
  '/analyze_',
  '/harvard_',
  '/simulate_',
  '/export_',
  '/external-integrations/test-'
] as const;

const HIGH_COST_PATHS = [
  '/deep_research_agent',
  '/deep_research_',
  '/multi-agent',
  '/multi_agent_',
  '/agents/run',
  '/gemini/smart-generate',
  '/gemini/context-cache',
  '/gemini/cache-refresh',
  '/platform/multi-agent-orchestrate',
  '/writing/grounded_generate',
  '/scholarly-evidence/grounded_generate'
] as const;

const STANDARD_GENERATION_PATHS = [
  '/ai-tools',
  '/agents',
  '/platform',
  '/research-methods-lab',
  '/writing',
  '/chatgpt-sources',
  '/scholarly-evidence',
  '/gemini/write-subsection',
  '/gemini/stream-subsection',
  '/gemini/stream',
  '/gemini/blueprint',
  '/gemini/conclusion',
  '/gemini/verify-draft',
  '/gemini/grounded-supports',
  '/gemini/audio-dictation',
  '/gemini/audio-viva',
  '/gemini/generate_embedding',
  '/library/ocr'
] as const;

function matchesPath(path: string, prefix: string): boolean {
  return path === prefix ||
    path.startsWith(`${prefix}/`) ||
    (prefix.endsWith('_') && path.startsWith(prefix));
}

export function isAiPath(path: string): boolean {
  const normalized = path.toLowerCase().split('?')[0] || '/';
  return AI_PATH_PREFIXES.some(prefix => matchesPath(normalized, prefix));
}

export function getAiRequestCredits(path: string, body?: unknown): number {
  const normalized = path.toLowerCase().split('?')[0] || '/';
  const baseCredits = HIGH_COST_PATHS.some(prefix => matchesPath(normalized, prefix))
    ? 5
    : STANDARD_GENERATION_PATHS.some(prefix => matchesPath(normalized, prefix))
      ? 3
      : 1;

  if (body === undefined) return baseCredits;
  let requestBytes = 0;
  try {
    requestBytes = Buffer.byteLength(JSON.stringify(body) ?? '', 'utf8');
  } catch {
    return baseCredits;
  }

  // Large text contexts cost more even when the route itself is not a premium workflow.
  const sizeCredits = matchesPath(normalized, '/library/ocr')
    ? Math.max(0, Math.ceil(requestBytes / 1_000_000) - 1) * 5
    : Math.max(0, Math.ceil(requestBytes / 50_000) - 1);
  return baseCredits + sizeCredits;
}

export function getAiRequestLimits(): { authenticated: number; guest: number; maxOutputTokens: number } {
  const positiveInteger = (raw: string | undefined, fallback: number): number => {
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    authenticated: Math.min(500, positiveInteger(process.env['AI_DAILY_CREDITS_AUTH'], 180)),
    guest: Math.min(100, positiveInteger(process.env['AI_DAILY_CREDITS_GUEST'], 24)),
    // This setting is intentionally hard-capped; deployment configuration cannot remove the guard.
    maxOutputTokens: Math.min(16_384, positiveInteger(process.env['AI_MAX_OUTPUT_TOKENS'], 8192))
  };
}

export function validateAiRequestShape(path: string, body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;

  const record = body as Record<string, unknown>;
  const { maxOutputTokens } = getAiRequestLimits();
  const tokenFields = [
    ['maxOutputTokens', 1],
    ['thinkingBudgetTokens', 0]
  ] as const;
  const nestedConfigs = ['config', 'generationConfig'];
  const tokenCandidates: Array<[string, unknown, number]> = [];

  for (const [field, minimum] of tokenFields) {
    if (record[field] !== undefined) tokenCandidates.push([field, record[field], minimum]);
  }
  for (const configName of nestedConfigs) {
    const nested = record[configName];
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      const nestedRecord = nested as Record<string, unknown>;
      for (const [field, minimum] of tokenFields) {
        if (nestedRecord[field] !== undefined) tokenCandidates.push([`${configName}.${field}`, nestedRecord[field], minimum]);
      }
      const thinking = nestedRecord['thinkingConfig'];
      if (thinking && typeof thinking === 'object' && !Array.isArray(thinking)) {
        const budget = (thinking as Record<string, unknown>)['thinkingBudget'];
        if (budget !== undefined) tokenCandidates.push([`${configName}.thinkingConfig.thinkingBudget`, budget, 0]);
      }
    }
  }

  for (const [field, value, minimum] of tokenCandidates) {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maxOutputTokens) {
      return `${field} must be an integer between ${minimum} and ${maxOutputTokens}.`;
    }
  }

  const normalized = path.toLowerCase().split('?')[0] || '/';
  const isOcr = matchesPath(normalized, '/library/ocr');
  const configuredBytes = isOcr
    ? Number(process.env['AI_MAX_OCR_REQUEST_BYTES']) || 10_000_000
    : Number(process.env['AI_MAX_REQUEST_BYTES']) || 1_500_000;
  const maxBytes = Math.min(isOcr ? 20_000_000 : 2_000_000, configuredBytes);

  try {
    const serializedBytes = Buffer.byteLength(JSON.stringify(body), 'utf8');
    if (serializedBytes > maxBytes) {
      return `AI request body exceeds the configured limit of ${maxBytes} bytes.`;
    }
  } catch {
    return 'AI request body could not be measured safely.';
  }

  return null;
}

export function boundedAiAttempts(raw: string | undefined, fallback = 2, maximum = 3): number {
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? Math.min(maximum, value) : fallback;
}
