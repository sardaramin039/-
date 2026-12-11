import { Injectable, inject } from '@angular/core';
import { TerminologyGlossaryService } from './terminology-glossary.service';
import { ChapterMemoryGuardService, RewriteGuardResult } from './chapter-memory-guard.service';
import { SourceRagPipelineService } from './source-rag-pipeline.service';
import { CloudWorkspaceSyncService } from './cloud-workspace-sync.service';
import {
  detectOverconfidentEpistemicClaims,
  detectRoboticAcademicClichés
} from '../../lib/gemini/kurdish-orthography.helper';

export interface EditorialPartRef {
  id: number;
  title: string;
  content: string;
}

export interface EditorialCritiqueReport {
  partId: number;
  analyzedAt: string;
  integrityBadge: 'strong' | 'needs-review' | 'critical';
  terminologyIssues: string[];
  ungroundedClaims: string[];
  repetitionFindings: string[];
  styleAndEpistemicWarnings?: string[];
  overlapPercent: number;
  aiPeerReview?: string;
}

const CITATION_SIGNAL_RX = /\[\d{1,4}\]|\^\d{1,4}\b|\)[0-9٠-٩۰-۹]{1,3}(?=[\s.,،؛:!؟«»\n]|$)|\([^()\n]{2,80}(?:1[89]\d{2}|20\d{2}|١٩[٠-٩]{2}|٢٠[٠-٩]{2})[^()\n]{0,25}\)|(?:بەپێی|بەگوێرەی|وەک لە|لە لێکۆڵینەوەی|سەرچاوە)/i;
const FACTUAL_CLAIM_RX = /\d+(?:[.,٫]\d+)?\s*(?:%|٪)|\b(?:19\d{2}|20\d{2}|١٩[٠-٩]{2}|٢٠[٠-٩]{2})\b|(?:ڕێژەی|ئاماری|توێژینەوەکان دەریانخستووە|زۆربەی لێکۆڵینەوەکان)/;
const REFERENCE_HEADING_RX = /(?:^|\n)\s*(?:#+\s*)?(?:پەراوێزەکان|لیستی سەرچاوەکان|سەرچاوەکان|المصادر|References)\b/i;

@Injectable({ providedIn: 'root' })
export class EditorialCritiqueLoopService {
  private readonly glossary = inject(TerminologyGlossaryService);
  private readonly memoryGuard = inject(ChapterMemoryGuardService);
  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly cloudSync = inject(CloudWorkspaceSyncService);

  runDeterministicAudit(part: EditorialPartRef, otherParts: EditorialPartRef[]): EditorialCritiqueReport {
    const content = (part.content || '').trim();
    const body = content.split(REFERENCE_HEADING_RX)[0] || content;

    const terminologyIssues = this.glossary.auditTextConsistency(body);
    const ungroundedClaims = this.detectUngroundedClaims(body);
    const { overlapPercent, findings: repetitionFindings } = this.detectInterChapterRepetition(part, otherParts);
    const styleAndEpistemicWarnings = this.detectStyleAndEpistemicIssues(body);

    let integrityBadge: 'strong' | 'needs-review' | 'critical' = 'strong';
    if (terminologyIssues.length >= 2 || ungroundedClaims.length >= 4 || overlapPercent >= 25) {
      integrityBadge = 'critical';
    } else if (
      terminologyIssues.length > 0 ||
      ungroundedClaims.length > 0 ||
      overlapPercent >= 12 ||
      styleAndEpistemicWarnings.length >= 2
    ) {
      integrityBadge = 'needs-review';
    }

    return {
      partId: part.id,
      analyzedAt: new Date().toISOString(),
      integrityBadge,
      terminologyIssues,
      ungroundedClaims,
      repetitionFindings,
      styleAndEpistemicWarnings,
      overlapPercent,
    };
  }

  async runDeepPeerReview(
    part: EditorialPartRef,
    otherParts: EditorialPartRef[],
    context: { projectTitle: string; subject: string; academicLevel: string; citationStyle: string },
    directFallback?: (prompt: string) => Promise<string>
  ): Promise<EditorialCritiqueReport> {
    const base = this.runDeterministicAudit(part, otherParts);
    const ragEvidence = await this.sourceRag.retrieveRelevantContext(`${context.projectTitle} ${part.title}`, 4).catch(() => '');
    const lockedTerms = this.glossary.formatLockedForPrompt();

    const reviewPrompt = [
      `تۆ سەرنوسەر و هەڵسەنگێنەری باڵای گۆڤاری زانستیت بە زمانی کوردیی ستاندارد (ئاستی ${context.academicLevel}).`,
      `پێداچوونەوەیەکی ڕەخنەگرانە و کورت و ورد بۆ بەشی «${part.title}» بنووسە لە چوار تەوەردا:`,
      '١. یەکگرتوویی میتۆدی و قووڵیی بەڵگەهێنانەوە.',
      '٢. ڕەوانیی زمانی کوردیی ئەکادیمی و هاوتەریبیی زاراوەکان.',
      '٣. ئیدیعا بێ-سەرچاوەکان و پابەندبوون بە سەرچاوە ڕاستەقینەکان (بەبێ هەڵبەستنی هیچ ژمارە یان سەرچاوەیەک).',
      '٤. ٣ پێشنیاری پراکتیکیی ورد بۆ بەرزکردنەوەی ئاستی ئەم بەشە.',
      lockedTerms.length ? `زاراوە قفڵکراوەکانی پڕۆژە: ${lockedTerms.join('، ')}` : '',
      base.terminologyIssues.length ? `ناتەبایی زاراوە دۆزراوەکان:\n- ${base.terminologyIssues.join('\n- ')}` : '',
      base.ungroundedClaims.length ? `ڕستە ئاماری/مێژووییە بێ-ژێدەرەکان:\n- ${base.ungroundedClaims.join('\n- ')}` : '',
      base.styleAndEpistemicWarnings?.length ? `تێبینیی زمانەوانی و هاوسەنگیی مەعریفی:\n- ${base.styleAndEpistemicWarnings.join('\n- ')}` : '',
      base.repetitionFindings.length ? `ئاگاداریی دووبارەبوونەوە لەگەڵ بەشەکانی پێشوو (${base.overlapPercent}%):\n- ${base.repetitionFindings.join('\n- ')}` : '',
      ragEvidence ? `بڕگە پەیوەندیدارەکانی سەرچاوە بارکراوەکان (RAG):\n${ragEvidence.slice(0, 3200)}` : '',
      `دەقی بەشەکە:\n${part.content.slice(0, 12000)}`
    ].filter(Boolean).join('\n\n');

    try {
      const text = await this.generateEditorialResponse(
        reviewPrompt,
        `تۆ سەرنوسەر و هەڵسەنگێنەری باڵای گۆڤاری زانستیت بە زمانی کوردیی ستاندارد (ئاستی ${context.academicLevel}).`,
        1024,
        directFallback
      );
      return { ...base, aiPeerReview: text };
    } catch {
      return {
        ...base,
        aiPeerReview: '⚠️ هەڵسەنگاندنی خۆکاری ناوخۆیی تەواو بوو، بەڵام پشکنەری قووڵی AI لەم ساتەدا بەردەست نەبوو.',
      };
    }
  }

  async applyFailClosedSurgicalRevision(
    part: EditorialPartRef,
    report: EditorialCritiqueReport,
    context: { projectTitle: string; subject: string; academicLevel: string; citationStyle: string },
    directFallback?: (prompt: string) => Promise<string>
  ): Promise<RewriteGuardResult> {
    const lockedTerms = this.glossary.formatLockedForPrompt();
    const revisionPrompt = [
      `تۆ سەرنوسەری باڵای ئەکادیمیی کوردیت (ئاستی ${context.academicLevel}).`,
      'تەنها ئەم کێشە وردانەی خوارەوە لە دەقەکەدا چاک بکە و هەموو ناوەڕۆکە زانستییەکە بپارێزە:',
      report.terminologyIssues.length ? `١. ڕاستکردنەوەی زاراوە قفڵکراوەکان:\n- ${report.terminologyIssues.join('\n- ')}` : '',
      report.repetitionFindings.length ? `٢. لابردنی دووبارەبوونەوەی ڕستەیی بەبێ کەمکردنەوەی قووڵی:\n- ${report.repetitionFindings.join('\n- ')}` : '',
      report.styleAndEpistemicWarnings?.length ? `٣. هاوسەنگکردنی زمانەوانیی وریایی زانستی و لابردنی کلیشە:\n- ${report.styleAndEpistemicWarnings.join('\n- ')}` : '',
      report.aiPeerReview ? `٤. تێبینییەکانی هەڵسەنگێنەر:\n${report.aiPeerReview.slice(0, 1800)}` : '',
      lockedTerms.length ? `زاراوە قفڵکراوەکان: ${lockedTerms.join('، ')}` : '',
      'یاسای توند و نەگۆڕ: هەرگیز هیچ هێمای پەراوێز ([1])، سەرچاوەی ناو کەوانە، ژمارە، ڕێژەی سەدی، ساڵ، کۆدی DOI/ISBN، یان وتەی ناو کەوانە مەگۆڕە و مەسڕەوە. تەنها دەقی تەواوی چاککراو بگەڕێنەرەوە:',
      part.content,
    ].filter(Boolean).join('\n\n');

    const revisedText = await this.generateEditorialResponse(
      revisionPrompt,
      `تۆ سەرنوسەری چاکسازی باڵای ئەکادیمیت؛ تەنها دەقی چاککراو بە پاراستنی تەواوی ژمارە و پەراوێزەکان بگەڕێنەرەوە.`,
      512,
      directFallback
    );

    return this.memoryGuard.verifyHumanizedRewrite(part.content, revisedText);
  }

  private async generateEditorialResponse(
    prompt: string,
    systemInstruction: string,
    thinkingTokens: number,
    directFallback?: (prompt: string) => Promise<string>
  ): Promise<string> {
    try {
      const headers = await this.cloudSync.getRequestHeaders(true);
      const res = await fetch('/api/gemini/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt,
          systemInstruction,
          thinkingTokens,
          maxOutputTokens: 8192
        })
      });
      const data = await res.json().catch(() => ({})) as { success?: boolean; text?: string; content?: string; error?: string };
      if (!res.ok || data.success === false) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const text = (data.text || data.content || '').trim();
      if (!text) throw new Error('Gemini بەتاڵ وەڵامی دایەوە.');
      return text;
    } catch (err) {
      if (directFallback) {
        return (await directFallback(prompt)).trim();
      }
      throw err;
    }
  }

  private detectUngroundedClaims(body: string): string[] {
    const sentences = body
      .replace(/^#+\s+.*$/gm, '')
      .split(/(?<=[.؟!])\s+|\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 35 && s.length <= 320);

    const flagged: string[] = [];
    for (const s of sentences) {
      if (FACTUAL_CLAIM_RX.test(s) && !CITATION_SIGNAL_RX.test(s)) {
        flagged.push(s.length > 140 ? `${s.slice(0, 140)}...` : s);
        if (flagged.length >= 6) break;
      }
    }
    return flagged;
  }

  private detectInterChapterRepetition(
    current: EditorialPartRef,
    otherParts: EditorialPartRef[]
  ): { overlapPercent: number; findings: string[] } {
    const curShingles = this.buildShingles(current.content);
    if (curShingles.size < 8) return { overlapPercent: 0, findings: [] };

    const priorShingles = new Map<string, string>();
    for (const p of otherParts) {
      if (p.id === current.id || !p.content?.trim()) continue;
      for (const sh of this.buildShingles(p.content)) {
        if (!priorShingles.has(sh)) priorShingles.set(sh, `بەشی #${p.id}`);
      }
    }
    if (priorShingles.size === 0) return { overlapPercent: 0, findings: [] };

    let matches = 0;
    const sampleFindings: string[] = [];
    const seenSources = new Set<string>();
    for (const sh of curShingles) {
      const src = priorShingles.get(sh);
      if (src) {
        matches++;
        if (sampleFindings.length < 4 && !seenSources.has(sh.slice(0, 24))) {
          seenSources.add(sh.slice(0, 24));
          sampleFindings.push(`هاوشێوەیی لەگەڵ ${src}: «${sh}»`);
        }
      }
    }

    const overlapPercent = Math.round((matches / curShingles.size) * 100);
    return { overlapPercent, findings: overlapPercent >= 6 ? sampleFindings : [] };
  }

  private detectStyleAndEpistemicIssues(body: string): string[] {
    const warnings: string[] = [];
    for (const claim of detectOverconfidentEpistemicClaims(body).slice(0, 3)) {
      warnings.push(`ئیدیعای ڕەهای بێ وریایی زانستی: «${claim}»`);
    }
    const cliches = detectRoboticAcademicClichés(body);
    if (cliches.length > 0) {
      warnings.push(`دووبارەبوونەوەی دەستەواژەی قاڵبی/وەرگێڕدراو: ${cliches.join('، ')}`);
    }
    const wordCount = body.split(/\s+/).filter(Boolean).length;
    if (wordCount >= 450 && !/^###\s+/m.test(body)) {
      warnings.push('بەشەکە درێژە بەڵام ناونیشانی لاوەکی (###)ـی لقەکانی تێدا نییە بۆ دابەشکاریی پەیکەری.');
    }
    return warnings;
  }

  private buildShingles(raw: string): Set<string> {
    const body = (raw || '').split(REFERENCE_HEADING_RX)[0] || '';
    const words = body
      .toLowerCase()
      .replace(/ك/g, 'ک')
      .replace(/ي/g, 'ی')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    const set = new Set<string>();
    for (let i = 0; i + 5 <= words.length; i++) {
      set.add(words.slice(i, i + 5).join(' '));
    }
    return set;
  }
}
