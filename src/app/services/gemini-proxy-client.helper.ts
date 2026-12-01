import type { GeminiCallOptions } from './gemini-request-manager.service';

async function readProxyError(response: Response): Promise<string> {
  try {
    const payload = await response.clone().json() as { error?: unknown; code?: unknown };
    if (typeof payload.error === 'string' && payload.error.trim()) return payload.error;
    if (typeof payload.code === 'string' && payload.code.trim()) return payload.code;
  } catch {
    const body = await response.text().catch(() => '');
    if (body.trim()) return body.slice(0, 240);
  }
  return `داواکاریی نووسین بە کۆدی ${response.status} ڕەتکرایەوە.`;
}

export async function callGeminiSmartProxy(
  contents: unknown,
  preferredModel: string,
  systemInstruction?: string,
  options: GeminiCallOptions = {}
): Promise<string> {
  const promptText = typeof contents === 'string' ? contents : JSON.stringify(contents);
  let lastFailure = 'سێرڤەری نووسین وەڵامی دەق نەدایەوە.';

  try {
    const resp = await fetch('/api/gemini/smart-generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        taskType: 'deep_academic_reasoning',
        prompt: promptText,
        systemInstruction: systemInstruction || '',
        enableThinking: (options.thinkingBudgetTokens ?? 8192) > 0,
        thinkingBudgetTokens: options.thinkingBudgetTokens ?? 8192,
        maxOutputTokens: options.maxOutputTokens ?? 8192,
        temperature: options.temperature ?? 0.35,
        model: options.model || preferredModel
      })
    });

    if (resp.ok) {
      const data = await resp.json() as {
        success?: boolean;
        result?: unknown;
        text?: unknown;
        content?: unknown;
        delta?: unknown;
        error?: unknown;
      };
      let result = typeof data.result === 'string' ? data.result : '';
      if (!result && data.result && typeof data.result === 'object') {
        const structured = data.result as { rawText?: unknown; text?: unknown; content?: unknown };
        const preferredText = structured.rawText || structured.text || structured.content;
        result = typeof preferredText === 'string' ? preferredText : JSON.stringify(data.result);
      }
      const output = [data.text, data.content, data.delta, result]
        .find(value => typeof value === 'string' && value.trim().length > 0);
      if (data.success && typeof output === 'string') {
        return output.trim();
      }
      lastFailure = typeof data.error === 'string' ? data.error : 'Gemini وەڵامی بەتاڵی گەڕاندەوە.';
    } else {
      lastFailure = await readProxyError(resp);
    }
  } catch (err) {
    lastFailure = err instanceof Error ? err.message : 'پەیوەندی بە سێرڤەری نووسین سەرکەوتوو نەبوو.';
  }

  try {
    const resp = await fetch('/api/generate_chapter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: promptText.slice(0, 100),
        chapterTitle: promptText.slice(0, 80),
        discipline: 'ئەکادیمی',
        writingType: 'academic',
        academicLevel: 'ماستەر',
        targetWordsPerChapter: 1200
      })
    });
    if (resp.ok) {
      const data = await resp.json() as { success?: boolean; content?: unknown; error?: unknown };
      if (data.success && typeof data.content === 'string' && data.content.trim()) {
        return data.content.trim();
      }
      lastFailure = typeof data.error === 'string' && data.error.trim()
        ? data.error
        : 'ئەنجامی نووسینی سێرڤەر بەتاڵ بوو.';
    } else {
      lastFailure = await readProxyError(resp);
    }
  } catch (err) {
    lastFailure = err instanceof Error ? err.message : lastFailure;
  }

  throw new Error(lastFailure);
}
