import { Injectable, inject } from '@angular/core';
import { CloudWorkspaceSyncService } from './cloud-workspace-sync.service';

export interface SuitePartInput {
  id: number;
  title: string;
  content: string;
  sourcesLedger?: string;
}

export interface IdentifierAuditEntry {
  kind: 'DOI' | 'ISBN' | 'ISSN';
  value: string;
  syntaxValid: boolean;
  status: 'resolved' | 'not-found' | 'auth-required' | 'invalid-syntax' | 'network-error';
  detail: string;
}

export interface PlagiarismAuditOutcome {
  reportText: string;
  requiresLogin: boolean;
}

export interface DefenseRehearsalOutcome {
  reportText: string;
  assessmentScope: 'AUTOMATED_REHEARSAL_ONLY';
  requiresLogin: boolean;
}

interface DefenseRehearsalPayload {
  topic: string;
  title: string;
  methodology: string;
  conclusion?: string;
  chapters: Array<{ id: string; title: string; order: number; content: string; citationIds: string[] }>;
  citations: Array<{ citationId: string; sourceId: string; inText: string; bibliography: string; verified: boolean }>;
  referencedCitationCount: number;
  verifiedCitationCount: number;
  bibliographyCount: number;
  structuralStatus: 'PASS' | 'REJECT';
  exportBlocked: boolean;
  answers: Array<{ questionId: string; answer: string }>;
}

const DOI_RX = /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/i;
const ISSN_RX = /^\d{4}-\d{3}[\dX]$/i;

@Injectable({ providedIn: 'root' })
export class AcademicSuiteBridgeService {
  private readonly cloudSync = inject(CloudWorkspaceSyncService);

  validateDoiSyntax(raw: string): boolean {
    return DOI_RX.test((raw || '').trim());
  }

  validateIsbnSyntax(raw: string): boolean {
    const clean = (raw || '').replace(/[-\s]/g, '').toUpperCase();
    if (/^\d{9}[\dX]$/.test(clean)) {
      let sum = 0;
      for (let i = 0; i < 10; i++) sum += (10 - i) * (clean[i] === 'X' ? 10 : Number(clean[i]));
      return sum % 11 === 0;
    }
    if (/^\d{13}$/.test(clean)) {
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += Number(clean[i]) * (i % 2 === 0 ? 1 : 3);
      return (10 - (sum % 10)) % 10 === Number(clean[12]);
    }
    return false;
  }

  validateIssnSyntax(raw: string): boolean {
    const clean = (raw || '').trim().toUpperCase();
    if (!ISSN_RX.test(clean)) return false;
    const digits = clean.replace('-', '');
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += (8 - i) * Number(digits[i]);
    const rem = sum % 11;
    const check = rem === 0 ? '0' : rem === 1 ? 'X' : String(11 - rem);
    return digits[7] === check;
  }

  async runPlagiarismAudit(title: string, parts: SuitePartInput[]): Promise<PlagiarismAuditOutcome> {
    const combined = parts.map((p) => p.content).filter(Boolean).join('\n\n').trim();
    const idSection = this.formatIdentifierAudit(await this.auditManuscriptIdentifiers(parts));

    try {
      const res = await fetch('/api/plagiarism_check', {
        method: 'POST',
        headers: await this.buildHeaders(),
        body: JSON.stringify({ title: title || 'تێز', content: combined.slice(0, 100_000) }),
      });
      if (res.status === 401 || res.status === 403) {
        return {
          requiresLogin: true,
          reportText: [
            '🛡️ پشکنەری ڕەسەنایەتیی زانستی (پارێزراو بە چوونەژوورەوە)',
            '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
            '• دۆخی سێرڤەر: پێویستی بە چوونەژوورەوەی هەژمار هەیە (401/403).',
            '• نمرەی ڕەسەنایەتی / دزدیی ئەدەبی: نەپشکنراو (هیچ ڕێژەیەکی ساختە دروست نەکرا).',
            '• ڕێنمایی: بۆ پشکنینی سێرڤەر سەرەتا چوونەژوورەوە ئەنجام بدە.',
            '', idSection,
          ].join('\n'),
        };
      }
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const score = data['originalityScore'] == null ? 'نەپشکنراو (بێ corpusی دەرەکی)' : `${String(data['originalityScore'])}%`;
      const analysis = String(data['detailedAnalysis'] || data['error'] || 'شیکاریی سێرڤەر بەردەست نەبوو.');
      return {
        requiresLogin: false,
        reportText: [
          '🛡️ ڕاپۆرتی پشکنەری ڕەسەنایەتیی زانستی',
          '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
          `• دۆخ: ${String(data['status'] || 'qualitative-review-only')} | مەترسی: ${String(data['plagiarismRisk'] || 'نەپشکنراو')}`,
          `• نمرەی ڕەسەنایەتی: ${score}`,
          data['limitation'] ? `• سنوورداریی زانستی: ${String(data['limitation'])}` : '',
          '', 'شیکاریی ورد:', analysis, '', idSection,
        ].filter(Boolean).join('\n'),
      };
    } catch {
      return {
        requiresLogin: false,
        reportText: ['🛡️ پشکنەری ڕەسەنایەتیی زانستی', '• پەیوەندی بە /api/plagiarism_check سەرکەوتوو نەبوو.', '• نمرەی ڕەسەنایەتی: نەپشکنراو (هیچ ڕێژەیەکی ساختە دروست نەکرا).', '', idSection].join('\n'),
      };
    }
  }

