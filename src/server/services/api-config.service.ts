import fs from 'node:fs';
import path from 'node:path';
import { parse as parseDotenv } from 'dotenv';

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

export function refreshGeminiEnvironment(): string[] {
  const fileValues: string[] = [];
  const envPaths = Array.from(new Set([
    path.join(process.cwd(), '.env'),
    path.join(path.dirname(process.cwd()), '.env')
  ]));

  for (const envPath of envPaths) {
    try {
      const parsed = parseDotenv(fs.readFileSync(envPath));
      fileValues.push(parsed['GEMINI_API_KEY'] || '', parsed['MAM_GEMINI_API_KEYS'] || '');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  const envKeys = parseKeyPool([
    process.env['GEMINI_API_KEY'],
    process.env['MAM_GEMINI_API_KEYS'],
    ...fileValues
  ]);
  if (envKeys.length > 0) {
    process.env['GEMINI_API_KEY'] = envKeys.join(',');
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
    return [...keys];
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
    gemini: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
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
    return this.getApiKeys()[0];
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
