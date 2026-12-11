import { Injectable } from '@angular/core';
import { GatewayAcademicLevel, SubSectionWritePayload } from './unified-writing-gateway.service';
import { InterChapterContext } from './chapter-memory-guard.service';
import { normalizeKurdishAcademicProse } from '../../lib/gemini/kurdish-orthography.helper';

export interface ArchivedBookPartRecord {
  id: number;
  title: string;
  chapterLabel?: string;
  axisTitle?: string;
  subBranches?: string[];
  chapterObjective?: string;
  targetPages: number;
  targetWords: number;
  content: string;
  summary: string;
  wordCount: number;
  lastFootnoteNum?: number;
  sourcesLedger?: string;
  status: 'pending' | 'writing' | 'completed' | 'humanizing' | 'humanized' | 'error';
  errorMsg?: string;
}

export interface ArchivedBookRecord {
  id: string;
  title: string;
  subject: string;
  writingType: string;
  academicLevel: string;
  targetPages: number;
  parts: ArchivedBookPartRecord[];
  updatedAt: string;
}

export interface DirectGeminiOptions {
  selectedModel: string;
  temperature: number;
  thinkingTokens: number;
  outputTokens: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface WritePartBuilderInput {
  projectTitle: string;
  subject: string;
  researchMethod?: string;
  writingType: string;
  academicLevel: string;
  mappedLevel: GatewayAcademicLevel;
  citationStyle: string;
  partId: number;
  totalParts: number;
  partTitle: string;
  axisTitle?: string;
  subBranches?: string[];
  chapterObjective?: string;
  targetPages: number;
  targetWords: number;
  prevEnding: string;
  nextPartTitle: string;
  interMemory: InterChapterContext;
  combinedSources: string;
  roleTriAgent: boolean;
  dialecticMode: boolean;
  copyStyleMode: boolean;
  styleSampleText: string;
  comparisonMode: boolean;
  compareText1: string;
  compareText2: string;
  comparisonAxis: string;
  customSourcesMode: boolean;
  customOutlineMode: boolean;
  customOutlineText: string;
  manuscriptTocMap?: string;
}

const DIRECT_SYSTEM_PROMPT =
  'تۆ پڕۆفیسۆر و توێژەرێکی باڵای ئەکادیمیی کوردیت (سۆرانیی پێوەر). یاسا پۆڵایینەکان: ١. لە یەک گەڕدا هەر چوار قۆناغی (نووسینی زانستی، ڕەخنەی میتۆدی، پێداچوونەوەی زمانەوانی، و هیومانیزی ١٠٠٪ مرۆیی) جێبەجێ بکە بە پەرەگرافی تێروتەسەل و بەبێ خاڵبەندیی ڕۆبۆتی. ٢. پابەندی ١٠٠٪ بە پێڕست و ناوەڕۆک: هەرگیز ناونیشانی سەرەکیی تێزەکە لەناو ناونیشانی بەش و تەوەر و لقەکاندا دووبارە مەکەرەوە و هەموو لقە دیاریکراوەکانی ئەم بەشە بە ڕێکی و بە ناونیشانی ### بنووسە تا پێڕست و ناوەڕۆک هاوتای تەواو بن. ٣. هەر دەق، بیرۆکە، وتەی ڕاستەوخۆ یان زانیارییەکی وەرگیراو لە سەرچاوەکان بخەرە ناو کەوانە (...) و ڕاستەوخۆ کۆدی سەرچاوەی پێدراو وەک (دارا دوو داری دیت)[SRC_1] یان (دارا دوو داری دیت)[USR_1] یان (دەقی وەرگیراو){{CITE:SRC_1}} پێوە بلکێنە تا سیستەم خۆکارانە بیکات بە (دارا دوو داری دیت)١ و بیبلۆگرافیای بۆ دابنێت. ٤. پێشینە و گرنگیی زیاتر بدە بە کتێبە زانستییەکان، تێزەکانی دکتۆرا و نامەکانی ماستەر و تەنها ئەو سەرچاوە باوەڕپێکراوانە بەکاربهێنە کە لە پرۆمپتدا دراون و هەرگیز سەرچاوە، نووسەر، ساڵ یان DOI/ISBNـێکی خەیاڵی دامەتاشە. ٥. شیکاریی دیالێکتیکی قووڵ (ئارگومێنت، دژە-ئارگومێنت و کۆبەندی ڕەخنەیی) بە شێوەی ئاوێتە و سروشتی لەناو پەڕەگرافەکاندا بنووسە و هەرگیز وشە قاڵبکراوەکانی (تێز، دژەتێز، دژە تێز، سێنتێز، سەنتێز) لەناو پەڕەگراف یان ناونیشانەکاندا مەنووسە.';

@Injectable({ providedIn: 'root' })
export class AppWorkspaceHelpersService {
  normalizeKurdish(text: string): string {
    return normalizeKurdishAcademicProse(text || '');
  }


