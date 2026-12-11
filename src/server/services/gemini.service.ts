import { GoogleGenAI } from '@google/genai';
import { getAutoEvolutionEngine } from './GeminiAutoEvolutionEngine';
import { apiConfigService, refreshGeminiEnvironment } from './api-config.service';
import { geminiKeyRotator } from './gemini-key-rotator';
import {
  clearModelOutageCooldown,
  getOrderedModelFallbackChain,
  isInvalidApiKeyError,
  isModelOutageOrUnsupportedError,
  markModelTemporarilyUnavailable,
  normalizeGeminiModel,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function isTransientError(error: unknown): boolean {
  if (!error) return false;
  const msg = error instanceof Error ? error.message : String(error);
  const lowerMsg = msg.toLowerCase();
  const status = Number(
    (error as { status?: number; statusCode?: number; code?: number })?.status ??
    (error as { statusCode?: number })?.statusCode ??
    (error as { code?: number })?.code
  );
  return (
    [400, 401, 403, 429, 500, 503].includes(status) ||
    lowerMsg.includes('503') ||
    lowerMsg.includes('429') ||
    lowerMsg.includes('quota') ||
    lowerMsg.includes('unavailable') ||
    lowerMsg.includes('resource_exhausted') ||
    lowerMsg.includes('limit') ||
    lowerMsg.includes('overloaded') ||
    lowerMsg.includes('demand') ||
    lowerMsg.includes('temporary')
  );
}

interface RobustGoogleGenAI {
  models: {
    generateContent: (params: unknown) => Promise<unknown>;
    generateContentStream: (params: unknown) => Promise<unknown>;
  };
  _originalGenerateContent?: (params: unknown) => Promise<unknown>;
  _originalGenerateContentStream?: (params: unknown) => Promise<unknown>;
}

let geminiClientsPool: GoogleGenAI[] = [];
let configuredKeySnapshot = '';

export { getAutoEvolutionEngine };
export { GeminiCoreEngine } from '../../lib/gemini/core-engine';
export { LEVEL_PROFILES } from '../../lib/gemini/LevelProfiles';

function ensureClientPool(keys: string[]): void {
  const keySnapshot = keys.join('\u0000');
  if (configuredKeySnapshot === keySnapshot && geminiClientsPool.length === keys.length) return;

  configuredKeySnapshot = keySnapshot;
  geminiKeyRotator.sync(keys);

  geminiClientsPool = keys.map((key: string) =>
    new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
    })
  );
}

