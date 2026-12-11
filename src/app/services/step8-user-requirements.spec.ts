import { describe, it, expect } from 'vitest';
import { AcademicOutlineArchitectService } from './academic-outline-architect.service';
import { AppWorkspaceHelpersService } from './app-workspace-helpers.service';
import { ScholarlyGroundingService } from './scholarly-grounding.service';
import { RealDocxExporterService } from './real-docx-exporter.service';
import { AcademicPublishingExportService } from './academic-publishing-export.service';
import { stripMechanicalDialecticLabels } from '../../lib/gemini/kurdish-orthography.helper';
import { ACADEMIC_RESEARCH_METHODOLOGIES } from '../components/research-method-multiselect.component';

describe('Step 8 User Requirements: Content-Aligned TOC, Woven Dialectics, ()+Footnotes & Multi-Select Methods', () => {
  const outlineArchitect = new AcademicOutlineArchitectService();
  const helpers = new AppWorkspaceHelpersService();
  const grounding = new ScholarlyGroundingService();
  const docxExporter = new RealDocxExporterService();
  const pubExporter = new AcademicPublishingExportService();

  it('1) builds a content-aligned TOC tailored to multi-method selection and synchronizes chapter sub-headings in exports', () => {
    const methods = 'میتۆدی وەسفی + میتۆدی مێژوویی + میتۆدی بەراوردکاری';
    const parts = outlineArchitect.buildStructuredInitialParts({
      projectTitle: 'گەشەسەندنی ڕۆژنامەگەریی کوردی لە سەدەی بیستەمدا',
      subject: 'مێژوو',
      writingType: 'ماستەرنامە',
      academicLevel: 'ماستەر',
      researchMethod: methods,
      totalPages: 40,
      count: 4,
      customOutlineMode: false,
      customOutlineText: ''
    });

    expect(parts.length).toBe(4);
    expect(parts[0].axisTitle).toContain('میتۆدی بەراوردکاری');
    expect(parts[0].subBranches?.some((b) => b.includes('میتۆدی مێژوویی'))).toBe(true);
    expect(parts[2].subBranches?.some((b) => b.includes('بەراورد'))).toBe(true);

    const tocContext = outlineArchitect.buildManuscriptTocContext(parts, 2);
    expect(tocContext).toContain('◀ [بەشی ئێستا]');
    expect(tocContext).toContain('1.1');

    const writtenParts = parts.map((p) => ({
      ...p,
      content: `### ${p.id}.1 سەردێڕی کرداریی یەکەم\nپەرەگرافی شیکاریی تەواو.\n\n### ${p.id}.2 سەردێڕی کرداریی دووەم\nبەردەوامیی شیکاری.`,
      wordCount: 300
    }));

    const md = pubExporter.buildAcademicMarkdown({
      projectTitle: 'گەشەسەندنی ڕۆژنامەگەریی کوردی',
      subject: 'مێژوو',
      writingType: 'ماستەرنامە',
      academicLevel: 'ماستەر',
      coverPageMode: true,
      universityName: 'زانکۆی کوردستان',
      researcherName: 'توێژەر',
      supervisorName: 'سەرپەرشتیار',
      publishYear: '٢٠٢٦',
      parts: writtenParts
    });
    expect(md).toContain('1.1 سەردێڕی کرداریی یەکەم');
    expect(md).toContain('2.2 سەردێڕی کرداریی دووەم');

    const pdfHtml = docxExporter.buildPrintablePdfHtml({
      projectTitle: 'گەشەسەندنی ڕۆژنامەگەریی کوردی',
      subject: 'مێژوو',
      writingType: 'ماستەرنامە',
      academicLevel: 'ماستەر',
      coverPageMode: false,
      universityName: 'زانکۆی کوردستان',
      researcherName: 'توێژەر',
      supervisorName: 'سەرپەرشتیار',
      publishYear: '٢٠٢٦',
      parts: writtenParts
    });
    expect(pdfHtml).toContain('پێڕستی بەش و لقەکان');
    expect(pdfHtml).toContain('1.1 سەردێڕی کرداریی یەکەم');
  });

  it('2) eliminates mechanical dialectic labels while preserving legitimate Kurdish thesis terminology', () => {
    const raw = [
      '### تێز',
      '**تێز:** ڕوانگەی یەکەم باس لە گرنگیی دەق دەکات لەم تێزە زانستییەدا.',
      'دژەتێز: بەڵام ڕەخنەگران دیدگایەکی دیکەیان هەیە.',
      'دژە-تێز: ئەم بۆچوونە پێویستی بە بەڵگەی زیاترە.',
      '### سێنتێز',
      '(سەنتێز) لە کۆتاییدا تێزی دکتۆرا هەردوو ڕوانگەکە ئاوێتە دەکات.'
    ].join('\n');

    const cleaned = stripMechanicalDialecticLabels(raw);
    expect(cleaned).not.toContain('### تێز');
    expect(cleaned).not.toContain('**تێز:**');
    expect(cleaned).not.toContain('دژەتێز:');
    expect(cleaned).not.toContain('دژە-تێز:');
    expect(cleaned).not.toContain('### سێنتێز');
    expect(cleaned).not.toContain('(سەنتێز)');
    expect(cleaned).toContain('تێزە زانستییەدا');
    expect(cleaned).toContain('تێزی دکتۆرا');

    const normalized = helpers.normalizeKurdish(raw);
    expect(normalized).toContain('تێزی دکتۆرا');
    expect(normalized).not.toMatch(/(?:تێز|دژەتێز|دژە-تێز|سێنتێز|سەنتێز)\s*:/);
  });

  it('3) encloses source-derived passages in parentheses () with sequential Kurdish footnotes', () => {
    const raw =
      'بەپێی لێکۆڵینەوەی نوێ، «زمانی ستاندارد پایەی سەرەکیی گوتاری زانستییە» [SRC_1]، هەروەها (ڕێنووسی یەکگرتوو متمانەی توێژینەوە بەرز دەکاتەوە) [SRC_2].';

    const res = grounding.enforceAcademicCitationsAndQuotes(
      raw,
      [
        {
          id: 'SRC_1',
          title: 'Standard Kurdish Discourse',
          authors: ['K. Ahmad'],
          year: '2024',
          venue: 'Kurdish Linguistics Review',
          provider: 'openalex'
        },
        {
          id: 'SRC_2',
          title: 'Orthography and Scholarship',
          authors: ['S. Karim'],
          year: '2025',
          venue: 'Journal of Academic Writing',
          provider: 'crossref'
        }
      ],
      0,
      'APA'
    );

    expect(res.finalText).toContain('(زمانی ستاندارد پایەی سەرەکیی گوتاری زانستییە)١');
    expect(res.finalText).toContain('(ڕێنووسی یەکگرتوو متمانەی توێژینەوە بەرز دەکاتەوە)٢');
    expect(res.finalText).toContain('[١] K. Ahmad (2024). Standard Kurdish Discourse.');
    expect(res.finalText).toContain('[٢] S. Karim (2025). Orthography and Scholarship.');
    expect(res.quoteCount).toBe(2);
    expect(res.citedSourcesCount).toBe(2);
    expect(res.footnoteCount).toBe(2);
  });

  it('4) provides separated individual academic research methodologies suitable for multi-select', () => {
    expect(ACADEMIC_RESEARCH_METHODOLOGIES.length).toBeGreaterThanOrEqual(18);
    const names = ACADEMIC_RESEARCH_METHODOLOGIES.map((m) => m.name);
    expect(names).toContain('میتۆدی وەسفی');
    expect(names).toContain('میتۆدی شیکاری');
    expect(names).toContain('میتۆدی ڕەخنەیی');
    expect(names).toContain('میتۆدی بەراوردکاری');
    expect(names).toContain('میتۆدی مێژوویی');
    expect(names).toContain('میتۆدی مەیدانی');
    expect(names).toContain('میتۆدی چەندایەتی (ئاماری)');
    expect(names).toContain('میتۆدی چۆنایەتی (کوالیتی)');
    expect(new Set(ACADEMIC_RESEARCH_METHODOLOGIES.map((m) => m.id)).size).toBe(ACADEMIC_RESEARCH_METHODOLOGIES.length);
  });
});
