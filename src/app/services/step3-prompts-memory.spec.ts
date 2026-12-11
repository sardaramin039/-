import { describe, it, expect, beforeEach } from 'vitest';
import { AppWorkspaceHelpersService } from './app-workspace-helpers.service';
import { ChapterMemoryGuardService } from './chapter-memory-guard.service';
import { ScholarlyGroundingService } from './scholarly-grounding.service';
import { normalizeKurdishAcademicProse } from '../../lib/gemini/LevelProfiles';

describe('Step 3 Prompt, Prose Normalization, Grounding & Memory Guard', () => {
  let helpers: AppWorkspaceHelpersService;
  let memoryGuard: ChapterMemoryGuardService;
  let grounding: ScholarlyGroundingService;

  beforeEach(() => {
    helpers = new AppWorkspaceHelpersService();
    memoryGuard = new ChapterMemoryGuardService();
    grounding = new ScholarlyGroundingService();
  });

  it('preserves Markdown bold formatting in normalizeKurdish while removing mechanical dialectic labels', () => {
    const input = 'تێز: **چەمکی سەرەکی** لە زماني كوردي دا.';
    const out = helpers.normalizeKurdish(input);
    expect(out).toContain('**چەمکی سەرەکی**');
    expect(out).toContain('زمانی کوردی');
    expect(out).not.toContain('تێز:');
  });

  it('protects <bdi>, HTML tags, URLs, DOIs, and inline code inside normalizeKurdishAcademicProse', () => {
    const raw =
      'بەپێی <bdi dir="ltr">OpenAlex (2024)</bdi> و لە "گوتاری زانستی" دا، بڕوانە [سەرچاوە](https://example.org/a_b?x=1&y="2") و `const x = "test"` و DOI: 10.1038/nature12373 .';
    const out = normalizeKurdishAcademicProse(raw);
    expect(out).toContain('<bdi dir="ltr">OpenAlex (2024)</bdi>');
    expect(out).toContain('«گوتاری زانستی»');
    expect(out).toContain('[سەرچاوە](https://example.org/a_b?x=1&y="2")');
    expect(out).toContain('`const x = "test"`');
    expect(out).toContain('10.1038/nature12373');
  });

  it('aligns buildWriteRequest instructions with SRC/USR tokens and non-labeled dialectics', () => {
    const { instructions } = helpers.buildWriteRequest({
      projectTitle: 'گەشتنامەی کوردی',
      subject: 'مێژوو',
      writingType: 'نامەی ماستەر',
      academicLevel: 'ماستەر',
      mappedLevel: 'master',
      citationStyle: 'APA',
      partId: 1,
      totalParts: 4,
      partTitle: 'دەروازە',
      targetPages: 10,
      targetWords: 3000,
      prevEnding: '',
      nextPartTitle: 'بەشی دووەم',
      interMemory: {
        memoryLines: [],
        lastFootnoteNum: 2,
        cumulativeSourcesLedger: '',
        lockedTerminology: []
      },
      combinedSources: '[SRC_1] Ahmad (2022)',
      roleTriAgent: true,
      dialecticMode: true,
      copyStyleMode: false,
      styleSampleText: '',
      comparisonMode: false,
      compareText1: '',
      compareText2: '',
      comparisonAxis: '',
      customSourcesMode: false,
      customOutlineMode: false,
      customOutlineText: ''
    });

    expect(instructions).toContain('[SRC_1]');
    expect(instructions).toContain('[3]');
    expect(instructions).toContain('بێ نووسینی وشە قاڵبکراوەکانی (تێز، دژەتێز، سێنتێز)');
    expect(instructions).not.toContain('هەردوو بڕگەی «### پەراوێزەکانی ئەم بەشە»');
  });

  it('expands bilingual scholarly queries for pure Sorani Kurdish titles', () => {
    const queries = grounding.buildScholarlyQueries(
      'ڕەنگدانەوەی ژیریی دەستکرد لە پەروەردەی کوردستاندا',
      'بەشی یەکەم: گوتاری فێرکاری',
      'پەروەردە',
      ['فێرکردنی دیجیتاڵ']
    );
    expect(queries.length).toBeGreaterThanOrEqual(2);
    expect(queries[0]).toContain('ژیریی دەستکرد');
    expect(queries[1]).toMatch(/artificial intelligence|education|kurdistan/i);
  });

  it('tracks citedSourcesCount accurately for resolvable citation tokens', () => {
    const res = grounding.enforceAcademicCitationsAndQuotes(
      'ئەم بۆچوونە پشتڕاست کراوەتەوە [SRC_1] و هەروەها [SRC_1].',
      [
        {
          id: 'SRC_1',
          title: 'Kurdish Historiography',
          authors: ['A. Hassan'],
          year: '2023',
          venue: 'Journal of Kurdish Studies',
          provider: 'openalex'
        }
      ],
      0,
      'APA'
    );
    expect(res.citedSourcesCount).toBe(1);
    expect(res.footnoteCount).toBe(2);
    expect(res.verifiedSourcesCount).toBe(0);
  });

  it('allows harmless small-number prose rewording while strictly locking footnotes, percentages, dates, and statistical numbers', () => {
    const original =
      'لەم بەشەدا 2 خاڵی سەرەکی و ٤٥٪ لە بەشداربووان لە ساڵی ٢٠٢٣ (N=120) بە پەراوێزی [1] لەسەر "دەقی ڕەسەن" خراونەتە ڕوو و نموونەی پێویست تێیدا ڕوونکراوەتەوە.';
    const validHumanized =
      'لەم تەوەرەدا دوو ڕەهەندی بنەڕەتی و ٤٥٪ لە بەشداربووان لە ساڵی ٢٠٢٣ (N=120) بە پەراوێزی [1] لەسەر "دەقی ڕەسەن" شیکراونەتەوە و بە وردی بەڵگەسازی کراوە.';
    const brokenStats =
      'لەم تەوەرەدا دوو ڕەهەندی بنەڕەتی و ٤٥٪ لە بەشداربووان لە ساڵی ٢٠٢٣ (N=99) بە پەراوێزی [1] لەسەر "دەقی ڕەسەن" شیکراونەتەوە و بە وردی بەڵگەسازی کراوە.';

    expect(memoryGuard.verifyHumanizedRewrite(original, validHumanized).accepted).toBe(true);
    const rejected = memoryGuard.verifyHumanizedRewrite(original, brokenStats);
    expect(rejected.accepted).toBe(false);
    expect(rejected.mismatches.some((m) => m.includes('120'))).toBe(true);
  });

  it('excludes expanded Kurdish Sorani stopwords from stabilized terms', () => {
    const sample =
      'ئەمە ئەوە هەروەک بۆیە چونکە کاتێک لەلایەن بەهۆی ئەمە ئەوە بۆیە چونکە مۆرفۆلۆژی مۆرفۆلۆژی مۆرفۆلۆژی.';
    const snap = memoryGuard.extractChapterMemory(sample);
    expect(snap.stabilizedTerms).toContain('مۆرفۆلۆژی');
    expect(snap.stabilizedTerms).not.toContain('لەلایەن');
    expect(snap.stabilizedTerms).not.toContain('بۆیە');
  });
});
