import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { PartReviewNote } from '../services/workspace-store.service';

@Component({
  selector: 'app-review-notes-drawer',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" class="p-4 rounded-2xl bg-slate-950 border border-amber-500/40 space-y-3 text-xs">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div class="flex items-center gap-2 font-bold text-amber-300">
          <span class="material-icons text-base">rate_review</span>
          <span>تێبینی و ڕاسپاردەکانی سەرپەرشتیار بۆ ئەم بەشە</span>
        </div>
        <div class="flex items-center gap-2 font-mono tabular-nums text-[11px]">
          <span class="text-slate-400">کۆی گشتی: {{ notes().length }}</span>
          <span class="text-slate-600">·</span>
          <span [class.text-amber-300]="openCount() > 0" [class.text-emerald-400]="openCount() === 0">
            چاوەڕوانکراو: {{ openCount() }}
          </span>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <input type="text" [value]="authorInput()" (input)="authorInput.set(readVal($event))"
               placeholder="ناوی سەرپەرشتیار / داوەر"
               class="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none" />
        <input type="text" [value]="noteText()" (input)="noteText.set(readVal($event))"
               (keydown.enter)="addNote()"
               placeholder="تێبینییەکی سەرپەرشتیار یان خاڵی پێداچوونەوە بنووسە..."
               class="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:border-amber-500 focus:outline-none" />
        <button type="button" (click)="addNote()" [disabled]="!noteText().trim()"
                class="min-h-[36px] px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer">
          <span class="material-icons text-sm">add_comment</span>
          <span>تۆمارکردنی تێبینی</span>
        </button>
      </div>

      @if (notes().length === 0) {
        <p class="text-[11px] text-slate-400">
          هێشتا هیچ تێبینییەک لەسەر ئەم بەشە تۆمار نەکراوە. تێبینییەکانی سەرپەرشتیار یان لیژنەی زانستی لێرەدا بپارێزە و پاش چاککردن نیشانەی «چاککرا»یان لێ بدە.
        </p>
      } @else {
        <div class="space-y-2 max-h-56 overflow-y-auto pr-0.5">
          @for (note of notes(); track note.id) {
            <div class="p-3 rounded-xl border flex flex-wrap items-start justify-between gap-2 transition"
                 [class.bg-emerald-950/25]="note.resolved"
                 [class.border-emerald-600/35]="note.resolved"
                 [class.bg-slate-900]="!note.resolved"
                 [class.border-slate-800]="!note.resolved">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                  <strong class="text-amber-300">{{ note.author }}</strong>
                  <span>·</span>
                  <span class="font-mono tabular-nums">{{ formatShortDate(note.createdAt) }}</span>
                  <span>·</span>
                  <span [class.text-emerald-400]="note.resolved" [class.text-amber-200]="!note.resolved">
                    {{ note.resolved ? 'چاککرا' : 'پێویستی بە چاکسازی هەیە' }}
                  </span>
                </div>
                <p class="text-xs leading-6 text-slate-100" [class.line-through]="note.resolved" [class.opacity-70]="note.resolved">
                  {{ note.text }}
                </p>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" (click)="toggleResolved(note.id)"
                        class="min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
                        [class.bg-emerald-700]="!note.resolved"
                        [class.hover:bg-emerald-600]="!note.resolved"
                        [class.text-white]="!note.resolved"
                        [class.bg-slate-800]="note.resolved"
                        [class.text-slate-300]="note.resolved">
                  <span class="material-icons text-xs">{{ note.resolved ? 'undo' : 'check' }}</span>
                  <span>{{ note.resolved ? 'کردنەوە' : 'چاککرا' }}</span>
                </button>
                <button type="button" (click)="removeNote(note.id)" aria-label="سڕینەوەی تێبینی"
                        class="min-h-[30px] px-2 py-1 rounded-lg bg-rose-900/60 hover:bg-rose-700 text-rose-200 text-[11px] cursor-pointer">
                  ✕
                </button>
              </div>
            </div>
          }
        </div>
      }
    </div>
  `
})
export class ReviewNotesDrawerComponent {
  notes = input<PartReviewNote[]>([]);
  notesChange = output<PartReviewNote[]>();

  readonly authorInput = signal<string>('سەرپەرشتیاری زانستی');
  readonly noteText = signal<string>('');
  readonly openCount = computed(() => this.notes().filter((n) => !n.resolved).length);

  readVal(event: Event): string {
    return (event.target as HTMLInputElement | null)?.value || '';
  }

  addNote(): void {
    const text = this.noteText().trim();
    if (!text) return;
    const author = this.authorInput().trim() || 'سەرپەرشتیاری زانستی';
    const nextNote: PartReviewNote = {
      id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      author,
      text,
      resolved: false,
      createdAt: new Date().toISOString()
    };
    this.notesChange.emit([nextNote, ...this.notes()]);
    this.noteText.set('');
  }

  toggleResolved(id: string): void {
    const updated = this.notes().map((n) => (n.id === id ? { ...n, resolved: !n.resolved } : n));
    this.notesChange.emit(updated);
  }

  removeNote(id: string): void {
    this.notesChange.emit(this.notes().filter((n) => n.id !== id));
  }

  formatShortDate(iso: string): string {
    if (!iso) return '';
    return iso.slice(0, 10);
  }
}
