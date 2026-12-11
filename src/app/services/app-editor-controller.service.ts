import { Injectable, inject } from '@angular/core';
import { EditorService } from '../features/editor/services/editor';
import { ChapterItemModel as ChapterItem, ChapterSnapshotModel as ChapterSnapshot } from '../domain/models';
import { auditAndFixSoraniSpellingAndGrammar } from '../../lib/gemini/kurdish-orthography.helper';
import { AppAcademicActions } from '../helpers/app-academic-actions';

@Injectable({ providedIn: 'root' })
export class AppEditorControllerService {
  private editorService = inject(EditorService);

  fixAllChaptersSpelling(chapters: ChapterItem[], updateFn: (updated: ChapterItem[]) => void): string {
    if (!chapters || chapters.length === 0) {
      return 'هیچ بەشێک نییە بۆ چاککردنەوەی ڕێنووس و ڕێزمان.';
    }

    let totalFixes = 0;
    let updatedChaptersCount = 0;

    const updated = chapters.map((c) => {
      const titleRes = auditAndFixSoraniSpellingAndGrammar(c.title || '');
      const contentRes = auditAndFixSoraniSpellingAndGrammar(c.content || '');
      const nextTitle = titleRes.text;
      const nextContent = contentRes.text;
      const changed = nextTitle !== (c.title || '') || nextContent !== (c.content || '');
      const fixes = titleRes.totalFixes + contentRes.totalFixes;
      if (changed) {
        totalFixes += Math.max(1, fixes);
        updatedChaptersCount++;
        const wordCount = nextContent.trim().split(/\s+/).filter(Boolean).length;
        return {
          ...c,
          title: nextTitle,
          content: nextContent,
          wordCount
        };
      }
      return c;
    });

    updateFn(updated);

    return updatedChaptersCount > 0
      ? `✨ بە سەرکەوتوویی ڕێنووس و ڕێزمانی ${updatedChaptersCount} بەش بەپێی ستانداردی سۆرانی چاککرایەوە (${totalFixes} چاکسازی)!`
      : 'پشکنین تەواو بوو: تەواوی بەشەکان خاوێنن و بەپێی ستانداردی کوردیی سۆرانی نووسراون.';
  }

  fixSingleChapterSpelling(chapterId: number, chapters: ChapterItem[], updateFn: (updated: ChapterItem[]) => void): string {
    const chapter = chapters.find((c) => c.id === chapterId);
    if (!chapter || !chapter.content) return '';

    const titleRes = auditAndFixSoraniSpellingAndGrammar(chapter.title || '');
    const contentRes = auditAndFixSoraniSpellingAndGrammar(chapter.content);
    const changed = titleRes.text !== (chapter.title || '') || contentRes.text !== chapter.content;
    if (!changed) {
      return `دەقی بەشی ${chapterId} پێشتر بەپێی ستانداردی سۆرانی چاککراوە.`;
    }

    const totalFixes = Math.max(1, titleRes.totalFixes + contentRes.totalFixes);
    const wordCount = contentRes.text.trim().split(/\s+/).filter(Boolean).length;
    const updated = chapters.map((c) =>
      c.id === chapterId ? { ...c, title: titleRes.text, content: contentRes.text, wordCount } : c
    );

    updateFn(updated);

    return `✨ ڕێنووس و ڕێزمانی بەشی ${chapterId} بەپێی ستانداردی کوردیی سۆرانی چاککرایەوە (${totalFixes} چاکسازی).`;
  }

  formatSelectionInTextarea(textarea: HTMLTextAreaElement, format: 'bold' | 'italic' | 'sub' | 'sup'): string {
    return AppAcademicActions.formatTextSelection(textarea, format);
  }
}
