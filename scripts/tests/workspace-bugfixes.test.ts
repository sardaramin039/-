import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Injector, runInInjectionContext } from '@angular/core';
import { WorkspaceStoreService } from '../../src/app/services/workspace-store.service.ts';
import { WorkspaceWritingService } from '../../src/app/services/workspace-writing.service.ts';
import { WorkspaceWorkflowService } from '../../src/app/services/workspace-workflow.service.ts';
import { AcademicOutlineArchitectService } from '../../src/app/services/academic-outline-architect.service.ts';
import { AcademicPublishingExportService } from '../../src/app/services/academic-publishing-export.service.ts';
import { TerminologyGlossaryService } from '../../src/app/services/terminology-glossary.service.ts';
import { SourceRagPipelineService } from '../../src/app/services/source-rag-pipeline.service.ts';
import { UnifiedWritingGatewayService } from '../../src/app/services/unified-writing-gateway.service.ts';
import { ChapterMemoryGuardService } from '../../src/app/services/chapter-memory-guard.service.ts';
import { AppWorkspaceHelpersService } from '../../src/app/services/app-workspace-helpers.service.ts';
import { CloudWorkspaceSyncService } from '../../src/app/services/cloud-workspace-sync.service.ts';
import { EditorialCritiqueLoopService } from '../../src/app/services/editorial-critique-loop.service.ts';
import { ScholarlyGroundingService } from '../../src/app/services/scholarly-grounding.service.ts';
import { ChapterRevisionHistoryService } from '../../src/app/services/chapter-revision-history.service.ts';
import { ManuscriptJobQueueService } from '../../src/app/services/manuscript-job-queue.service.ts';
import { selectDisciplineTemplates, GENERAL_ACADEMIC_TEMPLATES } from '../../src/app/services/academic-discipline-templates.ts';

function createStore(): WorkspaceStoreService {
  const injector = Injector.create({
    providers: [
      { provide: TerminologyGlossaryService, useValue: { entries: () => [], formatLockedForPrompt: () => [], autoExtractAndMerge: () => 0 } },
      { provide: AcademicPublishingExportService, useValue: { runPublicationReadinessAudit: () => ({ writtenPartsCount: 0, totalPartsCount: 0, actualWordCount: 0, uniqueSourcesCount: 0, passedCount: 0, totalChecks: 7, lockedTermsCount: 0, readyForSubmission: false, checks: [] }) } },
      { provide: WorkspaceStoreService, useClass: WorkspaceStoreService }
    ]
  });
  return injector.get(WorkspaceStoreService);
}

test('WorkspaceStoreService default subject is present in subjectsList and legacy value normalizes cleanly', () => {
  const store = createStore();
  assert.ok(store.subjectsList.includes(store.subject()), `Default subject "${store.subject()}" must be a valid option in subjectsList`);

  store.currentProjectId.set('proj_legacy');
  const restored = store.restoreLastBookFromArchive([{
    id: 'proj_legacy',
    title: 'تاقیکردنەوەی کوردی',
    subject: 'ئەدەبی',
    writingType: 'ماستەرنامە',
    academicLevel: 'ماستەر',
    targetPages: 25,
    parts: [{ id: 1, title: 'بەشی یەکەم', targetPages: 5, targetWords: 1500, content: 'دەق', summary: '', wordCount: 1, status: 'completed' }],
    updatedAt: '2026-12-08'
  }]);
  assert.equal(restored, true);
  assert.equal(store.subject(), 'ئەدەب و ڕەخنەی ئەدەبی');
  assert.equal(store.activeWindow(), 'window2');
});

