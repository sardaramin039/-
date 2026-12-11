import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeKurdishAcademicProse } from '../../lib/gemini/LevelProfiles';
import { sanitizeKurdishOrthographyWithMetrics } from '../../lib/gemini/kurdish-orthography.helper';
import { AppWorkspaceHelpersService } from './app-workspace-helpers.service';
import { generateClassicKurdishTOC, buildAcademicThesisOutline } from '../helpers/outline-structure';
import { buildFormattedKurdishTOC } from '../../lib/gemini/BlueprintAgent';
import { AcademicPublishingExportService } from './academic-publishing-export.service';

function walkSrcFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkSrcFiles(full));
    } else if (/\.(ts|html|css)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe('Step 7 Academic & Engineering Perfection Audit', () => {
  const root = process.cwd();

  it('enforces OnPush and eliminates legacy FormsModule, ngModel, ngClass, and standalone: true on core UI shell', () => {
    const appTs = readFileSync(join(root, 'src/app/app.ts'), 'utf8');
    const appHtml = readFileSync(join(root, 'src/app/app.html'), 'utf8');
    const toastTs = readFileSync(join(root, 'src/app/components/global-toast-container.ts'), 'utf8');

    expect(appTs).toContain('ChangeDetectionStrategy.OnPush');
    expect(appTs).not.toContain('FormsModule');
    expect(appTs).not.toContain('standalone: true');
    expect(appTs).not.toContain('signal<any');
    expect(appHtml).not.toContain('ngModel');
    expect(appHtml).not.toContain('ngClass');
    expect(toastTs).not.toContain('standalone: true');
    expect(toastTs).not.toContain('ngClass');
  });

  it('replaces all external Unsplash and Picsum URLs with self-contained local SVG assets', () => {
    const coverSvg = join(root, 'public/book-cover-default.svg');
    const avatarSvg = join(root, 'public/user-avatar-default.svg');
    expect(existsSync(coverSvg)).toBe(true);
    expect(existsSync(avatarSvg)).toBe(true);
    expect(readFileSync(coverSvg, 'utf8')).toContain('<svg');
    expect(readFileSync(avatarSvg, 'utf8')).toContain('<svg');

    const srcFiles = walkSrcFiles(join(root, 'src'));
    for (const file of srcFiles) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/images\.unsplash\.com|picsum\.photos/);
    }
  });

  it('unifies academic page calibration to 300 words per page across TOC and outline helpers', () => {
    const helpers = new AppWorkspaceHelpersService();
    const parts = helpers.buildInitialParts('تاقیکردنەوە', 12, 3, false, '');
    expect(parts.every((p) => p.targetWords === p.targetPages * 300)).toBe(true);

    const outline = buildAcademicThesisOutline({ title: 'گوتاری زانستی', targetPages: 10 });
    const toc = generateClassicKurdishTOC(outline, 3000);
    expect(toc).toContain('پێڕستی بابەتەکان');

    const bpToc = buildFormattedKurdishTOC(
      'bachelor',
      [
        {
          chapterType: 'core',
          title: 'چوارچێوەی تیۆری',
          targetWords: 3000,
          chapterObjective: '',
          chapterOpeningBridge: '',
          chapterClosingSynthesisGoal: '',
          sections: [
            {
              title: 'تەوەری یەکەم',
              targetWords: 3000,
              axisCentralArgument: '',
              axisIntroBridge: '',
              subSections: [
                {
                  code: '١.١.١',
                  title: 'لقی یەکەم',
                  targetWords: 3000,
                  microTopicsToCover: [],
                  transitionFromPreviousGoal: '',
                  transitionToNextGoal: ''
                }
              ]
            }
          ]
        }
      ],
      12000
    );
    expect(bpToc.tocMarkdown).toContain('١٥');
  });

  it('normalizes Sorani compound prepositions and Arabic characters while protecting <bdi>, URLs, and DOIs', () => {
    const raw =
      'بە پێی توێژینەوەکە، لە بەر هۆکاری زانستي لە گەڵ <bdi dir="ltr">OpenAlex ك ي ى</bdi> و https://example.org/ك و 10.1038/abc123 بە هۆی شیکارییەوە.';
    const normalized = normalizeKurdishAcademicProse(raw);

    expect(normalized).toContain('بەپێی');
    expect(normalized).toContain('لەبەر');
    expect(normalized).toContain('لەگەڵ');
    expect(normalized).toContain('بەهۆی');
    expect(normalized).toContain('زانستی');
    expect(normalized).toContain('<bdi dir="ltr">OpenAlex ك ي ى</bdi>');
    expect(normalized).toContain('https://example.org/ك');
    expect(normalized).toContain('10.1038/abc123');

    const metrics = sanitizeKurdishOrthographyWithMetrics('لە سەر بنەماي كوردى لە ناو <bdi dir="ltr">DOI ك</bdi>');
    expect(metrics.text).toContain('لەسەر');
    expect(metrics.text).toContain('لەناو');
    expect(metrics.text).toContain('بنەمای کوردی');
    expect(metrics.text).toContain('<bdi dir="ltr">DOI ك</bdi>');
    expect(metrics.replacements).toBeGreaterThanOrEqual(5);
  });

  it('localizes XeLaTeX export with Kurdish scholarly headings and unicode PDF metadata', () => {
    const publisher = new AcademicPublishingExportService();
    const tex = publisher.buildXeLaTeX({
      projectTitle: 'تیۆری گوتار',
      subject: 'ئەدەب',
      writingType: 'دکتۆرا',
      academicLevel: 'دکتۆرا',
      coverPageMode: true,
      universityName: 'زانکۆی کوردستان',
      researcherName: 'توێژەر',
      supervisorName: 'سەرپەرشتیار',
      publishYear: '٢٠٢٦',
      parts: [{ id: 1, title: 'بەشی یەکەم', wordCount: 5, content: 'دەقی تاقیکردنەوە.', sourcesLedger: '' }]
    });

    expect(tex).toContain('\\usepackage[hidelinks]{hyperref}');
    expect(tex).toContain('\\hypersetup{unicode=true}');
    expect(tex).toContain('\\renewcommand{\\contentsname}{پێڕستی بابەتەکان}');
    expect(tex).toContain('\\renewcommand{\\chaptername}{بەشی}');
    expect(tex).toContain('\\renewcommand{\\tablename}{خشتەی}');
    expect(tex).toContain('\\sloppy');
  });
});