  buildInitialParts(_title: string, totalPages: number, count: number, customOutlineMode: boolean, customOutlineText: string) {
    const pagesPerPart = Math.max(1, Math.round(totalPages / count));
    const customLines = customOutlineMode ? customOutlineText.split('\n').map((l) => l.trim()).filter(Boolean) : [];
    const fallbackAxes = ['دەروازەی میتۆدی و چوارچێوەی توێژینەوە', 'بنەما تیۆری و چەمکناسییەکان', 'پێداچوونەوەی ڕەخنەییی ئەدەبیاتی پێشوو', 'شیکاریی پێکهاتەیی و ڕەهەندە سەرەکییەکان', 'لایەنی پراکتیکی و بەراوردکاریی بەڵگەمەند'];
    const list = [];
    for (let i = 1; i <= count; i++) {
      let pt = customLines[i - 1] || '';
      if (!pt) {
        if (i === 1) pt = 'بەشی ١: دەروازەی گشتی و چوارچێوەی میتۆدیی توێژینەوە';
        else if (i === count) pt = 'بەشی ' + i + ': ئەنجامگیریی زانستی، ڕاسپاردەکان و لیستی سەرچاوەکان';
        else pt = 'بەشی ' + i + ': ' + fallbackAxes[(i - 1) % fallbackAxes.length];
      }
      list.push({
        id: i, title: pt, targetPages: pagesPerPart, targetWords: pagesPerPart * 300,
        content: '', summary: '', lastFootnoteNum: 0, sourcesLedger: '', wordCount: 0, status: 'pending' as const
      });
    }
    return list;
  }

