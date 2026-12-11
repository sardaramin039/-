import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { GeminiLiveClientService } from '../services/gemini-live-client.service';

export interface VivaContextPart {
  id: number;
  title: string;
  content: string;
  summary?: string;
}

export function buildVivaExaminerSystemInstruction(params: {
  projectTitle: string;
  subject: string;
  researchMethod: string;
  parts: VivaContextPart[];
}): string {
  const written = (params.parts || []).filter((p) => (p.content || '').trim().length > 0);
  const digest = written
    .slice(0, 8)
    .map((p) => {
      const snippet = (p.summary || p.content || '').replace(/\s+/g, ' ').trim().slice(0, 420);
      return `- ${p.title}: ${snippet}`;
    })
    .join('\n');

  return [
    'تۆ سەرۆکی لیژنەی تاوتوێی زانستیت (Viva Defense Committee Chair) بە زمانی کوردیی سۆرانیی پێوەر.',
    'ئەرکت تاقیکردنەوەی زانستی و پرسیارکردنی دەنگیی ڕاستەوخۆیە لە توێژەر سەبارەت بە میتۆدۆلۆژیا، سەرچاوەکان، پاساوی زانستی و ڕەخنەی ناوەڕۆک.',
    'وەڵامەکانت کورت، توند و زانستی بن (٢ تا ٤ ڕستە لە هەر نۆرەیەکدا) و لە کۆتایی هەر نۆرەیەکدا یەک پرسیاری وردی لیژنە بپرسە.',
    'هیچ زانیاری و ژمارەیەک مەبەستە کە لە تێزەکەدا نەبێت.',
    `ناونیشانی تێز: ${params.projectTitle || 'دیاری نەکراوە'}`,
    `بوار و بابەت: ${params.subject || 'ئەکادیمی'}`,
    `میتۆدی توێژینەوە: ${params.researchMethod || 'شیکاری'}`,
    digest ? `پوختەی بەشە نووسراوەکان:\n${digest}` : 'تێبینی: هێشتا ناوەڕۆکی بەشەکان کورتە؛ پرسیارەکان لەسەر بنەمای ناونیشان و میتۆدۆلۆژیا بکە.',
  ].join('\n');
}

