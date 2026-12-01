import { Injectable } from '@angular/core';
import type { RealDocxExportInput, RealDocxPartInput } from './real-docx-exporter.service';
import type { TerminologyEntry } from './terminology-glossary.service';

export interface ReadinessCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface PublicationReadinessReport {
  readyForSubmission: boolean;
  passedCount: number;
  totalChecks: number;
  writtenPartsCount: number;
  totalPartsCount: number;
  actualWordCount: number;
  targetWordCount: number;
  uniqueSourcesCount: number;
  lockedTermsCount: number;
  checks: ReadinessCheckItem[];
}

export interface ParsedBibEntry {
  key: string;
  raw: string;
  author: string;
  year: string;
  title: string;
  doi?: string;
}

@Injectable({ providedIn: 'root' })
export class AcademicPublishingExportService {
  collectUniqueSources(parts: RealDocxPartInput[]): string[] {
    const seen = new Map<string, string>();
    for (const part of parts) {
      const ledger = (part.sourcesLedger || '').trim();
      if (!ledger) continue;
      for (const line of ledger.split('\n')) {
        const clean = line.replace(/^[-•*\d٠-٩]+[\.\)\-–]?\s*/, '').trim();
        if (clean.length < 10) continue;
        const key = clean.toLowerCase().slice(0, 120);
        if (!seen.has(key)) seen.set(key, clean);
      }
    }
    return Array.from(seen.values());
  }

  parseSourcesToEntries(sources: string[]): ParsedBibEntry[] {
    return sources.map((raw, idx) => {
      const yearMatch = raw.match(/\b(1[89]\d{2}|20\d{2})\b/);
      const doiMatch = raw.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/i);
      const year = yearMatch ? yearMatch[1] : 'n.d.';
      const quoted = raw.match(/[«"“]([^»"”]{4,180})[»"”]/);
      const beforeYear = yearMatch ? raw.slice(0, yearMatch.index).replace(/[(\[,،:\-–]+$/, '').trim() : '';
      const author = beforeYear && beforeYear.length <= 90 ? beforeYear : 'نووسەری سەرچاوە';
      const title = quoted?.[1]?.trim() || raw.slice(0, 140).trim();
      const asciiSlug = author.replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toLowerCase() || 'ref';
      const key = `${asciiSlug}${year === 'n.d.' ? '' : year}_${idx + 1}`;
      return { key, raw, author, year, title, doi: doiMatch?.[1] };
    });
  }

  buildBibTeX(parts: RealDocxPartInput[]): string {
    const entries = this.parseSourcesToEntries(this.collectUniqueSources(parts));
    if (entries.length === 0) {
      return '% No consolidated references recorded in sourcesLedger yet.\n';
    }
    const esc = (v: string) => v.replace(/[{}]/g, '').replace(/\\/g, '');
    return entries
      .map((e) => {
        const lines = [
          `@misc{${e.key},`,
          `  author = {${esc(e.author)}},`,
          `  title  = {${esc(e.title)}},`,
          `  year   = {${esc(e.year)}},`,
          ...(e.doi ? [`  doi    = {${esc(e.doi)}},`] : []),
          `  note   = {${esc(e.raw)}}`,
          `}`
        ];
        return lines.join('\n');
      })
      .join('\n\n') + '\n';
  }

  buildRis(parts: RealDocxPartInput[]): string {
    const entries = this.parseSourcesToEntries(this.collectUniqueSources(parts));
    if (entries.length === 0) {
      return 'TY  - GEN\nTI  - No references recorded yet\nER  -\n';
    }
    return entries
      .map((e) => [
        'TY  - GEN',
        `ID  - ${e.key}`,
        `AU  - ${e.author}`,
        `TI  - ${e.title}`,
        ...(e.year !== 'n.d.' ? [`PY  - ${e.year}`] : []),
        ...(e.doi ? [`DO  - ${e.doi}`] : []),
        `N1  - ${e.raw}`,
        'ER  -'
      ].join('\n'))
      .join('\n\n') + '\n';
  }

  buildXeLaTeX(input: RealDocxExportInput): string {
    const written = input.parts.filter((p) => (p.content || '').trim().length > 0);
    const esc = (v: string) =>
      (v || '')
        .replace(/\\/g, '\\textbackslash{}')
        .replace(/([#$%&_{}])/g, '\\$1')
        .replace(/\^/g, '\\textasciicircum{}')
        .replace(/~/g, '\\textasciitilde{}');

    const sources = this.collectUniqueSources(written);
    const chaptersTex = written
      .map((part) => {
        const lines = (part.content || '').replace(/\r\n/g, '\n').split('\n');
        const out: string[] = [];
        let i = 0;
        while (i < lines.length) {
          const t = lines[i].trim();
          if (!t) { i += 1; continue; }
          if (t.startsWith('|') && t.endsWith('|') && i + 1 < lines.length && /^\|[\s\-:|]+\|$/.test(lines[i + 1].trim())) {
            const tblLines: string[] = [];
            while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
              tblLines.push(lines[i].trim());
              i += 1;
            }
            const parsedRows = tblLines
              .filter((_, idx) => idx !== 1)
              .map((r) => r.slice(1, -1).split('|').map((c) => esc(c.trim())));
            if (parsedRows.length >= 2) {
              const colSpec = parsedRows[0].map(() => 'c').join(' ');
              const bodyRows = parsedRows.map((r, rIdx) => `  ${r.join(' & ')} \\\\${rIdx === 0 ? '\n  \\hline' : ''}`).join('\n');
              out.push(`\\begin{table}[htbp]\n\\centering\n\\begin{tabular}{${colSpec}}\n  \\hline\n${bodyRows}\n  \\hline\n\\end{tabular}\n\\end{table}`);
            }
            continue;
          }
          if (t.startsWith('#### ')) out.push(`\\paragraph{${esc(t.slice(5))}}`);
          else if (t.startsWith('### ')) out.push(`\\subsubsection*{${esc(t.slice(4))}}`);
          else if (t.startsWith('## ')) out.push(`\\subsection*{${esc(t.slice(3))}}`);
          else if (t.startsWith('# ')) out.push(`\\section*{${esc(t.slice(2))}}`);
          else out.push(esc(t.replace(/\*\*/g, '')));
          i += 1;
        }
        return `\\chapter{${esc(part.title)}}\n${out.join('\n\n')}`;
      })
      .join('\n\n');

    const bibTex = sources.length
      ? `\\chapter*{لیستی سەرچاوەکان و ژێدەرەکان}\n\\addcontentsline{toc}{chapter}{لیستی سەرچاوەکان و ژێدەرەکان}\n\\begin{enumerate}\n${sources.map((s) => `  \\item ${esc(s)}`).join('\n')}\n\\end{enumerate}`
      : '';

    return [
      '% Compile with XeLaTeX (Overleaf -> Compiler: XeLaTeX)',
      '\\documentclass[12pt,a4paper]{report}',
      '\\usepackage{fontspec}',
      '\\usepackage{polyglossia}',
      '\\setmainlanguage{arabic}',
      '\\setotherlanguage{english}',
      '\\newfontfamily\\arabicfont[Script=Arabic]{Vazirmatn}',
      '\\usepackage[margin=2.5cm]{geometry}',
      '\\usepackage{setspace}',
      '\\onehalfspacing',
      `\\title{${esc(input.projectTitle || 'تێزی زانستی')}}`,
      `\\author{${esc(input.researcherName || 'توێژەر')}}`,
      `\\date{${esc(input.publishYear || '٢٠٢٦')}}`,
      '\\begin{document}',
      input.coverPageMode ? '\\maketitle\n\\clearpage' : '',
      '\\tableofcontents\n\\clearpage',
      chaptersTex,
      bibTex,
      '\\end{document}',
      ''
    ].filter(Boolean).join('\n');
  }

  buildAcademicMarkdown(input: RealDocxExportInput): string {
    const written = input.parts.filter((p) => (p.content || '').trim().length > 0);
    const sources = this.collectUniqueSources(written);
    const frontMatter = [
      '---',
      `title: "${(input.projectTitle || 'تێزی زانستی').replace(/"/g, '\\"')}"`,
      `subject: "${(input.subject || '').replace(/"/g, '\\"')}"`,
      `writingType: "${(input.writingType || '').replace(/"/g, '\\"')}"`,
      `academicLevel: "${(input.academicLevel || '').replace(/"/g, '\\"')}"`,
      `university: "${(input.universityName || '').replace(/"/g, '\\"')}"`,
      `researcher: "${(input.researcherName || '').replace(/"/g, '\\"')}"`,
      `supervisor: "${(input.supervisorName || '').replace(/"/g, '\\"')}"`,
      `year: "${(input.publishYear || '٢٠٢٦').replace(/"/g, '\\"')}"`,
      'dir: rtl',
      'lang: ckb',
      '---',
      ''
    ].join('\n');

    const toc = ['## پێڕستی بەشەکان', ...written.map((p, i) => `${i + 1}. ${p.title}`), ''].join('\n');
    const body = written.map((p) => `# ${p.title}\n\n${p.content.trim()}`).join('\n\n---\n\n');
    const bib = sources.length
      ? `\n\n---\n\n# لیستی سەرچاوەکان و ژێدەرەکان\n\n${sources.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n`
      : '\n';

    return `${frontMatter}# ${input.projectTitle || 'تێزی زانستی'}\n\n${toc}\n${body}${bib}`;
  }

  runPublicationReadinessAudit(
    input: RealDocxExportInput,
    targetTotalWords: number,
    glossaryEntries: TerminologyEntry[] = []
  ): PublicationReadinessReport {
    const allParts = input.parts || [];
    const written = allParts.filter((p) => (p.content || '').trim().length > 0);
    const actualWordCount = written.reduce(
      (sum, p) => sum + (p.wordCount || p.content.trim().split(/\s+/).filter(Boolean).length),
      0
    );
    const sources = this.collectUniqueSources(written);
    const lockedTerms = glossaryEntries.filter((e) => e.locked);
    const allText = written.map((p) => p.content).join('\n');

    const checks: ReadinessCheckItem[] = [];

    // 1. Completion ratio
    if (allParts.length === 0 || written.length === 0) {
      checks.push({ id: 'completion', label: 'تەواوکردنی بەشەکان', status: 'fail', detail: 'هیچ بەشێک هێشتا نەنووسراوە.' });
    } else if (written.length < allParts.length) {
      checks.push({ id: 'completion', label: 'تەواوکردنی بەشەکان', status: 'warn', detail: `${written.length} لە ${allParts.length} بەش نووسراون.` });
    } else {
      checks.push({ id: 'completion', label: 'تەواوکردنی بەشەکان', status: 'pass', detail: `هەموو ${written.length} بەشەکان بە تەواوی نووسراون.` });
    }

    // 2. Word budget ratio
    const wordRatio = targetTotalWords > 0 ? actualWordCount / targetTotalWords : 0;
    checks.push({
      id: 'word_budget',
      label: 'قەبارەی وشە و لاپەڕە',
      status: wordRatio >= 0.85 ? 'pass' : wordRatio >= 0.4 ? 'warn' : 'fail',
      detail: `${actualWordCount.toLocaleString('en-US')} وشە لە ئامانجی ${targetTotalWords.toLocaleString('en-US')} وشە (${Math.round(wordRatio * 100)}٪).`
    });

    // 3. Citations & Sources ledger
    const partsWithSources = written.filter((p) => (p.sourcesLedger || '').trim().length >= 12).length;
    checks.push({
      id: 'sources',
      label: 'تۆماری سەرچاوە و بیبلۆگرافیا',
      status: sources.length > 0 && partsWithSources === written.length ? 'pass' : sources.length > 0 ? 'warn' : 'fail',
      detail: sources.length > 0
        ? `${sources.length} سەرچاوەی یەکگرتوو تۆمارکراون (${partsWithSources}/${written.length} بەش سەرچاوەیان هەیە).`
        : 'هیچ سەرچاوەیەک لە تۆماری سەرچاوەکاندا تۆمار نەکراوە.'
    });

    // 4. Kurdish Sorani orthographic hygiene (Arabic Yeh/Alef Maksura/Kaf check)
    const strayArabicChars = (allText.match(/[يكى]/g) || []).length;
    checks.push({
      id: 'orthography',
      label: 'خاوێنیی ڕێنووسی سۆرانی',
      status: strayArabicChars === 0 ? 'pass' : strayArabicChars <= 10 ? 'warn' : 'fail',
      detail: strayArabicChars === 0
        ? 'هیچ پیتێکی عەرەبیی تێکەڵ (ي / ك / ى) لە دەقەکەدا نییە.'
        : `${strayArabicChars} پیتی عەرەبیی تێکەڵ (ي / ك / ى) دۆزرایەوە؛ پێشنیار دەکرێت پاک بکرێتەوە.`
    });

    // 5. Locked terminology coverage
    checks.push({
      id: 'terminology',
      label: 'یەکگرتوویی زاراوە قفڵکراوەکان',
      status: lockedTerms.length > 0 ? 'pass' : 'warn',
      detail: lockedTerms.length > 0
        ? `${lockedTerms.length} زاراوەی قفڵکراو لە فەرهەنگی پڕۆژەدا چالاکن.`
        : 'هیچ زاراوەیەکی قفڵکراو تۆمار نەکراوە؛ دەتوانیت لە بەشی فەرهەنگ زیادی بکەیت.'
    });

    // 6. Cover & academic metadata
    const hasMeta = Boolean(input.projectTitle?.trim() && input.universityName?.trim() && input.researcherName?.trim());
    checks.push({
      id: 'metadata',
      label: 'زانیاریی بەرگی فەرمیی تێز',
      status: hasMeta ? 'pass' : 'warn',
      detail: hasMeta
        ? 'ناونیشان، ناوی زانکۆ و ناوی توێژەر ئامادەن بۆ پەڕەی بەرگ.'
        : 'تکایە ناوی توێژەر و سەرپەرشتیار لە بەشی بەرگی تێزدا تەواو بکە.'
    });

    const passedCount = checks.filter((c) => c.status === 'pass').length;
    const hasFailure = checks.some((c) => c.status === 'fail');

    return {
      readyForSubmission: !hasFailure && written.length > 0,
      passedCount,
      totalChecks: checks.length,
      writtenPartsCount: written.length,
      totalPartsCount: allParts.length,
      actualWordCount,
      targetWordCount: targetTotalWords,
      uniqueSourcesCount: sources.length,
      lockedTermsCount: lockedTerms.length,
      checks
    };
  }

  downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  sanitizeFileName(name: string): string {
    return (name || 'mam-manuscript').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').slice(0, 80);
  }
}
