const PROTECTED_SPAN_REGEX =
  /```[\s\S]*?```|`[^`\n]+`|!?\[[^\]\n]*\]\([^)\n]+\)|<bdi\b[^>]*>[\s\S]*?<\/bdi>|<\/?[A-Za-z][^>\n]*>|https?:\/\/[^\s<>)\]]+|\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/gi;

const SORANI_COMPOUND_RULES: ReadonlyArray<[RegExp, string]> = [
  [/(^|[\s«(\[،؛.])بە\s+پێی(?=$|[\s»)\]،؛.!:؟])/g, '$1بەپێی'],
  [/(^|[\s«(\[،؛.])لە\s+بەر(?=$|[\s»)\]،؛.!:؟])/g, '$1لەبەر'],
  [/(^|[\s«(\[،؛.])لە\s+ناو(?=$|[\s»)\]،؛.!:؟])/g, '$1لەناو'],
  [/(^|[\s«(\[،؛.])لە\s+نێو(?=$|[\s»)\]،؛.!:؟])/g, '$1لەنێو'],
  [/(^|[\s«(\[،؛.])لە\s+سەر(?=$|[\s»)\]،؛.!:؟])/g, '$1لەسەر'],
  [/(^|[\s«(\[،؛.])لە\s+ژێر(?=$|[\s»)\]،؛.!:؟])/g, '$1لەژێر'],
  [/(^|[\s«(\[،؛.])لە\s+پاش(?=$|[\s»)\]،؛.!:؟])/g, '$1لەپاش'],
  [/(^|[\s«(\[،؛.])لە\s+پێش(?=$|[\s»)\]،؛.!:؟])/g, '$1لەپێش'],
  [/(^|[\s«(\[،؛.])لە\s+گەڵ(?=$|[\s»)\]،؛.!:؟])/g, '$1لەگەڵ'],
  [/(^|[\s«(\[،؛.])لە\s+لایەن(?=$|[\s»)\]،؛.!:؟])/g, '$1لەلایەن'],
  [/(^|[\s«(\[،؛.])لە\s+نێوان(?=$|[\s»)\]،؛.!:؟])/g, '$1لەنێوان'],
  [/(^|[\s«(\[،؛.])لە\s+پێناو(?=$|[\s»)\]،؛.!:؟])/g, '$1لەپێناو'],
  [/(^|[\s«(\[،؛.])لە\s+بارەی(?=$|[\s»)\]،؛.!:؟])/g, '$1لەبارەی'],
  [/(^|[\s«(\[،؛.])لە\s+ڕێگەی(?=$|[\s»)\]،؛.!:؟])/g, '$1لەڕێگەی'],
  [/(^|[\s«(\[،؛.])لە\s+کاتێکدا(?=$|[\s»)\]،؛.!:؟])/g, '$1لەکاتێکدا'],
  [/(^|[\s«(\[،؛.])لە\s+ئەنجامدا(?=$|[\s»)\]،؛.!:؟])/g, '$1لەئەنجامدا'],
  [/(^|[\s«(\[،؛.])لە\s+بنەڕەتدا(?=$|[\s»)\]،؛.!:؟])/g, '$1لەبنەڕەتدا'],
  [/(^|[\s«(\[،؛.])بە\s+هۆی(?=$|[\s»)\]،؛.!:؟])/g, '$1بەهۆی'],
  [/(^|[\s«(\[،؛.])بە\s+بێ(?=$|[\s»)\]،؛.!:؟])/g, '$1بەبێ'],
  [/(^|[\s«(\[،؛.])بێ\s+گومان(?=$|[\s»)\]،؛.!:؟])/g, '$1بێگومان'],
  [/(^|[\s«(\[،؛.])بە\s+گشتی(?=$|[\s»)\]،؛.!:؟])/g, '$1بەگشتی'],
  [/(^|[\s«(\[،؛.])بە\s+تایبەتی(?=$|[\s»)\]،؛.!:؟])/g, '$1بەتایبەتی'],
  [/(^|[\s«(\[،؛.])بە\s+شێوەیەکی(?=$|[\s»)\]،؛.!:؟])/g, '$1بەشێوەیەکی'],
  [/(^|[\s«(\[،؛.])بە\s+مەبەستی(?=$|[\s»)\]،؛.!:؟])/g, '$1بەمەبەستی'],
  [/(^|[\s«(\[،؛.])بە\s+پێچەوانەوە(?=$|[\s»)\]،؛.!:؟])/g, '$1بەپێچەوانەوە'],
  [/(^|[\s«(\[،؛.])بە\s+ڕاستی(?=$|[\s»)\]،؛.!:؟])/g, '$1بەڕاستی'],
  [/(^|[\s«(\[،؛.])هەر\s+وەها(?=$|[\s»)\]،؛.!:؟])/g, '$1هەروەها'],
  [/(^|[\s«(\[،؛.])هەر\s+چەندە(?=$|[\s»)\]،؛.!:؟])/g, '$1هەرچەندە']
];

const ROBOTIC_CLICHE_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/(^|\n\n)لە کۆتاییدا دەکرێت بڵێین(?:\s+کە)?[،,]?\s*/g, '$1لە کۆبەندی ئەم شیکردنەوەیەدا دەردەکەوێت '],
  [/(^|\n\n)لە کۆتاییدا دەتوانین بڵێین(?:\s+کە)?[،,]?\s*/g, '$1لە ئەنجامی ئەم خوێندنەوەیەدا '],
  [/(^|\n\n)بە گشتی دەکرێت بڵێین(?:\s+کە)?[،,]?\s*/g, '$1بە شیکردنەوەی گشتیی بەڵگەکان '],
  [/([،؛])\s*([،؛])/g, '$1'],
  [/:\s*\./g, '.']
];

const EPISTEMIC_OVERCLAIM_RX =
  /(?:١٠٠\s*[%٪]|100\s*[%٪]|بێگومان\s+(?:دەیسەلمێنێت|سەلماندوویەتی)|بەتەواوی\s+یەکلایی\s+بووەتەوە|هەموو\s+توێژینەوەکان\s+(?:کۆکن|دەیسەلمێنن)|بەبێ\s+هیچ\s+جیاوازییەک\s+هەمووان|هەرگیز\s+ڕوونادات\s+و\s+مەحاڵە)/i;

const ROBOTIC_FILLER_AUDIT_RX =
  /(?:شایانی\s+باسە\s+کە|پێویستە\s+ئاماژە\s+بەوە\s+بکرێت\s+کە|وەک\s+لە\s+سەرەوەدا\s+ئاماژەمان\s+پێکرد|لە\s+ئەنجامی\s+ئەوەی\s+باسمان\s+کرد)/gi;

function maskProtectedSpans(rawText: string): { masked: string; protectedSpans: string[] } {
  const protectedSpans: string[] = [];
  const masked = rawText.replace(PROTECTED_SPAN_REGEX, (m) => `@@MAMSPAN${protectedSpans.push(m) - 1}@@`);
  return { masked, protectedSpans };
}

function unmaskProtectedSpans(text: string, protectedSpans: string[]): string {
  return text.replace(/@@MAMSPAN(\d+)@@/g, (_m, i) => protectedSpans[Number(i)] ?? _m);
}

export function applySoraniCompoundNormalization(text: string): { text: string; compoundFixes: number } {
  let out = text;
  let compoundFixes = 0;
  for (const [pattern, replacement] of SORANI_COMPOUND_RULES) {
    out = out.replace(pattern, (_full, prefix: string) => {
      compoundFixes += 1;
      return replacement.replace('$1', prefix);
    });
  }
  return { text: out, compoundFixes };
}

export function sanitizeKurdishAcademicClichés(text: string): { text: string; replacements: number } {
  let out = text || '';
  let replacements = 0;
  for (const [pattern, replacement] of ROBOTIC_CLICHE_PATTERNS) {
    out = out.replace(pattern, (_full, g1: string = '') => {
      replacements += 1;
      return replacement.replace('$1', g1);
    });
  }
  return { text: out, replacements };
}

export function detectOverconfidentEpistemicClaims(text: string): string[] {
  if (!text) return [];
  const sentences = text
    .replace(/^#+\s+.*$/gm, '')
    .split(/(?<=[.؟!])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 25 && s.length <= 320);

  const hits: string[] = [];
  for (const s of sentences) {
    if (EPISTEMIC_OVERCLAIM_RX.test(s)) {
      hits.push(s.length > 130 ? `${s.slice(0, 130)}...` : s);
      if (hits.length >= 5) break;
    }
  }
  return hits;
}

export function detectRoboticAcademicClichés(text: string): string[] {
  if (!text) return [];
  const matches = text.match(ROBOTIC_FILLER_AUDIT_RX) || [];
  if (matches.length < 2) return [];
  return Array.from(new Set(matches.map((m) => m.replace(/\s+/g, ' ').trim()))).slice(0, 5);
}

const DIALECTIC_LABEL_TOKENS = '(?:تێز|دژەتێز|دژە\\s+تێز|دژە-تێز|سێنتێز|سەنتێز|ئەنتیتێز|Thesis|Antithesis|Synthesis)';

export function stripMechanicalDialecticLabels(text: string): string {
  if (!text) return '';
  return text
    .replace(new RegExp(`^\\s*#{1,6}\\s*(?:[*_]*${DIALECTIC_LABEL_TOKENS}[*_]*\\s*[:\\-–—]?\\s*)+$`, 'gmi'), '')
    .replace(new RegExp(`(^|\\n)(\\s*(?:[-*•]|[\\d٠-٩]+[.)])\\s*)?(?:\\*\\*|__)?\\s*${DIALECTIC_LABEL_TOKENS}\\s*(?:\\*\\*|__)?\\s*[:\\-–—]\\s*`, 'gi'), '$1')
    .replace(new RegExp(`(?:\\*\\*|__)?\\b${DIALECTIC_LABEL_TOKENS}\\s*(?:\\*\\*|__)?\\s*[:\\-–—]\\s*`, 'gi'), '')
    .replace(new RegExp(`[(\\[]\\s*${DIALECTIC_LABEL_TOKENS}\\s*[)\\]]`, 'gi'), '')
    .replace(/(?:لە\s+قۆناغی|لە\s+ئاستی|وەک)\s+(?:دژەتێزێک|دژەتێزدا|دژە\s*تێزدا|ئەنتیتێزدا)\s*[:,،]?/gi, 'لە بەرامبەر ئەمەدا،')
    .replace(/(?:لە\s+قۆناغی|لە\s+ئاستی|وەک)\s+(?:سێنتێزێک|سێنتێزدا|سەنتێزێک|سەنتێزدا)\s*[:,،]?/gi, 'لە کۆبەندی ئەم ڕوانگانەدا،')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n');
}