  buildWriteRequest(cfg: WritePartBuilderInput): { payload: SubSectionWritePayload; instructions: string } {
    const startFn = cfg.interMemory.lastFootnoteNum + 1;
    const branches = (cfg.subBranches || []).map((b) => b.trim()).filter(Boolean);
    const axisLabel = (cfg.axisTitle || '').trim() || cfg.partTitle;
    const branchesBlock = branches.length
      ? 'گرێبەستی هاوتابوونی پێڕست و ناوەڕۆک (پێویستە ڕێک ئەم ناونیشانانە وەک ### لە دەقەکەدا بەکاربهێنرێن بێ دووبارەکردنەوەی ناونیشانی سەرەکی):\n' +
        branches.map((b, i) => `### ${cfg.partId}.${i + 1} ${b.replace(/^[\d٠-٩]+(?:\.[\d٠-٩]+)*\s*[-–:.]?\s*/, '')}`).join('\n')
      : '';

    const instructions = [
      'تۆ پڕۆفیسۆرێکی باڵای نووسینی ئەکادیمی و توێژینەوەی زانستیت بە زمانی کوردیی ستاندارد (سۆرانیی پێوەر).',
      `ناونیشانی گشتی (تەنها بۆ چوارچێوە، لە ناونیشانەکانی ناوەوە دووبارەی مەکەرەوە): «${cfg.projectTitle}»`,
      `بوار: ${cfg.subject} | ڕێبازەکانی لێکۆڵینەوە: ${cfg.researchMethod || 'میتۆدی وەسفی + میتۆدی شیکاری'} | جۆر: ${cfg.writingType} | ئاست: ${cfg.academicLevel}`,
      `بەشی ئێستا (${cfg.partId} لە ${cfg.totalParts}): ${cfg.partTitle} | تەوەری سەرەکی: ${axisLabel} (${cfg.targetPages} لاپەڕە / ${cfg.targetWords} وشە).`,
      cfg.chapterObjective ? `ئامانجی ئەم بەشە: ${cfg.chapterObjective}` : '',
      cfg.manuscriptTocMap || '',
      branchesBlock,
      `یاسا پۆڵایینەکانی سەرچاوە (کتێب، تێزی دکتۆرا و نامەی ماستەر)، کەوانە () و پەراوێز (${cfg.citationStyle}):\n` +
        `١. هەر بابەت، وتە، پێناسە یان دەقێکی وەرگیراو لە سەرچاوەکان، بە ناچاری بخەرە ناو کەوانە (...) و ڕاستەوخۆ کۆدی سەرچاوەکەی پێوە بلکێنە بێ بۆشایی وەک: (دارا دوو داری دیت)[SRC_1] یان (دەقی وەرگیراو)[USR_1] تا سیستەم بیکات بە (دارا دوو داری دیت)١.\n` +
        `٢. ئەگەر سەرچاوەکانی خوارەوە کۆدی [SRC_#] یان [USR_#]ـیان هەبوو، تەنها ئەو کۆدانە بەکاربهێنە و خۆت پەراوێزی ژمارەیی یان لیستی سەرچاوەی دووبارە دامەنێ (سیستەمی پەراوێز خۆکارانە لە [${startFn}]ـەوە ژمارەیان بۆ دادەنێت و پەراوێزی کۆتاییان بۆ دروست دەکات).\n` +
        `٣. گرنگیی تایبەت و پێشینە بدە بە سەرچاوەکانی [تێزی دکتۆرا]، [نامەی ماستەر] و [کتێبی ئەکادیمی] لە لیستی خوارەوەدا و زۆرترین سەرچاوەی جۆراوجۆر و ورد تێکەڵ بکە، بێ دروستکردنی هیچ سەرچاوەیەکی خەیاڵی.\n` +
        `٤. کاتێک هیچ سەرچاوەیەکی کۆددار نەدراوە، بانگەشەکان بە نیشانەی پێویستی بە بەڵگە دیاری بکە و هیچ سەرچاوەیەک دروست مەکە.\n` +
        `٥. هاوسەنگیی مەعریفی و میتۆدی: لە بری دەربڕینی ڕەهای وەک «١٠٠٪ دەیسەلمێنێت»، دەرەنجامەکان بە ڕێبازی (${cfg.researchMethod || 'شیکاری'}) و زمانی وریایی زانستی ببەستەرەوە، دژە-بۆچوون و سنووردارییەکان لەناو پەڕەگرافدا بخەرە ڕوو و دەقی سەرچاوەی تەواو [OA Full-Text] لە کورتەی تیۆری جیا بکەرەوە.`,
      cfg.roleTriAgent ? 'یاسای ڕۆڵی ٣-ئەجێنت چالاکە (نووسەر + ڕەخنەگری میتۆدی + پێداچوونەوەی زمانەوانی).' : '',
      cfg.dialecticMode ? 'یاسای دیالێکتیک چالاکە: شیکاریی قووڵی (ئارگومێنت، دژە-ئارگومێنت و کۆبەندی ڕەخنەیی) بە شێوەی ئاوێتە لەناو پەڕەگرافەکاندا بکە بێ نووسینی وشە قاڵبکراوەکانی (تێز، دژەتێز، سێنتێز) یان (سەنتێز) لە هیچ شوێنێکی دەقەکەدا.' : '',
      cfg.copyStyleMode && cfg.styleSampleText ? 'یاسای کۆپی ستایل:\n' + cfg.styleSampleText.slice(0, 3500) : '',
      cfg.comparisonMode ? `بەراوردکاری (${cfg.comparisonAxis}):\n١) ${cfg.compareText1.slice(0, 3000)}\n٢) ${cfg.compareText2.slice(0, 3000)}` : '',
      cfg.combinedSources ? 'سەرچاوە زانستییە باوەڕپێکراوەکان (تێزی دکتۆرا، نامەی ماستەر، کتێب و گۆڤاری زانستی) و بڕگەکانی RAG (دەقی وەرگیراو لەناو کەوانە () دابنێ و کۆدەکانیان وەک (دەق)[SRC_1] یان (دەق)[USR_1] پێوە بلکێنە):\n' + cfg.combinedSources : '',
      cfg.interMemory.lockedTerminology.length ? 'زاراوە جێگیرەکان: ' + cfg.interMemory.lockedTerminology.join('، ') : '',
      cfg.interMemory.memoryLines.length ? 'بیرگەی پێکهاتەیی بەشەکانی پێشوو:\n' + cfg.interMemory.memoryLines.join('\n') : '',
      cfg.interMemory.cumulativeSourcesLedger ? 'تۆماری سەرچاوەکانی پێشوو:\n' + cfg.interMemory.cumulativeSourcesLedger.slice(-2500) : '',
      cfg.prevEnding ? 'دوایین پەرەگرافی بەشی پێشوو:\n' + cfg.prevEnding : '',
      'ئێستا دەقی تەواوی ئەم بەشە بە هاوتایی تەواو لەگەڵ لقە دیاریکراوەکانی پێڕست، ئاوێتەکردنی شیکاری لەناو پەڕەگرافەکاندا، و دانانی هەر دەقێکی وەرگیراو لەناو کەوانە (...) بە کۆدی پەراوێزەوە بنووسە:'
    ].filter(Boolean).join('\n\n');

    const payload: SubSectionWritePayload = {
      thesisTitle: cfg.projectTitle || 'لێکۆڵینەوەی زانستیی نوێ',
      level: cfg.mappedLevel,
      discipline: cfg.subject,
      lockedTerminology: cfg.interMemory.lockedTerminology.length ? cfg.interMemory.lockedTerminology : undefined,
      chapterTitle: cfg.partTitle,
      chapterObjective: cfg.chapterObjective || `شیکاریی زانستیی قووڵی تەوەری: ${axisLabel}`,
      sectionTitle: axisLabel,
      subSection: {
        code: String(cfg.partId),
        title: cfg.partTitle,
        targetWords: cfg.targetWords,
        microTopicsToCover: branches.length ? branches : [axisLabel],
        transitionFromPreviousGoal: cfg.prevEnding ? 'گرێدانی ڕاستەوخۆ بە کۆتایی بەشی پێشوو' : 'دەستپێکی زانستیی پتەو',
        transitionToNextGoal: cfg.nextPartTitle ? ('ئامادەسازی بۆ بەشی داهاتوو: ' + cfg.nextPartTitle) : 'ئەنجامگیریی کۆتایی'
      },
      previousClosingParagraph: cfg.prevEnding,
      cumulativeChapterMemory: cfg.interMemory.memoryLines,
      nextSubSectionTitle: cfg.nextPartTitle || undefined,
      verifiedLibrarySourcesText: cfg.combinedSources || undefined,
      citationStyle: cfg.citationStyle,
      initialFootnoteNumber: cfg.interMemory.lastFootnoteNum,
      academicControls: {
        customSourcesEnabled: cfg.customSourcesMode,
        customSourcesList: cfg.customSourcesMode ? cfg.combinedSources : undefined,
        customOutlineEnabled: cfg.customOutlineMode,
        customOutlineText: cfg.customOutlineMode ? cfg.customOutlineText : undefined,
        dialecticModeEnabled: cfg.dialecticMode,
        writerCriticReviewerEnabled: cfg.roleTriAgent,
        styleMimicryEnabled: cfg.copyStyleMode,
        styleReferenceSample: cfg.copyStyleMode ? cfg.styleSampleText.slice(0, 3500) : undefined,
        comparativeModeEnabled: cfg.comparisonMode,
        comparativeSourceOne: cfg.comparisonMode ? cfg.compareText1.slice(0, 3000) : undefined,
        comparativeSourceTwo: cfg.comparisonMode ? cfg.compareText2.slice(0, 3000) : undefined,
        comparativeAxis: cfg.comparisonMode ? cfg.comparisonAxis : undefined
      }
    };
    return { payload, instructions };
  }

