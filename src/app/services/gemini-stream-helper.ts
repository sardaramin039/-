export const LONG_SECTION_SUB_AXES = [
  'تەوەری یەکەم: چوارچێوەی ئیپستۆمۆلۆژی، چەمکسازی و کێشەی توێژینەوە',
  'تەوەری دووەم: پێداچوونەوەی ڕەخنەگرانەی فرەدەنگی ئەدەبیاتی پێشوو و دیالۆگی زانایان',
  'تەوەری سێیەم: شیکاریی بەڵگەمحوەر و بونیاتنانی ئەرگیومێنت بە مۆدێلی تولمین',
  'تەوەری چوارەم: خستنەڕووی بۆچوونی جیاواز، ڕەخنەگری و وەڵامدانەوەی زانستی',
  'تەوەری پێنجەم: دەرەنجامگیری، سەنتێزی کەسیی توێژەر و لێکەوتە زانستییەکان'
] as const;

export async function readGeminiSseStream(
  prompt: string,
  onChunk: (chunkText: string) => void,
  systemInstruction?: string
): Promise<string> {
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
    for (const line of decoder.decode(value, { stream: true }).split('\n')) {
      if (!line.startsWith('data: ')) continue;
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

  return fullText;
}
