import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AcademicOutlineArchitectService } from '../../src/app/services/academic-outline-architect.service.ts';
import { ScholarlyGroundingService, CredibleSourceRecord } from '../../src/app/services/scholarly-grounding.service.ts';
import { AdaptiveCitationManager } from '../../src/lib/gemini/CitationManager.ts';

test('AcademicOutlineArchitectService generates non-repetitive hierarchical outlines without repeating main title', () => {
  const architect = new AcademicOutlineArchitectService();
  const mainTitle = 'کاریگەریی ژیریی دەستکرد لەسەر فێربوونی زمانی کوردی لە زانکۆکاندا';
  const parts = architect.buildStructuredInitialParts({
    projectTitle: mainTitle,
    subject: 'زمانەوانی و ڕێزمان',
    writingType: 'ماستەرنامە',
    academicLevel: 'ماستەر',
    researchMethod: 'میتۆدی شیکاری و ڕەخنەیی',
    totalPages: 40,
    count: 6,
    customOutlineMode: false,
    customOutlineText: ''
  });

  assert.equal(parts.length, 6);
  const titleSet = new Set<string>();
  for (const part of parts) {
    assert.ok(!part.title.includes(mainTitle), `Chapter title must not repeat main title: ${part.title}`);
    assert.ok(part.axisTitle && part.axisTitle.length > 5, 'Every chapter must have an axisTitle');
    assert.ok(Array.isArray(part.subBranches) && part.subBranches.length >= 3, 'Every chapter must have >= 3 subBranches');
    titleSet.add(part.title);
  }
  assert.equal(titleSet.size, 6, 'All 6 chapter titles must be unique');
});

test('AcademicOutlineArchitectService rejects lazy AI outlines that repeat projectTitle or duplicate siblings', () => {
  const architect = new AcademicOutlineArchitectService();
  const mainTitle = 'سیاسەتی ئابووری و گەشەپێدانی بەردەوام لە هەرێمی کوردستان';
  const fallback = architect.buildStructuredInitialParts({
    projectTitle: mainTitle,
    subject: 'ئابووری و کارگێڕی',
    writingType: 'دکتۆرانامە',
    academicLevel: 'دکتۆرا',
    researchMethod: 'میتۆدی شیکاری و ڕەخنەیی',
    totalPages: 30,
    count: 4,
    customOutlineMode: false,
    customOutlineText: ''
  });

  const aiJson = JSON.stringify({
    parts: [
      { id: 1, title: `بەشی یەکەم: ${mainTitle}`, axisTitle: mainTitle, subBranches: ['١.١ کێشەی توێژینەوە', '١.٢ ئامانجەکان', '١.٣ میتۆدۆلۆژیا'] },
      { id: 2, title: 'بەشی دووەم: تیۆرەکانی گەشەپێدانی ئابووریی ناوچەیی', axisTitle: 'ڕێبازە ئابوورییە هاوچەرخەکان', subBranches: ['٢.١ مۆدێلی سۆلۆ', '٢.٢ گەشەپێدانی سەوز', '٢.٣ سەرمایەی مرۆیی'] },
      { id: 3, title: 'بەشی سێیەم: تیۆرەکانی گەشەپێدانی ئابووریی ناوچەیی', axisTitle: 'شیکاریی داهاتی ناوخۆیی', subBranches: ['٣.١ کەرتی وزە', '٣.٢ کەرتی کشتوکاڵ', '٣.٣ کەرتی تایبەت'] },
      { id: 4, title: 'بەشی چوارەم: ئەنجامە ستراتیژییەکان و نەخشەڕێگای چاکسازی', axisTitle: 'پوختەی دۆزینەوە و ڕاسپاردەکان', subBranches: ['٤.١ ئەنجامەکان', '٤.٢ ڕاسپاردەکان', '٤.٣ لیستی سەرچاوەکان'] }
    ]
  });

  const validated = architect.parseAndValidateAiOutline(aiJson, fallback, mainTitle);
  assert.equal(validated.length, 4);
  assert.ok(!validated[0].title.includes(mainTitle), 'Lazy title repetition must fall back to clean chapter title');
  assert.equal(validated[1].title, 'بەشی دووەم: تیۆرەکانی گەشەپێدانی ئابووریی ناوچەیی');
  assert.notEqual(
    validated[2].title.replace(/^بەشی\s+[^:]+:\s*/, ''),
    validated[1].title.replace(/^بەشی\s+[^:]+:\s*/, ''),
    'Duplicate sibling chapter titles must be deduplicated'
  );
  assert.equal(validated[3].subBranches?.length, 3);
});