  buildToolPrompt(tool: string, combined: string): string {
    if (tool === 'viva') return 'وەک لیژنەی تاوتوێی دکتۆرا و ماستەر، ٥ پرسیاری قووڵی میتۆدی و زانستی لەگەڵ وەڵامی نموونەیی لەسەر ئەم دەقە ئامادە بکە:\n' + combined;
    if (tool === 'plagiarism') return 'ڕاپۆرتی وردبینیی ڕەسەنایەتیی زانستی، پشکنینی پەراوێزەکان و هەڵسەنگاندنی ئاستی ئەکادیمی بۆ ئەم دەقە بنووسە:\n' + combined;
    if (tool === 'abstract') return 'بۆ ئەم توێژینەوەیە (١) پوختەیەکی زانستی بە کوردی، (٢) الملخص بە عەرەبی، (٣) Abstract بە ئینگلیزی، و (٤) لیستی یەکگرتووی سەرچاوەکان ئامادە بکە:\n' + combined;
    if (tool === 'glossary') return 'گرنگترین زاراوە زانستییەکانی ناو ئەم دەقە دەربهێنە بە ٤ زمان (کوردی، ئینگلیزی، عەرەبی، فارسی) لەگەڵ پێناسەی زانستی:\n' + combined;
    return combined;
  }