  async runDefenseRehearsal(
    workspaceId: string, title: string, subject: string, researchMethod: string, parts: SuitePartInput[]
  ): Promise<DefenseRehearsalOutcome> {
    const written = parts.filter((p) => (p.content || '').trim().length > 0);
    const ledgerCount = this.extractUniqueLedger(written).length;
    const payload: DefenseRehearsalPayload = {
      topic: subject || title || 'توێژینەوەی زانستی',
      title: title || 'بێ ناونیشان',
      methodology: researchMethod,
      conclusion: written[written.length - 1]?.content.slice(0, 4000) || undefined,
      chapters: written.map((p, i): { id: string; title: string; order: number; content: string; citationIds: string[] } => ({
        id: `part_${p.id}`,
        title: p.title || `بەشی ${p.id}`,
        order: i + 1,
        content: p.content.slice(0, 500_000),
        citationIds: []
      })),
      citations: [],
      referencedCitationCount: ledgerCount,
      verifiedCitationCount: 0,
      bibliographyCount: ledgerCount,
      structuralStatus: written.length > 0 ? 'PASS' : 'REJECT',
      exportBlocked: ledgerCount === 0,
      answers: [],
    };
    const banner = [
      '🎓 [AUTOMATED_REHEARSAL_ONLY] سیمولەیتەری ڕاهێنانی تاوتوێ (نە لێژنەی مرۆیی)',
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      '⚠️ تێبینیی فەرمی: ئەم ئەنجامە تەنها ڕاهێنانێکی خۆکارە (AUTOMATED_REHEARSAL_ONLY) و بڕیاری لێژنەی مرۆیی نییە.',
    ];

    try {
      const safeId = (workspaceId || 'workspace_default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      const res = await fetch(`/api/defense-rehearsal/${encodeURIComponent(safeId)}`, { method: 'POST', headers: await this.buildHeaders(), body: JSON.stringify(payload) });

      if (res.status === 401 || res.status === 403) {
        const localQs = written.slice(0, 5).map((p, i) => `${i + 1}. چۆن میتۆدی «${researchMethod}» لە بەشی «${p.title}»دا بەڵگەمەند کراوە و سنووردارییەکانی چین؟`);
        return {
          assessmentScope: 'AUTOMATED_REHEARSAL_ONLY',
          requiresLogin: true,
          reportText: [...banner, '', '• خزمەتگوزاریی /api/defense-rehearsal پێویستی بە چوونەژوورەوەی هەژمار هەیە (401/403).', '• سەرچاوە پشتڕاستکراوەکان: 0 (هیچ سەرچاوەیەکی نەپشکنراو وەک پشتڕاستکراو هەژمار نەکرا).', '', 'پرسیارە پێشنیارکراوەکانی ڕاهێنانی ناوخۆیی:', ...localQs].join('\n'),
        };
      }

      const data = (await res.json().catch(() => ({}))) as Record<string, any>;
      const qs: Array<{ prompt?: string; question?: string; category?: string }> = Array.isArray(data['questions']) ? data['questions'] : [];
      const lims: string[] = Array.isArray(data['limitations']) ? data['limitations'] : [];
      return {
        assessmentScope: 'AUTOMATED_REHEARSAL_ONLY',
        requiresLogin: false,
        reportText: [
          ...banner,
          `• پۆلێنی سیستەم: ${String(data['assessmentScope'] || 'AUTOMATED_REHEARSAL_ONLY')} | بڕیاری لێژنەی مرۆیی: نەخێر`,
          data['readiness']?.defenseStatus ? `• دۆخی ئامادەییی ڕاهێنان: ${data['readiness'].defenseStatus}` : '',
          '', 'پرسیارەکانی سێشنی ڕاهێنان:',
          ...(qs.length ? qs.map((q, i) => `${i + 1}. [${q.category || 'میتۆد'}] ${q.prompt || q.question || ''}`) : ['• هیچ پرسیارێک نەگەڕایەوە.']),
          ...lims.map((l) => `• ${l}`),
        ].filter(Boolean).join('\n'),
      };
    } catch {
      return { assessmentScope: 'AUTOMATED_REHEARSAL_ONLY', requiresLogin: false, reportText: [...banner, '', '• پەیوەندی بە /api/defense-rehearsal سەرکەوتوو نەبوو.'].join('\n') };
    }
  }

  async buildAbstractAndSourcesReport(parts: SuitePartInput[], optionalAiAbstract = ''): Promise<string> {
    const idReport = this.formatIdentifierAudit(await this.auditManuscriptIdentifiers(parts));
    const ledger = this.extractUniqueLedger(parts).join('\n');
    return [optionalAiAbstract, ledger ? '📚 تۆماری یەکگرتووی سەرچاوەکان:\n' + ledger : '', idReport].filter(Boolean).join('\n\n━━━━━━━━━━━━━━━━━━\n\n');
  }

  async auditManuscriptIdentifiers(parts: SuitePartInput[]): Promise<IdentifierAuditEntry[]> {
    const corpus = parts.map((p) => `${p.content || ''}\n${p.sourcesLedger || ''}`).join('\n');
    const dois = Array.from(new Set(corpus.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/gi) || [])).slice(0, 6);
    const isbns = Array.from(new Set((corpus.match(/ISBN[-:\s]*([0-9Xx\- ]{10,17})/gi) || []).map((m) => m.replace(/^ISBN[-:\s]*/i, '').trim()))).slice(0, 6);
    const issns = Array.from(new Set((corpus.match(/ISSN[-:\s]*(\d{4}-\d{3}[\dXx])/gi) || []).map((m) => m.replace(/^ISSN[-:\s]*/i, '').trim().toUpperCase()))).slice(0, 6);

    const results: IdentifierAuditEntry[] = [];
    for (const doi of dois) results.push(await this.verifySingleId('DOI', doi, this.validateDoiSyntax(doi), '/api/doi_resolver', { value: doi }));
    for (const isbn of isbns) results.push(await this.verifySingleId('ISBN', isbn, this.validateIsbnSyntax(isbn), '/api/isbn_lookup', { isbn }));
    for (const issn of issns) results.push(await this.verifySingleId('ISSN', issn, this.validateIssnSyntax(issn), '/api/issn_lookup', { issn }));
    return results;
  }

