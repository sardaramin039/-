import { Injectable } from '@angular/core';
import type { RealDocxExportInput, RealDocxPartInput } from './real-docx-exporter.service';
import type { TerminologyEntry } from './terminology-glossary.service';
import { parseMarkdownBlocks, parseMarkdownInline } from './export-markdown-parser.helper';
import {
  extractChapterFootnoteDefinitions,
  parseFootnoteMarkerNumber,
} from './export-footnotes-extractor.helper';
import { auditManuscriptCitationIntegrity } from './evidence-inspector.service';
import { resolveUniversityTemplate } from './university-templates.helper';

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

    const renderInlineTex = (raw: string, fnDefs: Map<number, string>): string =>
      parseMarkdownInline(raw)
        .map((tok) => {
          switch (tok.kind) {
            case 'bold':
              return `\\textbf{${esc(tok.text)}}`;
            case 'italic':
              return `\\textit{${esc(tok.text)}}`;
            case 'bold-italic':
              return `\\textbf{\\textit{${esc(tok.text)}}}`;
            case 'code':
              return `\\texttt{${esc(tok.text)}}`;
            case 'sup': {
              const fnNum = parseFootnoteMarkerNumber(tok.text);
              const fnBody = fnNum ? fnDefs.get(fnNum) : undefined;
              return fnBody ? `\\footnote{${esc(fnBody)}}` : `\\textsuperscript{${esc(tok.text)}}`;
            }
            case 'link':
              return `\\href{${esc(tok.url)}}{${esc(tok.label)}}`;
            default:
              return esc(tok.text);
          }
        })
        .join('');

    const sources = this.collectUniqueSources(written);
    const chaptersTex = written
      .map((part) => {
        const extracted = extractChapterFootnoteDefinitions(part.content || '', part.sourcesLedger);
        const chapterBody = extracted.extractedCount > 0 ? extracted.cleanedContent : (part.content || '');
        const out: string[] = [];
        for (const block of parseMarkdownBlocks(chapterBody)) {
          switch (block.kind) {
            case 'table': {
              const colSpec = block.rows[0].map(() => 'c').join(' | ');
              const bodyRows = block.rows
                .map((row, rIdx) => {
                  const renderedCells = row.map((c) => (rIdx === 0 ? `\\textbf{${renderInlineTex(c, extracted.definitions)}}` : renderInlineTex(c, extracted.definitions)));
                  return `  ${renderedCells.join(' & ')} \\\\${rIdx === 0 ? '\n  \\hline' : ''}`;
                })
                .join('\n');
              out.push(
                `\\begin{table}[htbp]\n\\centering\n\\begin{tabular}{| ${colSpec} |}\n  \\hline\n${bodyRows}\n  \\hline\n\\end{tabular}\n\\end{table}`
              );
              break;
            }
            case 'heading': {
              const cmd =
                block.level === 4
                  ? 'paragraph'
                  : block.level === 3
                    ? 'subsubsection*'
                    : block.level === 2
                      ? 'subsection*'
                      : 'section*';
              out.push(`\\${cmd}{${renderInlineTex(block.text, extracted.definitions)}}`);
              break;
            }
            case 'hr':
              out.push('\\par\\noindent\\rule{\\textwidth}{0.4pt}\\par');
              break;
            case 'blockquote':
              out.push(`\\begin{quote}\n${block.lines.map((l) => `  ${renderInlineTex(l, extracted.definitions)}`).join(' \\\\\n')}\n\\end{quote}`);
              break;
            case 'unordered-list':
              out.push(`\\begin{itemize}\n${block.items.map((item) => `  \\item ${renderInlineTex(item, extracted.definitions)}`).join('\n')}\n\\end{itemize}`);
              break;
            case 'ordered-list':
              out.push(`\\begin{enumerate}\n${block.items.map((item) => `  \\item ${renderInlineTex(item.text, extracted.definitions)}`).join('\n')}\n\\end{enumerate}`);
              break;
            case 'codeblock':
              out.push(`\\begin{verbatim}\n${block.code.replace(/\\end\{verbatim\}/g, '')}\n\\end{verbatim}`);
              break;
            default:
              out.push(renderInlineTex(block.text, extracted.definitions));
          }
        }
        return `\\chapter{${esc(part.title)}}\n${out.join('\n\n')}`;
      })
      .join('\n\n');

    const bibTex = sources.length
      ? `\\chapter*{لیستی سەرچاوەکان و ژێدەرەکان}\n\\addcontentsline{toc}{chapter}{لیستی سەرچاوەکان و ژێدەرەکان}\n\\begin{enumerate}\n${sources.map((s) => `  \\item ${esc(s)}`).join('\n')}\n\\end{enumerate}`
      : '';

    const tpl = resolveUniversityTemplate(input.universityTemplateId || input.universityName);
    const fontCmd = tpl.fontFamily || 'Vazirmatn';
    const uniDisplay = input.universityName || tpl.nameKu;
    return [
      `% Compile with XeLaTeX (${tpl.id} university preset)`,
      '\\documentclass[12pt,a4paper]{report}',
      '\\usepackage{fontspec}',
      '\\usepackage{polyglossia}',
      '\\setmainlanguage{arabic}',
      '\\setotherlanguage{english}',
      `\\newfontfamily\\arabicfont[Script=Arabic]{${fontCmd}}`,
      `\\usepackage[top=${tpl.marginCm.top}cm,bottom=${tpl.marginCm.bottom}cm,right=${tpl.marginCm.right}cm,left=${tpl.marginCm.left}cm]{geometry}`,
      '\\usepackage{array}',
      '\\usepackage{booktabs}',
      '\\usepackage{setspace}',
      '\\usepackage{fancyhdr}',
      '\\pagestyle{fancy}',
      '\\fancyhf{}',
      `\\fancyhead[R]{\\small\\textit{${esc(input.projectTitle || 'تێزی زانستی')}}}`,
      `\\fancyhead[L]{\\small ${esc(uniDisplay)}}`,
      '\\fancyfoot[C]{\\thepage}',
      '\\usepackage[hidelinks]{hyperref}',
      '\\hypersetup{unicode=true}',
      '\\renewcommand{\\contentsname}{پێڕستی بابەتەکان}',
      '\\renewcommand{\\chaptername}{بەشی}',
      '\\renewcommand{\\tablename}{خشتەی}',
      '\\renewcommand{\\figurename}{شێوەی}',
      '\\renewcommand{\\abstractname}{پوختەی توێژینەوە}',
      '\\onehalfspacing',
      '\\sloppy',
      `\\title{\\small ${esc(tpl.headerBannerKu)}\\\\[1em]\\Large\\textbf{${esc(uniDisplay)}}\\\\[1.5em]\\Huge\\textbf{${esc(input.projectTitle || 'تێزی زانستی')}}}`,
      `\\author{${esc(input.researcherName || 'توێژەر')}${input.supervisorName ? ` \\\\ \\small سەرپەرشتیار: ${esc(input.supervisorName)}` : ''}}`,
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
    const tpl = resolveUniversityTemplate(input.universityTemplateId || input.universityName);
    const frontMatter = [
      '---',
      `title: "${(input.projectTitle || 'تێزی زانستی').replace(/"/g, '\\"')}"`,
      `subject: "${(input.subject || '').replace(/"/g, '\\"')}"`,
      `writingType: "${(input.writingType || '').replace(/"/g, '\\"')}"`,
      `academicLevel: "${(input.academicLevel || '').replace(/"/g, '\\"')}"`,
      `universityTemplate: "${tpl.id}"`,
      `university: "${(input.universityName || tpl.nameKu).replace(/"/g, '\\"')}"`,
      `researcher: "${(input.researcherName || '').replace(/"/g, '\\"')}"`,
      `supervisor: "${(input.supervisorName || '').replace(/"/g, '\\"')}"`,
      `year: "${(input.publishYear || '٢٠٢٦').replace(/"/g, '\\"')}"`,
      'dir: rtl',
      'lang: ckb',
      '---',
      ''
    ].join('\n');

    const tocLines: string[] = ['## پێڕستی بەشەکان'];
    written.forEach((p, i) => {
      tocLines.push(`${i + 1}. **${p.title}**`);
      const extracted = (p.content || '')
        .split('\n')
        .map((l) => l.trim().match(/^#{2,3}\s+(.+)$/)?.[1]?.replace(/\*\*/g, '').trim() || '')
        .filter((h) => h && !/^(?:پەراوێزەکانی ئەم بەشە|لیستی سەرچاوە|سەرچاوە بەکارهاتووەکان|References|Bibliography)/i.test(h))
        .slice(0, 8);
      const subs = extracted.length > 0
        ? extracted
        : (p.subBranches || []).map((b, j) => `${p.id}.${j + 1} ${b.replace(/^[\d٠-٩]+(?:\.[\d٠-٩]+)*\s*[-–:.]?\s*/, '').trim()}`);
      for (const sub of subs) tocLines.push(`   - ${sub}`);
    });
    tocLines.push('');
    const toc = tocLines.join('\n');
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

    // 4. Kurdish Sorani orthographic & academic grammar hygiene
    const strayArabicChars = (allText.match(/[يكىةھ]/g) || []).length;
    const grammarSpellingHits = (allText.match(/\b(?:ئەکات|ئەبێت|ئەبێ|ئەکرێت|نیە|لەگەل|زور|حكومەت|حکومەت|بۆچون|پیویست)\b|بە\s+پێی|لە\s+سەر|لە\s+گەڵ|من لەم توێژینەوەدا/g) || []).length;
    const totalOrthographyIssues = strayArabicChars + grammarSpellingHits;
    checks.push({
      id: 'orthography',
      label: 'خاوێنیی ڕێنووس و ڕێزمانی سۆرانی',
      status: totalOrthographyIssues === 0 ? 'pass' : totalOrthographyIssues <= 10 ? 'warn' : 'fail',
      detail: totalOrthographyIssues === 0
        ? 'ڕێنووس و ڕێزمانی سۆرانیی دەستنووس پاکە (بێ پیتی تێکەڵ یان هەڵەی باو).'
        : `${strayArabicChars} پیتی عەرەبیی تێکەڵ و ${grammarSpellingHits} هەڵەی ڕێنووس/ڕێزمان دۆزرایەوە؛ دوگمەی پشکنین و چاکسازیی سۆرانی بەکاربهێنە.`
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

    // 7. Citation & footnote integrity pre-flight gate
    const citationAudit = auditManuscriptCitationIntegrity(written);
    checks.push({
      id: 'citation_integrity',
      label: 'سەلامەتیی پەراوێز و بەستنەوەی سەرچاوە',
      status: citationAudit.status,
      detail: citationAudit.detail,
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