  openIdb(): Promise<IDBDatabase> {
    return new Promise((res, rej) => {
      const r = indexedDB.open('MamLibraryDB', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('books')) r.result.createObjectStore('books', { keyPath: 'id' }); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }

  async saveBookToIdb(record: ArchivedBookRecord): Promise<ArchivedBookRecord[]> {
    const db = await this.openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('books', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      tx.objectStore('books').put(record);
    });
    db.close();
    return this.loadArchiveList();
  }

  async loadArchiveList(): Promise<ArchivedBookRecord[]> {
    const db = await this.openIdb();
    return new Promise((resolve) => {
      const tx = db.transaction('books', 'readonly');
      const req = tx.objectStore('books').getAll();
      tx.oncomplete = () => db.close();
      req.onsuccess = () => resolve((req.result as ArchivedBookRecord[]) || []);
      req.onerror = () => { db.close(); resolve([]); };
    });
  }

  async deleteBookFromIdb(id: string): Promise<ArchivedBookRecord[]> {
    const db = await this.openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('books', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      tx.objectStore('books').delete(id);
    });
    db.close();
    return this.loadArchiveList();
  }

  downloadBackupJson(projectTitle: string, parts: unknown[]): void {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify({ projectTitle, parts }, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${projectTitle || 'mam-book'}-backup.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {}
  }

  async fetchCodebaseInfo(): Promise<{ fileCount: number; pageCount: number | null } | null> {
    try {
      const res = await fetch('/api/codebase-pdf/info');
      if (!res.ok) return null;
      const data = (await res.json()) as { fileCount?: number; pageCount?: number | null };
      if (typeof data.fileCount !== 'number') return null;
      return { fileCount: data.fileCount, pageCount: typeof data.pageCount === 'number' ? data.pageCount : null };
    } catch {
      return null;
    }
  }

  async fetchServerGeminiStatus(): Promise<{ configured: boolean; keyCount: number } | null> {
    try {
      const res = await fetch('/api/gemini/key-status');
      if (!res.ok) return null;
      const data = (await res.json()) as { configured?: boolean; keyCount?: number };
      return { configured: Boolean(data.configured), keyCount: Number(data.keyCount) || 0 };
    } catch {
      return null;
    }
  }

  async downloadCodebasePdfFile(regenerateFirst: boolean): Promise<boolean> {
    try {
      if (regenerateFirst) await fetch('/api/codebase-pdf/regenerate', { method: 'POST' });
      const res = await fetch('/api/codebase-pdf');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = 'mam-professor-codebase.pdf';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return true;
    } catch {
      const a = document.createElement('a');
      a.href = '/api/codebase-pdf'; a.download = 'mam-professor-codebase.pdf'; a.target = '_blank';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      return false;
    }
  }

  async downloadCodebaseWordFile(): Promise<boolean> {
    try {
      const res = await fetch('/api/codebase-word');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = 'mam-professor-codebase.doc';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return true;
    } catch {
      const a = document.createElement('a');
      a.href = '/api/codebase-word'; a.download = 'mam-professor-codebase.doc'; a.target = '_blank';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      return false;
    }
  }

  async callGeminiDirect(prompt: string, opts: DirectGeminiOptions): Promise<string> {
    const { signal } = opts;
    this.throwIfAborted(signal);

    const numericTemp = Number(opts.temperature);
    const res = await fetch('/api/gemini/generate', {
      method: 'POST',
      headers: opts.headers ?? { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        systemInstruction: DIRECT_SYSTEM_PROMPT,
        model: opts.selectedModel || 'gemini-4-hydrogen',
        temperature: Number.isFinite(numericTemp) ? numericTemp : 0.5,
        thinkingTokens: Number(opts.thinkingTokens) || 0,
        maxOutputTokens: Number(opts.outputTokens) || 8192
      }),
      signal
    });

    const data = await res.json().catch(() => ({})) as {
      success?: boolean;
      text?: string;
      content?: string;
      result?: string;
      error?: string;
    };

    if (!res.ok || data.success === false) {
      throw new Error(data.error || `سێرڤەری Gemini بە کۆدی ${res.status} وەڵامی دایەوە.`);
    }

    const rawText = [data.text, data.content, data.result].find(
      (value): value is string => typeof value === 'string' && value.trim().length > 0
    );
    if (!rawText) {
      throw new Error('مۆدێلەکە دەقی بەتاڵی گەڕاندەوە.');
    }
    return this.normalizeKurdish(rawText.trim());
  }

