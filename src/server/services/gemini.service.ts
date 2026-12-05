import { GoogleGenAI } from '@google/genai';
import { getAutoEvolutionEngine } from './GeminiAutoEvolutionEngine';
import { apiConfigService, refreshGeminiEnvironment } from './api-config.service';
import {
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_FALLBACK_MODEL,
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
    [400, 403, 429, 500, 503].includes(status) ||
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

let geminiClientsPool: GoogleGenAI[] = [];
let nextClientIndex = 0;
let configuredKeySnapshot = '';

export { getAutoEvolutionEngine };
export { GeminiCoreEngine } from '../../lib/gemini/core-engine';
export { LEVEL_PROFILES } from '../../lib/gemini/LevelProfiles';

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

  const keySnapshot = keys.join('\u0000');
  if (configuredKeySnapshot !== keySnapshot) {
    configuredKeySnapshot = keySnapshot;
    nextClientIndex = 0;

    geminiClientsPool = keys.map((key: string, index: number) => {
      const client = new GoogleGenAI({
        apiKey: key,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const originalGenerateContent = client.models.generateContent.bind(client.models);
      const originalGenerateContentStream = client.models.generateContentStream.bind(client.models);

      interface RobustGoogleGenAI {
        models: {
          generateContent: (params: unknown) => Promise<unknown>;
          generateContentStream: (params: unknown) => Promise<unknown>;
        };
        _originalGenerateContent?: (params: unknown) => Promise<unknown>;
      }

      const robustClient = client as unknown as RobustGoogleGenAI;

      robustClient.models.generateContentStream = async (params: unknown) => {
        const typedParams = (params && typeof params === 'object' ? params : {}) as {
          model?: string;
          config?: Record<string, unknown>;
          [key: string]: unknown;
        };
        const targetModel = normalizeGeminiModel(typedParams.model);
        const sanitizedConfig = sanitizeGeminiConfigForModel(targetModel, typedParams.config);
        try {
          return await originalGenerateContentStream({
            ...typedParams,
            model: targetModel,
            ...(sanitizedConfig ? { config: sanitizedConfig } : {})
          } as unknown as Parameters<typeof client.models.generateContentStream>[0]);
        } catch (err) {
          if (targetModel !== DEFAULT_GEMINI_FALLBACK_MODEL) {
            const fallbackConfig = sanitizeGeminiConfigForModel(DEFAULT_GEMINI_FALLBACK_MODEL, typedParams.config);
            return await originalGenerateContentStream({
              ...typedParams,
              model: DEFAULT_GEMINI_FALLBACK_MODEL,
              ...(fallbackConfig ? { config: fallbackConfig } : {})
            } as unknown as Parameters<typeof client.models.generateContentStream>[0]);
          }
          throw err;
        }
      };

      robustClient.models.generateContent = async (params: unknown) => {
        let lastError: unknown = null;
        const typedParams = params as {
          model?: string;
          config?: Record<string, unknown>;
          [key: string]: unknown;
        };

        const primaryModel = normalizeGeminiModel(typedParams?.model);
        const modelSequence = [
          primaryModel,
          DEFAULT_GEMINI_PRIMARY_MODEL,
          DEFAULT_GEMINI_FALLBACK_MODEL
        ].filter((v, i, a) => Boolean(v) && a.indexOf(v) === i);

        for (const currentTargetModel of modelSequence) {
          const baseConfig =
            typedParams?.config && typeof typedParams.config === 'object'
              ? { ...typedParams.config }
              : undefined;
          let currentParams = {
            ...typedParams,
            model: currentTargetModel,
            ...(baseConfig ? { config: sanitizeGeminiConfigForModel(currentTargetModel, baseConfig) } : {})
          };

          for (let attempt = 0; attempt < keys.length; attempt++) {
            const activeIndex = (index + attempt) % keys.length;
            const activeClient = geminiClientsPool[activeIndex] as unknown as RobustGoogleGenAI;

            let lastKeyError: unknown = null;
            let success = false;
            let result: unknown = null;

            for (let retry = 0; retry < 3; retry++) {
              try {
                if (activeIndex === index) {
                  result = await originalGenerateContent(currentParams as unknown as Parameters<typeof client.models.generateContent>[0]);
                } else {
                  const fallbackMethod = activeClient._originalGenerateContent;
                  if (fallbackMethod) {
                    result = await fallbackMethod(currentParams as unknown as Parameters<typeof client.models.generateContent>[0]);
                  } else {
                    throw new Error('Fallback generateContent method is missing.');
                  }
                }
                success = true;
                break;
              } catch (error: unknown) {
                lastKeyError = error;
                const errMsg = error instanceof Error ? error.message : String(error);
                const isTransient = isTransientError(error);
                const status = Number((error as { status?: number; statusCode?: number; code?: number })?.status ??
                  (error as { statusCode?: number })?.statusCode ??
                  (error as { code?: number })?.code);

                if (errMsg.toLowerCase().includes('thinking')) {
                  if (currentParams.config && typeof currentParams.config === 'object') {
                    delete (currentParams.config as Record<string, unknown>)['thinkingConfig'];
                  }
                }

                if (isTransient) {
                  const requiresKeyRotation =
                    status === 400 ||
                    status === 429 ||
                    status === 403 ||
                    status === 500 ||
                    status === 503 ||
                    errMsg.includes('400') ||
                    errMsg.includes('429') ||
                    errMsg.includes('403') ||
                    errMsg.includes('500') ||
                    errMsg.includes('503') ||
                    errMsg.toLowerCase().includes('quota') ||
                    errMsg.toLowerCase().includes('resource_exhausted');
                  if (requiresKeyRotation) {
                    break;
                  }
                  const sleepTime = 1000 * Math.pow(2, retry);
                  await delay(sleepTime);
                } else {
                  break;
                }
              }
            }

            if (success) {
              return result;
            } else {
              lastError = lastKeyError;
            }
          }
        }
        const finalMsg = lastError instanceof Error ? lastError.message : String(lastError);
        throw new Error(`All ${keys.length} API keys and fallback models in the pool failed. Last error: ${finalMsg}`);
      };

      robustClient._originalGenerateContent = originalGenerateContent as (params: unknown) => Promise<unknown>;

      return client;
    });
  }

  const client = geminiClientsPool[nextClientIndex];
  nextClientIndex = (nextClientIndex + 1) % geminiClientsPool.length;
  return client;
}