test('WorkspaceStoreService startNewBookProject resets project toggles, modal state, and busy flags completely', () => {
  const store = createStore();
  store.projectTitle.set('تێزی کۆن');
  store.customSubject.set('بابەتی تایبەت');
  store.customSourcesMode.set(true);
  store.customSourcesText.set('سەرچاوە');
  store.customOutlineMode.set(true);
  store.customOutlineText.set('بەشی ١');
  store.comparisonMode.set(true);
  store.compareText1.set('دەقی ١');
  store.toolOutputText.set('ئەنجام');
  store.parts.set([{ id: 1, title: 'بەش', targetPages: 5, targetWords: 1500, content: 'abc', summary: '', wordCount: 1, status: 'completed' }]);
  store.inspectedPart.set(store.parts()[0]);

  store.startNewBookProject();
  assert.equal(store.projectTitle(), '');
  assert.equal(store.customSubject(), '');
  assert.equal(store.customSourcesMode(), false);
  assert.equal(store.customSourcesText(), '');
  assert.equal(store.customOutlineMode(), false);
  assert.equal(store.customOutlineText(), '');
  assert.equal(store.comparisonMode(), false);
  assert.equal(store.toolOutputText(), '');
  assert.equal(store.inspectedPart(), null);
  assert.equal(store.parts().length, 0);
  assert.equal(store.activeWindow(), 'window1');
});

test('WorkspaceStoreService movePartOrder & removePartManual block concurrent mutation during active writing and re-sync inspectedPart safely', () => {
  const store = createStore();
  store.parts.set([
    { id: 1, title: 'بەشی یەکەم', targetPages: 5, targetWords: 1500, content: '', summary: '', wordCount: 0, status: 'pending' },
    { id: 2, title: 'بەشی دووەم', targetPages: 5, targetWords: 1500, content: '', summary: '', wordCount: 0, status: 'pending' }
  ]);
  store.inspectedPart.set(store.parts()[0]);
  store.activeWritingPartId.set(1);

  store.movePartOrder(0, 1);
  assert.equal(store.parts()[0].title, 'بەشی یەکەم', 'Must block reorder while writing');
  store.removePartManual(0);
  assert.equal(store.parts().length, 2, 'Must block deletion while writing');

  store.activeWritingPartId.set(null);
  store.movePartOrder(0, 1);
  assert.equal(store.parts()[0].title, 'بەشی دووەم');
  assert.equal(store.inspectedPart()?.id, 2, 'inspectedPart ID must follow moved part cleanly');

  store.removePartManual(1);
  assert.equal(store.parts().length, 1);
  assert.equal(store.inspectedPart(), null, 'Deleting inspected part must close modal cleanly');
});

test('All non-generic subjects in subjectsList resolve to dedicated discipline templates', () => {
  const store = createStore();
  for (const subject of store.subjectsList) {
    if (subject === 'هتد') continue;
    const templates = selectDisciplineTemplates(subject);
    assert.notDeepEqual(templates, GENERAL_ACADEMIC_TEMPLATES, `Subject "${subject}" must use a dedicated template`);
  }
});

test('AcademicOutlineArchitectService parses fenced JSON, matches by ID, and deduplicates identical subBranches', () => {
  const architect = new AcademicOutlineArchitectService();
  const base = architect.buildStructuredInitialParts({
    projectTitle: 'ئاسایشی ئاو لە هەرێمی کوردستان',
    subject: 'جوگرافیا و ژینگەناسی',
    writingType: 'ماستەرنامە',
    academicLevel: 'ماستەر',
    researchMethod: 'میتۆدی شیکاری',
    totalPages: 20,
    count: 2,
    customOutlineMode: false,
    customOutlineText: ''
  });

  const fenced = [
    '```json',
    JSON.stringify({
      parts: [
        { id: 2, title: 'بەشی دووەم: ستراتیژیی بەڕێوەبردنی سەرچاوە ئاوییەکان', axisTitle: 'پلاندانانی هەرێمی', subBranches: ['٢.١ حەوزەی زێی گەورە', '٢.١ حەوزەی زێی گەورە', '٢.٣ ئاوەڕۆ و ئاودێری'] },
        { id: 1, title: 'بەشی یەکەم: دەروازەی جوگرافی و هایدرۆلۆژی', axisTitle: 'تایبەتمەندیی ئاووهەوا', subBranches: ['١.١ کێشەی کەمئاوی', '١.٢ بارانبارین و بەفراو', '١.٣ میتۆدی هایدرۆلۆژی'] }
      ]
    }),
    '```'
  ].join('\n');

  const out = architect.parseAndValidateAiOutline(fenced, base, 'ئاسایشی ئاو لە هەرێمی کوردستان');
  assert.equal(out[0].title, 'بەشی یەکەم: دەروازەی جوگرافی و هایدرۆلۆژی');
  assert.equal(out[1].title, 'بەشی دووەم: ستراتیژیی بەڕێوەبردنی سەرچاوە ئاوییەکان');
  assert.notEqual(out[1].subBranches?.[0], out[1].subBranches?.[1], 'Duplicate sub-branch must fall back instead of repeating');
});