export function normalizeKurdishAcademicProse(rawText: string): string {
  if (!rawText) return '';
  const { masked, protectedSpans } = maskProtectedSpans(rawText);

  let out = masked
    .replace(/ك/g, 'ک')
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ة/g, 'ە')
    .replace(/ه\u200c/g, 'ە')
    .replace(/ھ/g, 'ه')
    .replace(/\u200d/g, '')
    .replace(/“([^”\n]+)”/g, '«$1»')
    .replace(/"([^"\n]+)"/g, '«$1»');

  out = stripMechanicalDialecticLabels(out);
  out = applySoraniCompoundNormalization(out).text;
  out = sanitizeKurdishAcademicClichés(out).text;

  out = out
    .replace(/(\S)\s+([،؛؟!.])/g, '$1$2')
    .replace(/([،؛؟!])(?=[^\s\d"»)\n])/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n');

  return unmaskProtectedSpans(out, protectedSpans).trim();
}

export function sanitizeKurdishOrthographyWithMetrics(rawText: string): { text: string; replacements: number } {
  if (!rawText) return { text: '', replacements: 0 };
  const { masked, protectedSpans } = maskProtectedSpans(rawText);
  let replacements = 0;

  let out = masked.replace(/ه\u200c|[يكىةھ\u200d\u0640]/g, (ch) => {
    replacements += 1;
    if (ch === 'ك') return 'ک';
    if (ch === 'ي' || ch === 'ى') return 'ی';
    if (ch === 'ة' || ch === 'ه\u200c') return 'ە';
    if (ch === 'ھ') return 'ه';
    return '';
  });

  const compoundRes = applySoraniCompoundNormalization(out);
  out = compoundRes.text;
  replacements += compoundRes.compoundFixes;

  return { text: unmaskProtectedSpans(out, protectedSpans), replacements };
}

export interface SoraniLanguageAuditResult {
  text: string;
  spellingFixes: number;
  grammarFixes: number;
  punctuationFixes: number;
  totalFixes: number;
  appliedNotes: string[];
}

const SORANI_SPELLING_RULES: ReadonlyArray<[RegExp, string, string]> = [
  [/(?<![\u0600-\u06FF])حكومەت(?![\u0600-\u06FF])/g, 'حکوومەت', 'دوو واوی «حکوومەت»'],
  [/(?<![\u0600-\u06FF])حکومەت(?![\u0600-\u06FF])/g, 'حکوومەت', 'دوو واوی «حکوومەت»'],
  [/(?<![\u0600-\u06FF])دەولەت(?![\u0600-\u06FF])/g, 'دەوڵەت', 'لامی قەڵەو «دەوڵەت»'],
  [/(?<![\u0600-\u06FF])لەگەل(?![\u0600-\u06FF])/g, 'لەگەڵ', 'لامی قەڵەو «لەگەڵ»'],
  [/(?<![\u0600-\u06FF])نیە(?![\u0600-\u06FF])/g, 'نییە', 'دوو یاء لە «نییە»'],
  [/(?<![\u0600-\u06FF])شتیک(?![\u0600-\u06FF])/g, 'شتێک', 'پیتی «ێ» لە «شتێک»'],
  [/(?<![\u0600-\u06FF])کتێبیک(?![\u0600-\u06FF])/g, 'کتێبێک', 'پیتی «ێ» لە «کتێبێک»'],
  [/(?<![\u0600-\u06FF])شیوەی(?![\u0600-\u06FF])/g, 'شێوەی', 'پیتی «ێ» لە «شێوەی»'],
  [/(?<![\u0600-\u06FF])شیوە(?![\u0600-\u06FF])/g, 'شێوە', 'پیتی «ێ» لە «شێوە»'],
  [/(?<![\u0600-\u06FF])نیوان(?![\u0600-\u06FF])/g, 'نێوان', 'پیتی «ێ» لە «نێوان»'],
  [/(?<![\u0600-\u06FF])لاپەرا(?![\u0600-\u06FF])/g, 'لاپەڕە', 'ڕێنووسی «لاپەڕە»'],
  [/(?<![\u0600-\u06FF])لاپەرە(?![\u0600-\u06FF])/g, 'لاپەڕە', 'ڕێنووسی «لاپەڕە»'],
  [/(?<![\u0600-\u06FF])زور(?![\u0600-\u06FF])/g, 'زۆر', 'پیتی «ۆ» لە «زۆر»'],
  [/(?<![\u0600-\u06FF])بووچون(?![\u0600-\u06FF])/g, 'بۆچوون', 'ڕێنووسی «بۆچوون»'],
  [/(?<![\u0600-\u06FF])بوچون(?![\u0600-\u06FF])/g, 'بۆچوون', 'ڕێنووسی «بۆچوون»'],
  [/(?<![\u0600-\u06FF])بۆچون(?![\u0600-\u06FF])/g, 'بۆچوون', 'دوو واوی «بۆچوون»'],
  [/(?<![\u0600-\u06FF])پیویستە(?![\u0600-\u06FF])/g, 'پێویستە', 'پیتی «ێ» لە «پێویستە»'],
  [/(?<![\u0600-\u06FF])پیویست(?![\u0600-\u06FF])/g, 'پێویست', 'پیتی «ێ» لە «پێویست»'],
  [/(?<![\u0600-\u06FF])په‌یوه‌ندی(?![\u0600-\u06FF])/g, 'پەیوەندی', 'ستانداردکردنی «پەیوەندی»'],
  [/(?<![\u0600-\u06FF])پەیوەندیی(?![\u0600-\u06FF])/g, 'پەیوەندی', 'لابردنی دوو یاءی زیادە لە «پەیوەندی»'],
  [/(?<![\u0600-\u06FF])زانیاریی(?![\u0600-\u06FF])/g, 'زانیاری', 'لابردنی یاءی زیادە لە «زانیاری»']
];

const SORANI_ACADEMIC_GRAMMAR_RULES: ReadonlyArray<[RegExp, string, string]> = [
  [/(?<![\u0600-\u06FF])ئەکات(?![\u0600-\u06FF])/g, 'دەکات', 'گۆڕینی پێشگری زارەکیی «ئە-» بۆ فەرمی «دە-»'],
  [/(?<![\u0600-\u06FF])ئەکەم(?![\u0600-\u06FF])/g, 'دەکەم', 'گۆڕینی «ئەکەم» بۆ «دەکەم»'],
  [/(?<![\u0600-\u06FF])ئەکەن(?![\u0600-\u06FF])/g, 'دەکەن', 'گۆڕینی «ئەکەن» بۆ «دەکەن»'],
  [/(?<![\u0600-\u06FF])ئەبێت(?![\u0600-\u06FF])/g, 'دەبێت', 'گۆڕینی «ئەبێت» بۆ «دەبێت»'],
  [/(?<![\u0600-\u06FF])ئەبێ(?![\u0600-\u06FF])/g, 'دەبێت', 'گۆڕینی «ئەبێ» بۆ «دەبێت»'],
  [/(?<![\u0600-\u06FF])ئەکرێت(?![\u0600-\u06FF])/g, 'دەکرێت', 'گۆڕینی «ئەکرێت» بۆ «دەکرێت»'],
  [/(?<![\u0600-\u06FF])ئەکرێ(?![\u0600-\u06FF])/g, 'دەکرێت', 'گۆڕینی «ئەکرێ» بۆ «دەکرێت»'],
  [/(?<![\u0600-\u06FF])ئەتوانێت(?![\u0600-\u06FF])/g, 'دەتوانێت', 'گۆڕینی «ئەتوانێت» بۆ «دەتوانێت»'],
  [/(?<![\u0600-\u06FF])ئەدرێت(?![\u0600-\u06FF])/g, 'دەدرێت', 'گۆڕینی «ئەدرێت» بۆ «دەدرێت»'],
  [/(?<![\u0600-\u06FF])ئەگرێت(?![\u0600-\u06FF])/g, 'دەگرێت', 'گۆڕینی «ئەگرێت» بۆ «دەگرێت»'],
  [/(?<![\u0600-\u06FF])ئەهێنێت(?![\u0600-\u06FF])/g, 'دەهێنێت', 'گۆڕینی «ئەهێنێت» بۆ «دەهێنێت»'],
  [/(?<![\u0600-\u06FF])ئەنووسێت(?![\u0600-\u06FF])/g, 'دەنووسێت', 'گۆڕینی «ئەنووسێت» بۆ «دەنووسێت»'],
  [/(?<![\u0600-\u06FF])ئەخوێنێت(?![\u0600-\u06FF])/g, 'دەخوێنێت', 'گۆڕینی «ئەخوێنێت» بۆ «دەخوێنێت»'],
  [/(?<![\u0600-\u06FF])ئەڵێت(?![\u0600-\u06FF])/g, 'ئاماژە بەوە دەکات', 'تۆنی ئەکادیمیی «ئەڵێت»'],
  [/(?<![\u0600-\u06FF])ئەڵێن(?![\u0600-\u06FF])/g, 'بۆچوونیان وایە', 'تۆنی ئەکادیمیی «ئەڵێن»'],
  [/لە\s+(ئەنجام|بەشەکە|بوار|ڕاستی|کۆتایی|دەرئەنجام)\s+دا(?=$|[\s»)\]،؛.!:؟])/g, 'لە $1دا', 'لکاندنی پاشگری «دا» بە وشەی پێش خۆیەوە'],
  [/(?<![\u0600-\u06FF])من لەم توێژینەوەدا(?![\u0600-\u06FF])/g, 'لە چوارچێوەی ئەم توێژینەوەیەدا', 'گۆڕینی جێناوی کەسی بۆ تۆنی بابەتی'],
  [/(?<![\u0600-\u06FF])ئێمە ئەنجاممان دا(?![\u0600-\u06FF])/g, 'ئەنجام درا', 'بەکارهێنانی بکەرنادیاری ئەکادیمی'],
  [/(?<![\u0600-\u06FF])هەستین بە ئەنجامدانی(?![\u0600-\u06FF])/g, 'ئەنجامدانی', 'لابردنی درێژدادڕی لە ڕستەدا'],
  [/(?<![\u0600-\u06FF])لەبەر ئەوەی(?![\u0600-\u06FF])/g, 'بەو پێیەی کە', 'پەیوەندیی لۆژیکیی ئەکادیمی'],
  [/(?<![\u0600-\u06FF])پێویستە بزانین(?![\u0600-\u06FF])/g, 'شایانی ئاماژەپێکردنە', 'شێوازی ئەکادیمیی سۆرانی']
];

