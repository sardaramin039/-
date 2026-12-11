import { Router } from 'express';
import { getAutoEvolutionEngine, AdvancedGenerationOptions } from '../services/GeminiAutoEvolutionEngine';
import { GeminiCoreEngine } from '../../lib/gemini/CoreEngine';
import { buildLevelCalibratedBlueprint } from '../../lib/gemini/BlueprintAgent';
import { writeCalibratedSubSection, generateCalibratedConclusion } from '../../lib/gemini/WriterAgent';
import { AdaptiveCitationManager } from '../../lib/gemini/CitationManager';
import { getGeminiClient } from '../services/gemini.service';
import { integrateDraftEvidence } from '../services/draft-evidence-integration.service';
import { apiConfigService } from '../services/api-config.service';
import {
  getWritingFailure,
  getResponseText,
  registerGeminiEvolutionMultimodalRoutes
} from './gemini-evolution-multimodal.routes';
import { registerGeminiAnalyticsRoutes } from './gemini-analytics.routes';
import {
  DEFAULT_GEMINI_PRIMARY_MODEL,
  normalizeGeminiModel,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';

export function createGeminiEvolutionRouter(): Router {
  const router = Router();

  router.get('/key-status', (_req, res) => {
    const rotation = apiConfigService.getRotationStatus();
    res.json({
      success: true,
      configured: rotation.keyCount > 0,
      keyCount: rotation.keyCount,
      rotationMode: rotation.mode,
      nextKeySlot: rotation.nextSlot,
      cooldownCount: rotation.cooldownCount,
      slots: rotation.slots
    });
  });

  router.get('/models', async (_req, res) => {
    try {
      let models: { pro: string; flash: string };
      try {
        const coreEngine = GeminiCoreEngine.getInstance();
        models = await coreEngine.getOptimalModels();
      } catch {
        const engine = getAutoEvolutionEngine();
        models = await engine.discoverLatestModels();
      }
      res.json({ success: true, models });
    } catch (err: any) {
      console.warn('Error discovering latest models:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error discovering models' });
    }
  });

  router.post('/blueprint', async (req, res) => {
    try {
      const { title, level = 'master', discipline = '', targetChapters, targetWordCount, academicControls } = req.body;
      if (!title) {
        res.status(400).json({ success: false, error: 'Title (ناونیشان) پێویستە.' });
        return;
      }
      const blueprint = await buildLevelCalibratedBlueprint(title, level, discipline, targetChapters, targetWordCount, academicControls);
      res.json({ success: true, blueprint });
    } catch (err: any) {
      console.error('Error generating blueprint:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error generating blueprint' });
    }
  });

  router.post('/write-subsection', async (req, res) => {
    try {
      const {
        thesisTitle, level = 'master', discipline, centralThesisThread, lockedTerminology,
        chapterTitle, chapterObjective, chapterOpeningBridge, isFirstSubSectionOfChapter,
        isLastSubSectionOfChapter, chapterClosingSynthesisGoal, sectionTitle,
        axisCentralArgument, axisIntroBridge, isFirstSubSectionOfAxis, subSection,
        previousClosingParagraph = '', cumulativeChapterMemory, nextSubSectionTitle,
        verifiedLibrarySourcesText, cachedContentName, academicControls, citationStyle, initialFootnoteNumber = 0,
        deferEvidenceAudit = false
      } = req.body;

      if (!thesisTitle || !subSection) {
        res.status(400).json({ success: false, error: 'thesisTitle and subSection are required.' });
        return;
      }

      const citationManager = new AdaptiveCitationManager(level, citationStyle, Number(initialFootnoteNumber) || 0);
      const result = await writeCalibratedSubSection({
        thesisTitle, level, discipline, centralThesisThread, lockedTerminology,
        chapterTitle: chapterTitle || '', chapterObjective, chapterOpeningBridge,
        isFirstSubSectionOfChapter, isLastSubSectionOfChapter, chapterClosingSynthesisGoal,
        sectionTitle: sectionTitle || '', axisCentralArgument, axisIntroBridge,
        isFirstSubSectionOfAxis, subSection, previousClosingParagraph, cumulativeChapterMemory,
        nextSubSectionTitle, verifiedLibrarySourcesText, cachedContentName,
        academicControls, citationStyle, citationManager
      });
      if (!result.fullSubSectionMarkdown.trim()) {
        throw new Error('Gemini بەتاڵ وەڵامی دایەوە؛ تکایە کلیلی سێرڤەر و دۆخی Gemini بپشکنە.');
      }

      const evidence = deferEvidenceAudit ? null : await integrateDraftEvidence({
        topic: [thesisTitle, chapterTitle, sectionTitle, subSection.title, discipline].filter(Boolean).join(' | '),
        draftMarkdown: result.fullSubSectionMarkdown,
        citationStyle,
        initialFootnoteNumber: Number(initialFootnoteNumber) || 0,
        customSourcesOnly: academicControls?.customSourcesEnabled === true,
        customSourcesText: String(academicControls?.customSourcesList || '')
      });
      const integratedResult = evidence ? {
        ...result,
        fullSubSectionMarkdown: evidence.markdown,
        evidenceReport: evidence.report
      } : result;
      const bibliography = [
        citationManager.buildBibliographySection(),
        evidence?.bibliographyMarkdown || ''
      ].filter(Boolean).join('\n\n');
      const text = integratedResult.fullSubSectionMarkdown;
      res.json({
        success: true,
        result: integratedResult,
        evidenceReport: evidence?.report,
        bibliography,
        text,
        content: text,
        delta: text
      });
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      console.error(`[Gemini write-subsection] ${failure.code} (${failure.status})`);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  router.post('/stream-subsection', async (req, res) => {
    try {
      const {
        thesisTitle, level = 'master', discipline, centralThesisThread, lockedTerminology,
        chapterTitle, chapterObjective, chapterOpeningBridge, isFirstSubSectionOfChapter,
        isLastSubSectionOfChapter, chapterClosingSynthesisGoal, sectionTitle,
        axisCentralArgument, axisIntroBridge, isFirstSubSectionOfAxis, subSection,
        previousClosingParagraph = '', cumulativeChapterMemory, nextSubSectionTitle,
        verifiedLibrarySourcesText, cachedContentName, academicControls, citationStyle, initialFootnoteNumber = 0,
        deferEvidenceAudit = false
      } = req.body;

      if (!thesisTitle || !subSection) {
        res.status(400).json({ success: false, error: 'thesisTitle and subSection are required.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();
      const sendEvent = (event: unknown): void => {
        if (!res.destroyed && !res.writableEnded) {
          res.write(`data: ${JSON.stringify(event)}\n\n`);
        }
      };

      sendEvent({ status: 'started', message: 'دەستکرا بە نووسینی لقی ئەکادیمی...' });

      const citationManager = new AdaptiveCitationManager(level, citationStyle, Number(initialFootnoteNumber) || 0);
      const result = await writeCalibratedSubSection({
        thesisTitle, level, discipline, centralThesisThread, lockedTerminology,
        chapterTitle: chapterTitle || '', chapterObjective, chapterOpeningBridge,
        isFirstSubSectionOfChapter, isLastSubSectionOfChapter, chapterClosingSynthesisGoal,
        sectionTitle: sectionTitle || '', axisCentralArgument, axisIntroBridge,
        isFirstSubSectionOfAxis, subSection, previousClosingParagraph, cumulativeChapterMemory,
        nextSubSectionTitle, verifiedLibrarySourcesText, cachedContentName,
        academicControls, citationStyle, citationManager,
        onLiveProgress: (liveMarkdown, liveWordCount, statusStep) => {
          sendEvent({ status: 'chunk', markdown: liveMarkdown, wordCount: liveWordCount, step: statusStep });
        }
      });
      if (!result.fullSubSectionMarkdown.trim()) {
        throw new Error('Gemini بەتاڵ وەڵامی دایەوە؛ تکایە کلیلی سێرڤەر و دۆخی Gemini بپشکنە.');
      }

      const evidence = deferEvidenceAudit ? null : await integrateDraftEvidence({
        topic: [thesisTitle, chapterTitle, sectionTitle, subSection.title, discipline].filter(Boolean).join(' | '),
        draftMarkdown: result.fullSubSectionMarkdown,
        citationStyle,
        initialFootnoteNumber: Number(initialFootnoteNumber) || 0,
        customSourcesOnly: academicControls?.customSourcesEnabled === true,
        customSourcesText: String(academicControls?.customSourcesList || '')
      });
      const integratedResult = evidence ? {
        ...result,
        fullSubSectionMarkdown: evidence.markdown,
        evidenceReport: evidence.report
      } : result;
      const bibliography = [
        citationManager.buildBibliographySection(),
        evidence?.bibliographyMarkdown || ''
      ].filter(Boolean).join('\n\n');
      const text = integratedResult.fullSubSectionMarkdown;
      sendEvent({
        status: 'completed',
        success: true,
        result: integratedResult,
        evidenceReport: evidence?.report,
        bibliography,
        text,
        content: text,
        delta: text
      });
      if (!res.destroyed && !res.writableEnded) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      console.error(`[Gemini stream-subsection] ${failure.code} (${failure.status})`);
      if (!res.headersSent) {
        res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
      } else if (!res.destroyed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ status: 'error', code: failure.code, error: failure.message })}\n\n`);
        res.write(`data: ${JSON.stringify({ status: 'failed', code: failure.code })}\n\n`);
        res.end();
      }
    }
  });

  router.post('/verify-draft', async (req, res) => {
    const body = req.body ?? {};
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const draftMarkdown = typeof body.draftMarkdown === 'string' ? body.draftMarkdown : '';
    const citationStyle = typeof body.citationStyle === 'string' ? body.citationStyle.slice(0, 64) : '';

    if (!topic || topic.length > 500 || !draftMarkdown.trim() || draftMarkdown.length > 100_000) {
      res.status(400).json({
        success: false,
        code: 'INVALID_DRAFT_EVIDENCE_REQUEST',
        error: 'ناونیشانی بابەت یان دەقی نووسراو بەتاڵە یان لە سنووری ڕێگەپێدراو دەرچووە.'
      });
      return;
    }

    try {
      const evidence = await integrateDraftEvidence({
        topic,
        draftMarkdown,
        citationStyle,
        initialFootnoteNumber: Number.isInteger(body.initialFootnoteNumber)
          ? Math.max(0, Math.min(100_000, body.initialFootnoteNumber))
          : 0,
        customSourcesOnly: body.customSourcesOnly === true,
        customSourcesText: typeof body.customSourcesText === 'string'
          ? body.customSourcesText.slice(0, 20_000)
          : ''
      });
      res.json({
        success: true,
        markdown: evidence.markdown,
        bibliographyMarkdown: evidence.bibliographyMarkdown,
        evidenceReport: evidence.report
      });
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  router.post('/conclusion', async (req, res) => {
    try {
      const { title, level = 'master', allFindings = [], discipline = '' } = req.body;
      if (!title) {
        res.status(400).json({ success: false, error: 'Title is required.' });
        return;
      }
      const text = await generateCalibratedConclusion(title, level, allFindings, discipline);
      res.json({ success: true, text });
    } catch (err: any) {
      console.error('Error generating conclusion:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error generating conclusion' });
    }
  });

  router.post('/smart-generate', async (req, res) => {
    try {
      const {
        taskType = 'deep_academic_reasoning', systemInstruction, prompt, responseSchema,
        enableThinking = true, thinkingBudgetTokens = 8192, maxOutputTokens = 8192,
        enableGoogleSearchGrounding = false, cachedContextName, temperature, model
      } = req.body as AdvancedGenerationOptions;

      if (!prompt) {
        res.status(400).json({ success: false, error: 'دەقی داواکراو (prompt) پێویستە.' });
        return;
      }

      try {
        const coreEngine = GeminiCoreEngine.getInstance();
        const mode = enableGoogleSearchGrounding || (taskType as string) === 'grounded_fact_checking'
          ? 'search_grounded'
          : (taskType as string) === 'fast_formatting' || (taskType as string) === 'fast_critic'
          ? 'fast_critic'
          : 'deep_thinking';

        const result = await coreEngine.generate({
          mode, systemInstruction: systemInstruction || '', prompt, responseSchema,
          temperature, thinkingBudget: thinkingBudgetTokens, maxOutputTokens, model
        });

        const text = getResponseText(result);
        if (!text.trim()) throw new Error('Gemini بەتاڵ وەڵامی دایەوە؛ هیچ دەقێک وەرنەگیرا.');
        res.json({ success: true, result, text, content: text, delta: text });
        return;
      } catch {
        console.warn('GeminiCoreEngine failed; trying the configured server-side Gemini client pool.');
        const engine = getAutoEvolutionEngine();
        const result = await engine.executeSmartGeneration({
          taskType, systemInstruction: systemInstruction || '', prompt, responseSchema,
          enableThinking, thinkingBudgetTokens, enableGoogleSearchGrounding,
          cachedContextName, temperature, maxOutputTokens, model
        });
        const text = getResponseText(result);
        if (!text.trim()) throw new Error('Gemini بەتاڵ وەڵامی دایەوە؛ هیچ دەقێک وەرنەگیرا.');
        res.json({ success: true, result, text, content: text, delta: text });
      }
    } catch (err: any) {
      const failure = getWritingFailure(err);
      console.error(`[Gemini smart-generate] ${failure.code} (${failure.status})`);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  router.post('/context-cache', async (req, res) => {
    try {
      const { cacheTitle, systemInstruction, largeReferenceTexts, ttlSeconds = 3600 } = req.body;
      if (!cacheTitle || !Array.isArray(largeReferenceTexts) || largeReferenceTexts.length === 0) {
        res.status(400).json({ success: false, error: 'ناونیشانی کاش و دەقی سەرچاوەکان پێویستن.' });
        return;
      }

      const engine = getAutoEvolutionEngine();
      const cacheName = await engine.createAcademicContextCache(
        cacheTitle, systemInstruction || '', largeReferenceTexts, ttlSeconds
      );

      res.json({ success: true, cacheName });
    } catch (err: any) {
      console.error('Context cache creation error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Error creating context cache' });
    }
  });

  router.post('/generate', async (req, res) => {
    try {
      const {
        prompt,
        systemInstruction = '',
        model = DEFAULT_GEMINI_PRIMARY_MODEL,
        temperature,
        thinkingTokens = 0,
        maxOutputTokens = 8192
      } = req.body ?? {};

      if (typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ success: false, error: 'دەقی داواکراو (prompt) پێویستە.' });
        return;
      }

      const safeModel = normalizeGeminiModel(String(model || ''));
      try {
        const coreEngine = GeminiCoreEngine.getInstance();
        const result = await coreEngine.generate({
          mode: Number(thinkingTokens) > 0 ? 'deep_thinking' : 'fast_critic',
          model: safeModel,
          systemInstruction: String(systemInstruction || ''),
          prompt,
          temperature: temperature !== undefined ? Number(temperature) : undefined,
          thinkingBudget: Number(thinkingTokens) > 0 ? Number(thinkingTokens) : undefined,
          maxOutputTokens: Number(maxOutputTokens) || 8192
        });
        const text = getResponseText(result);
        if (!text.trim()) throw new Error('Gemini بەتاڵ وەڵامی دایەوە.');
        res.json({ success: true, text, content: text, result: text });
        return;
      } catch {
        const ai = getGeminiClient();
        const rawConfig: Record<string, unknown> = {
          maxOutputTokens: Number(maxOutputTokens) || 8192
        };
        if (systemInstruction) rawConfig['systemInstruction'] = String(systemInstruction);
        if (temperature !== undefined && Number.isFinite(Number(temperature))) {
          rawConfig['temperature'] = Number(temperature);
        }
        if (Number(thinkingTokens) > 0) {
          rawConfig['thinkingConfig'] = { thinkingBudget: Number(thinkingTokens) };
        }
        const config = sanitizeGeminiConfigForModel(safeModel, rawConfig);
        const response = await ai.models.generateContent({
          model: safeModel,
          contents: prompt,
          config
        });
        const text = response.text?.trim() || '';
        if (!text) throw new Error('Gemini بەتاڵ وەڵامی دایەوە.');
        res.json({ success: true, text, content: text, result: text });
      }
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      console.error(`[Gemini generate] ${failure.code} (${failure.status})`);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  router.post('/stream', async (req, res) => {
    try {
      const { prompt, systemInstruction = '', model = DEFAULT_GEMINI_PRIMARY_MODEL } = req.body ?? {};
      if (typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ success: false, error: 'دەقی داواکراو پێویستە.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      const targetModel = normalizeGeminiModel(String(model || ''));
      let hasEmittedChunk = false;
      try {
        const coreEngine = GeminiCoreEngine.getInstance();
        await coreEngine.generateStream(
          {
            mode: 'fast_critic',
            model: targetModel,
            systemInstruction: String(systemInstruction || ''),
            prompt
          },
          {
            onTextChunk: (delta) => {
              if (delta && !res.destroyed && !res.writableEnded) {
                hasEmittedChunk = true;
                res.write(`data: ${JSON.stringify({ text: delta })}\n\n`);
              }
            }
          }
        );
      } catch (streamErr) {
        if (hasEmittedChunk) throw streamErr;
        const ai = getGeminiClient();
        const config = sanitizeGeminiConfigForModel(
          targetModel,
          systemInstruction ? { systemInstruction: String(systemInstruction) } : undefined
        );
        const responseStream = await ai.models.generateContentStream({
          model: targetModel,
          contents: prompt,
          config
        });
        for await (const chunk of responseStream) {
          if (chunk.text && !res.destroyed && !res.writableEnded) {
            res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
          }
        }
      }

      if (!res.destroyed && !res.writableEnded) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      console.error('Gemini stream error:', failure.code, failure.message);
      if (!res.headersSent) {
        res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
      } else if (!res.destroyed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: failure.message })}\n\n`);
        res.end();
      }
    }
  });

  registerGeminiEvolutionMultimodalRoutes(router);
  registerGeminiAnalyticsRoutes(router);

  return router;
}
