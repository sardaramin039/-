import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ScholarlyGroundingService, type CredibleSourceRecord } from '../../src/app/services/scholarly-grounding.service.ts';
import { AdaptiveCitationManager, type SourceItem } from '../../src/lib/gemini/CitationManager.ts';

const groundedSource: CredibleSourceRecord = {
  id: 'SRC_1',
  title: 'A Grounded Study of Academic Learning',
  authors: ['A. Author'],
  year: '2020',
  venue: 'Journal of Verified Studies',
  provider: 'openalex'
};

const citationSource = (id: string, author: string, title: string, year: string): SourceItem => ({
  id,
  author,
  year,
  title,
  publisherOrLocation: 'Academic Press',
  language: 'en',
  category: 'journal',
  verificationOrigin: 'primary_corpus',
  verificationStatus: 'full_text_verified',
  citationEligible: true,
  verificationReceiptId: `test-receipt-${id}`
});

test('ScholarlyGroundingService preserves unknown citation IDs instead of assigning the first source', () => {
  const service = new ScholarlyGroundingService();
  const result = service.enforceAcademicCitationsAndQuotes(
    'A claim with an unresolved reference {{CITE:SRC_UNKNOWN}}.',
    [groundedSource],
    0,
    'APA7'
  );

  assert.ok(result.finalText.includes('{{CITE:SRC_UNKNOWN}}'));
  assert.equal(result.citedSourcesCount, 0);
  assert.equal(result.unresolvedCitationCount, 1);
  assert.equal(result.verifiedSourcesCount, 0);
  assert.equal(result.sourcesLedger, '');
});

test('ScholarlyGroundingService does not attach retrieved sources to uncited paragraphs', () => {
  const service = new ScholarlyGroundingService();
  const paragraph = 'This long paragraph discusses a general research topic without containing a citation marker or naming a source as evidence. '.repeat(2);
  const result = service.enforceAcademicCitationsAndQuotes(paragraph, [groundedSource], 0, 'APA7');

  assert.equal(result.citedSourcesCount, 0);
  assert.equal(result.footnoteCount, 0);
  assert.equal(result.sourcesLedger, '');
  assert.ok(!result.finalText.includes(groundedSource.title));
  assert.ok(!result.finalText.includes('پەراوێزەکانی ئەم بەشە'));
});

test('ScholarlyGroundingService formats each exact citation occurrence and deduplicates the bibliography', () => {
  const service = new ScholarlyGroundingService();
  const result = service.enforceAcademicCitationsAndQuotes(
    'First claim {{CITE:SRC_1}}. Second claim {{CITE:SRC_1}}.',
    [groundedSource],
    3,
    'APA7'
  );

  assert.ok(result.finalText.includes('[٤]'));
  assert.ok(result.finalText.includes('[٥]'));
  assert.equal(result.lastFootnoteNum, 5);
  assert.equal(result.footnoteCount, 2);
  assert.equal(result.citedSourcesCount, 1);
  assert.equal(result.unresolvedCitationCount, 0);
  assert.equal(result.verifiedSourcesCount, 0);
  assert.equal((result.finalText.match(/A\. Author \(2020\)/g) || []).length, 3);
});

test('CitationManager does not resolve an unknown ID by its trailing number', () => {
  const manager = new AdaptiveCitationManager('master', 'APA7');
  const first = citationSource('SRC_1', 'First Author', 'First Study Title', '2019');
  const second = citationSource('SRC_2', 'Second Author', 'Second Study Title', '2021');
  const result = manager.registerAndFormatCitations(
    'A claim cites {{CITE:UNREGISTERED_2}}.',
    [first, second]
  );

  assert.ok(result.cleanMarkdown.includes('{{CITE:UNREGISTERED_2}}'));
  assert.ok(!result.cleanMarkdown.includes('Second Author'));
  assert.equal(result.footnotesBlock, '');
  assert.equal(result.unresolvedCitationCount, 1);
});

test('CitationManager still resolves exact registered IDs', () => {
  const manager = new AdaptiveCitationManager('master', 'APA7');
  const first = citationSource('SRC_1', 'First Author', 'First Study Title', '2019');
  const second = citationSource('SRC_2', 'Second Author', 'Second Study Title', '2021');
  const result = manager.registerAndFormatCitations(
    'A claim cites {{CITE:SRC_2}}.',
    [first, second]
  );

  assert.ok(result.cleanMarkdown.includes('(Second Author، 2021)'));
  assert.ok(!result.cleanMarkdown.includes('{{CITE:SRC_2}}'));
  assert.equal(result.unresolvedCitationCount, 0);
});