test('ScholarlyGroundingService builds bilingual queries, normalizes quotes to «...», and enforces sequential footnotes + bibliography', () => {
  const grounding = new ScholarlyGroundingService();
  const queries = grounding.buildScholarlyQueries(
    'ئاستەنگەکانی ڕێنووسی سۆرانی لە میدیای دیجیتاڵدا',
    'بەشی دووەم: شیکاریی پێکهاتەیی',
    'زمانەوانی و ڕێزمان',
    ['فۆنۆلۆژی و مۆرفۆلۆژی']
  );
  assert.ok(queries.length >= 2);
  assert.ok(queries.some((q) => /linguistics/i.test(q)), 'Must include mapped English academic keywords for OpenAlex/Crossref');

  const sources: CredibleSourceRecord[] = [
    {
      id: 'SRC_1',
      title: 'Standardization of Central Kurdish Orthography',
      authors: ['Jaffer Sheyholislami'],
      year: '2021',
      venue: 'Journal of Kurdish Studies',
      doi: '10.1017/kurd.2021.04',
      provider: 'openalex'
    },
    {
      id: 'SRC_2',
      title: 'Computational Morphology of Sorani Kurdish',
      authors: ['Sina Ahmadi'],
      year: '2023',
      venue: 'Language Resources and Evaluation',
      doi: '10.1007/s10579-023-09641-2',
      provider: 'crossref'
    }
  ];

  const draft = [
    'توێژەرە هاوچەرخەکان جەخت دەکەنەوە کە "ستانداردکردنی ڕێنووسی سۆرانی بنەمای سەرەکیی گەشەی میدیای زانستییە" [SRC_1].',
    'هەروەها لە لێکۆڵینەوە کۆمپیوتەرییەکاندا هاتووە “مۆدێلە مۆرفۆلۆژییەکان وردیی شیکاریی دەقی کوردی بە شێوەیەکی بەرچاو بەرز دەکەنەوە” {{CITE:SRC_2}}.'
  ].join('\n\n');

  const res = grounding.enforceAcademicCitationsAndQuotes(draft, sources, 4, 'پەراوێزی ژمارەیی کوردی (شیکاگۆ)');
  assert.ok(res.finalText.includes('(ستانداردکردنی ڕێنووسی سۆرانی بنەمای سەرەکیی گەشەی میدیای زانستییە)٥'));
  assert.ok(res.finalText.includes('(مۆدێلە مۆرفۆلۆژییەکان وردیی شیکاریی دەقی کوردی بە شێوەیەکی بەرچاو بەرز دەکەنەوە)٦'));
  assert.equal(res.quoteCount, 2);
  assert.ok(res.finalText.includes('[٥]'), 'Footnote definitions must include ٥');
  assert.ok(res.finalText.includes('[٦]'), 'Second footnote definition must be ٦');
  assert.equal(res.lastFootnoteNum, 6);
  assert.ok(res.finalText.includes('### پەراوێزەکانی ئەم بەشە'));
  assert.ok(res.finalText.includes('### لیستی سەرچاوە بەکارهاتووەکان'));
  assert.ok(res.finalText.includes('10.1017/kurd.2021.04'));
  assert.ok(res.sourcesLedger.includes('Sina Ahmadi'));
});