export function auditAndFixSoraniSpellingAndGrammar(rawText: string): SoraniLanguageAuditResult {
  if (!rawText) {
    return { text: '', spellingFixes: 0, grammarFixes: 0, punctuationFixes: 0, totalFixes: 0, appliedNotes: [] };
  }
  const { masked, protectedSpans } = maskProtectedSpans(rawText);
  const quoteSpans: string[] = [];
  let out = masked.replace(/«[^»\n]+»/g, (m) => `@@MAMQ${quoteSpans.push(m) - 1}@@`);
  const notes = new Set<string>();
  let spellingFixes = 0;
  let grammarFixes = 0;
  let punctuationFixes = 0;

  out = out.replace(/ه\u200c|[يكىةھؤ\u200d\u0640]/g, (ch) => {
    spellingFixes += 1;
    notes.add('گۆڕینی پیتی عەرەبیی تێکەڵ (ك/ي/ى/ة/ھ/ـ) بۆ سۆرانی');
    if (ch === 'ك') return 'ک';
    if (ch === 'ي' || ch === 'ى') return 'ی';
    if (ch === 'ة' || ch === 'ه\u200c') return 'ە';
    if (ch === 'ھ') return 'ه';
    if (ch === 'ؤ') return 'ۆ';
    return '';
  });

  const beforeVowel = out;
  out = out.replace(/ێێ+/g, 'ێ').replace(/ۆۆ+/g, 'ۆ').replace(/ییی+/g, 'یی');
  if (out !== beforeVowel) {
    spellingFixes += 1;
    notes.add('چاککردنی بزوێنی دووبارە (ێێ/ۆۆ/ییی)');
  }

  for (const [rx, rep, label] of SORANI_SPELLING_RULES) {
    out = out.replace(rx, () => {
      spellingFixes += 1;
      notes.add(label);
      return rep;
    });
  }

  const compRes = applySoraniCompoundNormalization(out);
  if (compRes.compoundFixes > 0) {
    grammarFixes += compRes.compoundFixes;
    notes.add('لکاندنی ئاوەڵناو و پێشگرە لێکدراوەکان (بەپێی، لەسەر، لەگەڵ...)');
  }
  out = compRes.text;

  for (const [rx, rep, label] of SORANI_ACADEMIC_GRAMMAR_RULES) {
    out = out.replace(rx, (_full, g1?: string) => {
      grammarFixes += 1;
      notes.add(label);
      return typeof g1 === 'string' ? rep.replace('$1', g1) : rep;
    });
  }

  const clicheRes = sanitizeKurdishAcademicClichés(out);
  if (clicheRes.replacements > 0) {
    grammarFixes += clicheRes.replacements;
    notes.add('جوانکردنی دەربڕینی دەستپێکی پەرەگرافەکان');
  }
  out = clicheRes.text;

  const beforePunct = out;
  out = out
    .replace(/([\u0600-\u06FF]),([\u0600-\u06FF\s])/g, '$1، $2')
    .replace(/([\u0600-\u06FF])\?/g, '$1؟')
    .replace(/(\S)[ \t]+([،؛؟!.])/g, '$1$2')
    .replace(/([،؛؟!])(?=[^\s\d"»)\]\n])/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n');
  if (out !== beforePunct) {
    punctuationFixes += 1;
    notes.add('ڕێکخستنی خاڵبەندی و بۆشایی (، ؛ ؟ !)');
  }

  out = out.replace(/@@MAMQ(\d+)@@/g, (_m, i) => quoteSpans[Number(i)] ?? '');
  const restored = unmaskProtectedSpans(out, protectedSpans);
  return {
    text: restored,
    spellingFixes,
    grammarFixes,
    punctuationFixes,
    totalFixes: spellingFixes + grammarFixes + punctuationFixes,
    appliedNotes: Array.from(notes).slice(0, 12)
  };
}

