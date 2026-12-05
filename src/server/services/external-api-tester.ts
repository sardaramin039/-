import { GoogleGenAI } from '@google/genai';
import { apiConfigService, AiProvider } from './api-config.service';

export interface ApiTestResult {
  provider: AiProvider;
  name: string;
  success: boolean;
  statusCode?: number;
  latencyMs: number;
  message: string;
  isRateLimited: boolean;
  sampleOutput?: string;
  errorDetails?: string;
  timestamp: string;
}

export class ExternalApiTester {
  /**
   * Run connection & health test for Google Gemini
   */
  public async testProvider(
    provider: AiProvider = 'gemini',
    testPrompt = 'پرسیاری تاقیکاری زانستی: پوختەیەک بنووسە.'
  ): Promise<ApiTestResult> {
    const startTime = Date.now();
    const config = apiConfigService.getProviderConfig(provider);
    const timestamp = new Date().toISOString();

    if (!config.hasKey) {
      return {
        provider,
        name: config.name,
        success: false,
        latencyMs: 0,
        message: 'کلیلـی ئەی پی ئایی GEMINI لە .env دابین نەکراوە.',
        isRateLimited: false,
        timestamp
      };
    }

    try {
      const apiKey = apiConfigService.getApiKey('gemini')!;
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build'
          }
        }
      });
      const response = await ai.models.generateContent({
        model: config.defaultModel || 'gemini-4-hydrogen',
        contents: testPrompt
      });
      const latencyMs = Date.now() - startTime;
      const text = response.text?.trim() || 'وەڵامی دروست گەڕایەوە.';
      return {
        provider,
        name: config.name,
        success: true,
        statusCode: 200,
        latencyMs,
        message: 'پەیوەندی بە Google Gemini سەرکەوتوو بوو.',
        sampleOutput: text.slice(0, 150) + '...',
        isRateLimited: false,
        timestamp
      };
    } catch (sdkErr: unknown) {
      const latencyMs = Date.now() - startTime;
      const errObj = sdkErr as { status?: number; statusCode?: number; message?: string };
      const statusCode = Number(errObj?.status ?? errObj?.statusCode ?? 502);
      const errText = errObj?.message || String(sdkErr);
      const isRateLimited =
        statusCode === 429 ||
        errText.includes('429') ||
        errText.toLowerCase().includes('resource_exhausted');
      return {
        provider,
        name: config.name,
        success: false,
        statusCode,
        latencyMs,
        message: isRateLimited
          ? 'کێشەی خێرایی (Rate limit 429): داواکارییەکان زۆرن. تکایە دوای کەمێکی تر هەوڵ بدەرەوە.'
          : `وەڵامی هەڵە لە Gemini API (${statusCode})`,
        errorDetails: errText,
        isRateLimited,
        timestamp
      };
    }
  }

  /**
   * Test Google Gemini provider health
   */
  public async testAllProviders(): Promise<Record<AiProvider, ApiTestResult>> {
    const gemini = await this.testProvider('gemini');
    return { gemini };
  }
}

export const externalApiTester = new ExternalApiTester();