test('AdaptiveCitationManager blocks registry and search leads, formatting only full-text-verified sources', () => {
  const cm = new AdaptiveCitationManager('phd', 'Chicago', 7);
  const openAlexCandidate = {
    id: 'oa_1',
    title: 'Kurdish Literary Modernity',
    author: 'Hashem Ahmadzadeh',
    year: '2020',
    publisherOrLocation: 'Middle Eastern Literatures',
    language: 'en' as const,
    category: 'journal' as const,
    doi: '10.1080/1475262X.2020.001',
    verificationOrigin: 'openalex_registry' as const,
    verificationStatus: 'registry_recorded' as const,
    citationEligible: false
  };
  const searchLead = {
    id: 'web_1',
    title: 'Archive of Modern Kurdish Criticism',
    author: 'Kurdish Academy of Letters',
    year: '2024',
    publisherOrLocation: 'Erbil: Kurdish Academy Press',
    language: 'en' as const,
    category: 'book' as const,
    verificationOrigin: 'google_search_grounded' as const,
    verificationStatus: 'discovery_lead' as const,
    citationEligible: false
  };
  const verifiedSource = {
    id: 'verified_full_text_1',
    title: 'Verified Study of Kurdish Literary Modernity',
    author: 'Hashem Ahmadzadeh',
    year: '2020',
    publisherOrLocation: 'Middle Eastern Literatures',
    language: 'en' as const,
    category: 'journal' as const,
    doi: '10.1080/1475262X.2020.001',
    verificationOrigin: 'openalex_registry' as const,
    verificationStatus: 'full_text_verified' as const,
    citationEligible: true,
    verificationReceiptId: 'evidence-receipt-test-001'
  };

  cm.registerSource(openAlexCandidate);
  cm.registerSource(searchLead);
  cm.registerSource(verifiedSource);

  const raw = [
    'Registry lead {{CITE:oa_1}}',
    'Search result {{CITE:web_1}}',
    'Verified evidence {{CITE:verified_full_text_1}}'
  ].join('\\n\\n');
  const result = cm.registerAndFormatCitations(raw, []);

  assert.ok(result.cleanMarkdown.includes('{{CITE:oa_1}}'), 'OpenAlex metadata alone must not become a citation');
  assert.ok(result.cleanMarkdown.includes('{{CITE:web_1}}'), 'Google Search discovery alone must not become a citation');
  assert.ok(result.cleanMarkdown.includes('<sup>(٨)</sup>'), 'Explicitly eligible full-text evidence may be formatted');
  assert.equal(result.unresolvedCitationCount, 2);
  assert.ok(result.footnotesBlock.includes('Hashem Ahmadzadeh'));
  assert.ok(!result.footnotesBlock.includes('Kurdish Academy of Letters'));
  assert.equal(cm.getAllSources().length, 1, 'Only the eligible source may enter the bibliography registry');
});

test('ScholarlyGroundingService formats (دارا دوو داری دیت)١ style, tags books/dissertations/theses, and expands source pool to 14', async () => {
  const grounding = new ScholarlyGroundingService();
  const promptBlock = grounding.formatSourcesForPrompt([
    {
      id: 'SRC_1',
      title: 'Kurdish Syntax Monograph',
      authors: ['D. Azad'],
      year: '2022',
      venue: 'Oxford University Press',
      isbn: '9780190000001',
      sourceType: 'book',
      provider: 'googlebooks'
    },
    {
      id: 'SRC_2',
      title: 'Doctoral Dissertation on Sorani Discourse',
      authors: ['R. Barzan'],
      year: '2024',
      venue: 'Salahaddin University',
      university: 'Salahaddin University',
      sourceType: 'dissertation',
      provider: 'openalex'
    }
  ]);
  assert.ok(promptBlock.includes('[کتێبی ئەکادیمی]'));
  assert.ok(promptBlock.includes('[تێزی دکتۆرا]'));

  const cited = grounding.enforceAcademicCitationsAndQuotes(
    'لە دەقی بنەڕەتیدا هاتووە (دارا دوو داری دیت)[SRC_1].',
    [
      {
        id: 'SRC_1',
        title: 'Kurdish Primer Studies',
        authors: ['M. Amin'],
        year: '2021',
        venue: 'University Press',
        sourceType: 'book',
        provider: 'googlebooks'
      }
    ],
    0,
    'APA'
  );
  assert.ok(cited.finalText.includes('(دارا دوو داری دیت)١.'), `Expected attached footnote (دارا دوو داری دیت)١., got: ${cited.finalText}`);
  assert.equal(cited.quoteCount, 1);

  const origFetch = globalThis.fetch;
  const manyBooks = Array.from({ length: 16 }, (_, idx) => ({
    id: `bt_${idx + 1}`,
    title: `Academic Monograph and PhD Dissertation Study ${idx + 1}`,
    authors: [`Author ${idx + 1}`],
    publicationYear: 2020 + (idx % 5),
    publisher: 'University Press',
    university: 'University of Sulaimani',
    sourceType: idx % 2 === 0 ? 'dissertation' : 'book',
    abstract: 'Detailed empirical monograph analysis of Kurdish academic discourse.',
    isbn: `9780000000${String(idx + 10)}`,
    source: 'openalex'
  }));
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/scholarly/books-theses')) {
      return new Response(JSON.stringify({ results: manyBooks }), { status: 200 });
    }
    return new Response(JSON.stringify({ results: [] }), { status: 200 });
  }) as typeof fetch;

  try {
    const bundle = await grounding.fetchCredibleSources({
      projectTitle: 'Academic Monograph and PhD Dissertation Study',
      partTitle: 'بەشی یەکەم',
      subject: 'زمانەوانی'
    });
    assert.equal(bundle.sources.length, 14, 'Source pool must expand up to 14 high-priority grounded sources');
    assert.equal(bundle.sources[0].sourceType, 'dissertation');
  } finally {
    globalThis.fetch = origFetch;
  }
});
