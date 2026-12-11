import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { RealDocxExporterService, type RealDocxExportInput } from './real-docx-exporter.service';
import { AcademicPublishingExportService } from './academic-publishing-export.service';
import { parseMarkdownBlocks, parseMarkdownInline } from './export-markdown-parser.helper';

describe('Step 5 Word (.docx), Printable PDF & XeLaTeX Markdown Rendering', () => {
  const sampleInput: RealDocxExportInput = {
    projectTitle: 'گوتاری ئەکادیمیی سەردەم',
    subject: 'زمانەوانی',
    writingType: 'ماستەرنامە',
    academicLevel: 'ماستەر',
    coverPageMode: true,
    universityName: 'زانکۆی کوردستان',
    researcherName: 'ئارام کوردی',
    supervisorName: 'پ.د. سەردار',
    publishYear: '٢٠٢٦',
    parts: [
      {
        id: 1,
        title: 'بەشی یەکەم: چوارچێوەی تیۆری',
        wordCount: 45,
        sourcesLedger: '١. Hasan, A. (2024). Kurdish Discourse Analysis. Academic Press.',
        content: [
          '### تەوەری یەکەم: **بنەمای چەمک**',
          '',
          'ئەم لێکۆڵینەوەیە بە *شێوازی شیکاری* و **وردبینیی زانستی** پشتڕاست کراوە[١] و `corpus_v2` لە [سەرچاوە](https://example.org/paper) و <bdi dir="ltr">OpenAlex</bdi> بەکارهاتووە<sup>(٢)</sup>.',
          '',
          '> تێبینی: ئەم بۆچوونە پێویستی بە بەراوردکردنی زیاترە.',
          '',
          '* خاڵی یەکەمی شیکاری',
          '* خاڵی دووەمی **گرنگ**',
          '',
          '١. هەنگاوی یەکەم',
          '٢. هەنگاوی دووەم',
          '',
          '| پێوەر | بەها |',
          '| --- | --- |',
          '| **ڕێژە** | ٨٥٪ |',
          '',
          '[١] Hasan, A. (2024). Kurdish Discourse Analysis.',
          '<script>alert("xss")</script>'
        ].join('\n')
      }
    ]
  };

  it('parses Markdown blocks and inline tokens including Kurdish ordered numerals and footnotes', () => {
    const blocks = parseMarkdownBlocks(sampleInput.parts[0].content);
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'paragraph',
      'blockquote',
      'unordered-list',
      'ordered-list',
      'table',
      'paragraph',
      'paragraph'
    ]);

    const inline = parseMarkdownInline('دەقێکی **تۆخ** و *لار*[١] بە <sup>(٢)</sup>');
    expect(inline.some((t) => t.kind === 'bold' && t.text === 'تۆخ')).toBe(true);
    expect(inline.some((t) => t.kind === 'italic' && t.text === 'لار')).toBe(true);
    expect(inline.some((t) => t.kind === 'sup' && t.text === '[١]')).toBe(true);
    expect(inline.some((t) => t.kind === 'sup' && t.text === '(٢)')).toBe(true);

    const fnDefTokens = parseMarkdownInline('[١] سەرچاوەی یەکەم');
    expect(fnDefTokens[0]).toEqual({ kind: 'text', text: '[١] سەرچاوەی یەکەم' });
  });

  it('exports valid .docx XML with native bottom-of-page footnotes, bold, italic, tables, and shaded quotes', async () => {
    const exporter = new RealDocxExporterService();
    const bytes = await exporter.buildDocxUint8Array(sampleInput);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'

    const zip = await JSZip.loadAsync(bytes);
    const docXml = await zip.file('word/document.xml')!.async('string');
    const footnotesXml = await zip.file('word/footnotes.xml')?.async('string');

    expect(docXml).toContain('<w:b/>');
    expect(docXml).toContain('<w:i/>');
    expect(docXml).toContain('w:val="superscript"');
    expect(docXml).toContain('w:footnoteReference');
    expect(footnotesXml).toBeTruthy();
    expect(footnotesXml).toContain('Hasan, A. (2024). Kurdish Discourse Analysis.');
    expect(docXml).toContain('F1F5F9');
    expect(docXml).toContain('E2F5EC');
    expect(docXml).toContain('وردبینیی زانستی');
    expect(docXml).not.toContain('**');
    expect(docXml).not.toContain('<bdi');
  });

  it('renders semantic RTL HTML for Printable PDF with @page layout and escapes unsafe scripts', () => {
    const exporter = new RealDocxExporterService();
    const html = exporter.buildPrintablePdfHtml(sampleInput);

    expect(html).toContain('@page{size:A4;');
    expect(html).toContain('<strong>وردبینیی زانستی</strong>');
    expect(html).toContain('<em>شێوازی شیکاری</em>');
    expect(html).toContain('<blockquote class="md-quote">');
    expect(html).toContain('<ul class="md-ul">');
    expect(html).toContain('<ol class="md-ol">');
    expect(html).toContain('<table class="md-table">');
    expect(html).toContain('<sup class="fn-sup">[١]</sup>');
    expect(html).toContain('<sup class="fn-sup">(٢)</sup>');
    expect(html).toContain('<a href="https://example.org/paper"');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  });

  it('renders XeLaTeX with native footnotes, fancyhdr, bold, italic, code, href, textsuperscript, quote, lists, and tabular blocks', () => {
    const publisher = new AcademicPublishingExportService();
    const tex = publisher.buildXeLaTeX(sampleInput);

    expect(tex).toContain('\\usepackage[hidelinks]{hyperref}');
    expect(tex).toContain('\\usepackage{fancyhdr}');
    expect(tex).toContain('\\subsubsection*{تەوەری یەکەم: \\textbf{بنەمای چەمک}}');
    expect(tex).toContain('\\textbf{وردبینیی زانستی}');
    expect(tex).toContain('\\textit{شێوازی شیکاری}');
    expect(tex).toContain('\\texttt{corpus\\_v2}');
    expect(tex).toContain('\\href{https://example.org/paper}{سەرچاوە}');
    expect(tex).toContain('\\footnote{Hasan, A. (2024). Kurdish Discourse Analysis.}');
    expect(tex).toContain('\\textsuperscript{(٢)}');
    expect(tex).toContain('\\begin{quote}');
    expect(tex).toContain('\\begin{itemize}');
    expect(tex).toContain('\\begin{enumerate}');
    expect(tex).toContain('\\begin{tabular}{| c | c |}');
    expect(tex).not.toContain('**');
  });
});