  mergeGeneratedAbstractPart<T extends { id: number; title: string; content: string; summary?: string; wordCount?: number; status?: string; targetPages?: number; targetWords?: number; lastFootnoteNum?: number; sourcesLedger?: string }>(
    parts: T[],
    formattedText: string
  ): T[] {
    const clean = this.normalizeKurdish(formattedText).trim();
    const wc = clean.split(/\s+/).filter(Boolean).length;
    const list = [...parts];
    const idx = list.findIndex((p) => /پوختەی توێژینەوە|abstract/i.test(p.title));
    if (idx >= 0) {
      list[idx] = { ...list[idx], content: clean, summary: clean.slice(0, 320), wordCount: wc, status: 'completed' };
      return list;
    }
    const abstractPart = {
      id: 1, title: 'پوختەی توێژینەوە (Abstract)', targetPages: Math.max(1, Math.ceil(wc / 300)),
      targetWords: Math.max(300, wc), content: clean, summary: clean.slice(0, 320),
      lastFootnoteNum: 0, sourcesLedger: '', wordCount: wc, status: 'completed'
    } as unknown as T;
    return [abstractPart, ...list.map((p, i) => ({ ...p, id: i + 2 }))];
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) { const err = new Error('نووسین ڕاگیرا.'); err.name = 'AbortError'; throw err; }
  }
}
