import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

export interface ManualSourcePayload {
  title: string;
  author: string;
  year: number | null;
  venue: string;
  doi: string;
  url: string;
  claim: string;
}

export interface ClaimTracePayload {
  text: string;
  snippet: string;
  page: string;
}

@Component({
  selector: 'app-source-verification-modals',
  imports: [MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscape()'
  },
  template: `
    @if (showManualModal()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" dir="rtl">
        <div class="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl font-serif text-right text-xs">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 class="text-sm font-bold text-slate-100 flex items-center gap-2">
              <mat-icon class="text-indigo-400">menu_book</mat-icon>
              داواکردنی سەرچاوەی دەستی لە بەکارهێنەر (Enter User Source)
            </h4>
            <button type="button" (click)="closeManual.emit()" aria-label="داخستن" class="text-slate-400 hover:text-white cursor-pointer">
              <mat-icon class="!text-sm">close</mat-icon>
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div class="md:col-span-2">
              <label class="block text-[11px] font-bold text-slate-300 mb-1">ناونیشانی سەرچاوە / کتێب / توێژینەوە (پێویستە):</label>
              <input
                type="text"
                [value]="manualTitle()"
                (input)="manualTitle.set(readValue($event))"
                placeholder="ناونیشانی فەرمی..."
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-sans" />
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">نووسەر(ان) (بە فاریزە جیایان بکەرەوە):</label>
              <input
                type="text"
                [value]="manualAuthor()"
                (input)="manualAuthor.set(readValue($event))"
                placeholder="د. ئەحمەد، د. سۆران..."
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-sans" />
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">ساڵی بڵاوبوونەوە:</label>
              <input
                type="number"
                [value]="manualYear() ?? ''"
                (input)="onYearInput($event)"
                placeholder="2023"
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">گۆڤار / زانکۆ / چاپخانە:</label>
              <input
                type="text"
                [value]="manualVenue()"
                (input)="manualVenue.set(readValue($event))"
                placeholder="گۆڤاری زانکۆی سۆران..."
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-sans" />
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">DOI (ئەگەر هەیە):</label>
              <input
                type="text"
                [value]="manualDoi()"
                (input)="manualDoi.set(readValue($event))"
                placeholder="10.xxxx/..."
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>

            <div class="md:col-span-2">
              <label class="block text-[11px] font-bold text-slate-300 mb-1">لینک یان URLی فەرمی:</label>
              <input
                type="url"
                [value]="manualUrl()"
                (input)="manualUrl.set(readValue($event))"
                placeholder="https://..."
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>

            <div class="md:col-span-2">
              <label class="block text-[11px] font-bold text-slate-300 mb-1">بانگەشە یان بەڵگەی پەیوەندیدار لە تێزدا:</label>
              <textarea
                [value]="manualClaim()"
                (input)="manualClaim.set(readValue($event))"
                rows="2"
                placeholder="ئەم سەرچاوەیە چ دەسەلمێنێت لە تێزەکەتدا..."
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500"></textarea>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
            <button
              type="button"
              (click)="closeManual.emit()"
              class="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer">
              پاشگەزبوونەوە
            </button>
            <button
              type="button"
              (click)="emitManualSubmit()"
              [disabled]="!manualTitle().trim()"
              class="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 text-white font-bold rounded-xl transition cursor-pointer">
              پشکنین و تۆمارکردن
            </button>
          </div>
        </div>
      </div>
    }

    @if (claimTraceSourceId()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" dir="rtl">
        <div class="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl font-serif text-right text-xs">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 class="text-sm font-bold text-slate-100 flex items-center gap-2">
              <mat-icon class="text-indigo-400">hub</mat-icon>
              بەستنەوەی بانگەشە بە سەرچاوە (Claim-to-Source Traceability)
            </h4>
            <button type="button" (click)="closeClaimTrace.emit()" aria-label="داخستن" class="text-slate-400 hover:text-white cursor-pointer">
              <mat-icon class="!text-sm">close</mat-icon>
            </button>
          </div>

          <div class="space-y-3">
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">بانگەشەی ئەکادیمی (Thesis Claim):</label>
              <textarea
                [value]="claimText()"
                (input)="claimText.set(readValue($event))"
                rows="3"
                placeholder="دەقی بانگەشەکە بنووسە کە لە تێزدا پشت بەم سەرچاوەیە دەبەستێت..."
                class="w-full p-2.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500"></textarea>
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">دەقی بەڵگەی دەقاودەق (Evidence Snippet):</label>
              <textarea
                [value]="claimSnippet()"
                (input)="claimSnippet.set(readValue($event))"
                rows="2"
                placeholder="ڕستەی سەلمێنەر لە سەرچاوەکەوە..."
                class="w-full p-2.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500"></textarea>
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">ژمارەی لاپەڕە لە سەرچاوەکە:</label>
              <input
                type="text"
                [value]="claimPage()"
                (input)="claimPage.set(readValue($event))"
                placeholder="بۆ نموونە: ٤٥ یان 120-125"
                class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
            <button
              type="button"
              (click)="closeClaimTrace.emit()"
              class="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer">
              داخستن
            </button>
            <button
              type="button"
              (click)="emitClaimSave()"
              [disabled]="!claimText().trim()"
              class="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white font-bold rounded-xl transition cursor-pointer">
              چەسپاندنی بەستنەوە
            </button>
          </div>
        </div>
      </div>
    }
  `
})
export class SourceVerificationModalsComponent {
  showManualModal = input<boolean>(false);
  initialManualTitle = input<string>('');
  initialManualDoi = input<string>('');

