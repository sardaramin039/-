import { Component, ChangeDetectionStrategy, input, output, inject, signal, computed, viewChild, ElementRef, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { BookPart } from '../app';
import type { PartReviewNote } from '../services/workspace-store.service';
import type { EditorialCritiqueReport } from '../services/editorial-critique-loop.service';
import { AcademicCitationInjectorService } from '../services/academic-citation-injector.service';
import { ChapterRevisionHistoryService, ChapterRevisionSnapshot } from '../services/chapter-revision-history.service';
import { ManuscriptEditorialService } from '../services/manuscript-editorial.service';
import { EvidenceInspectorService } from '../services/evidence-inspector.service';
import { SourceRagPipelineService } from '../services/source-rag-pipeline.service';
import { RagCitationInjectorComponent, InjectedCitationPayload } from './rag-citation-injector.component';
import { ChapterHistoryDrawerComponent } from './chapter-history-drawer.component';
import { EmpiricalTableStudioComponent } from './empirical-table-studio.component';
import { EvidenceInspectorDrawerComponent } from './evidence-inspector-drawer.component';
import { ReviewNotesDrawerComponent } from './review-notes-drawer.component';

@Component({
  selector: 'app-part-inspector-modal',
  imports: [
    CommonModule,
    RagCitationInjectorComponent,
    ChapterHistoryDrawerComponent,
    EmpiricalTableStudioComponent,
    EvidenceInspectorDrawerComponent,
    ReviewNotesDrawerComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="بینین، پێداچوونەوەی ڕەخنەگر و دەستکاریکردنی دەقی بەش"
         class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div class="bg-slate-900 border border-emerald-500/40 rounded-3xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div class="p-4 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <h3 class="text-sm sm:text-base font-bold text-emerald-400 truncate">👁️ بەشی #{{ part().id }}: {{ part().title }}</h3>
            <span class="text-xs text-slate-400">ژمارەی وشەکان: {{ part().wordCount }} وشە • پەرەگرافی چالاک: #{{ activeParagraph() }}</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 shrink-0">
            <button type="button" (click)="showRagInjector.set(!showRagInjector())" [attr.aria-pressed]="showRagInjector()"
                    class="min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 cursor-pointer"
                    [class.bg-teal-600]="showRagInjector()" [class.border-teal-400]="showRagInjector()" [class.text-white]="showRagInjector()"
                    [class.bg-slate-800]="!showRagInjector()" [class.border-slate-700]="!showRagInjector()" [class.text-teal-300]="!showRagInjector()">
              <span class="material-icons text-sm">format_quote</span>
              <span>سەرچاوەی RAG</span>
            </button>
            <button type="button" (click)="toggleEmpiricalStudio()" [attr.aria-pressed]="showEmpiricalStudio()"
                    class="min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 cursor-pointer"
                    [class.bg-emerald-600]="showEmpiricalStudio()" [class.border-emerald-400]="showEmpiricalStudio()" [class.text-white]="showEmpiricalStudio()"
                    [class.bg-slate-800]="!showEmpiricalStudio()" [class.border-slate-700]="!showEmpiricalStudio()" [class.text-emerald-300]="!showEmpiricalStudio()">
              <span class="material-icons text-sm">bar_chart</span>
              <span>خشتە و ئامار (CSV)</span>
            </button>
            <button type="button" (click)="toggleHistoryDrawer()" [attr.aria-pressed]="showHistoryDrawer()"
                    class="min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 cursor-pointer"
                    [class.bg-indigo-600]="showHistoryDrawer()" [class.border-indigo-400]="showHistoryDrawer()" [class.text-white]="showHistoryDrawer()"
                    [class.bg-slate-800]="!showHistoryDrawer()" [class.border-slate-700]="!showHistoryDrawer()" [class.text-indigo-300]="!showHistoryDrawer()">
              <span class="material-icons text-sm">history</span>
              <span>مێژووی وەشان</span>
            </button>
            <button type="button" (click)="toggleEvidenceInspector()" [attr.aria-pressed]="showEvidenceInspector()"
                    class="min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    [class.bg-cyan-700]="showEvidenceInspector()" [class.border-cyan-400]="showEvidenceInspector()" [class.text-white]="showEvidenceInspector()"
                    [class.bg-slate-800]="!showEvidenceInspector()" [class.border-slate-700]="!showEvidenceInspector()" [class.text-cyan-300]="!showEvidenceInspector()">
              <span class="material-icons text-sm">manage_search</span>
              <span>پشکنەری سەرچاوە</span>
            </button>
            <button type="button" (click)="toggleReviewNotesDrawer()" [attr.aria-pressed]="showReviewNotesDrawer()"
                    class="min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    [class.bg-amber-600]="showReviewNotesDrawer()" [class.border-amber-400]="showReviewNotesDrawer()" [class.text-white]="showReviewNotesDrawer()"
                    [class.bg-slate-800]="!showReviewNotesDrawer()" [class.border-slate-700]="!showReviewNotesDrawer()" [class.text-amber-300]="!showReviewNotesDrawer()">
              <span class="material-icons text-sm">rate_review</span>
              <span>تێبینی ({{ unresolvedReviewNotesCount() }})</span>
            </button>
            @if (part().content) {
              <button type="button" (click)="triggerRenumberFootnotes()"
                      class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                <span class="material-icons text-sm">format_list_numbered</span>
                <span>ڕێکخستنەوەی پەراوێز</span>
              </button>
              <button type="button" (click)="upgradeTerminology()"
                      class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
                <span class="material-icons text-sm">school</span>
                <span>زاراوەی ئەکادیمی</span>
              </button>
              <button type="button" (click)="applyHarvardRestructure()"
                      [disabled]="isCritiquing() || isRevising() || isRestructuringHarvard() || isEnrichingPart()"
                      class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-600 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer">
                <span class="material-icons text-sm">auto_stories</span>
                <span>{{ isRestructuringHarvard() ? 'ڕێکخستنی هارڤارد...' : 'ڕێکخستنەوەی هارڤارد' }}</span>
              </button>
              <button type="button" (click)="enrichWithExamplesAndSources()"
                      [disabled]="isCritiquing() || isRevising() || isRestructuringHarvard() || isEnrichingPart()"
                      class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-600 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer">
                <span class="material-icons text-sm">library_add</span>
                <span>{{ isEnrichingPart() ? 'زیادکردنی سەرچاوە...' : 'زیادکردنی نموونە و سەرچاوە' }}</span>
              </button>
              <button type="button" (click)="runCritique.emit(part())" [disabled]="isCritiquing() || isRevising() || isRestructuringHarvard() || isEnrichingPart()"
                      class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap">
                <span class="material-icons text-sm">fact_check</span>
                <span>{{ isCritiquing() ? 'پشکنین...' : 'ڕەخنەگر' }}</span>
              </button>
              <button type="button" (click)="applySurgicalRevision.emit(part())" [disabled]="isCritiquing() || isRevising() || isRestructuringHarvard() || isEnrichingPart()"
                      class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap">
                <span class="material-icons text-sm">auto_fix_high</span>
                <span>{{ isRevising() ? 'چاکسازی...' : 'چاکسازیی ورد' }}</span>
              </button>
            }
            <button type="button" (click)="closeModal.emit()" aria-label="داخستنی پەنجەرەی بینین"
                    class="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold">
              داخستن ✕
            </button>
          </div>
        </div>

        <div class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
          @if (editorNotice()) {
            <div class="px-3.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2"
                 [class.bg-amber-950/60]="editorNotice().startsWith('⚠️') || editorNotice().startsWith('ℹ️')"
                 [class.border-amber-500/40]="editorNotice().startsWith('⚠️') || editorNotice().startsWith('ℹ️')"
                 [class.text-amber-200]="editorNotice().startsWith('⚠️') || editorNotice().startsWith('ℹ️')"
                 [class.bg-rose-950/60]="editorNotice().startsWith('❌')"
                 [class.border-rose-500/40]="editorNotice().startsWith('❌')"
                 [class.text-rose-200]="editorNotice().startsWith('❌')"
                 [class.bg-emerald-950/60]="!editorNotice().startsWith('⚠️') && !editorNotice().startsWith('ℹ️') && !editorNotice().startsWith('❌')"
                 [class.border-emerald-500/40]="!editorNotice().startsWith('⚠️') && !editorNotice().startsWith('ℹ️') && !editorNotice().startsWith('❌')"
                 [class.text-emerald-200]="!editorNotice().startsWith('⚠️') && !editorNotice().startsWith('ℹ️') && !editorNotice().startsWith('❌')">
              <span>{{ editorNotice() }}</span>
              <button type="button" (click)="editorNotice.set('')" class="text-slate-400 hover:text-white text-xs">✕</button>
            </div>
          }

          @if (showHistoryDrawer()) {
            <app-chapter-history-drawer
              [projectId]="projectId()"
              [partId]="part().id"
              [currentContent]="part().content || ''"
              [currentSourcesLedger]="part().sourcesLedger"
              [refreshToken]="historyRefreshToken()"
              (restoreVersion)="handleRestoreSnapshot($event)" />
          }

          @if (showEmpiricalStudio()) {
            <app-empirical-table-studio
              (insertMarkdownTable)="handleInsertEmpiricalTable($event)" />
          }

          @if (showEvidenceInspector()) {
            <app-evidence-inspector-drawer [report]="evidenceReport()" />
          }

          @if (showReviewNotesDrawer()) {
            <app-review-notes-drawer
              [notes]="part().reviewNotes || []"
              (notesChange)="handleReviewNotesChange($event)" />
          }

          @if (showRagInjector()) {
            <app-rag-citation-injector
              [sourcesLedger]="part().sourcesLedger"
              [activeParagraph]="activeParagraph()"
              (injectCitation)="handleInjectCitation($event)" />
          }

          @if (critiqueReport(); as rep) {
            <div class="p-3.5 rounded-2xl border text-xs space-y-2.5"
                 [class.bg-emerald-950/35]="rep.integrityBadge === 'strong'"
                 [class.border-emerald-500/40]="rep.integrityBadge === 'strong'"
                 [class.bg-amber-950/35]="rep.integrityBadge === 'needs-review'"
                 [class.border-amber-500/40]="rep.integrityBadge === 'needs-review'"
                 [class.bg-rose-950/35]="rep.integrityBadge === 'critical'"
                 [class.border-rose-500/40]="rep.integrityBadge === 'critical'">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <strong class="text-amber-200 flex items-center gap-1.5">
                  <span class="material-icons text-sm">policy</span>
                  <span>ڕاپۆرتی سووڕی ڕەخنەگری ئەکادیمی</span>
                </strong>
                <div class="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                  <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-sky-300">زاراوە: {{ rep.terminologyIssues.length }} کێشە</span>
                  <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-amber-300">بێ-ژێدەر: {{ rep.ungroundedClaims.length }}</span>
                  <span class="px-2 py-0.5 rounded-full bg-slate-900 border border-slate-700 text-emerald-300">دووبارەبوونەوە: {{ rep.overlapPercent }}%</span>
                </div>
              </div>

              @if (rep.terminologyIssues.length > 0) {
                <div class="space-y-1 text-rose-200">
                  <div class="font-bold">ناتەبایی زاراوە قفڵکراوەکان:</div>
                  @for (issue of rep.terminologyIssues; track issue) { <div>• {{ issue }}</div> }
                </div>
              }

              @if (rep.ungroundedClaims.length > 0) {
                <div class="space-y-1 text-amber-200">
                  <div class="font-bold">ڕستە ئاماری یان مێژووییە بێ-ژێدەرەکان:</div>
                  @for (claim of rep.ungroundedClaims; track claim) { <div>• {{ claim }}</div> }
                </div>
              }

              @if (rep.repetitionFindings.length > 0) {
                <div class="space-y-1 text-sky-200">
                  <div class="font-bold">هاوشێوەیی لەگەڵ بەشەکانی پێشوو:</div>
                  @for (f of rep.repetitionFindings; track f) { <div>• {{ f }}</div> }
                </div>
              }

              @if (rep.aiPeerReview) {
                <div class="p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-slate-200 leading-6 whitespace-pre-wrap">{{ rep.aiPeerReview }}</div>
              }
            </div>
          }

          @if (part().content) {
            <textarea #editorArea rows="18"
                      (input)="onContentInput($event)"
                      (click)="trackCursor()"
                      (keyup)="trackCursor()"
                      [attr.aria-label]="'دەقی بەشی ' + part().id"
                      class="w-full p-4 rounded-2xl bg-slate-950 border border-slate-800 text-slate-100 text-sm leading-8 focus:outline-none focus:border-teal-500/60"></textarea>
          } @else {
            <div class="text-center py-16 text-slate-400">
              ئەم بەشە هێشتا نەنووسراوە. کلیک لە دوگمەی «نووسین» یان «ئۆتۆڕایت» بکە.
            </div>
          }
        </div>
      </div>
    </div>
  `
})
export class PartInspectorModalComponent {
  private readonly citationInjector = inject(AcademicCitationInjectorService);
  private readonly revisionHistory = inject(ChapterRevisionHistoryService);
  private readonly editorial = inject(ManuscriptEditorialService);
  private readonly evidenceInspector = inject(EvidenceInspectorService);
  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly editorArea = viewChild<ElementRef<HTMLTextAreaElement>>('editorArea');

  projectId = input<string>('default_project');
  part = input.required<BookPart>();
  critiqueReport = input<EditorialCritiqueReport | null>(null);
  isCritiquing = input<boolean>(false);
  isRevising = input<boolean>(false);

  runCritique = output<BookPart>();
  applySurgicalRevision = output<BookPart>();
  renumberAllFootnotes = output<void>();
  partUpdated = output<BookPart>();
  contentChanged = output<void>();
  closeModal = output<void>();

  readonly showRagInjector = signal<boolean>(true);
  readonly showHistoryDrawer = signal<boolean>(false);
  readonly showEmpiricalStudio = signal<boolean>(false);
  readonly showEvidenceInspector = signal<boolean>(false);
  readonly showReviewNotesDrawer = signal<boolean>(false);
  readonly historyRefreshToken = signal<number>(0);
  readonly activeParagraph = signal<number>(1);
  readonly editorNotice = signal<string>('');
  readonly isRestructuringHarvard = this.editorial.isRestructuringHarvard;
  readonly isEnrichingPart = this.editorial.isEnrichingPart;
  readonly unresolvedReviewNotesCount = computed(() =>
    (this.part().reviewNotes || []).filter((n) => !n.resolved).length
  );
  readonly evidenceReport = computed(() =>
    this.evidenceInspector.inspectChapterEvidence(this.part(), this.sourceRag.getIndexedChunks())
  );
  private cursorStart: number | null = null;
  private cursorEnd: number | null = null;

  constructor() {
    effect(() => {
      const el = this.editorArea()?.nativeElement;
      const content = this.part().content || '';
      if (el && el.value !== content) {
        el.value = content;
      }
    });
  }

  toggleHistoryDrawer(): void {
    const next = !this.showHistoryDrawer();
    this.showHistoryDrawer.set(next);
    if (next) {
      this.showEmpiricalStudio.set(false);
      this.showEvidenceInspector.set(false);
    }
  }

  toggleEmpiricalStudio(): void {
    const next = !this.showEmpiricalStudio();
    this.showEmpiricalStudio.set(next);
    if (next) {
      this.showHistoryDrawer.set(false);
      this.showEvidenceInspector.set(false);
    }
  }

  toggleEvidenceInspector(): void {
    const next = !this.showEvidenceInspector();
    this.showEvidenceInspector.set(next);
    if (next) {
      this.showHistoryDrawer.set(false);
      this.showEmpiricalStudio.set(false);
      this.showReviewNotesDrawer.set(false);
    }
  }

  toggleReviewNotesDrawer(): void {
    const next = !this.showReviewNotesDrawer();
    this.showReviewNotesDrawer.set(next);
    if (next) {
      this.showHistoryDrawer.set(false);
      this.showEmpiricalStudio.set(false);
      this.showEvidenceInspector.set(false);
    }
  }

  handleReviewNotesChange(reviewNotes: PartReviewNote[]): void {
    const current = this.part();
    this.partUpdated.emit({ ...current, reviewNotes });
    this.contentChanged.emit();
    this.editorNotice.set('✅ تێبینییەکانی سەرپەرشتیار پاشەکەوت کران.');
  }

  triggerRenumberFootnotes(): void {
    const current = this.part();
    if (current.content?.trim()) {
      this.saveRevisionSnapshot('پێش ڕێکخستنەوەی ژمارەی پەراوێزەکان');
    }
    this.renumberAllFootnotes.emit();
    this.editorNotice.set('✅ فەرمانی ڕێکخستنەوەی زنجیرەیی پەراوێزەکانی هەموو بەشەکان جێبەجێ کرا.');
  }

  onContentInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement | null;
    if (!target) return;
    this.applyPartContent(target.value);
    this.trackCursor();
    this.contentChanged.emit();
  }

  trackCursor(): void {
    const el = this.editorArea()?.nativeElement;
    if (!el) return;
    this.cursorStart = el.selectionStart;
    this.cursorEnd = el.selectionEnd;
    const before = (el.value || '').slice(0, this.cursorStart ?? 0);
    this.activeParagraph.set(Math.max(1, before.split(/\n\s*\n/).length));
  }

  handleInjectCitation(payload: InjectedCitationPayload): void {
    const current = this.part();
    const res = this.citationInjector.injectIntoActiveParagraph(
      current.content || '',
      this.cursorStart,
      this.cursorEnd,
      payload.formattedCitation
    );
    const nextLedger = payload.sourceLine && !(current.sourcesLedger || '').includes(payload.sourceLine)
      ? [current.sourcesLedger || '', payload.sourceLine].filter(Boolean).join('\n')
      : current.sourcesLedger;
    this.emitUpdatedPart(res.updatedContent, nextLedger);
    const el = this.editorArea()?.nativeElement;
    if (el) {
      el.value = res.updatedContent;
      el.focus();
      el.setSelectionRange(res.nextCursorPos, res.nextCursorPos);
    }
    this.cursorStart = res.nextCursorPos;
    this.cursorEnd = res.nextCursorPos;
    this.activeParagraph.set(res.activeParagraphIndex);
    this.contentChanged.emit();
    this.editorNotice.set(`✅ سەرچاوەی ${payload.formattedCitation} لە پەرەگرافی #${res.activeParagraphIndex}ـدا لکێنرا.`);
  }

  handleInsertEmpiricalTable(markdownBlock: string): void {
    const current = this.part();
    const trimmed = (markdownBlock || '').trim();
    if (!trimmed) return;
    if (current.content?.trim()) {
      this.saveRevisionSnapshot('پێش لکاندنی خشتەی ئاماری');
    }
    const nextContent = current.content?.trim() ? `${current.content.trim()}\n\n${trimmed}\n` : `${trimmed}\n`;
    this.emitUpdatedPart(nextContent);
    const el = this.editorArea()?.nativeElement;
    if (el) el.value = nextContent;
    this.contentChanged.emit();
    this.editorNotice.set('✅ خشتەی داتای مەیدانی و شیکاریی ئاماریی وەسفی بە سەرکەوتوویی لکێنرایە ناو دەقی بەشەکە (ئامادە بۆ Word و XeLaTeX).');
  }

  handleRestoreSnapshot(snap: ChapterRevisionSnapshot): void {
    const current = this.part();
    if (current.content?.trim() && current.content !== snap.content) {
      this.saveRevisionSnapshot('پێش گەڕانەوە بۆ وەشانی پێشوو');
    }
    const nextLedger = snap.sourcesLedger !== undefined ? snap.sourcesLedger : current.sourcesLedger;
    this.emitUpdatedPart(snap.content, nextLedger);
    const el = this.editorArea()?.nativeElement;
    if (el) el.value = snap.content;
    this.contentChanged.emit();
    this.editorNotice.set(`✅ وەشانی «${snap.reason}» (${snap.wordCount} وشە) بە سەرکەوتوویی گەڕێنرایەوە.`);
  }

  upgradeTerminology(): void {
    const current = this.part();
    if (!current.content?.trim()) return;
    const res = this.citationInjector.refineColloquialToAcademicKurdish(current.content);
    if (res.replacementsCount === 0) {
      this.editorNotice.set('✅ زاراوە و شێوازی زمانیی ئەم بەشە بە تەواوی ئەکادیمییە و وشەی ڕۆژانەی نافەرمی نەدۆزرایەوە.');
      return;
    }
    this.saveRevisionSnapshot('پێش بەرزکردنەوەی زاراوەی ئەکادیمی');
    this.emitUpdatedPart(res.updatedText);
    const el = this.editorArea()?.nativeElement;
    if (el) el.value = res.updatedText;
    this.contentChanged.emit();
    this.editorNotice.set(`✅ ${res.replacementsCount} دەستەواژەی نافەرمی بۆ زاراوەی زانستیی ئەکادیمی بەرز کرانەوە.`);
  }

  async applyHarvardRestructure(): Promise<void> {
    const current = this.part();
    if (!current.content?.trim()) return;
    this.editorNotice.set('⏳ خەریکی ڕێکخستنەوەی ڕستەسازی و ڕەوانبێژیی سۆرانی بەپێی ستانداردی هارڤارد...');
    const res = await this.editorial.restructurePartHarvardSorani(current);
    if (!res.accepted) {
      this.editorNotice.set(res.notice);
      return;
    }
    this.saveRevisionSnapshot('پێش ڕێکخستنەوەی ڕستەسازی و ڕەوانبێژیی هارڤارد');
    this.partUpdated.emit(res.updatedPart);
    const el = this.editorArea()?.nativeElement;
    if (el) el.value = res.updatedPart.content;
    this.contentChanged.emit();
    this.editorNotice.set(res.notice);
  }

  async enrichWithExamplesAndSources(): Promise<void> {
    const current = this.part();
    if (!current.content?.trim()) return;
    this.editorNotice.set('⏳ خەریکی گەڕان بەدوای سەرچاوەی زانستیی پشتڕاستکراو و زیادکردنی نموونەی لێکۆڵینەوە...');
    const res = await this.editorial.enrichPartWithResearchAndSources(current);
    if (!res.accepted) {
      this.editorNotice.set(res.notice);
      return;
    }
    this.saveRevisionSnapshot('پێش زیادکردنی نموونەی لێکۆڵینەوە و سەرچاوەی زانستی');
    this.partUpdated.emit(res.updatedPart);
    const el = this.editorArea()?.nativeElement;
    if (el) el.value = res.updatedPart.content;
    this.contentChanged.emit();
    this.editorNotice.set(res.notice);
  }

  private saveRevisionSnapshot(reason: string): void {
    const current = this.part();
    this.revisionHistory.saveSnapshot(this.projectId(), current.id, current.content || '', reason, current.sourcesLedger);
    this.historyRefreshToken.update((n) => n + 1);
  }

  private applyPartContent(value: string): void {
    this.emitUpdatedPart(value);
  }

  private emitUpdatedPart(value: string, sourcesLedger?: string): void {
    const current = this.part();
    const trimmed = value.trim();
    const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
    this.partUpdated.emit({
      ...current,
      content: value,
      wordCount,
      ...(sourcesLedger !== undefined ? { sourcesLedger } : {})
    });
  }
}
