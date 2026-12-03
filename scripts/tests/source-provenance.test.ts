import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AdaptiveCitationManager, type SourceItem } from '../../src/app/services/AdaptiveCitationManager.ts';
import { CitationVerificationTrackerService } from '../../src/app/services/citation-verification-tracker.service.ts';

const source: SourceItem = {
  id: 'SRC-CANDIDATE',
  author: 'Jane Researcher',
  year: '2024',
  title: 'An Academic Study',
  publisherOrLocation: 'Journal of Applied Research',
  language: 'en',
  verificationOrigin: 'google_search_grounded'
};

test('tracker starts empty and does not seed fake verified references', () => {
  const tracker = new CitationVerificationTrackerService();
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verificationProgress(), 0);
  assert.equal(tracker.qualityMetrics().qualityScore, 0);
});

test('metadata-only recordVerification calls are downgraded to candidates', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordVerification(source);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 1);
  assert.equal(tracker.citationCandidates()[0]?.status, 'needs_verification');
  assert.equal(tracker.verificationProgress(), 0);
});

test('only a full-text verification receipt with citation eligibility enters verified citations', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordVerification({
    ...source,
    verificationStatus: 'full_text_verified',
    citationEligible: true,
    verificationReceiptId: 'evidence-receipt-001'
  });
  assert.equal(tracker.verifiedCitations().length, 1);
  assert.equal(tracker.verifiedCitations()[0]?.verificationReceiptId, 'evidence-receipt-001');
  assert.equal(tracker.verifiedCitations()[0]?.citationEligible, true);
  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verificationProgress(), 100);
});

test('promoting a candidate to fully verified does not double-count the verification attempt', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordCandidate(source);
  tracker.recordVerification({
    ...source,
    verificationStatus: 'full_text_verified',
    citationEligible: true,
    verificationReceiptId: 'evidence-receipt-promoted'
  });

  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verifiedCitations().length, 1);
  assert.equal(tracker.totalAttemptedCount(), 1);
  assert.equal(tracker.verificationProgress(), 100);
});

test('manually supplied alternative resolves the warning but is not falsely marked verified', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordRejection({
    id: 'rejection-001',
    author: 'Unknown Author',
    year: '2020',
    title: 'Missing Record',
    publisherOrLocation: 'Unknown Publisher',
    language: 'en'
  }, 'No provider match', 'missing_record');

  const result = tracker.resolveRejectionWithAlternative('rejection-001', {
    author: 'Jane Researcher',
    year: '2021',
    title: 'A Manually Supplied Academic Reference',
    publisherOrLocation: 'University Press',
    language: 'en'
  });

  assert.equal(result.success, true);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 1);
  assert.equal(tracker.citationCandidates()[0]?.verificationOrigin, 'user_supplied_unverified');
  assert.equal(tracker.rejectedCitations()[0]?.resolved, true);
  assert.equal(tracker.rejectedCitations()[0]?.alternativeProvided?.status, 'needs_verification');
});

test('AdaptiveCitationManager preserves an explicit warning instead of formatting an unverified source', () => {
  const tracker = new CitationVerificationTrackerService();
  const manager = new AdaptiveCitationManager('phd', tracker);
  const result = manager.registerAndFormatCitations(
    'Claim supported by {{CITE:SRC-CANDIDATE}}.',
    [source]
  );

  assert.ok(result.cleanMarkdown.includes('[پێویستی بە پشتڕاستکردنەوەی سەرچاوە: SRC-CANDIDATE]'));
  assert.equal(result.footnotesBlock, '');
  assert.equal(manager.getSources().length, 0);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 1);
});

test('AdaptiveCitationManager formats only a source with explicit full-text verification receipt', () => {
  const tracker = new CitationVerificationTrackerService();
  const manager = new AdaptiveCitationManager('phd', tracker);
  const eligible: SourceItem = {
    ...source,
    id: 'SRC-VERIFIED',
    verificationStatus: 'full_text_verified',
    citationEligible: true,
    verificationReceiptId: 'evidence-receipt-002'
  };

  const result = manager.registerAndFormatCitations(
    'Claim supported by {{CITE:SRC-VERIFIED}}.',
    [eligible]
  );

  assert.ok(result.cleanMarkdown.includes('<sup>(١)</sup>'));
  assert.ok(result.footnotesBlock.includes('Jane Researcher'));
  assert.equal(manager.getSources().length, 1);
  assert.equal(tracker.verifiedCitations().length, 1);
  assert.equal(tracker.citationCandidates().length, 0);
});

test('reset clears candidate, rejected, and verified state', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordCandidate(source);
  tracker.reset();
  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.rejectedCitations().length, 0);
  assert.equal(tracker.totalAttemptedCount(), 0);
});

test('WriterAgent does not fabricate source years or promote discovery leads to verified library entries', () => {
  const writer = readFileSync('src/lib/gemini/WriterAgent.ts', 'utf8');
  const core = readFileSync('src/lib/gemini/CoreEngine.ts', 'utf8');

  assert.equal(writer.includes('year: "2024"'), false);
  assert.equal(writer.includes('|| "2024"'), false);
  assert.equal(writer.includes('verificationOrigin: "user_verified_library"'), false);
  assert.equal(writer.includes('verificationStatus: "registry_recorded"'), true);
  assert.equal(writer.includes('citationEligible: false'), true);
  assert.equal(writer.includes('User-supplied reference text — not independently verified'), true);
  assert.equal(core.includes('|| "Academic Press"'), false);
});
