import { Injectable } from '@angular/core';
import { GatewayAcademicLevel, SubSectionWritePayload } from './unified-writing-gateway.service';
import { InterChapterContext } from './chapter-memory-guard.service';

export interface ArchivedBookRecord {
  id: string;
  title: string;
  subject: string;
  writingType: string;
  academicLevel: string;
  targetPages: number;
  parts: any[];
  updatedAt: string;
}

export interface DirectGeminiOptions {
  keys: string[];
  currentKeyIndex: number;
  selectedModel: string;
  temperature: number;
  thinkingTokens: number;
  outputTokens: number;
  signal?: AbortSignal;
  onKeyIndexUsed?: (index: number) => void;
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
}

const DIRECT_SYSTEM_PROMPT =
  'تۆ پڕۆفیسۆر و توێژەرێکی باڵای ئەکادیمیی کوردیت (سۆرانیی پێوەر). یاسا پۆڵایینەکان: ١. لە یەک گەڕدا هەر چوار قۆناغی (نووسینی زانستی، ڕەخنەی میتۆدی، پێداچوونەوەی زمانەوانی، و هیومانیزی ١٠٠٪ مرۆیی) جێبەجێ بکە بە پەرەگرافی تێروتەسەل و بەبێ خاڵبەندیی ڕۆبۆتی. ٢. هەرگیز ناونیشانی سەرەکیی تێزەکە لەناو ناونیشانی بەش و تەوەر و لقەکاندا دووبارە مەکەرەوە؛ هەر لقێک ناونیشان و ناوەڕۆکی سەربەخۆی خۆی هەیە. ٣. هەر دەقێکی وەرگیراو، وتەی ڕاستەوخۆ یان پێناسەی گواستراوە دەبێت بە تەواوی بخرێتە ناو کەوانەی دووانەی کوردی «...» و ڕاستەوخۆ پەراوێزی ژمارەییی کوردی [١] یان تاگی [SRC_1]ـی لەدوا دابنرێت. ٤. تەنها و تەنها ئەو سەرچاوە باوەڕپێکراوانە بەکاربهێنە کە لە پرۆمپتدا دراون (هیچ سەرچاوە، نووسەر، ساڵ یان DOIـێکی خەیاڵی دامەتاشە) و لە کۆتایی بەشەکەدا هەردوو بەشی «### پەراوێزەکانی ئەم بەشە» و «### لیستی سەرچاوە بەکارهاتووەکان» دابنێ. ٥. هەرگیز وشەکانی (تێز، دژەتێز، سێنتێز) مەنووسە.';

@Injectable({ providedIn: 'root' })
export class AppWorkspaceHelpersService {
  normalizeKurdish(text: string): string {
    return (text || '')
      .replace(/ك/g, 'ک').replace(/ي/g, 'ی').replace(/ى/g, 'ی').replace(/ة/g, 'ە')
      .replace(/(?:تێز|دژەتێز|دژە تێز|سێنتێز)\s*[:\-–—]/g, '')
      .replace(/\((?:تێز|دژەتێز|سێنتێز)\)/g, '')
      .replace(/\*\*/g, '');
  }

