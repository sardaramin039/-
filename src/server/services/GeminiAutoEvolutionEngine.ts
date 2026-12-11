import { GoogleGenAI, Schema, Type } from '@google/genai';
import { apiConfigService, refreshGeminiEnvironment } from './api-config.service';
import { geminiKeyRotator } from './gemini-key-rotator';
import {
  clearModelOutageCooldown,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  getOrderedModelFallbackChain,
  isInvalidApiKeyError,
  isModelOutageOrUnsupportedError,
  markModelTemporarilyUnavailable,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';

export { Type };
export type { Schema };

export interface AdvancedGenerationOptions {
  taskType: 'deep_academic_reasoning' | 'fast_formatting' | 'grounded_fact_checking';
  systemInstruction: string;
  prompt: string;
  responseSchema?: Schema;
  enableThinking?: boolean;
  thinkingBudgetTokens?: number;
  enableGoogleSearchGrounding?: boolean;
  cachedContextName?: string;
  temperature?: number;
  maxOutputTokens?: number;
  model?: string;
}

interface EvolutionGenerationConfig {
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  thinkingConfig?: { thinkingBudget?: number };
  responseMimeType?: string;
  responseSchema?: Schema;
  tools?: Array<{ googleSearch: Record<string, never> }>;
  cachedContent?: string;
}

export class GeminiAutoEvolutionEngine {
  private apiKeys: string[];
  private currentKeyIndex: number = 0;

  // هەڵگرتنی نوێترین مۆدێلە دۆزراوەکان بە شێوەی ئۆتۆماتیکی
  private latestProModel: string = DEFAULT_GEMINI_PRIMARY_MODEL;
  private latestFlashModel: string = DEFAULT_GEMINI_FALLBACK_MODEL;
  private lastModelCheckTime: number = 0;
  private readonly MODEL_CHECK_INTERVAL_MS = 1000 * 60 * 60 * 6; // هەموو ٦ کاتژمێر جارێک خۆکارانە پشکنین دەکات

  constructor(apiKeys: string[]) {
    if (!apiKeys || apiKeys.length === 0) {
      throw new Error('پێویستە لانیکەم یەک کلیلی Gemini API دابین بکرێت.');
    }
    this.apiKeys = apiKeys.filter((k) => k && k.trim().length > 0);
    if (this.apiKeys.length === 0) {
      throw new Error('هیچ کلیلێکی باوەڕپێکراو لەناو لیستەکەدا نەدۆزرایەوە.');
    }
  }

  // ١. وەرگرتنی کڵاینتی چالاک و گۆڕینی خۆکاری کلیل لە کاتی دروستبوونی کێشەدا
  public getActiveClient(): GoogleGenAI {
    const key = this.getActiveKey();
    return new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }

  private getActiveKey(): string {
    return this.apiKeys[this.currentKeyIndex % this.apiKeys.length];
  }

  public rotateApiKey(): void {
    if (this.apiKeys.length > 1) {
      const exclude = new Set([this.currentKeyIndex % this.apiKeys.length]);
      const next = geminiKeyRotator.acquireSequentialKey(this.apiKeys, exclude);
      this.currentKeyIndex = next ? next.index : (this.currentKeyIndex + 1) % this.apiKeys.length;
      console.info(`گۆڕینی خۆکاری کلیلی API بۆ کلیلی ژمارە: ${this.currentKeyIndex + 1}`);
    }
  }

  // ٢. دۆزینەوەی خۆکاری نوێترین مۆدێلەکانی ناو Google AI Studio بێ دەستکاریکردنی کۆد
  public async discoverLatestModels(): Promise<{ pro: string; flash: string }> {
    const now = Date.now();
    if (now - this.lastModelCheckTime < this.MODEL_CHECK_INTERVAL_MS) {
      return { pro: this.latestProModel, flash: this.latestFlashModel };
    }

    try {
      const ai = this.getActiveClient();
      const modelsPager = await ai.models.list();
      const availableModelNames: string[] = [];

      for await (const model of modelsPager) {
        if (model.name) {
          // پاککردنەوەی پێشگری "models/"
          const cleanName = model.name.replace(/^models\//, '');
          availableModelNames.push(cleanName);
        }
      }

      // فلتەرکردن و ڕیزکردنی مۆدێلەکان بەپێی نوێترین ژمارەی وەشان (بۆ نموونە 3.0 پێش 2.5 پێش 2.0)
      const rankModelVersion = (name: string): number => {
        const match = name.match(/gemini-(\d+(?:\.\d+)?)/);
        const versionScore = match ? parseFloat(match[1]) * 100 : 0;
        const previewBonus = name.includes('exp') || name.includes('preview') ? 5 : 10; // پێشینە بۆ وەشانی جێگیر
        return versionScore + previewBonus;
      };

      if (availableModelNames.includes(DEFAULT_GEMINI_PRIMARY_MODEL)) {
        this.latestProModel = DEFAULT_GEMINI_PRIMARY_MODEL;
        this.latestFlashModel = availableModelNames.includes(DEFAULT_GEMINI_FALLBACK_MODEL)
          ? DEFAULT_GEMINI_FALLBACK_MODEL
          : DEFAULT_GEMINI_PRIMARY_MODEL;
      } else {
        const proCandidates = availableModelNames
          .filter((n) => n.startsWith('gemini-') && n.includes('-pro') && !n.includes('vision'))
          .sort((a, b) => rankModelVersion(b) - rankModelVersion(a));

        const flashCandidates = availableModelNames
          .filter((n) => n.startsWith('gemini-') && n.includes('-flash') && !n.includes('8b'))
          .sort((a, b) => rankModelVersion(b) - rankModelVersion(a));

        if (proCandidates.length > 0) this.latestProModel = proCandidates[0];
        if (flashCandidates.length > 0) this.latestFlashModel = flashCandidates[0];
      }

      this.lastModelCheckTime = now;
      console.info(
        `[Auto-Evolution] نوێترین مۆدێلە دۆزراوەکان چالاک کران -> Pro: ${this.latestProModel} | Flash: ${this.latestFlashModel}`
      );
    } catch (error) {
      console.warn('پشکنینی مۆدێلە نوێیەکان سەرکەوتوو نەبوو، کار بە دوایین مۆدێلی ناسراو دەکرێت.', error);
    }

    return { pro: this.latestProModel, flash: this.latestFlashModel };
  }

  // ٣. دروستکردنی Context Cache بۆ هەڵگرتنی کتێب، سەرچاوە و پێڕستی تێزەکە لە بیرگەی جیمینیدا
  public async createAcademicContextCache(
    cacheTitle: string,
    systemInstruction: string,
    largeReferenceTexts: string[],
    ttlSeconds: number = 3600
  ): Promise<string | undefined> {
    try {
      const ai = this.getActiveClient();
      const { pro } = await this.discoverLatestModels();

      const cache = await ai.caches.create({
        model: pro,
        config: {
          displayName: cacheTitle,
          systemInstruction,
          contents: largeReferenceTexts.map((txt) => ({
            role: 'user',
            parts: [{ text: txt }]
          })),
          ttl: `${ttlSeconds}s`
        }
      });

      return cache.name;
    } catch (err) {
      console.warn('Context Caching بەردەست نەبوو یان قەبارەی دەقەکە کەمترە لە سنووری کاش:', err);
      return undefined;
    }
  }

  // ٤. فەنکشنی ناوەندیی زیرەک کە هەموو تایبەتمەندییەکانی AI Studio پێکەوە بەکاردەهێنێت
  public async executeSmartGeneration<T = string>(options: AdvancedGenerationOptions): Promise<T> {
    const { pro, flash } = await this.discoverLatestModels();
    const selectedModel = options.model || (options.taskType === 'fast_formatting' ? flash : pro);
    const fallbackChain = Array.from(
      new Set([
        selectedModel,
        ...getOrderedModelFallbackChain(selectedModel, options.taskType === 'fast_formatting')
      ])
    );

    let lastError: unknown;
    for (let mIdx = 0; mIdx < fallbackChain.length; mIdx++) {
      const targetModel = fallbackChain[mIdx];
      const hasNextModel = mIdx < fallbackChain.length - 1;
      const keyBudget = this.apiKeys.length;
      const maxAttempts = Math.max(2, keyBudget + 2);
      const triedIndices = new Set<number>();

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const selection = geminiKeyRotator.acquireSequentialKey(
          this.apiKeys,
          triedIndices.size < this.apiKeys.length ? triedIndices : undefined
        );
        const attemptIdx = selection ? selection.index : (attempt - 1) % this.apiKeys.length;
        const attemptKey = selection ? selection.key : this.apiKeys[attemptIdx];
        this.currentKeyIndex = attemptIdx;
        triedIndices.add(attemptIdx);

        try {
          const ai = this.getActiveClient();
          const config: EvolutionGenerationConfig = {
            systemInstruction: options.systemInstruction,
            temperature: options.temperature ?? 0.35,
            maxOutputTokens: options.maxOutputTokens
          };

          if (options.enableThinking !== false && options.taskType === 'deep_academic_reasoning') {
            config.thinkingConfig = {
              thinkingBudget: options.thinkingBudgetTokens ?? 8192
            };
          }
          if (options.responseSchema && !options.enableGoogleSearchGrounding) {
            config.responseMimeType = 'application/json';
            config.responseSchema = options.responseSchema;
          }
          if (options.enableGoogleSearchGrounding) {
            config.tools = [{ googleSearch: {} }];
          }
          if (options.cachedContextName) {
            config.cachedContent = options.cachedContextName;
          }

          const finalConfig = sanitizeGeminiConfigForModel(
            targetModel,
            config as unknown as Record<string, unknown>
          );

          const response = await ai.models.generateContent({
            model: targetModel,
            contents: options.prompt,
            config: finalConfig as EvolutionGenerationConfig
          });

          if (!response.text) {
            throw new Error('وەڵامی مۆدێلەکە بەتاڵ بوو.');
          }

          geminiKeyRotator.clearKeyCooldown(attemptKey);
          clearModelOutageCooldown(targetModel);

          if (options.responseSchema && !options.enableGoogleSearchGrounding) {
            return JSON.parse(response.text) as T;
          }

          return response.text as unknown as T;
        } catch (error: any) {
          if (!isInvalidApiKeyError(error) || !lastError) lastError = error;
          geminiKeyRotator.markKeyCooldown(attemptKey, error);
          console.warn(`هەوڵی ژمارە ${attempt} (مۆدێل: ${targetModel}, کلیلی #${attemptIdx + 1}) تووشی کێشە بوو (${error?.message || error}).`);

          if (error?.message?.includes('thinking')) {
            options.enableThinking = false;
            continue;
          }

          const allKeysTried = triedIndices.size >= keyBudget;
          if (isModelOutageOrUnsupportedError(error)) {
            markModelTemporarilyUnavailable(targetModel);
            if (hasNextModel) break;
          }
          if (allKeysTried) {
            break;
          }
        }
      }
    }

    throw new Error(`شکست لە جێبەجێکردنی داواکارییەکە دوای تاقیکردنەوەی زنجیرەی مۆدێلەکان: ${lastError}`);
  }
}

let cachedEngineInstance: GeminiAutoEvolutionEngine | null = null;
let cachedEngineKeySnapshot = '';

export function getAutoEvolutionEngine(): GeminiAutoEvolutionEngine {
  const keys = apiConfigService.getApiKeys(refreshGeminiEnvironment());

  if (keys.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }

  const snapshot = keys.join('\u0000');
  if (!cachedEngineInstance || cachedEngineKeySnapshot !== snapshot) {
    cachedEngineKeySnapshot = snapshot;
    cachedEngineInstance = new GeminiAutoEvolutionEngine(keys);
  }
  return cachedEngineInstance;
}
