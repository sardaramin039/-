import test from 'node:test';
import assert from 'node:assert/strict';
import { KurdishAcademicLanguageService } from '../../src/server/services/kurdish-academic-language.service.ts';

function mockClient(payload: unknown, onPrompt?: (prompt: string) => void) {
  return {
    models: {
      generateContent: async (request: { contents: string }) => {
        onPrompt?.(request.contents);
        return { text: JSON.stringify(payload) };
      }
    }
  };
}

const original = [
  'ئەم توێژینەوەیە لەسەر کاریگەریی فێرکردنە.',
  '{{CITE:source-7}} [1, 2] [@smith2020]',
  'Smith et al. (2020) و (Bandura, 1977)',
  'DOI: 10.1234/AbC-9، URL: https://example.org/paper?id=7',
  'ISBN: 978-1-4028-9462-6، ISSN: 2049-3630',
  'بەروار: 2024-05-12، 12 May 2020، ڕێژە: 45.5%، ژمارە: 120'
].join('\n');

const safeRewrite = [
  'ئەم توێژینەوەیە، کاریگەریی فێرکردن دەخاتەڕوو.',
  '{{CITE:source-7}} [1, 2] [@smith2020]',
  'Smith et al. (2020) و (Bandura, 1977)',
  'DOI: 10.1234/AbC-9، URL: https://example.org/paper?id=7',
  'ISBN: 978-1-4028-9462-6، ISSN: 2049-3630',
  'بەروار: 2024-05-12، 12 May 2020، ڕێژە: 45.5%، ژمارە: 120'
].join('\n');

function payload(refinedTextKurdish: string, overrides: Record<string, unknown> = {}) {
  return {
    refinedTextKurdish,
    overallLanguageScore: 92,
    academicTonePassed: true,
    issues: [],
    kurdishSummary: 'پێشنیاری چاکسازیی زمانی.',
    ...overrides
  };
}

test('Phase 12 normalizes source text for the model and preserves citation and identifier tokens exactly', async () => {
  let sentPrompt = '';
  const result = await new KurdishAcademicLanguageService().analyzeAndRefineLanguage(
    original.replace(/\n/g, '\r\n'),
    () => mockClient(payload(safeRewrite), prompt => { sentPrompt = prompt; }) as never
  );

  assert.equal(result.status, 'generated');
  assert.ok(sentPrompt.includes('{{CITE:source-7}}'));
  assert.ok(sentPrompt.includes('10.1234/AbC-9'));
  assert.ok(!sentPrompt.includes('\r\n'));
  assert.equal(result.refinedTextKurdish, safeRewrite);
  assert.equal(result.overallLanguageScore, 92);
  assert.equal(result.academicTonePassed, true);
});

test('Phase 12 fails closed when any protected citation, identifier, date, percentage, or number changes', async () => {
  const mutations = [
    ['citation marker', safeRewrite.replace('{{CITE:source-7}}', '')],
    ['numeric citation', safeRewrite.replace('[1, 2]', '[1]')],
    ['Pandoc citation', safeRewrite.replace('[@smith2020]', '[@smith2021]')],
    ['author-date citation', safeRewrite.replace('(Bandura, 1977)', '(Bandura, 1978)')],
    ['narrative author-date citation', safeRewrite.replace('Smith et al. (2020)', 'Smith et al. (2021)')],
    ['DOI', safeRewrite.replace('10.1234/AbC-9', '10.1234/AbC-8')],
    ['URL', safeRewrite.replace('https://example.org/paper?id=7', 'https://example.org/paper?id=8')],
    ['ISBN', safeRewrite.replace('978-1-4028-9462-6', '978-1-4028-9462-7')],
    ['ISSN', safeRewrite.replace('2049-3630', '2049-3631')],
    ['ISO date', safeRewrite.replace('2024-05-12', '2024-05-13')],
    ['text date', safeRewrite.replace('12 May 2020', '13 May 2020')],
    ['percentage', safeRewrite.replace('45.5%', '45.6%')],
    ['numeric token', safeRewrite.replace('120', '121')]
  ];

  for (const [label, candidate] of mutations) {
    const result = await new KurdishAcademicLanguageService().analyzeAndRefineLanguage(
      original,
      () => mockClient(payload(candidate)) as never
    );
    assert.equal(result.status, 'degraded', `Expected fail-closed result for ${label}`);
    assert.equal(result.refinedTextKurdish, original, `Original input must be restored for ${label}`);
    assert.equal(result.overallLanguageScore, null);
    assert.equal(result.academicTonePassed, false);
    assert.deepEqual(result.issues, []);
  }
});

