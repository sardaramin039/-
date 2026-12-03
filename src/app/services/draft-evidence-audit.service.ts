import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { StreamedEvidenceReport } from './branch-writing-helpers';

export interface DraftEvidenceAuditSession {
  nextFootnoteNumber: number;
  references: Map<string, {
    title: string;
    author: string;
    year: string;
    doi?: string;
  }>;
}

export interface DraftEvidenceAuditOptions {
  topic: string;
  draftMarkdown: string;
  citationStyle?: string;
  customSourcesOnly?: boolean;
  customSourcesText?: string;
}

export interface DraftEvidenceAuditOutcome {
  markdown: string;
  bibliographyMarkdown: string;
  report: StreamedEvidenceReport;
}

interface DraftEvidenceAuditResponse {
  success: boolean;
  markdown?: string;
  bibliographyMarkdown?: string;
  evidenceReport?: StreamedEvidenceReport;
}

function unavailableReport(message: string): StreamedEvidenceReport {
  return {
    status: 'unavailable',
    attemptedClaimCount: 0,
    totalClaimCount: 0,
    auditedClaimCount: 0,
    notAuditedClaimCount: 0,
    verifiedClaimCount: 0,
    unverifiedClaimCount: 0,
    candidateSourceCount: 0,
    identityVerifiedSourceCount: 0,
    exactTextMatchCoveragePercentage: 0,
    citations: [],
    message
  };
}

@Injectable({ providedIn: 'root' })
export class DraftEvidenceAuditService {
  private readonly http = inject(HttpClient);

  private apiUrl(path: string): string {
    if (typeof window !== 'undefined' && window.location.port === '4200') {
      return `http://${window.location.hostname}:3000${path}`;
    }
    return path;
  }

  createSession(initialFootnoteNumber = 0): DraftEvidenceAuditSession {
    return {
      nextFootnoteNumber: Math.max(0, Math.floor(initialFootnoteNumber)),
      references: new Map()
    };
  }

  async audit(
    session: DraftEvidenceAuditSession,
    options: DraftEvidenceAuditOptions
  ): Promise<DraftEvidenceAuditOutcome> {
    try {
      const response = await firstValueFrom(
        this.http.post<DraftEvidenceAuditResponse>(this.apiUrl('/api/gemini/verify-draft'), {
          ...options,
          initialFootnoteNumber: session.nextFootnoteNumber
        })
      );

      if (!response?.success || typeof response.markdown !== 'string' || !response.markdown.trim()) {
        throw new Error('Evidence audit returned an incomplete response.');
      }

      const report = response.evidenceReport || unavailableReport(
        'ڕاپۆرتی پشکنینی بەڵگە لە سێرڤەر وەرنەگیرا؛ هیچ Citation ـێکی نوێ زیاد نەکرا.'
      );
      for (const citation of report.citations || []) {
        const key = citation.doi?.toLowerCase() ||
          `${citation.author.trim().toLowerCase()}|${citation.title.trim().toLowerCase()}`;
        if (!session.references.has(key)) {
          session.references.set(key, {
            title: citation.title,
            author: citation.author,
            year: citation.year,
            doi: citation.doi
          });
        }
      }
      session.nextFootnoteNumber += (report.citations || []).length;

      return {
        markdown: response.markdown,
        bibliographyMarkdown: response.bibliographyMarkdown || '',
        report
      };
    } catch {
      // Fail closed: preserve prose but do not invent citations if the verifier is unavailable.
      return {
        markdown: options.draftMarkdown,
        bibliographyMarkdown: '',
        report: unavailableReport(
          'پشکنینی بەڵگە ئەنجام نەدرا؛ دەقەکە پارێزراوە، بەڵام هیچ Citation ـێکی نوێ زیاد نەکرا.'
        )
      };
    }
  }

  combineBibliography(
    existingBibliography: string,
    session: DraftEvidenceAuditSession
  ): string {
    const verifiedLines = Array.from(session.references.values()).map(item =>
      `${item.author} (${item.year}). *${item.title}*.${item.doi ? ` https://doi.org/${item.doi}` : ''}`
    );
    const evidenceBibliography = verifiedLines.length
      ? `## سەرچاوە پشتڕاستکراوە بە بەڵگەی دەقی تەواو\n\n${verifiedLines.join('\n')}`
      : '';
    return [existingBibliography, evidenceBibliography].filter(Boolean).join('\n\n');
  }
}
