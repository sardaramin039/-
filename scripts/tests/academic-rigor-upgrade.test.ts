import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeKurdishAcademicProse,
  detectOverconfidentEpistemicClaims,
  detectRoboticAcademicClichés
} from '../../src/lib/gemini/kurdish-orthography.helper.ts';
import { HumanScholarlyProseService } from '../../src/server/services/human-scholarly-prose.service.ts';
import { AcademicQAGateService } from '../../src/server/services/academic-qa-gate.service.ts';
import { ScholarlyGroundingService, type CredibleSourceRecord } from '../../src/app/services/scholarly-grounding.service.ts';

test('Sorani orthography normalizes extended academic compounds and cleans paragraph-start translationese without harming DOIs/URLs', () => {
  const input = [
    'لە کاتێکدا توێژینەوەکان بە مەبەستی پێداچوونەوە لە ژێر ڕۆشنایی داتاکان ئەنجام دەدرێن، هەر چەندە ئاستەنگ هەیە https://example.org/لە_ناو?doi=10.1017/kurd.2021.04.',
    '',
    'لە کۆتاییدا دەکرێت بڵێین کە، لە ئەنجامدا ئەم شیکردنەوەیە بە پێچەوانەوە دەردەکەوێت.'
  ].join('\n');

  const out = normalizeKurdishAcademicProse(input);
  assert.ok(out.includes('لەکاتێکدا'));
  assert.ok(out.includes('بەمەبەستی'));
  assert.ok(out.includes('لەژێر'));
  assert.ok(out.includes('هەرچەندە'));
  assert.ok(out.includes('لەئەنجامدا'));
  assert.ok(out.includes('بەپێچەوانەوە'));
  assert.ok(out.includes('https://example.org/لە_ناو?doi=10.1017/kurd.2021.04'));
  assert.ok(!out.includes('لە کۆتاییدا دەکرێت بڵێین'));
  assert.ok(out.includes('لە کۆبەندی ئەم شیکردنەوەیەدا دەردەکەوێت'));
});

test('Epistemic & cliché detectors flag unhedged absolute claims and repetitive robotic fillers', () => {
  const text = [
    'شایانی باسە کە ئەم میتۆدە ١٠٠٪ سەلمێنراوە و هەموو توێژینەوەکان کۆکن لەسەر سەرکەوتنی.',
    'پێویستە ئاماژە بەوە بکرێت کە کاریگەرییەکە بێگومان دەیسەلمێنێت گۆڕانکاری ڕوویداوە.'
  ].join(' ');

  const overclaims = detectOverconfidentEpistemicClaims(text);
  const cliches = detectRoboticAcademicClichés(text);

  assert.equal(overclaims.length, 2);
  assert.ok(cliches.length >= 2);
});

test('HumanScholarlyProseService enforces Kurdish-digit footnote & Kurdish parenthetical year preservation', () => {
  const svc = new HumanScholarlyProseService();
  const original = 'ئەم بەڵگەیە بەهێزە (شێخولئیسلامی، ٢٠٢١) و هاوتایە لەگەڵ [١، ٢] و {{CITE:SRC_1}}.';
  const validRewrite = 'لەم ڕوانگەیەوە بەڵگەکە بەهێز دەردەکەوێت (شێخولئیسلامی، ٢٠٢١) و هاوتایە لەگەڵ [١، ٢] و {{CITE:SRC_1}}.';
  const droppedKurdishFootnote = 'لەم ڕوانگەیەوە بەڵگەکە بەهێز دەردەکەوێت (شێخولئیسلامی، ٢٠٢١) و {{CITE:SRC_1}}.';
  const alteredKurdishYear = 'لەم ڕوانگەیەوە بەڵگەکە بەهێز دەردەکەوێت (شێخولئیسلامی، ٢٠٢٢) و [١، ٢] و {{CITE:SRC_1}}.';

  assert.equal(svc.isSafeRefinement(original, validRewrite), true);
  assert.equal(svc.isSafeRefinement(original, droppedKurdishFootnote), false);
  assert.equal(svc.isSafeRefinement(original, alteredKurdishYear), false);
});

test('AcademicQAGateService matches Kurdish-digit parenthetical citations and warns on unhedged epistemic overclaims', async () => {
  const qa = new AcademicQAGateService();
  const mockAi = () => ({
    models: {
      generateContent: async () => ({
        text: JSON.stringify({
          exportBlocked: false,
          overallQAScore: 88,
          criticalViolationsCount: 0,
          kurdishSummaryStatus: 'پشکنین تەواو بوو.',
          checks: []
        })
      })
    }
  });

  const eligibleSource = {
    sourceId: 'oa_1',
    author: 'Jaffer Sheyholislami',
    authors: ['Jaffer Sheyholislami'],
    year: '2021',
    title: 'Standardization of Central Kurdish Orthography',
    citationEligible: true,
    identityStatus: 'verified',
    evidenceStatus: 'verified',
    evidenceType: 'full-text',
    evidenceProvenance: 'server-verified-fulltext',
    evidenceText: 'Standardization enhances digital academic discourse.',
    existenceVerified: true,
    rejectedAsFabricated: false
  };

  const doc = 'بەپێی لێکۆڵینەوەی نوێ (Sheyholislami، ٢٠٢١) ستانداردکردن گرنگە، هەرچەندە ئەمە ١٠٠٪ سەلمێنراوە.';
  const res = await qa.runQAGate(doc, [eligibleSource], mockAi as never, {
    identityVerifiedSourceCount: 1,
    citationEligibleSourceCount: 1,
    sourceCount: 1
  });

  const provenanceFailure = res.checks.find((c) => c.ruleName === 'Citation Provenance Coverage');
  const epistemicWarning = res.checks.find((c) => c.ruleName === 'Epistemic Humility & Calibration');

  assert.equal(provenanceFailure, undefined, 'Kurdish-digit year (٢٠٢١) must match eligible 2021 source');
  assert.ok(epistemicWarning, 'Overconfident claim must surface non-blocking epistemic calibration warning');
  assert.equal(epistemicWarning?.severity, 'warning');
  assert.equal(res.exportBlocked, false);
});

test('ScholarlyGroundingService formats OA full-text excerpts separately from abstract snippets in prompt blocks', () => {
  const grounding = new ScholarlyGroundingService();
  const sources: CredibleSourceRecord[] = [
    {
      id: 'SRC_1',
      title: 'Open Access Study of Kurdish Syntax',
      authors: ['Sina Ahmadi'],
      year: '2023',
      venue: 'Kurdish Studies',
      doi: '10.1007/test-001',
      fullTextExcerpt: 'Morphosyntactic parsing shows 91% accuracy when Sorani compound rules are normalized.',
      isOpenAccessFullText: true,
      provider: 'openalex'
    },
    {
      id: 'SRC_2',
      title: 'Metadata Abstract Reference',
      authors: ['Rebwar Karim'],
      year: '2022',
      venue: 'Zanco Journal',
      abstractSnippet: 'An overview of dialectal variation across Sorani corpora.',
      provider: 'kurdish_journal'
    }
  ];

  const block = grounding.formatSourcesForPrompt(sources);
  assert.ok(block.includes('[OA Full-Text]'));
  assert.ok(block.includes('Morphosyntactic parsing shows 91% accuracy'));
  assert.ok(block.includes('کورتەی بەڵگە'));
});
