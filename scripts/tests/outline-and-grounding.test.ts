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
  assert.ok(res.finalText.includes('«ستانداردکردنی ڕێنووسی سۆرانی بنەمای سەرەکیی گەشەی میدیای زانستییە»'));
  assert.ok(res.finalText.includes('«مۆدێلە مۆرفۆلۆژییەکان وردیی شیکاریی دەقی کوردی بە شێوەیەکی بەرچاو بەرز دەکەنەوە»'));
  assert.equal(res.quoteCount, 2);
  assert.ok(res.finalText.includes('[٥]'), 'Footnote numbering must continue sequentially from 4 -> ٥');
  assert.ok(res.finalText.includes('[٦]'), 'Second footnote must be ٦');
  assert.equal(res.lastFootnoteNum, 6);
  assert.ok(res.finalText.includes('### پەراوێزەکانی ئەم بەشە'));
  assert.ok(res.finalText.includes('### لیستی سەرچاوە بەکارهاتووەکان'));
  assert.ok(res.finalText.includes('10.1017/kurd.2021.04'));
  assert.ok(res.sourcesLedger.includes('Sina Ahmadi'));
});

test('AdaptiveCitationManager resolves web_1/oa_1/custom_src_1 IDs, continues numbering, and normalizes quotes to «...»', () => {
  const cm = new AdaptiveCitationManager('phd', 'Chicago', 7);
  cm.registerSource({
    id: 'oa_1',
    title: 'Kurdish Literary Modernity',
    author: 'Hashem Ahmadzadeh',
    year: '2020',
    publisherOrLocation: 'Middle Eastern Literatures',
    language: 'en',
    category: 'journal',
    doi: '10.1080/1475262X.2020.001'
  });
  cm.registerSource({
    id: 'web_1',
    title: 'Archive of Modern Kurdish Criticism',
    author: 'Kurdish Academy of Letters',
    year: '2024',
    publisherOrLocation: 'Erbil: Kurdish Academy Press',
    language: 'en',
    category: 'book'
  });

  const raw = 'ڕەخنەگران دەڵێن "نوێخوازیی ئەدەبیی کوردی ڕەگوریشەی مێژوویی قووڵی هەیە" {{CITE:oa_1}} و لە ئەرشیفدا پشتڕاست کراوەتەوە {{CITE:web_1}}.';
  const { cleanMarkdown, footnotesBlock } = cm.registerAndFormatCitations(raw, []);

  assert.ok(cleanMarkdown.includes('«نوێخوازیی ئەدەبیی کوردی ڕەگوریشەی مێژوویی قووڵی هەیە»'));
  assert.ok(cleanMarkdown.includes('<sup>(٨)</sup>'), 'Footnote must continue from initialFootnoteNumber=7 -> ٨');
  assert.ok(cleanMarkdown.includes('<sup>(٩)</sup>'), 'Web source ID must resolve without being silently dropped -> ٩');
  assert.ok(footnotesBlock.includes('Hashem Ahmadzadeh'));
  assert.ok(footnotesBlock.includes('Kurdish Academy of Letters'));
  assert.ok(footnotesBlock.includes('10.1080/1475262X.2020.001'));
  assert.ok(cm.buildBibliographySection().includes('Kurdish Literary Modernity'));
});