test('Phase 12 checks exact occurrence counts for repeated protected fragments', async () => {
  const repeated = 'دەق 2024 و citation (Bandura, 1977)، دووبارە 2024 و (Bandura, 1977).';
  const removedOne = 'دەق 2024 و citation (Bandura, 1977)، دووبارە و (Bandura, 1977).';
  const result = await new KurdishAcademicLanguageService().analyzeAndRefineLanguage(
    repeated,
    () => mockClient(payload(removedOne)) as never
  );

  assert.equal(result.status, 'degraded');
  assert.equal(result.refinedTextKurdish, repeated);
  assert.equal(result.overallLanguageScore, null);
});

test('Phase 12 removes malformed issue suggestions that alter protected material', async () => {
  const result = await new KurdishAcademicLanguageService().analyzeAndRefineLanguage(
    original,
    () => mockClient(payload(safeRewrite, {
      issues: [
        {
          type: 'terminology',
          originalText: 'DOI: 10.1234/AbC-9',
          suggestedText: 'DOI: 10.1234/AbC-8',
          explanationKurdish: 'پێشنیاری گۆڕینی DOI'
        },
        {
          type: 'grammar',
          originalText: 'ئەم توێژینەوەیە',
          suggestedText: 'ئەم توێژینەوەیە،',
          explanationKurdish: 'چاکسازیی خاڵبەندی'
        },
        {
          type: 'unknown',
          originalText: 'x',
          suggestedText: 'y',
          explanationKurdish: 'bad'
        }
      ]
    })) as never
  );

  assert.equal(result.status, 'generated');
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0]?.type, 'grammar');
});

test('Phase 12 nulls invalid scores and never grants academic-tone approval', async () => {
  for (const invalidScore of [undefined, -1, 101, Number.NaN, Number.POSITIVE_INFINITY, '90']) {
    const result = await new KurdishAcademicLanguageService().analyzeAndRefineLanguage(
      'دەقی سەرەتایی 2024',
      () => mockClient(payload('دەقی چاککراو 2024', {
        overallLanguageScore: invalidScore,
        academicTonePassed: true
      })) as never
    );
    assert.equal(result.overallLanguageScore, null);
    assert.equal(result.academicTonePassed, false);
  }
});

test('Phase 12 short-circuits blank and oversized input without model calls and returns original text', async () => {
  let calls = 0;
  const client = {
    models: {
      generateContent: async () => {
        calls += 1;
        return { text: JSON.stringify(payload('replacement')) };
      }
    }
  };
  const whitespace = '  \r\n\t ';
  const huge = 'دەق'.repeat(27_000);
  const service = new KurdishAcademicLanguageService();

  const blankResult = await service.analyzeAndRefineLanguage(whitespace, () => client as never);
  const hugeResult = await service.analyzeAndRefineLanguage(huge, () => client as never);

  assert.equal(blankResult.status, 'degraded');
  assert.equal(blankResult.refinedTextKurdish, whitespace);
  assert.equal(hugeResult.status, 'degraded');
  assert.equal(hugeResult.refinedTextKurdish, huge);
  assert.equal(hugeResult.overallLanguageScore, null);
  assert.equal(calls, 0);
});

test('Phase 12 malformed model output returns original input without score or approval', async () => {
  const result = await new KurdishAcademicLanguageService().analyzeAndRefineLanguage(
    original,
    () => ({
      models: { generateContent: async () => ({ text: 'not JSON' }) }
    }) as never
  );

  assert.equal(result.status, 'degraded');
  assert.equal(result.refinedTextKurdish, original);
  assert.equal(result.overallLanguageScore, null);
  assert.equal(result.academicTonePassed, false);
});
