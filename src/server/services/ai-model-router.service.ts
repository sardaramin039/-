import {
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL
} from '../../lib/gemini/gemini-model-config.helper';

export type TaskComplexity = 'fast' | 'reasoning' | 'long_context' | 'embedding';

export interface ModelRoutingConfig {
  taskType: TaskComplexity;
  selectedModelName: string;
  thinkingBudgetTokens?: number;
  temperature: number;
  kurdishReason: string;
}

export class AiModelRouterService {
  /**
   * Routes task to optimal model architecture according to prompt demands.
   */
  public selectModelForTask(taskType: TaskComplexity, textLength: number = 0): ModelRoutingConfig {
    if (taskType === 'reasoning') {
      return {
        taskType: 'reasoning',
        selectedModelName: DEFAULT_GEMINI_PRIMARY_MODEL,
        thinkingBudgetTokens: 2048,
        temperature: 0.2,
        kurdishReason: 'کەڵک وەرگرتن لە مۆدێلی فرەمۆدێلی پێشەنگی شیکاریی زانستی و لۆژیکی قووڵ (Gemini 4 Hydrogen).'
      };
    }

    if (taskType === 'long_context' || textLength > 15000) {
      return {
        taskType: 'long_context',
        selectedModelName: DEFAULT_GEMINI_PRIMARY_MODEL,
        temperature: 0.1,
        kurdishReason: 'کەڵک وەرگرتن لە پەنجەرەی پێشکەوتووی Gemini 4 Hydrogen بۆ بەڵگەنامە گەورەکان.'
      };
    }

    if (taskType === 'embedding') {
      return {
        taskType: 'embedding',
        selectedModelName: 'gemini-embedding-2',
        temperature: 0.0,
        kurdishReason: 'بۆ دروستکردنی ڤێکتەری فەزایی و گەڕانی RAG لەناو کتێبخانەی ئەکادیمی.'
      };
    }

    return {
      taskType: 'fast',
      selectedModelName: DEFAULT_GEMINI_FALLBACK_MODEL,
      temperature: 0.3,
      kurdishReason: 'کەڵک وەرگرتن لە خێراترین مۆدێلی وەڵامدانەوە (Gemini 3.1 Flash Lite).'
    };
  }
}

export const aiModelRouterService = new AiModelRouterService();