test('WorkspaceWritingService sendToWindow2 validates blank title, generates AI outline asynchronously, and falls back gracefully offline', async () => {
  const store = createStore();
  let geminiCalls = 0;
  let shouldFailAi = false;
  let savedCount = 0;

  const injector = Injector.create({
    providers: [
      { provide: WorkspaceStoreService, useValue: store },
      {
        provide: WorkspaceWorkflowService,
        useValue: {
          saveBookToIdb: async () => { savedCount++; },
          normalizeKurdish: (t: string) => t,
          callGeminiDirect: async () => {
            geminiCalls++;
            if (shouldFailAi) throw new Error('Network offline');
            return JSON.stringify({
              parts: [
                { id: 1, title: 'بەشی یەکەم: چوارچێوەی میتۆدیی زیرەکی دەستکرد لە پەروەردەدا', axisTitle: 'کێشە و ئامانجەکان', subBranches: ['١.١ کێشە', '١.٢ ئامانج', '١.٣ میتۆد'] },
                { id: 2, title: 'بەشی دووەم: شیکاریی پێداگۆجیی فێرکاریی ئەلیکترۆنی', axisTitle: 'مۆدێلی پەروەردەیی', subBranches: ['٢.١ پۆلی زیرەک', '٢.٢ هەڵسەنگاندن', '٢.٣ بەراوردکاری'] }
              ]
            });
          }
        }
      },
      { provide: SourceRagPipelineService, useValue: {} },
      { provide: UnifiedWritingGatewayService, useValue: { abort: () => {}, mapAcademicLevel: () => 'master' } },
      { provide: ChapterMemoryGuardService, useValue: {} },
      { provide: AppWorkspaceHelpersService, useValue: {} },
      { provide: CloudWorkspaceSyncService, useValue: { refreshQuota: async () => {} } },
      { provide: TerminologyGlossaryService, useValue: { formatLockedForPrompt: () => [] } },
      { provide: EditorialCritiqueLoopService, useValue: {} },
      { provide: AcademicOutlineArchitectService, useClass: AcademicOutlineArchitectService },
      { provide: ScholarlyGroundingService, useValue: {} },
      { provide: ChapterRevisionHistoryService, useValue: { saveSnapshot: () => {} } },
      { provide: ManuscriptJobQueueService, useClass: ManuscriptJobQueueService },
      { provide: WorkspaceWritingService, useClass: WorkspaceWritingService }
    ]
  });

  const writing = runInInjectionContext(injector, () => injector.get(WorkspaceWritingService));

  // 1) Empty title must be rejected cleanly without opening Window 2
  store.projectTitle.set('   ');
  await writing.sendToWindow2();
  assert.equal(store.activeWindow(), 'window1');
  assert.equal(geminiCalls, 0);
  assert.ok(store.statusMessage().startsWith('⚠️'));

  // 2) Valid title triggers AI outline generation before transitioning to Window 2
  store.projectTitle.set('ڕۆڵی ژیریی دەستکرد لە فێربوونی زماندا');
  store.subject.set('پەروەردە و فێرکردن');
  store.targetPages.set(10);
  await writing.sendToWindow2();
  assert.equal(geminiCalls, 1);
  assert.equal(store.activeWindow(), 'window2');
  assert.equal(store.isReviewingStructure(), false);
  assert.equal(store.parts()[1].title, 'بەشی دووەم: شیکاریی پێداگۆجیی فێرکاریی ئەلیکترۆنی');
  assert.ok(savedCount >= 1);

  // 3) Offline/AI failure falls back gracefully to discipline-specific template
  shouldFailAi = true;
  store.activeWindow.set('window1');
  await writing.sendToWindow2();
  assert.equal(geminiCalls, 2);
  assert.equal(store.activeWindow(), 'window2');
  assert.equal(store.isReviewingStructure(), false);
  assert.ok(store.statusMessage().startsWith('⚠️'));
});
