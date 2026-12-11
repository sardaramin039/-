export interface SimilarityChunkInput {
  id: string;
  fileName: string;
  pageNumber?: number;
  text: string;
}

export interface SimilarityPartInput {
  id: number;
  title: string;
  content: string;
}

export interface SimilarityFlaggedSentence {
  id: string;
  chapterId: number;
  chapterTitle: string;
  sentence: string;
  matchedFileName: string;
  matchedPageNumber?: number;
  matchedSnippet: string;
  similarityPercent: number;
  severity: 'high' | 'medium';
  citedInSentence: boolean;
}

export interface RagSimilarityAuditReport {
  totalSentencesChecked: number;
  flaggedCount: number;
  overallSimilarityPercent: number;
  sourcesScannedCount: number;
  flaggedSentences: SimilarityFlaggedSentence[];
}

function tokenizeKurdishAndLatin(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[\u0640\u200c\u200d]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function buildShingles(tokens: string[], size = 3): Set<string> {
  const out = new Set<string>();
  if (tokens.length < size) {
    if (tokens.length > 0) out.add(tokens.join(' '));
    return out;
  }
  for (let i = 0; i <= tokens.length - size; i++) {
    out.add(tokens.slice(i, i + size).join(' '));
  }
  return out;
}

function isSentenceCited(sentence: string): boolean {
  return /\([^)]{3,120}\)[٠-٩\d]+|\[[\d٠-٩]{1,4}\]|[«"][^«"]{8,}[»"][\s]*[٠-٩\d\[]/.test(
    sentence
  );
}

function splitAcademicSentences(content: string): string[] {
  return (content || '')
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.؟!])\s+|\n{2,}/)
    .map((s) => s.trim())
    .filter((s) => {
      if (s.length < 35 || s.length > 600) return false;
      if (/^#{1,4}\s+/.test(s)) return false;
      if (/^\|.*\|$/.test(s)) return false;
      return tokenizeKurdishAndLatin(s).length >= 6;
    });
}

export function computeSentenceChunkSimilarity(sentenceTokens: string[], chunkTokens: string[]): number {
  if (sentenceTokens.length < 4 || chunkTokens.length < 4) return 0;

  const sShingles = buildShingles(sentenceTokens, 3);
  const cShingles = buildShingles(chunkTokens, 3);
  let shingleHits = 0;
  for (const sh of sShingles) {
    if (cShingles.has(sh)) shingleHits++;
  }
  const shingleRatio = sShingles.size > 0 ? shingleHits / sShingles.size : 0;

  const cSet = new Set(chunkTokens);
  let tokenHits = 0;
  for (const t of sentenceTokens) {
    if (cSet.has(t)) tokenHits++;
  }
  const containmentRatio = tokenHits / sentenceTokens.length;

  const combined = shingleRatio * 0.65 + containmentRatio * 0.35;
  return Math.min(100, Math.round(combined * 100));
}

export function runRagSimilarityAudit(
  chapters: SimilarityPartInput[],
  ragChunks: SimilarityChunkInput[]
): RagSimilarityAuditReport {
  const written = (chapters || []).filter((c) => (c.content || '').trim().length > 0);
  const sources = new Set((ragChunks || []).map((c) => c.fileName));
  if (written.length === 0 || ragChunks.length === 0) {
    return {
      totalSentencesChecked: 0,
      flaggedCount: 0,
      overallSimilarityPercent: 0,
      sourcesScannedCount: sources.size,
      flaggedSentences: [],
    };
  }

  const chunkIndex = ragChunks.map((c) => ({
    chunk: c,
    tokens: tokenizeKurdishAndLatin(c.text),
  }));

  const flagged: SimilarityFlaggedSentence[] = [];
  let totalSentencesChecked = 0;
  let weightedSum = 0;

  for (const ch of written) {
    const sentences = splitAcademicSentences(ch.content);
    for (let idx = 0; idx < sentences.length; idx++) {
      const sentence = sentences[idx];
      const sTokens = tokenizeKurdishAndLatin(sentence);
      if (sTokens.length < 6) continue;
      totalSentencesChecked++;

      let bestScore = 0;
      let bestChunk: SimilarityChunkInput | null = null;
      for (const entry of chunkIndex) {
        if (entry.tokens.length < 6) continue;
        const score = computeSentenceChunkSimilarity(sTokens, entry.tokens);
        if (score > bestScore) {
          bestScore = score;
          bestChunk = entry.chunk;
        }
      }

      if (bestScore >= 35 && bestChunk) {
        const citedInSentence = isSentenceCited(sentence);
        weightedSum += citedInSentence ? bestScore * 0.35 : bestScore;
        flagged.push({
          id: `${ch.id}_${idx}`,
          chapterId: ch.id,
          chapterTitle: ch.title,
          sentence,
          matchedFileName: bestChunk.fileName,
          matchedPageNumber: bestChunk.pageNumber,
          matchedSnippet: bestChunk.text.slice(0, 240).trim(),
          similarityPercent: bestScore,
          severity: bestScore >= 65 ? 'high' : 'medium',
          citedInSentence,
        });
      }
    }
  }

  flagged.sort((a, b) => b.similarityPercent - a.similarityPercent);
  const overallSimilarityPercent =
    totalSentencesChecked > 0 ? Math.min(100, Math.round(weightedSum / totalSentencesChecked)) : 0;

  return {
    totalSentencesChecked,
    flaggedCount: flagged.length,
    overallSimilarityPercent,
    sourcesScannedCount: sources.size,
    flaggedSentences: flagged.slice(0, 40),
  };
}
