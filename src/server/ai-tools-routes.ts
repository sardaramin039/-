import { Router, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { buildUserPromptForTool } from './ai-tools-prompts';
import { centralizedPromptsManager, AcademicToneVariant } from './prompts/centralized-prompts-manager';
import { apiConfigService } from './services/api-config.service';
import { generateDynamicAcademicFallback } from './services/dynamic-academic-fallback.service';
import { academicSearchService } from '../services/academic-search.service';
import { resolveDoi, lookupIsbn, lookupIssn } from '../helpers/extended-academic-tools';
import {
  fetchSemanticScholar,
  fetchPubMed,
  fetchOpenLibrary,
  fetchInternetArchive,
  fetchDOAJ,
  fetchWorldCat,
  fetchEuropeana,
  fetchLibraryOfCongress
} from '../helpers/academic-integrations';
import { z } from 'zod';

const executeSchema = z.object({
  toolId: z.string().trim().min(1).max(120),
  inputText: z.string().trim().min(1).max(250_000),
  options: z.object({
    toneVariant: z.enum(['formal_academic', 'critical', 'analytical', 'persuasive']).optional(),
    provider: z.enum(['auto', 'gemini']).optional(),
    model: z.string().trim().min(1).max(120).optional(),
    discipline: z.string().trim().max(120).optional(),
    academicLevel: z.string().trim().max(120).optional(),
    style: z.string().trim().max(40).optional(),
    tone: z.string().trim().max(80).optional(),
    language: z.string().trim().max(80).optional(),
  }).optional(),
}).strict();

function resolveGeminiModel(requestedModel: string | undefined): string {
  const config = apiConfigService.getProviderConfig('gemini');
  const model = requestedModel?.trim();
  if (model && config.supportedModels.includes(model)) {
    return model;
  }
  return config.defaultModel;
}

async function executeDirectIntegration(toolId: string, inputText: string): Promise<unknown | null> {
  const query = inputText.trim();

  switch (toolId) {
    case 'openalex_api':
      return {
        integration: 'openalex',
        records: await academicSearchService.searchOpenAlex(query, 10),
        verificationStatus: 'retrieved-not-verified'
      };
    case 'crossref_api':
      return {
        integration: 'crossref',
        records: await academicSearchService.searchCrossRef(query, 10),
        verificationStatus: 'retrieved-not-verified'
      };
    case 'google_books_api':
      return {
        integration: 'googlebooks',
        records: await academicSearchService.searchGoogleBooks(query, 10),
        verificationStatus: 'retrieved-not-verified'
      };
    case 'doi_resolver':
      return await resolveDoi(query);
    case 'isbn_lookup':
      return await lookupIsbn(query);
    case 'issn_lookup':
      return await lookupIssn(query);
    case 'semantic_scholar_api':
      return { integration: 'semantic-scholar', records: await fetchSemanticScholar(query), verificationStatus: 'retrieved-not-verified' };
    case 'pubmed_api':
      return { integration: 'pubmed', records: await fetchPubMed(query), verificationStatus: 'retrieved-not-verified' };
    case 'open_library_api':
      return { integration: 'open-library', records: await fetchOpenLibrary(query), verificationStatus: 'retrieved-not-verified' };
    case 'internet_archive_api':
      return { integration: 'internet-archive', records: await fetchInternetArchive(query), verificationStatus: 'retrieved-not-verified' };
    case 'doaj_api':
      return { integration: 'doaj', records: await fetchDOAJ(query), verificationStatus: 'retrieved-not-verified' };
    case 'worldcat_api':
      return { integration: 'worldcat', records: await fetchWorldCat(query), verificationStatus: 'retrieved-not-verified' };
    case 'europeana_api':
      return { integration: 'europeana', records: await fetchEuropeana(query), verificationStatus: 'retrieved-not-verified' };
    case 'loc_api':
      return { integration: 'library-of-congress', records: await fetchLibraryOfCongress(query), verificationStatus: 'retrieved-not-verified' };
    default:
      return null;
  }
}

export function createAiToolsRouter(getGeminiClient: () => GoogleGenAI): Router {
  const router = Router();

  router.post('/execute', async (req: Request, res: Response) => {
    const startTime = Date.now();
    let selectedVariant: AcademicToneVariant = 'formal_academic';

    try {
      const parsed = executeSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'داتای ناردراو بۆ ئامرازەکە دروست نییە.',
          details: parsed.error.issues.map((issue) => ({
            field: issue.path.join('.'),
            message: issue.message,
          })),
        });
        return;
      }

      const { toolId, inputText, options } = parsed.data;
      const requestedVariant = options?.toneVariant as AcademicToneVariant | undefined;
      const { systemPrompt, variantUsed } = centralizedPromptsManager.getSystemPrompt(toolId, requestedVariant);
      selectedVariant = variantUsed;

      const directIntegration = await executeDirectIntegration(toolId, inputText);
      if (directIntegration !== null) {
        centralizedPromptsManager.recordABMetric(selectedVariant, Date.now() - startTime, true);
        res.json({
          success: true,
          toolId,
          variantUsed: selectedVariant,
          output: JSON.stringify(directIntegration),
          integrationMode: 'direct',
          sourceVerificationStatus: 'retrieved-not-verified'
        });
        return;
      }

      const userPrompt = buildUserPromptForTool(toolId, inputText, options);
      const client = getGeminiClient();
      const response = await client.models.generateContent({
        model: resolveGeminiModel(options?.model),
        contents: userPrompt,
        config: {
          systemInstruction: systemPrompt,
          temperature: 0.3,
        }
      });
      const outputText = response.text || 'هیچ وەڵامێک بەرهەم نەهات.';

      centralizedPromptsManager.recordABMetric(selectedVariant, Date.now() - startTime, true);

      res.json({
        success: true,
        toolId,
        variantUsed: selectedVariant,
        provider: 'gemini',
        output: outputText
      });

    } catch (err: unknown) {
      centralizedPromptsManager.recordABMetric(selectedVariant, Date.now() - startTime, false);
      console.warn('AI Tools execution error (triggering dynamic academic fallback):', err);

      const { toolId, inputText, options } = req.body || {};
      const fallbackOutput = generateDynamicAcademicFallback({
        toolId,
        inputText,
        discipline: options?.discipline,
        academicLevel: options?.academicLevel
      });

      res.status(503).json({
        success: false,
        status: 'degraded',
        toolId,
        variantUsed: selectedVariant,
        output: fallbackOutput,
        isFallback: true,
        degraded: true,
        providerStatus: 'unavailable'
      });
    }
  });

  return router;
}
