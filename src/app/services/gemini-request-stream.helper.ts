export interface GeminiProxyCallOptions {
  temperature?: number;
  thinkingBudgetTokens?: number;
  maxOutputTokens?: number;
  model?: string;
}

export function splitTextIntoSemanticChunks(text: string, maxWordsPerChunk: number = 1200): string[] {
  if (!text || text.trim().length === 0) return [];
  const paragraphs = text.split(/\n\s*\n/);
  const chunks: string[] = [];
  let currentChunk = '';
  let currentWordCount = 0;

  for (const paragraph of paragraphs) {
    const paragraphWords = paragraph.trim().split(/\s+/).filter(Boolean).length;
    if (currentWordCount + paragraphWords > maxWordsPerChunk && currentChunk.trim().length > 0) {
      chunks.push(currentChunk.trim());
      currentChunk = paragraph;
      currentWordCount = paragraphWords;
    } else {
      currentChunk += (currentChunk ? '\n\n' : '') + paragraph;
      currentWordCount += paragraphWords;
    }
  }

  if (currentChunk.trim().length > 0) {
    chunks.push(currentChunk.trim());
  }
  return chunks.length > 0 ? chunks : [text];
}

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

export async function invokeGeminiProxy(
  contents: unknown,
  preferredModel: string,
  systemInstruction?: string,
  options: GeminiProxyCallOptions = {}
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
        if (typeof preferredText === 'string') result = preferredText;
        else result = JSON.stringify(data.result);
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
      if (typeof data.error === 'string' && data.error.trim()) lastFailure = data.error;
      else lastFailure = 'ئەنجامی نووسینی سێرڤەر بەتاڵ بوو.';
    } else {
      lastFailure = await readProxyError(resp);
    }
  } catch (err) {
    lastFailure = err instanceof Error ? err.message : lastFailure;
  }

  throw new Error(lastFailure);
}

export async function streamGeminiSse(
  prompt: string,
  onChunk: (chunkText: string) => void,
  fallbackUnary: () => Promise<string>,
  systemInstruction?: string
): Promise<string> {
  try {
    const response = await fetch('/api/gemini/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, systemInstruction: systemInstruction || '' })
    });

    if (!response.ok || !response.body) {
      throw new Error('Streaming connection failed');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunkStr = decoder.decode(value, { stream: true });
      for (const line of chunkStr.split('\n')) {
        if (line.startsWith('data: ')) {
          const dataStr = line.slice(6).trim();
          if (dataStr === '[DONE]') break;
          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.text) {
              fullText += parsed.text;
              onChunk(parsed.text);
            }
          } catch {}
        }
      }
    }

    return fullText;
  } catch (err) {
    console.warn('Stream failed, falling back to unary call:', err);
    const unaryResult = await fallbackUnary();
    onChunk(unaryResult);
    return unaryResult;
  }
}