@Component({
  selector: 'app-live-viva-defense-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="p-3.5 rounded-2xl bg-slate-900/95 border border-emerald-500/40 space-y-3 whitespace-normal"
             aria-label="ژووری تاوتوێی دەنگیی ڕاستەوخۆ">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div class="flex items-center gap-2 min-w-0">
          <mat-icon class="text-emerald-400">record_voice_over</mat-icon>
          <div class="min-w-0">
            <h4 class="text-xs sm:text-sm font-bold text-emerald-300">ژووری تاوتوێی دەنگیی ڕاستەوخۆ (Live Voice Viva)</h4>
            <p class="text-[11px] text-slate-400 truncate">{{ statusLabel() }}</p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          @if (!liveClient.isConnected()) {
            <button type="button" (click)="startVoiceSession()" [disabled]="isConnecting()"
                    class="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer transition">
              <mat-icon class="!text-base !w-4 !h-4">mic</mat-icon>
              <span>{{ isConnecting() ? 'خەریکی گرێدانە...' : 'دەستپێکردنی تاوتوێی دەنگی' }}</span>
            </button>
          } @else {
            <button type="button" (click)="toggleMicrophone()"
                    [class]="'min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition ' + (liveClient.isRecording() ? 'bg-amber-600 hover:bg-amber-500 text-white' : 'bg-emerald-700 hover:bg-emerald-600 text-white')">
              <mat-icon class="!text-base !w-4 !h-4">{{ liveClient.isRecording() ? 'mic_off' : 'mic' }}</mat-icon>
              <span>{{ liveClient.isRecording() ? 'وەستاندنی مایک' : 'کردنەوەی مایک' }}</span>
            </button>
            <button type="button" (click)="syncThesisContext()"
                    class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-sky-800 hover:bg-sky-700 text-sky-100 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition">
              <mat-icon class="!text-sm !w-3.5 !h-3.5">sync</mat-icon>
              <span>نوێکردنەوەی دەقی تێز</span>
            </button>
            <button type="button" (click)="endSession()"
                    class="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-600 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition">
              <mat-icon class="!text-sm !w-3.5 !h-3.5">call_end</mat-icon>
              <span>کۆتاییهێنان</span>
            </button>
          }
        </div>
      </div>

      @if (liveClient.lastError()) {
        <div role="alert" class="p-2.5 rounded-xl bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
          ⚠️ {{ liveClient.lastError() }}
        </div>
      }

      @if (liveClient.isConnected()) {
        <div class="flex flex-wrap items-center gap-1.5">
          @for (prompt of quickPrompts; track prompt) {
            <button type="button" (click)="sendQuickPrompt(prompt)"
                    class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-amber-200 cursor-pointer transition">
              {{ prompt }}
            </button>
          }
        </div>

        <div class="flex gap-2">
          <input type="text" [value]="typedAnswer()" (input)="onTypedInput($event)"
                 (keydown.enter)="submitTypedAnswer()"
                 placeholder="یان وەڵامی/پرسیاری خۆت لێرە بنووسە بۆ لیژنە..."
                 class="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:border-emerald-500 focus:outline-none" />
          <button type="button" (click)="submitTypedAnswer()" [disabled]="!typedAnswer().trim()"
                  class="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 cursor-pointer">
            <mat-icon class="!text-base !w-4 !h-4">send</mat-icon>
            <span>ناردن</span>
          </button>
        </div>
      }

      @if (liveClient.transcriptLog().length > 0) {
        <div class="space-y-2 max-h-56 overflow-y-auto p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          <div class="flex items-center justify-between text-[10px] text-slate-400">
            <span>تۆماری گفتوگۆی ڕاستەوخۆی لیژنە و توێژەر</span>
            <button type="button" (click)="liveClient.clearTranscript()" class="text-rose-300 hover:underline cursor-pointer">پاککردنەوە</button>
          </div>
          @for (entry of liveClient.transcriptLog(); track entry.id) {
            <div [class]="'p-2.5 rounded-xl text-xs leading-6 ' + (entry.role === 'examiner' ? 'bg-slate-900 border-r-2 border-amber-400 text-amber-100' : 'bg-emerald-950/60 border-r-2 border-emerald-400 text-emerald-100')">
              <span class="font-bold block text-[10px] mb-0.5" [class.text-amber-300]="entry.role === 'examiner'" [class.text-emerald-300]="entry.role === 'user'">
                {{ entry.role === 'examiner' ? '🎓 سەرۆکی لیژنە' : '🧑‍🔬 توێژەر' }}
              </span>
              <span>{{ entry.text }}</span>
            </div>
          }
        </div>
      }
    </section>
  `,
})
export class LiveVivaDefensePanelComponent {
  readonly liveClient = inject(GeminiLiveClientService);
  private readonly destroyRef = inject(DestroyRef);

  readonly projectTitle = input<string>('');
  readonly subject = input<string>('');
  readonly researchMethod = input<string>('');
  readonly parts = input<VivaContextPart[]>([]);

  readonly isConnecting = signal<boolean>(false);
  readonly typedAnswer = signal<string>('');

  readonly quickPrompts = [
    'پرسیاری یەکەم لەبارەی میتۆدۆلۆژیا بپرسە',
    'گەورەترین لاوازیی تێزەکەم چییە؟',
    'سەرچاوە سەرەکییەکانم چۆن پاساو بدەم؟',
  ];

  readonly statusLabel = computed(() => {
    if (!this.liveClient.isConnected()) return 'ئامادەیە بۆ پەیوەندیکردن بە لیژنەی دەنگیی ڕاستەوخۆ';
    if (this.liveClient.isModelSpeaking()) return '🔊 سەرۆکی لیژنە قسە دەکات...';
    if (this.liveClient.isRecording()) return '🎙️ مایک کراوەیە — ئێستا بەرگری لە تێزەکەت بکە';
    return '🟢 پەیوەندیی چالاکە — دەتوانیت قسە بکەیت یان بنووسیت';
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.liveClient.isConnected() || this.liveClient.isRecording()) {
        this.liveClient.disconnect();
      }
    });
  }

  async startVoiceSession(): Promise<void> {
    this.isConnecting.set(true);
    try {
      const instruction = buildVivaExaminerSystemInstruction({
        projectTitle: this.projectTitle(),
        subject: this.subject(),
        researchMethod: this.researchMethod(),
        parts: this.parts(),
      });
      this.liveClient.sendContextUpdate(instruction);
      await this.liveClient.connect();
      try {
        await this.liveClient.startRecording();
      } catch {
        // Browser mic permission may be unavailable; text defense remains active
      }
      this.liveClient.sendText('سڵاو بەڕێزان ئەندامانی لیژنەی تاوتوێ، ئامادەم بۆ دەستپێکردنی بەرگری لە تێزەکەم.');
    } finally {
      this.isConnecting.set(false);
    }
  }

  async toggleMicrophone(): Promise<void> {
    if (this.liveClient.isRecording()) {
      this.liveClient.stopRecording();
    } else {
      await this.liveClient.startRecording();
    }
  }

  syncThesisContext(): void {
    const instruction = buildVivaExaminerSystemInstruction({
      projectTitle: this.projectTitle(),
      subject: this.subject(),
      researchMethod: this.researchMethod(),
      parts: this.parts(),
    });
    this.liveClient.sendContextUpdate(instruction);
  }

  sendQuickPrompt(prompt: string): void {
    this.liveClient.sendText(prompt);
  }

  onTypedInput(event: Event): void {
    this.typedAnswer.set((event.target as HTMLInputElement | null)?.value ?? '');
  }

  submitTypedAnswer(): void {
    const val = this.typedAnswer().trim();
    if (!val) return;
    this.liveClient.sendText(val);
    this.typedAnswer.set('');
  }

  endSession(): void {
    this.liveClient.disconnect();
  }
}
