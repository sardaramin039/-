import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, WritableSignal, inject, input, output, signal } from '@angular/core';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { GeminiRequestManagerService } from '../../services/gemini-request-manager.service';
import { WordExportService } from '../../services/word-export';
import { AcademicCitationManager } from '../../services/academic-citation-manager.service';

type BookView = 'mam-preview' | 'mam-window1' | 'mam-window2' | 'workspace' | 'splash';
type WorkspaceTab = 'library' | 'editor' | 'suite' | 'advanced_research' | 'google_drive' | 'platform';
interface CoverInfo { university: string; researcher: string; supervisor: string; year: string; }

interface MamBookHost {
  refineForm: FormGroup;
  mainTab: WritableSignal<WorkspaceTab>;
  academicDarkMode: WritableSignal<boolean>;
}

interface BookPart {
  number: number;
  title: string;
  content: string;
  status: 'pending' | 'writing' | 'complete' | 'error';
  previousSummary: string;
}

@Component({
  selector: 'app-mam-book-library',
  imports: [CommonModule, MatIconModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mam-book-library.component.html',
  styleUrl: './mam-book-library.component.css'
})
export class MamBookLibraryComponent {
  readonly gemini = inject(GeminiRequestManagerService);
  private readonly wordExport = inject(WordExportService);
  private readonly citations = inject(AcademicCitationManager);

  mode = input.required<BookView>();
  host = input.required<MamBookHost>();
  modeChange = output<BookView>();

  parts = signal<BookPart[]>([]);
  readerPart = signal<BookPart | null>(null);
  settingsOpen = signal(false);
  exportDialogOpen = signal(false);
  busy = signal(false);
  paused = signal(false);
  statusMessage = signal('');
  errorMessage = signal('');
  copyStyleOn = signal(false);
  comparisonOn = signal(false);
  styleFileName = signal('');
  compareOneFileName = signal('');
  compareTwoFileName = signal('');
  cover = signal<CoverInfo>({ university: '', researcher: '', supervisor: '', year: String(new Date().getFullYear()) });
  private resumeGeneration: (() => void) | null = null;
  serverKeyStatus = signal<'checking' | 'configured' | 'missing' | 'unavailable'>('checking');
  serverKeyCount = signal(0);

  serverKeyMessage = () => {
    switch (this.serverKeyStatus()) {
      case 'configured': return `کلیلی Gemini لە سێرڤەری پارێزراودا ئامادەیە (${this.serverKeyCount()} کلیل).`;
      case 'missing': return 'کلیلی Gemini لە سێرڤەر نییە. GEMINI_API_KEY لە .env یان Secrets دابنێ و سێرڤەرەکە دووبارە دەست پێ بکە.';
      case 'unavailable': return 'دۆخی API نەزانراوە؛ سێرڤەری ناوخۆیی نوێ بکەرەوە و دووبارە هەوڵ بدەرەوە.';
      default: return 'پشکنینی ڕێکخستنی Gemini لە سێرڤەری ناوخۆیی...';
    }
  };

  totalWords = () => Math.max(1, Number(this.host().refineForm.get('targetPages')?.value) || 1) * 300;
  partCount = () => Math.max(1, Math.ceil((Number(this.host().refineForm.get('targetPages')?.value) || 1) / 10));

  valueOf(event: Event): string { return (event.target as HTMLSelectElement).value; }
  checkedOf(event: Event): boolean { return (event.target as HTMLInputElement).checked; }

  openSettings(): void {
    this.settingsOpen.set(true);
    this.serverKeyStatus.set('checking');
    void fetch('/api/gemini/key-status')
      .then(async response => {
        if (!response.ok) throw new Error(`API status request failed (${response.status}).`);
        return response.json() as Promise<{ configured?: boolean; keyCount?: number }>;
      })
      .then(status => {
        this.serverKeyCount.set(Number(status.keyCount) || 0);
        this.serverKeyStatus.set(status.configured ? 'configured' : 'missing');
      })
      .catch(() => this.serverKeyStatus.set('unavailable'));
  }

  toggleTheme(event: Event): void {
    const enabled = this.checkedOf(event);
    this.host().academicDarkMode.set(enabled);
    if (typeof localStorage !== 'undefined') localStorage.setItem('mam_dark_mode', String(enabled));
  }

  toggleFormControl(controlName: string): void {
    const control = this.host().refineForm.get(controlName);
    if (control) control.setValue(!control.value);
  }

  rememberFile(event: Event, slot: 'style' | 'one' | 'two'): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (slot === 'style') this.styleFileName.set(file.name);
    if (slot === 'one') this.compareOneFileName.set(file.name);
    if (slot === 'two') this.compareTwoFileName.set(file.name);
  }

  updateCover(key: keyof CoverInfo, event: Event): void {
    this.cover.update(current => ({ ...current, [key]: (event.target as HTMLInputElement).value }));
  }

  createParts(): void {
    const form = this.host().refineForm;
    if (form.invalid) {
      form.markAllAsTouched();
      this.errorMessage.set('تکایە ناونیشان و زانیارییە پێویستەکان پڕ بکەرەوە.');
      return;
    }
    const pages = Math.max(1, Math.floor(Number(form.get('targetPages')?.value) || 1));
    const count = Math.ceil(pages / 10);
    form.patchValue({ size: pages, targetWordCount: pages * 300, targetChapters: count, chapterCount: count });
    const title = String(form.get('title')?.value || 'کتێب');
    const outline = form.get('customTOCOn')?.value
      ? String(form.get('customTOCText')?.value || '').split(/\r?\n/).map(line => line.replace(/^\s*[\d٠-٩۰-۹١٢٣٤٥٦٧٨٩]+[.)،:\-]?\s*/, '').trim()).filter(Boolean)
      : [];
    this.parts.set(Array.from({ length: count }, (_, index) => ({
      number: index + 1,
      title: `بەشی ${this.kurdishNumber(index + 1)}: ${outline[index] || title}`,
      content: '',
      status: 'pending',
      previousSummary: ''
    })));
    this.errorMessage.set('');
    this.statusMessage.set(`${count.toLocaleString('ckb-IQ')} بەشی پەیوەست ئامادە کرا.`);
    this.modeChange.emit('mam-window2');
    void this.persistProject();
  }

  async autoWrite(): Promise<void> {
    await this.runSequentially(false);
  }

  async autoHumanize(): Promise<void> {
    await this.runSequentially(true);
  }

  private async runSequentially(humanize: boolean): Promise<void> {
    if (this.busy()) return;
    if (this.parts().length === 0) {
      this.errorMessage.set('هیچ بەشێک نییە؛ تکایە سەرەتا پڕۆژەکە ڕێک بخە.');
      return;
    }
    const form = this.host().refineForm;
    if (form.get('customSourcesOn')?.value && !String(form.get('customSourcesText')?.value || '').trim()) {
      this.errorMessage.set('قوفڵی سەرچاوە تایبەت چالاکە، بەڵام لیستی سەرچاوەکان بەتاڵە؛ بۆ پاراستنی قوفڵ نووسین ڕاگیرا.');
      return;
    }
    this.busy.set(true);
    this.paused.set(false);
    this.errorMessage.set('');
    const stage = humanize ? 'هیومانایزکردن' : 'نووسین';
    try {
      for (let index = 0; index < this.parts().length; index++) {
        await this.waitWhilePaused();
        const part = this.parts()[index];
        if (!humanize && part.status === 'complete') continue;
        if (humanize && !part.content.trim()) continue;
        this.setPart(part.number, { ...part, status: 'writing' });
        this.statusMessage.set(`${stage}: ${part.title}`);
        const previous = index > 0 ? this.parts()[index - 1] : undefined;
        const lastParagraph = previous?.content.trim().split(/\n\s*\n/).at(-1) || '';
        const continuity = previous?.content
          ? `پوختەی بەشی پێشوو:\n${previous.previousSummary}\n\nکۆتا پاراگرافی بەشی پێشوو:\n${lastParagraph.slice(-1200)}`
          : 'ئەمە بەشی یەکەمی کتێبە.';
        const controls: string[] = [];
        if (form.get('roleCritic')?.value) controls.push('ڕۆڵەکانی نووسەر، ڕەخنەگر و پێداچوونەوە بە نۆرە جێبەجێ بکە؛ کێشەکان چاک بکە پێش دەرکردنی دەق.');
        if (form.get('dialectThesis')?.value) controls.push('هەر بڕگەیەک بە شێوازی دیالێکتیکی ڕەخنەیی (ئارگومێنت، دژە-ئارگومێنت و کۆبەندی) ڕێک بخە بێ نووسینی وشە قاڵبکراوەکانی (تێز، دژەتێز، سێنتێز).');
        if (this.copyStyleOn() && String(form.get('copyStyleText')?.value || '').trim()) controls.push(`تایبەتمەندییەکانی شێوازی ئەم نموونەیە وەربگرە، بەڵام دەقەکە لە خۆت دروست بکە:\n${form.get('copyStyleText')?.value}`);
        if (this.comparisonOn()) controls.push(`بەراورد لەسەر ئەم تەوەرە بکە: ${form.get('compareAspect')?.value || ''}\nسەرچاوەی یەکەم:\n${form.get('compareFile1')?.value || ''}\nسەرچاوەی دووەم:\n${form.get('compareFile2')?.value || ''}`);
        if (form.get('customSourcesOn')?.value) controls.push(`قوفڵی سەرچاوە: تەنها لەم لیستە سەرچاوە بدە و هیچ سەرچاوەیەکی تر زیاد مەکە:\n${form.get('customSourcesText')?.value}`);
        if (form.get('customTOCOn')?.value) controls.push(`قوفڵی پێڕست: سەردێڕ و ڕیزبەندیی دیاریکراو مەگۆڕە:\n${form.get('customTOCText')?.value}`);
        controls.push(`شێوازی پەراوێز: ${form.get('citationStyle')?.value || 'chicago'}.`);
        const directives = humanize
          ? 'تەنها دەقی کوردیی ئەم بەشە بە شێوەی مرۆیی، ڕەوان و ئەکادیمی بازنووسە؛ ناوەڕۆک و بەڵگەکان بپارێزە.'
          : 'بەشێکی کوردیی ڕەسەن، ڕێکخراو و ئەکادیمی بنووسە. دروستکردنی سەرچاوە و زانیاریی ساختە مەکە. بەردەوام بە لە کۆتا بیرۆکەی بەشی پێشوو.';
        const prompt = `${directives}\n\nناونیشانی کتێب: ${form.get('title')?.value}\nبابەت: ${form.get('discipline')?.value}\nجۆری نووسین: ${form.get('writingType')?.value}\nئاست: ${form.get('academicLevel')?.value}\n${controls.join('\n\n')}\n${continuity}\n\n${humanize ? `دەقی ئێستا:\n${part.content}` : `ناونیشانی بەش: ${part.title}\nئامانج: نزیکەی ${Math.ceil(this.totalWords() / this.parts().length)} وشە.`}`;
        const content = await this.gemini.callGeminiApi(
          prompt,
          'وەک مامۆستای زانکۆیی کوردی بنووسە. ڕێنووسی کوردی، ڕێکخستنی بەش و پەیوەندیی زنجیرەیی بپارێزە.',
          {
            temperature: Number(this.host().refineForm.get('temperature')?.value) || 0.7,
            thinkingBudgetTokens: Number(this.host().refineForm.get('thinkingTokens')?.value) || 8192,
            maxOutputTokens: Number(this.host().refineForm.get('writingTokens')?.value) || 8192,
            model: this.gemini.preferredModel()
          }
        );
        if (!content.trim()) throw new Error(`بەشی ${part.number} وەڵامی بەتاڵی وەرگرت.`);
        this.setPart(part.number, {
          ...this.parts().find(item => item.number === part.number)!,
          content,
          previousSummary: this.extractSummary(content),
          status: 'complete'
        });
        await this.persistProject();
      }
      this.statusMessage.set(humanize ? 'هیومانایزکردنی بەشە ئامادەکان تەواو بوو.' : 'نووسینی زنجیرەیی تەواو بوو.');
    } catch (error) {
      const current = this.parts().find(part => part.status === 'writing');
      if (current) this.setPart(current.number, { ...current, status: 'error' });
      this.errorMessage.set(error instanceof Error ? error.message : 'نووسینی بەشەکان سەرکەوتوو نەبوو.');
    } finally {
      this.paused.set(false);
      this.resumeGeneration?.();
      this.resumeGeneration = null;
      this.busy.set(false);
    }
  }

  togglePause(): void {
    if (!this.busy()) return;
    if (this.paused()) {
      this.paused.set(false);
      this.resumeGeneration?.();
      this.resumeGeneration = null;
      this.statusMessage.set('نووسینی زنجیرەیی بەردەوام بوو.');
      return;
    }
    this.paused.set(true);
    this.statusMessage.set('نووسین لە کۆتایی بەشی جاری ڕادەوەستێت.');
  }

  private async waitWhilePaused(): Promise<void> {
    while (this.paused()) {
      await new Promise<void>(resolve => { this.resumeGeneration = resolve; });
      this.resumeGeneration = null;
    }
  }

  async reviewStructure(): Promise<void> {
    if (this.busy()) return;
    const title = String(this.host().refineForm.get('title')?.value || '');
    const names = this.parts().map(part => part.title).join('\n');
    if (!names) {
      this.errorMessage.set('پێش پێداچوونەوە، بەشەکان دروست بکە.');
      return;
    }
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      const result = await this.gemini.callGeminiApi(`ناونیشانی کتێب: ${title}\nئەم سەردێڕانە ڕێک بخە و تەنها هەمان ژمارەی سەردێڕ بە هێڵی جیاواز بگەڕێنەوە:\n${names}`, 'تەنها پێکهاتە و ناونیشانەکان بە کوردیی ڕوون چاک بکە.');
      const updated = result.split(/\r?\n/).map(line => line.replace(/^\s*[\d٠-٩۰-۹١٢٣٤٥٦٧٨٩]+[.)،:\-]?\s*/, '').trim()).filter(Boolean);
      if (updated.length !== this.parts().length) throw new Error('وەڵامی پێداچوونەوە ژمارەی سەردێڕەکان گۆڕی؛ ناونیشانەکان نەگۆڕدران.');
      this.parts.update(parts => parts.map((part, index) => ({ ...part, title: updated[index] })));
      this.statusMessage.set('ناونیشانی بەشەکان چاککران.');
      await this.persistProject();
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'پێداچوونەوەی پێکهاتە سەرکەوتوو نەبوو.');
    } finally {
      this.busy.set(false);
    }
  }

  openReader(number: number): void {
    const part = this.parts().find(item => item.number === number);
    if (part?.status === 'complete') this.readerPart.set({ ...part });
  }

  updatePartContent(number: number, event: Event): void {
    const content = (event.target as HTMLTextAreaElement).value;
    this.setPart(number, { ...this.parts().find(part => part.number === number)!, content });
    this.readerPart.update(part => part?.number === number ? { ...part, content } : part);
    void this.persistProject();
  }

  async saveAll(format: 'docx' | 'pdf'): Promise<void> {
    const chapters = this.parts().map(part => ({ title: part.title, content: part.content }));
    if (chapters.length === 0) {
      this.errorMessage.set('هیچ بەشێک بۆ هەناردەکردن نییە.');
      return;
    }
    if (chapters.some(chapter => !chapter.content.trim())) {
      this.errorMessage.set('هەموو بەشەکان هێشتا تەواو نەکراون؛ پێش Save All نووسینیان تەواو بکە.');
      return;
    }
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      const title = String(this.host().refineForm.get('title')?.value || 'کتێب');
      const cover = this.cover();
      const footnotes = this.citations.getAllFootnotes().map(item => item.formattedFootnote).join('\n');
      const sources = this.citations.getAllSources().map(source =>
        `${source.author} (${source.year})، ${source.title}، ${source.publisherOrJournal}${source.citedPageOrNote ? `، ${source.citedPageOrNote}` : ''}`
      ).join('\n');
      const allChapters = [
        { title: 'بەرگی تێز', content: `${title}\n${cover.university}\n${cover.researcher}\n${cover.supervisor}\n${cover.year}` },
        ...chapters,
        { title: 'پەراوێز', content: footnotes || 'هیچ پەراوێزێک تۆمار نەکراوە.' },
        { title: 'لیستی سەرچاوەکان', content: sources || 'هیچ سەرچاوەیەک تۆمار نەکراوە.' }
      ];
      if (format === 'docx') {
        const blob = await this.wordExport.generateDocxBlob(title, String(this.host().refineForm.get('discipline')?.value || ''), String(this.host().refineForm.get('academicLevel')?.value || ''), allChapters);
        this.downloadBlob(blob, `${this.safeFilename(title)}.docx`);
        this.statusMessage.set('کتێبەکە بە فایلی Word هەناردە کرا.');
      } else {
        this.wordExport.exportToPrintablePdf({
          title,
          discipline: String(this.host().refineForm.get('discipline')?.value || ''),
          academicLevel: String(this.host().refineForm.get('academicLevel')?.value || ''),
          chapters: allChapters
        });
        this.statusMessage.set('پەنجەرەی چاپی PDF کراوەتەوە؛ لەوێدا PDF پاشەکەوت بکە.');
      }
      this.exportDialogOpen.set(false);
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'هەناردەکردنی Word سەرکەوتوو نەبوو.');
    } finally {
      this.busy.set(false);
    }
  }

  excerpt(text: string): string { return text.length > 260 ? `${text.slice(0, 260)}…` : text; }

  openTool(tab: WorkspaceTab): void {
    this.host().mainTab.set(tab);
    this.modeChange.emit('workspace' as BookView);
  }

  private async persistProject(): Promise<void> {
    try {
      const response = await fetch('/api/local-storage/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: `projects/${this.safeFilename(String(this.host().refineForm.get('title')?.value || 'book'))}.json`,
          data: { form: this.host().refineForm.getRawValue(), parts: this.parts(), cover: this.cover() }
        })
      });
      if (!response.ok) throw new Error(`Local project save failed (${response.status}).`);
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : 'پاشەکەوتی لۆکاڵی سەرکەوتوو نەبوو.');
    }
  }

  private setPart(number: number, updated: BookPart): void {
    this.parts.update(parts => parts.map(part => part.number === number ? updated : part));
  }

  private downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  private safeFilename(value: string): string {
    return value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 100) || 'book';
  }

  private kurdishNumber(number: number): string {
    return number.toLocaleString('ckb-IQ');
  }

  private extractSummary(text: string): string {
    return text.split(/\n\s*\n/).map(paragraph => paragraph.trim()).filter(Boolean).slice(0, 2).join('\n\n').slice(0, 800);
  }
}
