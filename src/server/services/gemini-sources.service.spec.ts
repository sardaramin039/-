import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GoogleGenAI } from '@google/genai';
import { GeminiSourcesService } from './gemini-sources.service';
import { academicSearchService } from '../../services/academic-search.service';

const originalGeminiKey = process.env['GEMINI_API_KEY'];

afterEach(() => {
  vi.restoreAllMocks();
  if (originalGeminiKey === undefined) delete process.env['GEMINI_API_KEY'];
  else process.env['GEMINI_API_KEY'] = originalGeminiKey;
});

describe('GeminiSourcesService reference integrity', () => {
  it('uses free academic indexes when no Gemini key is configured', async () => {
    delete process.env['GEMINI_API_KEY'];
    vi.spyOn(academicSearchService, 'searchAll').mockResolvedValueOnce([{
      id: 'OA-1',
      title: 'Social Learning Foundations',
      authors: ['Albert Bandura'],
      publicationYear: 1977,
      source: 'openalex',
      doi: '10.1000/social-learning',
      url: 'https://openalex.org/W1'
    }]);
    const service = new GeminiSourcesService();
    const result = await service.discoverAcademicSources({
      query: 'social learning theory',
      discipline: 'education',
      limit: 3
    });
    expect(result.provider).toBe('Free academic indexes');
    expect(result.discoveredSources).toHaveLength(1);
  });

  it('rejects LLM reference metadata not present in raw input', async () => {
    process.env['GEMINI_API_KEY'] = 'AIzaSyDummyKeyForUnitTestingOnly1234567890';
    const fakeAi = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            sortedReferences: [
              {
                title: 'Real Study',
                authors: ['Researcher'],
                year: 2025,
                journalOrPublisher: 'Example Journal',
                sourceType: 'journal',
                citationAPA: 'Fabricated APA citation',
                citationHarvard: 'Fabricated Harvard citation',
                citationMLA: 'Fabricated MLA citation'
              },
              {
                title: 'Fabricated Study',
                authors: ['Invented Author'],
                year: 2026,
                journalOrPublisher: 'Invented Journal',
                sourceType: 'journal',
                doi: '10.9999/fake'
              }
            ]
          })
        })
      }
    } as unknown as GoogleGenAI;

    const service = new GeminiSourcesService(() => fakeAi);
    const result = await service.organizeAndFormatReferences({
      topic: 'topic',
      rawReferences: 'Real Study; Researcher; 2025; Example Journal',
      citationStyle: 'apa'
    });

    expect(result.sortedReferences).toHaveLength(1);
    expect(result.sortedReferences[0]?.title).toBe('Real Study');
    expect(result.sortedReferences[0]?.verificationStatus).toBe('retrieved-not-verified');
    expect(result.sortedReferences[0]?.citationAPA).toBe(
      'Researcher (2025). Real Study. Example Journal.'
    );
    expect(result.curatedBibliography).toContain('Real Study');
    expect(result.curatedBibliography).not.toContain('Fabricated Study');
    expect(result.curatedBibliography).not.toContain('10.9999/fake');
  });

  it('does not create references when raw input is empty', async () => {
    const service = new GeminiSourcesService();
    const result = await service.organizeAndFormatReferences({
      topic: 'topic',
      rawReferences: ''
    });

    expect(result.sortedReferences).toEqual([]);
    expect(result.curatedBibliography).toBe('');
    expect(result.provider).toBe('No-Language-Model');
  });

  it('formats raw references deterministically when Gemini key is absent', async () => {
    delete process.env['GEMINI_API_KEY'];
    const service = new GeminiSourcesService();

    const result = await service.organizeAndFormatReferences({
      topic: 'topic',
      rawReferences: 'Social Learning; Albert Bandura; 1977; Prentice-Hall',
      citationStyle: 'apa'
    });

    expect(result.provider).toBe('Free deterministic formatter');
    expect(result.sortedReferences).toHaveLength(1);
    expect(result.sortedReferences[0]?.title).toBe('Social Learning');
    expect(result.sortedReferences[0]?.authors).toEqual(['Albert Bandura']);
    expect(result.sortedReferences[0]?.year).toBe('1977');
    expect(result.curatedBibliography).toContain('Social Learning');
  });

  it('extracts grounded URLs from Gemini Google Search Grounding', async () => {
    process.env['GEMINI_API_KEY'] = 'AIzaSyDummyKeyForUnitTestingOnly1234567890';
    vi.spyOn(academicSearchService, 'searchAll').mockResolvedValueOnce([]);
    const fakeAi = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            thematicSummary: 'پوختەی زانستی بە Gemini',
            suggestedKeywords: ['learning', 'education']
          }),
          candidates: [{
            groundingMetadata: {
              groundingChunks: [
                { web: { title: 'Verified Study Candidate', uri: 'https://doi.org/10.1000/example' } },
                { web: { title: 'Second Study Candidate', uri: 'https://openalex.org/W123456' } }
              ]
            }
          }]
        })
      }
    } as unknown as GoogleGenAI;

    const service = new GeminiSourcesService(() => fakeAi);
    const result = await service.discoverAcademicSources({
      query: 'social learning theory',
      discipline: 'education',
      limit: 5
    });

    expect(result.provider).toBe('Google Gemini Search Grounding');
    expect(result.discoveredSources.some(s => s.doi === '10.1000/example')).toBe(true);
    expect(result.discoveredSources.some(s => s.openAlexId === 'W123456')).toBe(true);
    expect(result.thematicSummary).toBe('پوختەی زانستی بە Gemini');
  });

  it('builds the in-text citation guide only from validated references', async () => {
    process.env['GEMINI_API_KEY'] = 'AIzaSyDummyKeyForUnitTestingOnly1234567890';
    const fakeAi = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            sortedReferences: [{
              title: 'Social Learning',
              authors: ['Albert Bandura', 'Richard H. Walters'],
              year: 1977,
              journalOrPublisher: 'Prentice-Hall',
              sourceType: 'book'
            }]
          })
        })
      }
    } as unknown as GoogleGenAI;

    const service = new GeminiSourcesService(() => fakeAi);
    const result = await service.organizeAndFormatReferences({
      topic: 'social learning',
      rawReferences: 'Social Learning; Albert Bandura; Richard H. Walters; 1977; Prentice-Hall',
      citationStyle: 'apa'
    });

    expect(result.inTextCitationGuide).toBe(
      '- Social Learning: (Bandura & Walters, 1977)'
    );
  });
});