  claimTraceSourceId = input<string | null>(null);
  initialClaimText = input<string>('');
  initialClaimSnippet = input<string>('');
  initialClaimPage = input<string>('');

  closeManual = output<void>();
  submitManual = output<ManualSourcePayload>();
  closeClaimTrace = output<void>();
  saveClaimTrace = output<ClaimTracePayload>();

  manualTitle = signal('');
  manualAuthor = signal('');
  manualYear = signal<number | null>(null);
  manualVenue = signal('');
  manualDoi = signal('');
  manualUrl = signal('');
  manualClaim = signal('');

  claimText = signal('');
  claimSnippet = signal('');
  claimPage = signal('');

  constructor() {
    effect(() => {
      if (this.showManualModal()) {
        this.manualTitle.set(this.initialManualTitle());
        this.manualAuthor.set('');
        this.manualYear.set(null);
        this.manualVenue.set('');
        this.manualDoi.set(this.initialManualDoi());
        this.manualUrl.set('');
        this.manualClaim.set('');
      }
    });

    effect(() => {
      if (this.claimTraceSourceId()) {
        this.claimText.set(this.initialClaimText());
        this.claimSnippet.set(this.initialClaimSnippet());
        this.claimPage.set(this.initialClaimPage());
      }
    });
  }

  readValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  onYearInput(event: Event): void {
    const raw = this.readValue(event).trim();
    const parsed = raw ? Number(raw) : null;
    this.manualYear.set(parsed !== null && Number.isFinite(parsed) ? parsed : null);
  }

  emitManualSubmit(): void {
    if (!this.manualTitle().trim()) return;
    this.submitManual.emit({
      title: this.manualTitle(),
      author: this.manualAuthor(),
      year: this.manualYear(),
      venue: this.manualVenue(),
      doi: this.manualDoi(),
      url: this.manualUrl(),
      claim: this.manualClaim()
    });
  }

  emitClaimSave(): void {
    if (!this.claimText().trim()) return;
    this.saveClaimTrace.emit({
      text: this.claimText(),
      snippet: this.claimSnippet(),
      page: this.claimPage()
    });
  }

  onEscape(): void {
    if (this.showManualModal()) {
      this.closeManual.emit();
    } else if (this.claimTraceSourceId()) {
      this.closeClaimTrace.emit();
    }
  }
}
