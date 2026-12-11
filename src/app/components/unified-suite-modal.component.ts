import { Component, ChangeDetectionStrategy, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { SourceDocumentSummary } from '../services/source-rag-pipeline.service';
import type { TerminologyEntry } from '../services/terminology-glossary.service';
import { ResearchAbstractPanelComponent } from './research-abstract-panel.component';
import { LiveVivaDefensePanelComponent } from './live-viva-defense-panel.component';
import { VisualSimilarityPanelComponent } from './visual-similarity-panel.component';

export type UnifiedSuiteTool = 'library' | 'viva' | 'plagiarism' | 'glossary' | 'reader' | 'abstract';

export interface SuiteModalPart {
  id: number;
  title: string;
  content: string;
  summary?: string;
  subBranches?: string[];
}

@Component({
  selector: 'app-unified-suite-modal',
  imports: [CommonModule, ResearchAbstractPanelComponent, LiveVivaDefensePanelComponent, VisualSimilarityPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="ئامرازە ئەکادیمییەکانی کتێبخانەی مام"
         class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div class="bg-slate-900 border border-slate-700 rounded-3xl max-w-4xl w-full p-4 sm:p-6 space-y-4 max-h-[88vh] flex flex-col shadow-2xl">
        <div class="flex flex-wrap items-center justify-between border-b border-slate-800 pb-3 gap-2">
          <div class="flex items-center gap-2 flex-wrap min-w-0">
            <h3 class="text-sm sm:text-base font-bold text-amber-300">
              @if (tool() === 'library') { 📚 کتێبخانەی سەرچاوەکان و فایلە بارکراوەکان }
              @if (tool() === 'reader') { 📖 دۆخی خوێندنەوەی یەکپارچەی کتێب }
              @if (tool() === 'viva') { 🎓 سیمولەیتەری لیژنەی تاوتوێ (Viva Defense) }
              @if (tool() === 'plagiarism') { 🛡️ پشکنەری ڕەسەنایەتیی زانستی }
              @if (tool() === 'glossary') { 🌐 فەرهەنگی زاراوە قفڵکراوەکان (Terminology Lock) }
              @if (tool() === 'abstract') { 📝 پوختەی سێ‌زمانە و تۆماری سەرچاوەکان }
            </h3>
            @if (tool() === 'viva') {
              <span class="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/20 text-amber-200 border border-amber-500/40">
                AUTOMATED_REHEARSAL_ONLY
              </span>
            }
          </div>
          <button type="button" (click)="closeModal.emit()" aria-label="داخستنی پەنجەرەی ئامراز"
                  class="min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shrink-0">
            داخستن ✕
          </button>
        </div>

        <div class="overflow-y-auto flex-1 p-3.5 sm:p-4 bg-slate-950 rounded-2xl text-sm leading-8 text-slate-200 whitespace-pre-wrap break-words">
          @if (tool() === 'library') {
            <div class="space-y-4 whitespace-normal">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex flex-wrap items-center gap-2">
                  <label class="cursor-pointer min-h-[42px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold transition"
                         [class.opacity-60]="isIngestingRag()">
                    <span class="material-icons text-sm">{{ isIngestingRag() ? 'hourglass_top' : 'upload_file' }}</span>
                    <span>{{ isIngestingRag() ? 'خەریکی خوێندنەوە و ئیندێکسکردنی RAG...' : 'بارکردنی کتێب یان سەرچاوەی نوێ (DOCX / PDF / TXT / MD)' }}</span>
                    <input type="file" accept=".docx,.pdf,.txt,.md" [disabled]="isIngestingRag()" (change)="libraryFileSelected.emit($event)" class="hidden" />
                  </label>
                  <label class="cursor-pointer min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-teal-800 hover:bg-teal-700 text-teal-100 border border-teal-500/40 text-xs font-bold transition">
                    <span class="material-icons text-sm">library_add</span>
                    <span>هاوردەکردنی .bib / .ris (Zotero / EndNote)</span>
                    <input type="file" accept=".bib,.ris" (change)="bibRisFileSelected.emit($event)" class="hidden" />
                  </label>
                </div>

                @if (ragDocuments().length > 0) {
                  <button type="button" (click)="clearAllSources.emit()" aria-label="سڕینەوەی هەموو سەرچاوەکان"
                          class="min-h-[42px] px-3 py-2 rounded-xl bg-rose-900/60 hover:bg-rose-800 text-rose-200 border border-rose-700/60 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition">
                    <span class="material-icons text-sm">delete_sweep</span>
                    <span>سڕینەوەی هەموو سەرچاوەکان ({{ ragDocuments().length }})</span>
                  </button>
                }
              </div>

              @if (ragStatusMessage()) {
                <div class="p-3 rounded-xl bg-slate-900 border border-emerald-500/40 text-xs text-emerald-300 leading-6">
                  {{ ragStatusMessage() }}
                </div>
              }

              @if (ragDocuments().length === 0) {
                <p class="text-slate-400 text-xs">
                  هێشتا هیچ فایلێکت بار نەکردووە بۆ ناو کتێبخانەی RAG. فایلەکانی DOCX، PDF (فایلە گەورەکان بە خۆکاری بەسەر لاپەڕەدا دابەش دەکرێن)، TXT و MD بە شێوەی خۆکار دابەش، هەمیشەیی (IndexedDB) و ئیندێکس دەکرێن بە گەڕانی تێکەڵی BM25 + Vector.
                </p>
              }

              @for (doc of ragDocuments(); track doc.fileName) {
                <div class="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs space-y-2">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2 flex-wrap min-w-0">
                      <span class="material-icons text-emerald-400 text-base">menu_book</span>
                      <strong class="text-emerald-300 break-all">{{ doc.fileName }}</strong>
                      <span class="px-2 py-0.5 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-700/50 font-mono text-[10px]">{{ doc.chunkCount }} بڕگە</span>
                      @if (doc.pageCount) {
                        <span class="px-2 py-0.5 rounded-full bg-sky-950 text-sky-300 border border-sky-700/50 font-mono text-[10px]">{{ doc.pageCount }} لاپەڕە</span>
                      }
                      <span class="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono text-[10px]">{{ doc.charCount }} پیت</span>
                    </div>
                    <button type="button" (click)="removeDocument.emit(doc.fileName)" aria-label="لابردنی سەرچاوە"
                            class="min-h-[36px] px-2.5 py-1 rounded-lg bg-rose-700/80 hover:bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition">
                      <span class="material-icons text-xs">close</span>
                      <span>لابردن</span>
                    </button>
                  </div>
                  <p class="text-slate-400 leading-6">{{ doc.preview }}...</p>
                </div>
              }
            </div>
          } @else if (tool() === 'glossary') {
            <div class="space-y-4 whitespace-normal">
              <div class="p-3.5 rounded-xl bg-slate-900 border border-sky-500/30 space-y-3">
                <p class="text-xs text-sky-200 leading-6">
                  هەموو زاراوە قفڵکراوەکانی ئەم لیستە بە خۆکاری دەنێردرێنە ناو نووسینی هەموو بەشەکانی کتێبەکەت تا هاوتا کوردییەکان لە بەشی ١ هەتا کۆتایی بە یەکگرتوویی بمێننەوە.
                </p>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input type="text" [value]="newKu()" (input)="newKu.set(readVal($event))" placeholder="زاراوەی کوردی (نموونە: میتۆدۆلۆژیا)"
                         class="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white" />
                  <input type="text" dir="ltr" [value]="newForeign()" (input)="newForeign.set(readVal($event))" placeholder="Foreign term (e.g. Methodology)"
                         class="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white" />
                  <button type="button" (click)="submitNewTerm()"
                          class="min-h-[38px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1">
                    <span class="material-icons text-sm">lock</span><span>زیادکردن و قفڵکردن</span>
                  </button>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <button type="button" (click)="extractGlossaryFromChapters.emit()"
                          class="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer">
                    <span class="material-icons text-sm">auto_awesome</span><span>دەرهێنانی خۆکار لە بەشەکان</span>
                  </button>
                  <button type="button" (click)="harmonizeGlossaryAcrossChapters.emit()"
                          class="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer">
                    <span class="material-icons text-sm">sync_lock</span><span>یەکخستنی زاراوە لە هەموو بەشەکاندا</span>
                  </button>
                  <button type="button" (click)="generateAiGlossary.emit()"
                          class="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-300 text-xs font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer">
                    <span class="material-icons text-sm">translate</span><span>فەرهەنگی چوارزمانە بە AI</span>
                  </button>
                </div>
              </div>

              @if (glossaryEntries().length === 0) {
                <p class="text-xs text-slate-400">هێشتا هیچ زاراوەیەک تۆمار نەکراوە. لەگەڵ نووسینی هەر بەشێک، زاراوە جووتزمانییەکان خۆکارانە لێرەدا جێگیر دەبن.</p>
              } @else {
                <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
                  @for (term of glossaryEntries(); track term.id) {
                    <div class="p-3 rounded-xl bg-slate-900 border flex items-center justify-between gap-2 text-xs"
                         [class.border-emerald-500/40]="term.locked"
                         [class.border-slate-800]="!term.locked">
                      <div class="min-w-0">
                        <div class="font-bold text-emerald-300 truncate">{{ term.kurdish }}</div>
                        @if (term.foreign) {
                          <div dir="ltr" class="text-[11px] text-slate-400 font-mono truncate text-right">{{ term.foreign }}</div>
                        }
                      </div>
                      <div class="flex items-center gap-1 shrink-0">
                        <button type="button" (click)="toggleGlossaryLock.emit(term.id)" [attr.aria-label]="term.locked ? 'کردنەوەی قفڵ' : 'قفڵکردن'"
                                class="min-h-[32px] px-2 py-1 rounded-lg text-[11px] font-bold"
                                [class.bg-emerald-700]="term.locked"
                                [class.text-white]="term.locked"
                                [class.bg-slate-800]="!term.locked"
                                [class.text-slate-300]="!term.locked">
                          {{ term.locked ? '🔒 قفڵ' : '🔓 کراوە' }}
                        </button>
                        <button type="button" (click)="removeGlossaryTerm.emit(term.id)" aria-label="سڕینەوەی زاراوە"
                                class="min-h-[32px] px-2 py-1 rounded-lg bg-rose-900/60 hover:bg-rose-700 text-rose-200 text-[11px]">✕</button>
                      </div>
                    </div>
                  }
                </div>
              }

              @if (toolOutputText()) {
                <div class="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs leading-7 text-slate-200 whitespace-pre-wrap">{{ toolOutputText() }}</div>
              }
            </div>
          } @else if (tool() === 'reader') {
            @for (p of parts(); track p.id) {
              @if (p.content) {
                <div class="mb-8 pb-6 border-b border-slate-800">
                  <h4 class="text-lg font-bold text-emerald-400 mb-3">{{ p.title }}</h4>
                  <div>{{ p.content }}</div>
                </div>
              }
            }
          } @else if (tool() === 'abstract') {
            <div class="space-y-4 whitespace-normal">
              <app-research-abstract-panel
                [projectTitle]="projectTitle()"
                [subject]="subject()"
                [researchMethod]="researchMethod()"
                [academicLevel]="academicLevel()"
                [writingType]="writingType()"
                [parts]="parts()"
                (applyAbstract)="applyAbstract.emit($event)" />
              @if (toolOutputText()) {
                <div class="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-xs leading-7 text-slate-200 whitespace-pre-wrap">{{ toolOutputText() }}</div>
              }
            </div>
          } @else if (tool() === 'viva') {
            <div class="space-y-4 whitespace-normal">
              <app-live-viva-defense-panel
                [projectTitle]="projectTitle()"
                [subject]="subject()"
                [researchMethod]="researchMethod()"
                [parts]="parts()" />
              @if (toolOutputText()) {
                <div class="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-sm leading-8 text-slate-200 whitespace-pre-wrap">{{ toolOutputText() }}</div>
              }
            </div>
          } @else if (tool() === 'plagiarism') {
            <div class="space-y-4 whitespace-normal">
              <app-visual-similarity-panel
                [parts]="parts()"
                [academicLevel]="academicLevel()"
                (replaceSentenceInPart)="replaceChapterSentence.emit($event)" />
              @if (toolOutputText()) {
                <div class="p-3.5 rounded-xl bg-slate-900 border border-slate-800 text-sm leading-8 text-slate-200 whitespace-pre-wrap">{{ toolOutputText() }}</div>
              }
            </div>
          } @else {
            {{ toolOutputText() }}
          }
        </div>
      </div>
    </div>
  `
})
export class UnifiedSuiteModalComponent {
  tool = input.required<UnifiedSuiteTool>();
  parts = input.required<SuiteModalPart[]>();
  ragDocuments = input.required<SourceDocumentSummary[]>();
  isIngestingRag = input.required<boolean>();
  ragStatusMessage = input.required<string>();
  toolOutputText = input.required<string>();
  glossaryEntries = input<TerminologyEntry[]>([]);
  projectTitle = input<string>('');
  subject = input<string>('');
  researchMethod = input<string>('');
  academicLevel = input<string>('دکتۆرا');
  writingType = input<string>('کتێب');

  libraryFileSelected = output<Event>();
  bibRisFileSelected = output<Event>();
  removeDocument = output<string>();
  clearAllSources = output<void>();
  addGlossaryTerm = output<{ kurdish: string; foreign: string }>();
  toggleGlossaryLock = output<string>();
  removeGlossaryTerm = output<string>();
  extractGlossaryFromChapters = output<void>();
  harmonizeGlossaryAcrossChapters = output<void>();
  generateAiGlossary = output<void>();
  applyAbstract = output<string>();
  replaceChapterSentence = output<{ partId: number; oldSentence: string; newSentence: string }>();
  closeModal = output<void>();

  newKu = signal<string>('');
  newForeign = signal<string>('');

  readVal(event: Event): string {
    return (event.target as HTMLInputElement | null)?.value || '';
  }

  submitNewTerm(): void {
    const ku = this.newKu().trim();
    const en = this.newForeign().trim();
    if (!ku) return;
    this.addGlossaryTerm.emit({ kurdish: ku, foreign: en });
    this.newKu.set('');
    this.newForeign.set('');
  }
}
