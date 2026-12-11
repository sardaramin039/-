import { GoogleGenAI, Schema, HarmCategory, HarmBlockThreshold } from "@google/genai";
import { diagnoseGeminiStreamError } from "./core-engine-errors";
import { apiConfigService, parseKeyPool } from "../../server/services/api-config.service";
import { geminiKeyRotator } from "../../server/services/gemini-key-rotator";
import {
  clearModelOutageCooldown,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  getOrderedModelFallbackChain,
  isGemini4Model,
  isInvalidApiKeyError,
  isKeyQuotaOrAuthError,
  isModelOutageOrUnsupportedError,
  markModelTemporarilyUnavailable,
  sanitizeGeminiConfigForModel
} from "./gemini-model-config.helper";
import {
  countTokensWithKey,
  createContextCacheWithKey,
  fetchOpenAlexWorksMarkdown,
  pollFileUntilActiveWithKey,
  renewContextCacheWithKey,
  uploadResearchFileWithKey
} from "./core-engine-media.helper";

export interface GroundedWebSource {
  title: string;
  uri: string;
  snippet?: string;
}

export interface FullGenerationResult<T = string> {
  data: T;
  rawText: string;
  thoughtsText: string;
  groundedSources: GroundedWebSource[];
  executedCodeLogs: string[];
}

export interface GenerationRequestConfig {
  mode: "deep_thinking" | "search_grounded" | "code_execution" | "fast_critic";
  model?: string;
  systemInstruction: string;
  prompt: string;
  responseSchema?: Schema;
  cachedContentName?: string;
  fileUris?: { fileUri: string; mimeType: string }[];
  temperature?: number;
  thinkingBudget?: number;
  maxOutputTokens?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  topP?: number;
  topK?: number;
  returnGroundingSupports?: boolean;
}

export interface StreamProgressCallback {
  onThoughtChunk?: (thoughtDelta: string) => void;
  onTextChunk?: (textDelta: string, fullTextSoFar: string, totalWordsSoFar: number) => void;
}