  parseKeys(raw: string): string[] {
    return Array.from(
      new Set(
        (raw || '')
          .split(/[\s,،٫;|\r\n]+/)
          .map((k) => k.trim().replace(/^["']|["']$/g, ''))
          .filter((k) => k.startsWith('AIza') && k.length >= 30)
      )
    );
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
      ? 'لقە زنجیرەییەکانی ئەم بەشە (هەر لقێک بە ناونیشانی لاوەکیی ### سەربەخۆ بنووسە بێ دووبارەکردنەوەی ناونیشانی سەرەکی):\n' +
        branches.map((b, i) => `${cfg.partId}.${i + 1} — ${b}`).join('\n')
      : '';

    const instructions = [
      'تۆ پڕۆفیسۆرێکی باڵای نووسینی ئەکادیمی و توێژینەوەی زانستیت بە زمانی کوردیی ستاندارد (سۆرانیی پێوەر).',
      `ناونیشانی گشتی (تەنها بۆ چوارچێوە، لە ناونیشانەکانی ناوەوە دووبارەی مەکەرەوە): «${cfg.projectTitle}»`,
      `بوار: ${cfg.subject} | میتۆد: ${cfg.researchMethod || 'میتۆدی شیکاری'} | جۆر: ${cfg.writingType} | ئاست: ${cfg.academicLevel}`,
      `بەشی ئێستا (${cfg.partId} لە ${cfg.totalParts}): ${cfg.partTitle} | تەوەری سەرەکی: ${axisLabel} (${cfg.targetPages} لاپەڕە / ${cfg.targetWords} وشە).`,
      cfg.chapterObjective ? `ئامانجی ئەم بەشە: ${cfg.chapterObjective}` : '',
      branchesBlock,
      `یاسا پۆڵایینەکانی سەرچاوە، پەراوێز و کەوانەی دەقی وەرگیراو (${cfg.citationStyle}):\n` +
        `١. هەر وتە، پێناسە یان دەقێکی وەرگیراو لە سەرچاوەکان دەبێت لەناو کەوانەی دووانەی کوردی «...» دابنرێت و ڕاستەوخۆ بە هێمای سەرچاوە [SRC_1] یان پەراوێزی ژمارەیی [${startFn}] ببەسترێتەوە.\n` +
        `٢. ژمارەدانانی پەراوێز بە شێوەی زنجیرەیی لە ژمارە [${startFn}] دەست پێ بکە.\n` +
        `٣. تەنها ئەو سەرچاوە باوەڕپێکراوانەی خوارەوە بەکاربهێنە و هەرگیز سەرچاوەی خەیاڵی دامەتاشە.\n` +
        `٤. لە کۆتایی بەشەکەدا هەردوو بڕگەی «### پەراوێزەکانی ئەم بەشە» و «### لیستی سەرچاوە بەکارهاتووەکان (${cfg.citationStyle})» بە وردی بنووسە.`,
      cfg.roleTriAgent ? 'یاسای ڕۆڵی ٣-ئەجێنت چالاکە (نووسەر + ڕەخنەگری میتۆدی + پێداچوونەوەی زمانەوانی).' : '',
      cfg.dialecticMode ? 'یاسای دیالێکتیک چالاکە بێ نووسینی وشەکانی (تێز، دژەتێز، سێنتێز).' : '',
      cfg.copyStyleMode && cfg.styleSampleText ? 'یاسای کۆپی ستایل:\n' + cfg.styleSampleText.slice(0, 3500) : '',
      cfg.comparisonMode ? `بەراوردکاری (${cfg.comparisonAxis}):\n١) ${cfg.compareText1.slice(0, 3000)}\n٢) ${cfg.compareText2.slice(0, 3000)}` : '',
      cfg.combinedSources ? 'سەرچاوە زانستییە باوەڕپێکراوەکان و بڕگەکانی RAG (بۆ پەراوێز و وەرگرتنی دەق):\n' + cfg.combinedSources : '',
      cfg.interMemory.lockedTerminology.length ? 'زاراوە جێگیرەکان: ' + cfg.interMemory.lockedTerminology.join('، ') : '',
      cfg.interMemory.memoryLines.length ? 'بیرگەی پێکهاتەیی بەشەکانی پێشوو:\n' + cfg.interMemory.memoryLines.join('\n') : '',
      cfg.interMemory.cumulativeSourcesLedger ? 'تۆماری سەرچاوەکانی پێشوو:\n' + cfg.interMemory.cumulativeSourcesLedger.slice(-2500) : '',
      cfg.prevEnding ? 'دوایین پەرەگرافی بەشی پێشوو:\n' + cfg.prevEnding : '',
      'ئێستا دەقی تەواوی ئەم بەشە بە پێکهاتەی لقە دیاریکراوەکان، کەوانەی «...»، پەراوێزی ژمارەیی و لیستی سەرچاوەکان بنووسە:'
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
    db.transaction('books', 'readwrite').objectStore('books').put(record);
    return this.loadArchiveList();
  }

  async loadArchiveList(): Promise<ArchivedBookRecord[]> {
    const db = await this.openIdb();
    return new Promise((resolve) => {
      const req = db.transaction('books', 'readonly').objectStore('books').getAll();
      req.onsuccess = () => resolve((req.result as ArchivedBookRecord[]) || []);
      req.onerror = () => resolve([]);
    });
  }

  async deleteBookFromIdb(id: string): Promise<ArchivedBookRecord[]> {
    const db = await this.openIdb();
    db.transaction('books', 'readwrite').objectStore('books').delete(id);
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

  async callGeminiDirect(prompt: string, opts: DirectGeminiOptions): Promise<string> {
    const { keys, signal } = opts;
    if (!keys || keys.length === 0) throw new Error('NO_DIRECT_KEYS');

    const models = Array.from(new Set([opts.selectedModel, 'gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite', 'gemini-1.5-flash', 'gemini-1.5-pro']));
    let lastError = '';
    const maxKeyTries = Math.min(keys.length, 15);

    for (let k = 0; k < maxKeyTries; k++) {
      this.throwIfAborted(signal);
      const idx = (opts.currentKeyIndex + k) % keys.length;
      const apiKey = keys[idx];

      for (const modelName of models) {
        this.throwIfAborted(signal);
        try {
          const payload: Record<string, any> = {
            systemInstruction: { parts: [{ text: DIRECT_SYSTEM_PROMPT }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: Number(opts.temperature) || 0.5, maxOutputTokens: Number(opts.outputTokens) || 8192 }
          };
          if (Number(opts.thinkingTokens) > 0 && modelName.includes('2.5')) {
            payload['generationConfig'].maxOutputTokens = Math.max(16384, Number(opts.thinkingTokens) + 4096);
            payload['generationConfig'].thinkingConfig = { thinkingBudget: Number(opts.thinkingTokens) };
          }

          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal
          });
          const data = await res.json().catch(() => ({}));

          if (!res.ok) {
            const msg = data?.error?.message || `HTTP ${res.status}`;
            lastError = msg;
            if (msg.toLowerCase().includes('location is not supported')) throw new Error('گووگڵ دەڵێت شوێنی جوگرافی ڕێگەپێدراو نییە (تکایە VPN بگۆڕە).');
            if (res.status === 503 || res.status === 429 || res.status === 404 || /high demand|overloaded|quota/i.test(msg)) {
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }
            break;
          }

          const parts = data?.candidates?.[0]?.content?.parts || [];
          const text = parts.filter((p: any) => !p.thought && typeof p.text === 'string').map((p: any) => p.text).join('\n').trim()
            || parts.map((p: any) => p.text || '').join('\n').trim();
          if (text.length > 0) { opts.onKeyIndexUsed?.(idx); return this.normalizeKurdish(text); }
          lastError = 'مۆدێلەکە دەقی بەتاڵی گەڕاندەوە';
        } catch (err: any) {
          if (err?.name === 'AbortError' || signal?.aborted) throw err;
          lastError = err?.message || 'Network error';
          if (lastError.includes('VPN')) throw err;
        }
      }
    }
    throw new Error(lastError || 'هەموو کلیلەکان تاقی کرانەوە و وەڵام نەبوو.');
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) { const err = new Error('نووسین ڕاگیرا.'); err.name = 'AbortError'; throw err; }
  }
}
