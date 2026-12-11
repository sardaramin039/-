export interface StylisticMetrics {
  wordCount: number;
  sentenceCount: number;
  avgSentenceWords: number;
  uniqueWordCount: number;
  lexicalDiversityPercent: number;
  citationMarkerCount: number;
  quoteCount: number;
}

export interface WordDiffToken {
  text: string;
  kind: 'equal' | 'added' | 'removed';
}

export interface SideBySideRow {
  index: number;
  status: 'equal' | 'modified' | 'added' | 'removed';
  leftSentence: string;
  rightSentence: string;
  leftTokens: WordDiffToken[];
  rightTokens: WordDiffToken[];
}

export interface SideBySideComparisonResult {
  rows: SideBySideRow[];
  leftMetrics: StylisticMetrics;
  rightMetrics: StylisticMetrics;
  jaccardSimilarityPercent: number;
  equalCount: number;
  modifiedCount: number;
  addedCount: number;
  removedCount: number;
}

const MAX_SENTENCES_PER_DOC = 180;
const MAX_TOKENS_PER_SENTENCE = 120;

export function splitIntoSentences(text: string): string[] {
  const cleaned = String(text || '').replace(/\[\[PAGE:\d+\]\]/g, ' ').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  const rawChunks = cleaned
    .split(/(?<=[.!؟?!\n])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return rawChunks.slice(0, MAX_SENTENCES_PER_DOC);
}

function tokenizeWords(text: string): string[] {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function normalizeTokenForMatch(token: string): string {
  return token
    .toLowerCase()
    .replace(/[.,،؛:؟?!«»"'()[\]{}]/g, '')
    .replace(/ك/g, 'ک')
    .replace(/ي/g, 'ی')
    .trim();
}

export function computeStylisticMetrics(text: string): StylisticMetrics {
  const clean = String(text || '').trim();
  const words = tokenizeWords(clean);
  const sentences = splitIntoSentences(clean);
  const normalizedSet = new Set(words.map(normalizeTokenForMatch).filter(Boolean));
  const citationMatches = clean.match(/(?:\[\s*(?:SRC_\d+|[\d٠-٩]+)\s*\]|\([^()]{2,60}\d{4}[^()]*\))/g) || [];
  const quoteMatches = clean.match(/«[^»]+»|"[^"]{4,}"/g) || [];
  const wordCount = words.length;
  const sentenceCount = sentences.length;
  const avgSentenceWords = sentenceCount > 0 ? Math.round((wordCount / sentenceCount) * 10) / 10 : 0;
  const lexicalDiversityPercent = wordCount > 0 ? Math.round((normalizedSet.size / wordCount) * 1000) / 10 : 0;

  return {
    wordCount,
    sentenceCount,
    avgSentenceWords,
    uniqueWordCount: normalizedSet.size,
    lexicalDiversityPercent,
    citationMarkerCount: citationMatches.length,
    quoteCount: quoteMatches.length
  };
}

export function computeJaccardSimilarityPercent(text1: string, text2: string): number {
  const set1 = new Set(tokenizeWords(text1).map(normalizeTokenForMatch).filter(Boolean));
  const set2 = new Set(tokenizeWords(text2).map(normalizeTokenForMatch).filter(Boolean));
  if (set1.size === 0 && set2.size === 0) return 0;
  let intersection = 0;
  for (const token of set1) {
    if (set2.has(token)) intersection++;
  }
  const union = set1.size + set2.size - intersection;
  return union > 0 ? Math.round((intersection / union) * 1000) / 10 : 0;
}

function computeLcsOps<T>(
  left: T[],
  right: T[],
  equals: (a: T, b: T) => boolean
): Array<{ kind: 'equal' | 'removed' | 'added'; leftIdx?: number; rightIdx?: number }> {
  const m = left.length;
  const n = right.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = equals(left[i], right[j])
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const ops: Array<{ kind: 'equal' | 'removed' | 'added'; leftIdx?: number; rightIdx?: number }> = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (equals(left[i], right[j])) {
      ops.push({ kind: 'equal', leftIdx: i, rightIdx: j });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ kind: 'removed', leftIdx: i });
      i++;
    } else {
      ops.push({ kind: 'added', rightIdx: j });
      j++;
    }
  }
  while (i < m) ops.push({ kind: 'removed', leftIdx: i++ });
  while (j < n) ops.push({ kind: 'added', rightIdx: j++ });
  return ops;
}

export function diffSentenceWords(
  leftSentence: string,
  rightSentence: string
): { leftTokens: WordDiffToken[]; rightTokens: WordDiffToken[] } {
  const leftWords = tokenizeWords(leftSentence).slice(0, MAX_TOKENS_PER_SENTENCE);
  const rightWords = tokenizeWords(rightSentence).slice(0, MAX_TOKENS_PER_SENTENCE);
  const ops = computeLcsOps(
    leftWords,
    rightWords,
    (a, b) => normalizeTokenForMatch(a) === normalizeTokenForMatch(b)
  );

  const leftTokens: WordDiffToken[] = [];
  const rightTokens: WordDiffToken[] = [];
  for (const op of ops) {
    if (op.kind === 'equal' && op.leftIdx !== undefined && op.rightIdx !== undefined) {
      leftTokens.push({ text: leftWords[op.leftIdx], kind: 'equal' });
      rightTokens.push({ text: rightWords[op.rightIdx], kind: 'equal' });
    } else if (op.kind === 'removed' && op.leftIdx !== undefined) {
      leftTokens.push({ text: leftWords[op.leftIdx], kind: 'removed' });
    } else if (op.kind === 'added' && op.rightIdx !== undefined) {
      rightTokens.push({ text: rightWords[op.rightIdx], kind: 'added' });
    }
  }
  return { leftTokens, rightTokens };
}

export function computeSideBySideComparison(leftText: string, rightText: string): SideBySideComparisonResult {
  const leftSentences = splitIntoSentences(leftText);
  const rightSentences = splitIntoSentences(rightText);

  const ops = computeLcsOps(
    leftSentences,
    rightSentences,
    (a, b) => normalizeTokenForMatch(a) === normalizeTokenForMatch(b)
  );

  const rows: SideBySideRow[] = [];
  let rowIndex = 1;
  let equalCount = 0;
  let modifiedCount = 0;
  let addedCount = 0;
  let removedCount = 0;

  let k = 0;
  while (k < ops.length) {
    const op = ops[k];
    if (op.kind === 'equal' && op.leftIdx !== undefined && op.rightIdx !== undefined) {
      const sentenceLeft = leftSentences[op.leftIdx];
      const sentenceRight = rightSentences[op.rightIdx];
      rows.push({
        index: rowIndex++,
        status: 'equal',
        leftSentence: sentenceLeft,
        rightSentence: sentenceRight,
        leftTokens: tokenizeWords(sentenceLeft).map((t) => ({ text: t, kind: 'equal' })),
        rightTokens: tokenizeWords(sentenceRight).map((t) => ({ text: t, kind: 'equal' }))
      });
      equalCount++;
      k++;
      continue;
    }

    const removedRun: string[] = [];
    const addedRun: string[] = [];
    while (k < ops.length && ops[k].kind !== 'equal') {
      const cur = ops[k];
      if (cur.kind === 'removed' && cur.leftIdx !== undefined) removedRun.push(leftSentences[cur.leftIdx]);
      if (cur.kind === 'added' && cur.rightIdx !== undefined) addedRun.push(rightSentences[cur.rightIdx]);
      k++;
    }

    const pairCount = Math.min(removedRun.length, addedRun.length);
    for (let p = 0; p < pairCount; p++) {
      const { leftTokens, rightTokens } = diffSentenceWords(removedRun[p], addedRun[p]);
      rows.push({
        index: rowIndex++,
        status: 'modified',
        leftSentence: removedRun[p],
        rightSentence: addedRun[p],
        leftTokens,
        rightTokens
      });
      modifiedCount++;
    }
    for (let p = pairCount; p < removedRun.length; p++) {
      rows.push({
        index: rowIndex++,
        status: 'removed',
        leftSentence: removedRun[p],
        rightSentence: '',
        leftTokens: tokenizeWords(removedRun[p]).map((t) => ({ text: t, kind: 'removed' })),
        rightTokens: []
      });
      removedCount++;
    }
    for (let p = pairCount; p < addedRun.length; p++) {
      rows.push({
        index: rowIndex++,
        status: 'added',
        leftSentence: '',
        rightSentence: addedRun[p],
        leftTokens: [],
        rightTokens: tokenizeWords(addedRun[p]).map((t) => ({ text: t, kind: 'added' }))
      });
      addedCount++;
    }
  }

  return {
    rows,
    leftMetrics: computeStylisticMetrics(leftText),
    rightMetrics: computeStylisticMetrics(rightText),
    jaccardSimilarityPercent: computeJaccardSimilarityPercent(leftText, rightText),
    equalCount,
    modifiedCount,
    addedCount,
    removedCount
  };
}