function createSequentialFailoverClient(keys: string[], initialIndex: number): GoogleGenAI {
  let initialConsumed = false;

  const pickNextSelection = (triedIndices: Set<number>, allowInitial: boolean, scope: string) => {
    if (
      allowInitial &&
      !initialConsumed &&
      initialIndex >= 0 &&
      initialIndex < keys.length &&
      !triedIndices.has(initialIndex) &&
      !geminiKeyRotator.isKeyInCooldown(keys[initialIndex], Date.now(), scope)
    ) {
      initialConsumed = true;
      return { key: keys[initialIndex], index: initialIndex };
    }
    initialConsumed = true;
    return geminiKeyRotator.acquireSequentialKey(keys, triedIndices, Date.now(), scope);
  };

  const baseClient = geminiClientsPool[initialIndex] || geminiClientsPool[0];
  const modelsProxy = Object.create(baseClient.models) as RobustGoogleGenAI['models'];

  modelsProxy.generateContentStream = async (params: unknown) => {
    const typedParams = (params && typeof params === 'object' ? params : {}) as {
      model?: string;
      config?: Record<string, unknown>;
      [key: string]: unknown;
    };
    const primaryModel = normalizeGeminiModel(typedParams.model);
    const modelSequence = getOrderedModelFallbackChain(primaryModel);
    let lastError: unknown = null;

    for (let mIdx = 0; mIdx < modelSequence.length; mIdx++) {
      const targetModel = modelSequence[mIdx];
      const hasNextModel = mIdx < modelSequence.length - 1;
      const sanitizedConfig = sanitizeGeminiConfigForModel(targetModel, typedParams.config);
      const triedIndices = new Set<number>();

      const maxKeyAttempts = !targetModel.includes('flash-lite') && hasNextModel ? Math.min(keys.length, 10) : keys.length;
      for (let attempt = 0; attempt < maxKeyAttempts; attempt++) {
        const selection = pickNextSelection(triedIndices, mIdx === 0 && attempt === 0, targetModel);
        if (!selection) break;
        triedIndices.add(selection.index);

        const activeClient = geminiClientsPool[selection.index];
        if (!activeClient) continue;

        try {
          const res = await activeClient.models.generateContentStream({
            ...typedParams,
            model: targetModel,
            ...(sanitizedConfig ? { config: sanitizedConfig } : {})
          } as unknown as Parameters<GoogleGenAI['models']['generateContentStream']>[0]);
          geminiKeyRotator.clearKeyCooldown(selection.key, targetModel);
          clearModelOutageCooldown(targetModel);
          return res;
        } catch (err) {
          if (!isInvalidApiKeyError(err) || !lastError) lastError = err;
          geminiKeyRotator.markKeyCooldown(selection.key, err, Date.now(), targetModel);
          if (isModelOutageOrUnsupportedError(err)) {
            markModelTemporarilyUnavailable(targetModel, 90_000);
            break;
          }
        }
      }
      if (hasNextModel && triedIndices.size >= maxKeyAttempts) {
        markModelTemporarilyUnavailable(targetModel, 90_000);
      }
    }
    throw lastError || new Error('Gemini streaming failed across all configured keys.');
  };

  modelsProxy.generateContent = async (params: unknown) => {
    let lastError: unknown = null;
    const typedParams = (params && typeof params === 'object' ? params : {}) as {
      model?: string;
      config?: Record<string, unknown>;
      [key: string]: unknown;
    };

    const primaryModel = normalizeGeminiModel(typedParams?.model);
    const modelSequence = getOrderedModelFallbackChain(primaryModel);

    for (let mIdx = 0; mIdx < modelSequence.length; mIdx++) {
      const currentTargetModel = modelSequence[mIdx];
      const hasNextModel = mIdx < modelSequence.length - 1;
      const baseConfig =
        typedParams?.config && typeof typedParams.config === 'object'
          ? { ...typedParams.config }
          : undefined;
      const currentParams = {
        ...typedParams,
        model: currentTargetModel,
        ...(baseConfig ? { config: sanitizeGeminiConfigForModel(currentTargetModel, baseConfig) } : {})
      };

      const triedIndices = new Set<number>();
      const maxKeyAttempts = !currentTargetModel.includes('flash-lite') && hasNextModel ? Math.min(keys.length, 10) : keys.length;
      for (let attempt = 0; attempt < maxKeyAttempts; attempt++) {
        const selection = pickNextSelection(triedIndices, mIdx === 0 && attempt === 0, currentTargetModel);
        if (!selection) break;
        triedIndices.add(selection.index);

        const activeClient = geminiClientsPool[selection.index];
        if (!activeClient) continue;

        let modelFailedOver = false;
        for (let retry = 0; retry < 2; retry++) {
          try {
            const result = await activeClient.models.generateContent(
              currentParams as unknown as Parameters<GoogleGenAI['models']['generateContent']>[0]
            );
            geminiKeyRotator.clearKeyCooldown(selection.key, currentTargetModel);
            clearModelOutageCooldown(currentTargetModel);
            return result;
          } catch (error: unknown) {
            if (!isInvalidApiKeyError(error) || !lastError) lastError = error;
            geminiKeyRotator.markKeyCooldown(selection.key, error, Date.now(), currentTargetModel);
            const errMsg = error instanceof Error ? error.message : String(error);
            if (errMsg.toLowerCase().includes('thinking') && currentParams.config && typeof currentParams.config === 'object') {
              delete (currentParams.config as Record<string, unknown>)['thinkingConfig'];
            }
            if (isModelOutageOrUnsupportedError(error)) {
              markModelTemporarilyUnavailable(currentTargetModel, 90_000);
              modelFailedOver = true;
              break;
            }
            if (isInvalidApiKeyError(error) || isTransientError(error) || retry === 1) {
              break;
            }
            await delay(250);
          }
        }
        if (modelFailedOver) break;
      }
      if (hasNextModel && triedIndices.size >= maxKeyAttempts) {
        markModelTemporarilyUnavailable(currentTargetModel, 90_000);
      }
    }
    const finalMsg = lastError instanceof Error ? lastError.message : String(lastError);
    throw new Error(`All ${keys.length} API keys and fallback models in the pool failed. Last error: ${finalMsg}`);
  };

  return Object.assign(Object.create(baseClient), { models: modelsProxy }) as GoogleGenAI;
}

export function getGeminiClient(): GoogleGenAI {
  const keys = apiConfigService.getApiKeys(refreshGeminiEnvironment());
  if (keys.length === 0) {
    return {
      models: {
        generateContent: async () => {
          throw new Error('GEMINI_API_KEY environment variable is missing.');
        },
        generateContentStream: async () => {
          throw new Error('GEMINI_API_KEY environment variable is missing.');
        }
      }
    } as unknown as GoogleGenAI;
  }

  ensureClientPool(keys);
  const selected = geminiKeyRotator.acquireSequentialKey(keys);
  const targetIndex = selected ? selected.index : 0;
  return createSequentialFailoverClient(keys, targetIndex);
}

