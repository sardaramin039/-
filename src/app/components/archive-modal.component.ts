import { Component, ChangeDetectionStrategy, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-archive-modal',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="ئەرشیفی کتێبەکان"
         class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div class="bg-slate-900 border border-amber-500/40 rounded-3xl max-w-3xl w-full p-4 sm:p-6 space-y-4 max-h-[85vh] flex flex-col shadow-2xl">
        <div class="flex flex-wrap items-center justify-between border-b border-slate-800 pb-3 gap-2">
          <h3 class="text-sm sm:text-base font-bold text-amber-300">🗄️ ئەرشیفی بێسنووری کتێبەکان (IndexedDB)</h3>
          <div class="flex items-center gap-2">
            <button type="button" (click)="startNewProject.emit()" aria-label="دەستپێکردنی کتێبی نوێ"
                    class="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">
              + کتێبی نوێ
            </button>
            <button type="button" (click)="closeModal.emit()" aria-label="داخستنی ئەرشیف"
                    class="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold">
              داخستن ✕
            </button>
          </div>
        </div>

        <div class="overflow-y-auto flex-1 space-y-2.5">
          @if (savedBooks().length === 0) {
            <p class="text-slate-400 text-xs text-center py-10">
              هیچ کتێبێک هێشتا لە ئەرشیفدا نییە. هەر بەشێک بنووسیت خۆکار لێرە پاشەکەوت دەبێت.
            </p>
          }
          @for (b of savedBooks(); track b.id) {
            <div class="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="text-sm font-bold text-emerald-400 break-words">{{ b.title }}</div>
                <div class="text-[11px] text-slate-400">
                  {{ b.writingType }} • {{ b.academicLevel }} • {{ (b.parts || []).length }} بەش • دوایین نوێکردنەوە: {{ b.updatedAt }}
                </div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" (click)="openBook.emit(b)" aria-label="کردنەوەی کتێب"
                        class="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">
                  کردنەوە
                </button>
                @if (confirmDeleteId() === b.id) {
                  <button type="button" (click)="confirmDelete(b.id)" aria-label="پشتڕاستکردنەوەی سڕینەوەی کتێب"
                          class="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold">
                    دڵنیایت؟ بیسڕەوە
                  </button>
                  <button type="button" (click)="confirmDeleteId.set(null)" aria-label="پاشگەزبوونەوە لە سڕینەوە"
                          class="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold">
                    پاشگەزبوونەوە
                  </button>
                } @else {
                  <button type="button" (click)="confirmDeleteId.set(b.id)" aria-label="سڕینەوەی کتێب"
                          class="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold">
                    سڕینەوە
                  </button>
                }
              </div>
            </div>
          }
        </div>
      </div>
    </div>
  `
})
export class ArchiveModalComponent {
  savedBooks = input.required<any[]>();
  startNewProject = output<void>();
  openBook = output<any>();
  deleteBook = output<string>();
  closeModal = output<void>();

  readonly confirmDeleteId = signal<string | null>(null);

  confirmDelete(id: string): void {
    this.confirmDeleteId.set(null);
    this.deleteBook.emit(id);
  }
}
