const AI_PATH_PREFIXES = [
  '/gemini',
  '/ai-tools',
  '/agents',
  '/platform',
  '/library/search',
  '/library/ocr',
  '/library/sync',
  '/chatgpt-sources',
  '/multi-agent',
  '/scholarly-evidence',
  '/writing',
  '/deep_research_agent',
  '/deep_research_',
  '/generate_chapter',
  '/grounded_generate',
  '/refine',
  '/review_structure',
  '/expand_glossary_term',
  '/semantic_database_search',
  '/multi_academic_search',
  '/doi_resolver',
  '/isbn_lookup',
  '/issn_lookup',
  '/suggest_sources',
  '/quick_suggest_sources',
  '/ai_peer_review',
  '/analyze_literature_gap',
  '/harvard_academic_review',
  '/analyze_academic_rigor',
  '/academic_consultation',
  '/construct_methodology',
  '/multi_agent_pipeline',
  '/research_intelligence',
  '/research_',
  '/citation_',
  '/fact_',
  '/kurdish_',
  '/export_',
  '/research_timeline',
  '/mind_map_generator',
  '/auto_outline_generator',
  '/table_figure_generator',
  '/simulate_viva',
  '/ai_integrity_audit',
  '/anonymize_data',
  '/harvard_quality_audit',
  '/plagiarism_check',
  '/rag',
  '/generate_embedding',
  '/external-integrations/test-'
] as const;

const HIGH_COST_PATHS = [
  '/deep_research_agent',
  '/deep_research_',
  '/multi-agent',
  '/multi_agent_',
  '/agents',
  '/ai-tools',
  '/platform',
  '/writing',
  '/chatgpt-sources',
  '/library/ocr',
  '/rag/extract-pdf',
  '/generate_embedding',
  '/gemini/smart-generate',
  '/gemini/context-cache',
  '/gemini/cache-refresh',
  '/gemini/poll-file',
  '/gemini/audio-dictation',
  '/gemini/audio-viva',
  '/gemini/grounded-supports',
  '/academic_consultation',
  '/analyze_academic_rigor',
  '/construct_methodology',
  '/multi_agent_pipeline',
  '/research_intelligence',
  '/ai_peer_review',
  '/analyze_literature_gap',
  '/harvard_academic_review',
  '/mind_map_generator',
  '/auto_outline_generator',
  '/table_figure_generator',
  '/simulate_viva',
  '/ai_integrity_audit',
  '/anonymize_data',
  '/harvard_quality_audit',
  '/plagiarism_check'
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
  '/gemini/generate_embedding',
  '/gemini/count-tokens',
  '/library/search',
  '/library/sync',
  '/rag',
  '/semantic_database_search',
  '/multi_academic_search',
  '/doi_resolver',
  '/isbn_lookup',
  '/issn_lookup',
  '/suggest_sources',
  '/quick_suggest_sources',
  '/research_timeline',
  '/research_',
  '/citation_',
  '/fact_',
  '/kurdish_',
  '/export_',
  '/scholarly-evidence'
] as const;

// Only these bounded generation endpoints intentionally allow guest access.
// All other classified AI POST routes require a verified Firebase identity.
const GUEST_ALLOWED_AI_PATHS = [
  '/gemini/blueprint',
  '/gemini/write-subsection',
  '/gemini/stream-subsection',
  '/gemini/verify-draft',
  '/gemini/conclusion'
] as const;

function normalizePath(path: string): string {
  const normalized = path.toLowerCase().split('?')[0] || '/';
  return normalized.startsWith('/api/') ? normalized.slice(4) : normalized;
}

function matchesPath(path: string, prefix: string): boolean {
  return path === prefix ||
    path.startsWith(`${prefix}/`) ||
    ((prefix.endsWith('_') || prefix.endsWith('-')) && path.startsWith(prefix));
}

export function isAiPath(path: string): boolean {
  const normalized = normalizePath(path);
  return AI_PATH_PREFIXES.some(prefix => matchesPath(normalized, prefix));
}

export function requiresAuthenticatedAiAccess(path: string): boolean {
  const normalized = normalizePath(path);
  if (!isAiPath(normalized)) return false;
  return !GUEST_ALLOWED_AI_PATHS.some(prefix => matchesPath(normalized, prefix));
}

export function getAiRequestCredits(path: string, body?: unknown): number {
  const normalized = normalizePath(path);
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

  const sizeCredits = matchesPath(normalized, '/library/ocr') || matchesPath(normalized, '/rag/extract-pdf')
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

  const normalized = normalizePath(path);
  const isOcr = matchesPath(normalized, '/library/ocr') || matchesPath(normalized, '/rag/extract-pdf');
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
