import { GoogleGenAI } from '@google/genai';
import { GeminiAutoEvolutionEngine, getAutoEvolutionEngine } from './GeminiAutoEvolutionEngine';
import { apiConfigService, refreshGeminiEnvironment } from './api-config.service';
import { getAiRequestLimits } from '../policies/ai-request-policy';

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function boundedAttempts(raw: string | undefined, fallback: number, maximum: number): number {
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 1
    ? Math.min(value, maximum)
    : fallback;
}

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
    [429, 500, 503].includes(status) ||
    lowerMsg.includes('resource_exhausted') ||
    lowerMsg.includes('service unavailable') ||
    lowerMsg.includes('temporarily unavailable') ||
    lowerMsg.includes('deadline exceeded') ||
    lowerMsg.includes('timed out') ||
    lowerMsg.includes('socket hang up') ||
    lowerMsg.includes('network error') ||
    lowerMsg.includes('overloaded')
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
        }
      }
    } as unknown as GoogleGenAI;
  }

  const keySnapshot = keys.join('\u0000');
  if (configuredKeySnapshot !== keySnapshot) {
    configuredKeySnapshot = keySnapshot;
    nextClientIndex = 0;
    const engine = getAutoEvolutionEngine();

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

      interface RobustGoogleGenAI {
        models: {
          generateContent: (params: unknown) => Promise<unknown>;
        };
        _originalGenerateContent?: (params: unknown) => Promise<unknown>;
      }

      const robustClient = client as unknown as RobustGoogleGenAI;

      robustClient.models.generateContent = async (params: unknown) => {
        let lastError: unknown = null;
        const typedParams = params as {
          model?: string;
          config?: { thinkingConfig?: { thinkingBudget?: number }; [key: string]: unknown };
          [key: string]: unknown;
        };

        // دۆزینەوەی خۆکاری نوێترین مۆدێلەکانی AI Studio بە شێوەی داینامیک
        const discovered = await engine.discoverLatestModels().catch(() => ({ pro: 'gemini-2.5-pro', flash: 'gemini-2.5-flash' }));
        const requestedModel = typedParams?.model;
        
        let targetModel = requestedModel;
        if (!targetModel || targetModel.includes('flash')) {
          targetModel = discovered.flash;
        } else if (targetModel.includes('pro')) {
          targetModel = discovered.pro;
        }

        const maxKeyAttempts = Math.min(keys.length, boundedAttempts(process.env['GEMINI_MAX_KEY_ATTEMPTS'], 2, 3));
        const maxModelAttempts = boundedAttempts(process.env['GEMINI_MAX_MODEL_ATTEMPTS'], 2, 3);
        const maxRetriesPerKey = boundedAttempts(process.env['GEMINI_RETRY_ATTEMPTS_PER_KEY'], 1, 2);
        const maxTotalAttempts = boundedAttempts(process.env['GEMINI_MAX_TOTAL_ATTEMPTS'], 4, 6);
        let totalAttempts = 0;
        const modelSequence = [targetModel, discovered.flash, discovered.pro]
          .filter((v, i, a) => a.indexOf(v) === i)
          .slice(0, maxModelAttempts);

        for (const currentTargetModel of modelSequence) {
          if (totalAttempts >= maxTotalAttempts) break;
          let currentParams = { ...typedParams, model: currentTargetModel };
          if (!currentParams['config'] || typeof currentParams['config'] !== 'object') {
            currentParams = { ...currentParams, config: {} };
          }
          if (currentParams['config'] && typeof currentParams['config'] === 'object') {
            const cleanedConfig = { ...(currentParams['config'] as Record<string, unknown>) };
            const tokenLimit = getAiRequestLimits().maxOutputTokens;
            const requestedMaxOutputTokens = Number(cleanedConfig['maxOutputTokens']);
            const maxOutputTokens = Number.isSafeInteger(requestedMaxOutputTokens) && requestedMaxOutputTokens > 0
              ? Math.min(requestedMaxOutputTokens, tokenLimit)
              : tokenLimit;
            cleanedConfig['maxOutputTokens'] = maxOutputTokens;
            // چالاککردنی Deep Thinking Budget (8192) بۆ مۆدێلە توانادارەکان
            if (
              !cleanedConfig['thinkingConfig'] &&
              (currentTargetModel.includes('pro') || currentTargetModel.includes('3.8') || currentTargetModel.includes('2.5'))
            ) {
              cleanedConfig['thinkingConfig'] = { thinkingBudget: 8192 };
            }
            if (cleanedConfig['thinkingConfig'] && typeof cleanedConfig['thinkingConfig'] === 'object') {
              const thinkingConfig = cleanedConfig['thinkingConfig'] as Record<string, unknown>;
              const thinkingBudget = Number(thinkingConfig['thinkingBudget']) || 0;
              cleanedConfig['thinkingConfig'] = {
                ...thinkingConfig,
                thinkingBudget: Math.min(thinkingBudget, Math.max(0, maxOutputTokens - 1024))
              };
            }
            const tools = cleanedConfig['tools'];
            if (tools && Array.isArray(tools) && tools.length > 0) {
              delete cleanedConfig['responseMimeType'];
            }
            currentParams = { ...currentParams, config: cleanedConfig };
          }

          for (let attempt = 0; attempt < maxKeyAttempts && totalAttempts < maxTotalAttempts; attempt++) {
            const activeIndex = (index + attempt) % keys.length;
            const activeClient = geminiClientsPool[activeIndex] as unknown as RobustGoogleGenAI;

            let lastKeyError: unknown = null;
            let success = false;
            let result: unknown = null;

            for (let retry = 0; retry < maxRetriesPerKey && totalAttempts < maxTotalAttempts; retry++) {
              totalAttempts++;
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

                // خۆچاککردنەوە لە کاتی کارنەکردنی thinkingBudget
                if (errMsg.toLowerCase().includes('thinking')) {
                  if (currentParams.config && typeof currentParams.config === 'object') {
                    delete (currentParams.config as Record<string, unknown>)['thinkingConfig'];
                  }
                }

                if (isTransient) {
                  const lowerError = errMsg.toLowerCase();
                  const invalidKeyError =
                    lowerError.includes('api key not valid') ||
                    lowerError.includes('invalid api key') ||
                    lowerError.includes('permission_denied');
                  const requiresKeyRotation =
                    status === 401 ||
                    status === 403 ||
                    status === 429 ||
                    invalidKeyError ||
                    lowerError.includes('quota') ||
                    lowerError.includes('resource_exhausted');

                  // A malformed request is not made cheaper by trying other keys/models.
                  // Only explicit thinking-config incompatibility gets the existing config repair.
                  if (status === 400 && !lowerError.includes('thinking') && !invalidKeyError) {
                    throw error;
                  }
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
        throw new Error(`All ${totalAttempts} bounded provider attempts across selected API keys and fallback models failed. Last error: ${finalMsg}`);
      };

      robustClient._originalGenerateContent = originalGenerateContent as (params: unknown) => Promise<unknown>;

      return client;
    });
  }

  const client = geminiClientsPool[nextClientIndex];
  nextClientIndex = (nextClientIndex + 1) % geminiClientsPool.length;
  return client;
}