  formatIdentifierAudit(entries: IdentifierAuditEntry[]): string {
    if (entries.length === 0) {
      return '🔎 پشکنینی ناسێنەرە زانستییەکان (DOI / ISBN / ISSN):\n• هیچ کۆدێکی DOI، ISBN یان ISSN نەدۆزرایەوە (سەرچاوە بێ ناسێنەرەکان وەک نەپشکنراو دەمێننەوە).';
    }
    return ['🔎 پشکنینی ناسێنەرە زانستییەکان (DOI / ISBN / ISSN):', ...entries.map((e) => `• [${e.kind}] ${e.value} — ${e.detail}`)].join('\n');
  }

  private extractUniqueLedger(parts: SuitePartInput[]): string[] {
    return Array.from(new Set(parts.flatMap((p) => (p.sourcesLedger || '').split('\n').map((s) => s.trim()).filter((s) => s.length >= 12))));
  }

  private async verifySingleId(
    kind: 'DOI' | 'ISBN' | 'ISSN', value: string, syntaxValid: boolean, endpoint: string, body: Record<string, string>
  ): Promise<IdentifierAuditEntry> {
    if (!syntaxValid) return { kind, value, syntaxValid: false, status: 'invalid-syntax', detail: '❌ فۆڕماتی هەڵەیە (پێش پەیوەندی دەرەکی ڕەتکرایەوە — نەپشکنراو)' };
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: await this.buildHeaders(), body: JSON.stringify(body) });
      if (res.status === 401 || res.status === 403) return { kind, value, syntaxValid: true, status: 'auth-required', detail: '⚠️ فۆڕمات دروستە؛ پشکنینی تۆماری دەرەکی پێویستی بە چوونەژوورەوە هەیە (نەپشکنراو)' };
      if (res.status === 404) return { kind, value, syntaxValid: true, status: 'not-found', detail: '❌ لە تۆماری فەرمیدا نەدۆزرایەوە (نەپشکنراو)' };
      if (!res.ok) return { kind, value, syntaxValid: true, status: 'network-error', detail: '⚠️ سێرڤەر وەڵامی نەدایەوە (نەپشکنراو)' };
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const title = typeof data['title'] === 'string' && data['title'] ? ` (${data['title']})` : '';
      return { kind, value, syntaxValid: true, status: 'resolved', detail: `✅ لە تۆماری فەرمی دۆزرایەوە${title}` };
    } catch {
      return { kind, value, syntaxValid: true, status: 'network-error', detail: '⚠️ پەیوەندی سێرڤەر بەردەست نییە (نەپشکنراو)' };
    }
  }

  private async buildHeaders(): Promise<Record<string, string>> {
    return this.cloudSync.getRequestHeaders();
  }
}
