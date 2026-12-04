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
  '/gemini/smart-generate',
  '/gemini/context-cache',
  '/platform/multi-agent-orchestrate',
  '/writing/grounded_generate',
  '/scholarly-evidence/grounded_generate'
] as const;

const STANDARD_GENERATION_PATHS = [
  '/gemini/write-subsection',
  '/gemini/stream-subsection',
  '/gemini/stream',
  '/gemini/blueprint',
  '/gemini/conclusion',
  '/gemini/verify-draft',
  '/gemini/grounded-supports',
  '/gemini/audio-dictation',
  '/gemini/audio-viva',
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

export function getAiRequestCredits(path: string): number {
  const normalized = path.toLowerCase().split('?')[0] || '/';
  if (HIGH_COST_PATHS.some(prefix => matchesPath(normalized, prefix))) return 5;
  if (STANDARD_GENERATION_PATHS.some(prefix => matchesPath(normalized, prefix))) return 3;
  return 1;
}

export function getAiRequestLimits(): { authenticated: number; guest: number; maxOutputTokens: number } {
  const positiveInteger = (raw: string | undefined, fallback: number): number => {
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  };

  return {
    authenticated: positiveInteger(process.env['AI_DAILY_CREDITS_AUTH'], 180),
    guest: positiveInteger(process.env['AI_DAILY_CREDITS_GUEST'], 24),
    maxOutputTokens: positiveInteger(process.env['AI_MAX_OUTPUT_TOKENS'], 8192)
  };
}

export function validateAiRequestShape(path: string, body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;

  const record = body as Record<string, unknown>;
  const { maxOutputTokens } = getAiRequestLimits();
  const requestedTokens = record['maxOutputTokens'];
  if (requestedTokens !== undefined) {
    const parsed = Number(requestedTokens);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maxOutputTokens) {
      return `maxOutputTokens must be an integer between 1 and ${maxOutputTokens}.`;
    }
  }

  const requestedThinking = record['thinkingBudgetTokens'];
  if (requestedThinking !== undefined) {
    const parsed = Number(requestedThinking);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maxOutputTokens) {
      return `thinkingBudgetTokens must be an integer between 0 and ${maxOutputTokens}.`;
    }
  }

  const normalized = path.toLowerCase().split('?')[0] || '/';
  const isOcr = matchesPath(normalized, '/library/ocr');
  const maxBytes = isOcr
    ? Number(process.env['AI_MAX_OCR_REQUEST_BYTES']) || 10_000_000
    : Number(process.env['AI_MAX_REQUEST_BYTES']) || 1_500_000;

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
