import fs from 'node:fs';
import path from 'node:path';
import { parse as parseDotenv } from 'dotenv';
import { geminiKeyRotator, type KeyRotationStatus } from './gemini-key-rotator';

export type AiProvider = 'gemini';

export interface ProviderConfig {
  provider: AiProvider;
  name: string;
  isConfigured: boolean;
  hasKey: boolean;
  maskedKey: string;
  baseUrl: string;
  defaultModel: string;
  supportedModels: string[];
}

const PLACEHOLDER_KEY_PATTERN = /^(?:my_gemini|your_|replace_|change_|placeholder|example|dummy_missing|null|undefined|none|changeme)/i;
const GEMINI_KEY_PATTERN = /^[0-9A-Za-z._-]{20,}$/;

export function parseKeyPool(raw?: string | string[]): string[] {
  if (!raw) return [];
  const joined = Array.isArray(raw) ? raw.join(',') : String(raw);
  return Array.from(new Set(
    joined
      .split(/[\s,،٫;|\r\n]+/)
      .map(key => key.trim().replace(/^["']|["']$/g, ''))
      .filter(key => GEMINI_KEY_PATTERN.test(key) && !PLACEHOLDER_KEY_PATTERN.test(key))
  )).slice(0, 60);
}

const NUMBERED_GEMINI_ENV_PATTERN = /^(?:GEMINI_API_KEY|MAM_GEMINI_API_KEY)_(\d+)$/i;

export function collectOrderedEnvKeys(envMap: Record<string, string | undefined>): string[] {
  const orderedValues: string[] = [];
  if (envMap['GEMINI_API_KEY']) orderedValues.push(envMap['GEMINI_API_KEY']);
  if (envMap['GEMINI_API_KEYS']) orderedValues.push(envMap['GEMINI_API_KEYS']);
  if (envMap['MAM_GEMINI_API_KEYS']) orderedValues.push(envMap['MAM_GEMINI_API_KEYS']);

  const numberedEntries = Object.entries(envMap)
    .map(([name, value]) => {
      const match = name.match(NUMBERED_GEMINI_ENV_PATTERN);
      if (!match || !value) return null;
      const priority = name.toUpperCase().startsWith('GEMINI_API_KEY_') ? 0 : 1;
      return { num: Number(match[1]), priority, value };
    })
    .filter((entry): entry is { num: number; priority: number; value: string } => entry !== null)
    .sort((a, b) => (a.num !== b.num ? a.num - b.num : a.priority - b.priority));

  for (const entry of numberedEntries) {
    orderedValues.push(entry.value);
  }
  return parseKeyPool(orderedValues);
}

export function refreshGeminiEnvironment(): string[] {
  const fileOrderedKeys: string[] = [];
  const envPaths = Array.from(new Set([
    path.join(process.cwd(), '.env'),
    path.join(path.dirname(process.cwd()), '.env')
  ]));

  for (const envPath of envPaths) {
    try {
      const parsed = parseDotenv(fs.readFileSync(envPath));
      fileOrderedKeys.push(...collectOrderedEnvKeys(parsed));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  const processOrderedKeys = collectOrderedEnvKeys(process.env as Record<string, string | undefined>);
  const envKeys = parseKeyPool([...processOrderedKeys, ...fileOrderedKeys]);

  if (envKeys.length > 0 && !process.env['GEMINI_API_KEY']) {
    process.env['GEMINI_API_KEY'] = envKeys[0];
  }
  return envKeys;
}

class ApiConfigService {
  private geminiApiKeys: string[] = [];
  private runtimeGeminiApiKeys: string[] = [];

  public getApiKeys(environmentKeys = refreshGeminiEnvironment()): string[] {
    this.geminiApiKeys = this.runtimeGeminiApiKeys.length > 0
      ? [...this.runtimeGeminiApiKeys]
      : environmentKeys;
    return [...this.geminiApiKeys];
  }

  public setApiKeys(rawKeys: string | string[]): string[] {
    const keys = parseKeyPool(rawKeys);
    if (keys.length === 0) {
      throw new Error('No valid Gemini API keys were provided.');
    }
    this.runtimeGeminiApiKeys = keys;
    this.geminiApiKeys = [...keys];
    geminiKeyRotator.reset(keys);
    return [...keys];
  }

  public getRotationStatus(): KeyRotationStatus {
    return geminiKeyRotator.getStatus(this.getApiKeys());
  }

  private maskKey(key?: string): string {
    if (!key || key.trim() === '') return 'موجود نییە (Not set)';
    const trimmed = key.trim();
    if (trimmed.length <= 8) return '****' + trimmed.slice(-2);
    return trimmed.slice(0, 4) + '...' + trimmed.slice(-4);
  }

  private readonly DEFAULT_MODELS: Record<AiProvider, string> = {
    gemini: 'gemini-4-hydrogen'
  };

  private readonly DEFAULT_SUPPORTED_MODELS: Record<AiProvider, string[]> = {
    gemini: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.1-flash-lite']
  };

  private getConfiguredModels(provider: AiProvider): string[] {
    const raw = process.env[`${provider.toUpperCase()}_MODELS`]?.trim();
    if (!raw) return this.DEFAULT_SUPPORTED_MODELS[provider] || [];
    return raw
      .split(',')
      .map(model => model.trim())
      .filter(Boolean)
      .slice(0, 50);
  }

  private getDefaultModel(provider: AiProvider): string {
    return process.env[`${provider.toUpperCase()}_MODEL`]?.trim()
      || this.DEFAULT_MODELS[provider]
      || 'gemini-4-hydrogen';
  }

  public getProviderConfig(provider: AiProvider = 'gemini'): ProviderConfig {
    const models = this.getConfiguredModels(provider);
    const key = this.getApiKeys()[0];
    return {
      provider: 'gemini',
      name: 'Google Gemini AI',
      isConfigured: Boolean(key?.trim()),
      hasKey: Boolean(key?.trim()),
      maskedKey: this.maskKey(key),
      baseUrl: process.env['GEMINI_BASE_URL'] || 'https://generativelanguage.googleapis.com',
      defaultModel: this.getDefaultModel(provider),
      supportedModels: models
    };
  }

  public getAllProvidersConfig(): Record<AiProvider, ProviderConfig> {
    return {
      gemini: this.getProviderConfig('gemini')
    };
  }

  public getApiKey(_provider: AiProvider = 'gemini'): string | undefined {
    return geminiKeyRotator.acquireSequentialKey(this.getApiKeys())?.key;
  }

  public validateProvider(_provider: AiProvider = 'gemini'): void {
    if (this.getApiKeys().length === 0) {
      throw new Error(
        'کلیلـی ئەی پی ئایی GEMINI لە ژینگەی سێرڤەردا دابین نەکراوە.'
      );
    }
  }
}

export const apiConfigService = new ApiConfigService();