export const SCHOLARLY_SAFETY_SETTINGS = [
  { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
  { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
  { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH },
  { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_ONLY_HIGH }
];

export class GeminiCoreEngine {
  private static instance: GeminiCoreEngine;
  private apiKeys: string[] = [];
  private activeKeyIndex = 0;
  private readonly MAX_API_KEYS = 60;

  private discoveredProModel = DEFAULT_GEMINI_PRIMARY_MODEL;
  private discoveredFlashModel = DEFAULT_GEMINI_FALLBACK_MODEL;
  private hasRuntimeOverride = false;

  private constructor() {
    this.apiKeys = apiConfigService.getApiKeys().slice(0, this.MAX_API_KEYS);
  }

  public static getInstance(): GeminiCoreEngine {
    if (!GeminiCoreEngine.instance) {
      GeminiCoreEngine.instance = new GeminiCoreEngine();
    }
    return GeminiCoreEngine.instance;
  }

  public setRuntimeApiKeys(keys: string[]): void {
    const valid = parseKeyPool(keys);
    if (valid.length > 0) {
      this.hasRuntimeOverride = true;
      this.apiKeys = valid.slice(0, this.MAX_API_KEYS);
      this.activeKeyIndex = 0;
    }
  }

  private syncLiveKeys(): string[] {
    if (!this.hasRuntimeOverride) {
      const fresh = apiConfigService.getApiKeys().slice(0, this.MAX_API_KEYS);
      if (fresh.length > 0) this.apiKeys = fresh;
    }
    if (this.apiKeys.length === 0) {
      throw new Error("GEMINI_API_KEY is not configured in the server environment.");
    }
    this.apiKeys = Array.from(new Set(this.apiKeys)).slice(0, this.MAX_API_KEYS);
    return this.apiKeys;
  }

  private acquireSequentialClient(excludeIndices?: ReadonlySet<number>, scope?: string): { ai: GoogleGenAI; key: string; index: number } {
    const keys = this.syncLiveKeys();
    const sel = geminiKeyRotator.acquireSequentialKey(keys, excludeIndices, Date.now(), scope);
    const index = sel ? sel.index : 0;
    const key = sel ? sel.key : keys[0];
    this.activeKeyIndex = index;
    return {
      ai: new GoogleGenAI({ apiKey: key, httpOptions: { headers: { "User-Agent": "aistudio-build" } } }),
      key,
      index
    };
  }

  public getClient(): GoogleGenAI {
    const keys = this.syncLiveKeys();
    const key = keys[this.activeKeyIndex % keys.length] || "";
    return new GoogleGenAI({ apiKey: key, httpOptions: { headers: { "User-Agent": "aistudio-build" } } });
  }

  public getNextBalancedClient(): GoogleGenAI {
    return this.acquireSequentialClient().ai;
  }

  private rotateKey(): void {
    if (this.apiKeys.length > 1) {
      this.activeKeyIndex = (this.activeKeyIndex + 1) % this.apiKeys.length;
    }
  }

  private advanceKeyAfterSuccess(requestKeyIndex: number): void {
    if (this.apiKeys.length > 1) {
      this.activeKeyIndex = (requestKeyIndex + 1) % this.apiKeys.length;
    }
  }

  public async getOptimalModels(): Promise<{ pro: string; flash: string }> {
    if (this.discoveredProModel && this.discoveredFlashModel) {
      return { pro: this.discoveredProModel, flash: this.discoveredFlashModel };
    }
    return { pro: DEFAULT_GEMINI_PRIMARY_MODEL, flash: DEFAULT_GEMINI_FALLBACK_MODEL };
  }

  public async uploadResearchFile(
    fileBlobOrPath: string | Blob,
    mimeType: string,
    displayName: string
  ): Promise<{ fileUri: string; mimeType: string } | undefined> {
    return uploadResearchFileWithKey(this.acquireSequentialClient(), fileBlobOrPath, mimeType, displayName);
  }

  public async createContextCache(
    displayName: string,
    systemInstruction: string,
    referenceTexts: string[],
    fileUris: { fileUri: string; mimeType: string }[] = [],
    ttlSeconds = 7200
  ): Promise<string | undefined> {
    const { pro } = await this.getOptimalModels();
    return createContextCacheWithKey(
      this.acquireSequentialClient(),
      pro,
      displayName,
      systemInstruction,
      referenceTexts,
      fileUris,
      ttlSeconds
    );
  }

  public async renewContextCache(cacheName: string, ttlSeconds = 7200): Promise<void> {
    await renewContextCacheWithKey(this.acquireSequentialClient(), cacheName, ttlSeconds);
  }

  public async refreshContextCache(cacheName: string, ttlSeconds = 7200): Promise<boolean> {
    return renewContextCacheWithKey(this.acquireSequentialClient(), cacheName, ttlSeconds);
  }

  public async countTokens(contents: any, model?: string): Promise<number> {
    const { pro } = await this.getOptimalModels();
    return countTokensWithKey(this.acquireSequentialClient(), contents, model || pro);
  }

  public async pollFileUntilActive(fileName: string, maxWaitMs = 30000): Promise<boolean> {
    return pollFileUntilActiveWithKey(this.acquireSequentialClient(), fileName, maxWaitMs);
  }

  public async fetchVerifiedScholarlyWorks(query: string, limit = 8): Promise<string> {
    return fetchOpenAlexWorksMarkdown(query, limit);
  }

  private buildRequestParts(req: GenerationRequestConfig): any[] {
    const parts: any[] = [];
    if (req.fileUris && req.fileUris.length > 0) {
      for (const f of req.fileUris) {
        parts.push({ fileData: { fileUri: f.fileUri, mimeType: f.mimeType } });
      }
    }
    parts.push({ text: req.prompt });
    return parts;
  }

  private buildFullGenerationConfig(
    req: GenerationRequestConfig,
    targetModel: string,
    useThinking: boolean,
    usePenalties: boolean
  ): Record<string, unknown> | undefined {
    const thinkingBudget = Number(req.thinkingBudget ?? 16384);
    const requestedMaxOutputTokens = Number(req.maxOutputTokens) || 65536;
    const maxOutputTokens = useThinking && !isGemini4Model(targetModel)
      ? Math.max(requestedMaxOutputTokens, thinkingBudget + 4096)
      : requestedMaxOutputTokens;
    const config: Record<string, any> = {
      systemInstruction: req.systemInstruction,
      temperature: req.temperature ?? 0.3,
      topP: req.topP ?? 0.92,
      topK: req.topK ?? 40,
      maxOutputTokens,
      safetySettings: SCHOLARLY_SAFETY_SETTINGS
    };

    if (usePenalties) {
      config.presencePenalty = req.presencePenalty ?? 0.3;
      config.frequencyPenalty = req.frequencyPenalty ?? 0.4;
    }
    if (useThinking) {
      config.thinkingConfig = {
        includeThoughts: true,
        thinkingBudget: Math.min(thinkingBudget, Math.max(0, maxOutputTokens - 1024))
      };
    }
    if (req.mode === "search_grounded") {
      config.tools = [{ googleSearch: {} }];
    } else if (req.mode === "code_execution") {
      config.tools = [{ codeExecution: {} }];
    } else if (req.responseSchema) {
      config.responseMimeType = "application/json";
      config.responseSchema = req.responseSchema;
    }
    if (req.cachedContentName) {
      config.cachedContent = req.cachedContentName;
    }
    return sanitizeGeminiConfigForModel(targetModel, config);
  }

  private withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
      promise.then(
        (val) => { clearTimeout(timer); resolve(val); },
        (err) => { clearTimeout(timer); reject(err); }
      );
    });
  }

  public async generateFull<T = string>(req: GenerationRequestConfig): Promise<FullGenerationResult<T>> {
    const preferFast = req.mode === "fast_critic";
    const modelChain = getOrderedModelFallbackChain(req.model, preferFast);
    const keys = this.syncLiveKeys();
    const parts = this.buildRequestParts(req);
    let lastError: unknown = new Error("Gemini generation failed across all configured models.");
    let hasSpecificError = false;

    for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
      const targetModel = modelChain[mIdx];
      const hasNextModel = mIdx < modelChain.length - 1;
      const keyScope = req.mode === "search_grounded" ? `${targetModel}:search` : targetModel;
      const keyBudget = req.mode === "search_grounded"
        ? Math.min(keys.length, 3)
        : (!targetModel.includes("flash-lite") && hasNextModel ? Math.min(keys.length, 10) : keys.length);
      const triedIndices = new Set<number>();
      let useThinking = req.mode === "deep_thinking" || req.mode === "search_grounded" || req.mode === "code_execution";
      let usePenalties = !targetModel.includes("flash-lite") && !isGemini4Model(targetModel);
      const maxAttempts = keyBudget + 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const slot = this.acquireSequentialClient(triedIndices.size < keys.length ? triedIndices : undefined, keyScope);
        triedIndices.add(slot.index);
        try {
          const response = await this.withTimeout(
            slot.ai.models.generateContent({
              model: targetModel,
              contents: [{ role: "user", parts }],
              config: this.buildFullGenerationConfig(req, targetModel, useThinking, usePenalties)
            }),
            28_000,
            `Gemini ${targetModel} generateContent`
          );

          const candidateParts = (response.candidates?.[0]?.content?.parts || []) as Array<{
            thought?: boolean;
            text?: string;
            executableCode?: { code?: string };
            codeExecutionResult?: { output?: string };
          }>;
          const candidateText = candidateParts
            .filter(part => !part.thought && typeof part.text === 'string')
            .map(part => part.text)
            .join('\n')
            .trim();
          const rawText = candidateText || response.text?.trim() || "";
          if (!rawText) throw new Error("Empty model response.");

          let thoughtsText = "";
          const executedCodeLogs: string[] = [];
          for (const p of candidateParts) {
            if (p.thought && p.text) thoughtsText += p.text + "\n";
            if (p.executableCode?.code) executedCodeLogs.push(p.executableCode.code);
            if (p.codeExecutionResult?.output) executedCodeLogs.push(p.codeExecutionResult.output);
          }

          const groundedSources: GroundedWebSource[] = [];
          const gm = (response.candidates?.[0] as any)?.groundingMetadata;
          for (const ch of gm?.groundingChunks || []) {
            if (ch?.web?.uri && ch?.web?.title) {
              groundedSources.push({ title: ch.web.title, uri: ch.web.uri });
            }
          }

          geminiKeyRotator.clearKeyCooldown(slot.key, keyScope);
          clearModelOutageCooldown(targetModel);
          this.advanceKeyAfterSuccess(slot.index);

          if (req.returnGroundingSupports) {
            const supports = gm?.groundingSupports || [];
            return {
              data: { text: rawText, groundingSupports: supports, groundedSources } as unknown as T,
              rawText, thoughtsText: thoughtsText.trim(), groundedSources, executedCodeLogs
            };
          }

          const cleanedJson = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
          const parsedData =
            req.responseSchema && req.mode !== "search_grounded" && req.mode !== "code_execution"
              ? (JSON.parse(cleanedJson) as T)
              : (rawText as unknown as T);
          return { data: parsedData, rawText, thoughtsText: thoughtsText.trim(), groundedSources, executedCodeLogs };
        } catch (err: any) {
          if (!isInvalidApiKeyError(err) || !hasSpecificError) {
            lastError = err;
            if (!isInvalidApiKeyError(err)) hasSpecificError = true;
          }
          const msg = (err?.message || "").toLowerCase();
          let toggledCompatFlag = false;
          if ((msg.includes("thinking") || msg.includes("empty model response")) && useThinking) {
            useThinking = false;
            toggledCompatFlag = true;
          }
          if (msg.includes("penalty") && usePenalties) {
            usePenalties = false;
            toggledCompatFlag = true;
          }
          if (toggledCompatFlag) continue;

          geminiKeyRotator.markKeyCooldown(slot.key, err, Date.now(), keyScope);
          this.rotateKey();

          const budgetExhausted = triedIndices.size >= keyBudget;
          if (isModelOutageOrUnsupportedError(err) || (budgetExhausted && hasNextModel)) {
            if (req.mode !== "search_grounded") markModelTemporarilyUnavailable(targetModel, 90_000);
            if (hasNextModel) break;
          }
          if (budgetExhausted) break;
          if (isKeyQuotaOrAuthError(err)) continue;
          const status = Number(err?.status ?? err?.statusCode ?? err?.code);
          if (status === 400) break;
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error("Gemini generation failed after trying fallback models.");
  }

  public async generate<T = string>(req: GenerationRequestConfig): Promise<T> {
    const res = await this.generateFull<T>(req);
    return res.data;
  }

  public async generateStream(
    req: GenerationRequestConfig,
    callbacks?: StreamProgressCallback
  ): Promise<string> {
    const preferFast = req.mode === "fast_critic";
    const modelChain = getOrderedModelFallbackChain(req.model, preferFast);
    const keys = this.syncLiveKeys();
    const parts = this.buildRequestParts(req);

    for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
      const targetModel = modelChain[mIdx];
      const hasNextModel = mIdx < modelChain.length - 1;
      const keyScope = targetModel;
      const keyBudget = !targetModel.includes("flash-lite") && hasNextModel ? Math.min(keys.length, 10) : keys.length;
      const triedIndices = new Set<number>();
      let useThinking = true;
      let usePenalties = !targetModel.includes("flash-lite") && !isGemini4Model(targetModel);
      const maxAttempts = keyBudget + 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const slot = this.acquireSequentialClient(triedIndices.size < keys.length ? triedIndices : undefined, keyScope);
        triedIndices.add(slot.index);
        let accumulatedText = "";
        try {
          const maxOutputTokens = req.maxOutputTokens ?? 65536;
          const config: Record<string, any> = {
            systemInstruction: req.systemInstruction,
            temperature: req.temperature ?? 0.3,
            topP: req.topP ?? 0.92,
            topK: req.topK ?? 40,
            maxOutputTokens,
            safetySettings: SCHOLARLY_SAFETY_SETTINGS
          };
          if (usePenalties && req.presencePenalty !== undefined) config.presencePenalty = req.presencePenalty;
          if (usePenalties && req.frequencyPenalty !== undefined) config.frequencyPenalty = req.frequencyPenalty;
          if (useThinking) {
            config.thinkingConfig = {
              includeThoughts: true,
              thinkingBudget: Math.min(req.thinkingBudget ?? 12288, Math.max(0, maxOutputTokens - 1024))
            };
          }
          if (req.cachedContentName) config.cachedContent = req.cachedContentName;

          const stream = await this.withTimeout(
            slot.ai.models.generateContentStream({
              model: targetModel,
              contents: [{ role: "user", parts }],
              config: sanitizeGeminiConfigForModel(targetModel, config)
            }),
            16_000,
            `Gemini ${targetModel} generateContentStream`
          );

          for await (const chunk of stream) {
            const chunkParts = chunk.candidates?.[0]?.content?.parts || [];
            for (const p of chunkParts as any[]) {
              if (p.thought && p.text) callbacks?.onThoughtChunk?.(p.text);
              else if (p.text) {
                accumulatedText += p.text;
                const wc = accumulatedText.trim().split(/\s+/).filter(Boolean).length;
                callbacks?.onTextChunk?.(p.text, accumulatedText, wc);
              }
            }
          }

          if (accumulatedText.trim().length > 0) {
            geminiKeyRotator.clearKeyCooldown(slot.key, keyScope);
            clearModelOutageCooldown(targetModel);
            this.advanceKeyAfterSuccess(slot.index);
            return accumulatedText;
          }
          throw new Error("Empty stream output");
        } catch (err) {
          if (accumulatedText.trim().length > 0) {
            geminiKeyRotator.clearKeyCooldown(slot.key, keyScope);
            clearModelOutageCooldown(targetModel);
            this.advanceKeyAfterSuccess(slot.index);
            return accumulatedText;
          }
          const errMsg = (err instanceof Error ? err.message : String(err || "")).toLowerCase();
          if (errMsg.includes("penalty") && usePenalties) {
            usePenalties = false;
            continue;
          }
          const diag = diagnoseGeminiStreamError(err);
          if (diag.isEmptyOrThinkingError && useThinking) {
            useThinking = false;
            continue;
          }
          geminiKeyRotator.markKeyCooldown(slot.key, err, Date.now(), keyScope);
          this.rotateKey();

          const budgetExhausted = triedIndices.size >= keyBudget;
          if (isModelOutageOrUnsupportedError(err) || (budgetExhausted && hasNextModel)) {
            markModelTemporarilyUnavailable(targetModel, 90_000);
            if (hasNextModel) break;
          }
          if (budgetExhausted) break;
        }
      }
    }

    const fallbackModel = modelChain.find((m) => m.includes("flash-lite")) || modelChain[1] || modelChain[0];
    return await this.generate<string>({ ...req, model: fallbackModel, responseSchema: undefined });
  }
}
