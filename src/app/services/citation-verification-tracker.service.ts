import { Injectable, signal, computed } from '@angular/core';

export interface VerifiedCitationRecord {
  id: string;
  author: string;
  year: string;
  title: string;
  publisherOrLocation: string;
  language: 'ku' | 'fa' | 'ar' | 'en';
  pageOrNote?: string;
  verificationOrigin?: 'google_search_grounded' | 'user_verified_library' | 'primary_corpus' | 'openalex_registry' | 'user_supplied_unverified';
  verificationStatus: 'full_text_verified';
  citationEligible: true;
  verificationReceiptId: string;
  footnoteNum?: string;
  verifiedAt: Date;
}

export interface CitationCandidateRecord {
  id: string;
  author: string;
  year: string;
  title: string;
  publisherOrLocation: string;
  language: 'ku' | 'fa' | 'ar' | 'en';
  pageOrNote?: string;
  verificationOrigin?: 'google_search_grounded' | 'user_verified_library' | 'primary_corpus' | 'openalex_registry' | 'user_supplied_unverified';
  status: 'needs_verification';
  reason: string;
  discoveredAt: Date;
}

export interface RejectedCitationRecord {
  id: string;
  attemptedAuthor: string;
  attemptedTitle: string;
  attemptedYear: string;
  attemptedPublisher: string;
  language: 'ku' | 'fa' | 'ar' | 'en';
  reason: string;
  matchedPattern: string;
  rejectedAt: Date;
  resolved: boolean;
  alternativeProvided?: CitationCandidateRecord;
}

export interface TextQualityMetrics {
  totalParagraphs: number;
  substantiatedParagraphs: number;
  unsubstantiatedParagraphs: number;
  densityPercentage: number;
  qualityScore: number;
  qualityGrade: 'A+' | 'A' | 'B' | 'C' | 'D';
  gradeColor: string;
  statusLabelKurdish: string;
  citationsCount: number;
  wordsCount: number;
  ruleFollowed: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class CitationVerificationTrackerService {
  // Only sources backed by an explicit full-text verification receipt belong here.
  public readonly verifiedCitations = signal<VerifiedCitationRecord[]>([]);

  // Discovered or manually supplied references remain candidates until verification.
  public readonly citationCandidates = signal<CitationCandidateRecord[]>([]);

  // Rejected citations list triggering alerts
  public readonly rejectedCitations = signal<RejectedCitationRecord[]>([]);

  // Total attempted verification counter for progress calculation
  public readonly totalAttemptedCount = signal<number>(0);

  // Active text being analyzed
  public readonly currentAnalyzedText = signal<string>('');

  // Computed: Unresolved rejections count (warning active state)
  public readonly activeWarnings = computed(() =>
    this.rejectedCitations().filter((r) => !r.resolved)
  );

  // Progress is zero until at least one source has actually been checked.
  public readonly verificationProgress = computed(() => {
    const attempted = this.totalAttemptedCount();
    if (attempted === 0) return 0;
    return Math.round((this.verifiedCitations().length / attempted) * 100);
  });

  // Computed: Real-time Quality Score based on current text
  public readonly qualityMetrics = computed<TextQualityMetrics>(() => {
    const text = this.currentAnalyzedText();
    return this.calculateQualityMetrics(text);
  });

  public readonly BANNED_FAKE_PATTERNS = [
    'unknown',
    'anonymous',
    'n/a',
    'example',
    'placeholder',
    ' نەناسراو',
    'بێ ناو',
    'سەرچاوەی گریمانەیی',
    'کتێبی نموونە',
    'فڵان',
    'test author'
  ];

  constructor() {}

  /**
   * Discovery and metadata completeness do not prove source identity or claim-level evidence.
   */
  public recordCandidate(
    item: {
      id?: string;
      author?: string;
      year?: string;
      title?: string;
      publisherOrLocation?: string;
      language?: 'ku' | 'fa' | 'ar' | 'en';
      pageOrNote?: string;
      verificationOrigin?: 'google_search_grounded' | 'user_verified_library' | 'primary_corpus' | 'openalex_registry' | 'user_supplied_unverified';
    },
    reason = 'زانیاریی سەرچاوەکە تەنها کۆکراوەتەوە؛ پشتڕاستکردنەوەی دەقی تەواو و بەڵگەی بانگەشەکە هێشتا نەکراوە.'
  ): void {
    const author = item.author || 'نەناسراو';
    const title = item.title || 'ناونیشانی نادیار';
    const duplicate = this.citationCandidates().some(
      candidate => candidate.id === item.id || (candidate.author === author && candidate.title === title)
    );
    if (duplicate) return;

    const candidate: CitationCandidateRecord = {
      id: item.id || `candidate_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      author,
      year: item.year || 'نادیار',
      title,
      publisherOrLocation: item.publisherOrLocation || 'شوێنی بڵاوکردنەوە نادیارە',
      language: item.language || 'ku',
      pageOrNote: item.pageOrNote,
      verificationOrigin: item.verificationOrigin,
      status: 'needs_verification',
      reason,
      discoveredAt: new Date()
    };
    this.citationCandidates.update(list => [candidate, ...list]);
    this.totalAttemptedCount.update(count => count + 1);
  }

  /**
   * Legacy metadata-only calls are downgraded to candidates; a full-text receipt is mandatory.
   */
  public recordVerification(
    item: {
      id: string;
      author: string;
      year: string;
      title: string;
      publisherOrLocation: string;
      language: 'ku' | 'fa' | 'ar' | 'en';
      pageOrNote?: string;
      verificationOrigin?: 'google_search_grounded' | 'user_verified_library' | 'primary_corpus' | 'openalex_registry' | 'user_supplied_unverified';
      verificationStatus?: 'full_text_verified' | 'metadata_verified' | 'unverified';
      citationEligible?: boolean;
      verificationReceiptId?: string;
      footnoteNum?: string;
    }
  ): void {
    if (
      item.verificationStatus !== 'full_text_verified' ||
      item.citationEligible !== true ||
      !item.verificationReceiptId?.trim()
    ) {
      this.recordCandidate(item, 'زانیاریی بیبلۆگرافی تۆمارکراوە، بەڵام بەڵگەی پشکنینی دەقی تەواو بۆ Citationی شیاو نییە.');
      return;
    }

    const existingCandidate = this.citationCandidates().some(candidate =>
      candidate.id === item.id ||
      (candidate.author.trim() === item.author.trim() && candidate.title.trim() === item.title.trim())
    );
    const existing = this.verifiedCitations();
    const duplicate = existing.some(citation =>
      citation.id === item.id ||
      (citation.author.trim() === item.author.trim() && citation.title.trim() === item.title.trim())
    );
    if (duplicate) return;

    const record: VerifiedCitationRecord = {
      id: item.id,
      author: item.author,
      year: item.year,
      title: item.title,
      publisherOrLocation: item.publisherOrLocation,
      language: item.language,
      pageOrNote: item.pageOrNote,
      verificationOrigin: item.verificationOrigin,
      verificationStatus: 'full_text_verified',
      citationEligible: true,
      verificationReceiptId: item.verificationReceiptId,
      footnoteNum: item.footnoteNum,
      verifiedAt: new Date()
    };
    this.verifiedCitations.update(list => [record, ...list]);
    this.citationCandidates.update(list => list.filter(candidate =>
      candidate.id !== item.id &&
      !(candidate.author.trim() === item.author.trim() && candidate.title.trim() === item.title.trim())
    ));
    if (!existingCandidate) this.totalAttemptedCount.update(count => count + 1);
  }

  public recordRejection(
    source: {
      id?: string;
      author?: string;
      year?: string;
      title?: string;
      publisherOrLocation?: string;
      language?: 'ku' | 'fa' | 'ar' | 'en';
    },
    reason: string,
    matchedPattern: string
  ): void {
    const record: RejectedCitationRecord = {
      id: source.id || `rejected_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      attemptedAuthor: source.author || 'نەناسراو',
      attemptedTitle: source.title || 'ناونیشانی نادیار',
      attemptedYear: source.year || 'نادیار',
      attemptedPublisher: source.publisherOrLocation || 'شوێنی بڵاوکردنەوەی نادیار',
      language: source.language || 'ku',
      reason,
      matchedPattern,
      rejectedAt: new Date(),
      resolved: false
    };

    this.rejectedCitations.update((list) => [record, ...list]);
    this.totalAttemptedCount.update((c) => c + 1);
  }

  /**
   * Check if a source triggers banned fake patterns
   */
  public checkAuthenticity(src: {
    author: string;
    title: string;
    year: string;
    publisherOrLocation?: string;
  }): { valid: boolean; pattern?: string; reason?: string } {
    if (!src || !src.author || !src.title || !src.year) {
      return { valid: false, reason: 'زانیاری نووسەر، ساڵ یان ناونیشان بەتاڵە' };
    }
    const combined = `${src.author} ${src.title} ${src.publisherOrLocation || ''}`.toLowerCase();
    for (const pattern of this.BANNED_FAKE_PATTERNS) {
      if (combined.includes(pattern.trim().toLowerCase())) {
        return {
          valid: false,
          pattern,
          reason: `دەستەواژەی گوماناوی و قەدەغەکراوی (${pattern}) تێدایە`
        };
      }
    }
    const cleanYear = src.year.replace(/[^\d٠-٩]/g, '');
    if (cleanYear.length < 3) {
      return { valid: false, reason: 'ساڵی چاپ نادروستە یان بوونی نییە' };
    }
    if (src.author.trim().length < 3 || src.title.trim().length < 3) {
      return { valid: false, reason: 'ناوی نووسەر یان ناونیشان زۆر کورتە' };
    }
    return { valid: true };
  }

  /**
   * User manually resolves a rejected citation by providing a verified alternative
   */
  /**
   * Manually supplied metadata resolves the data warning, not the source verification.
   */
  public resolveRejectionWithAlternative(
    rejectedId: string,
    alternative: {
      author: string;
      year: string;
      title: string;
      publisherOrLocation: string;
      language: 'ku' | 'fa' | 'ar' | 'en';
      pageOrNote?: string;
    }
  ): { success: boolean; error?: string } {
    const check = this.checkAuthenticity(alternative);
    if (!check.valid) {
      return { success: false, error: check.reason || 'سەرچاوە پێشکەشکراوەکە ستاندارد نییە' };
    }

    const candidate: CitationCandidateRecord = {
      id: `manual_candidate_${Date.now()}`,
      ...alternative,
      verificationOrigin: 'user_supplied_unverified',
      status: 'needs_verification',
      reason: 'زانیارییەکان بە دەستی بەکارهێنەر زیادکراون؛ هێشتا لە سەرچاوەی سەربەخۆ یان دەقی تەواودا پشتڕاست نەکراونەتەوە.',
      discoveredAt: new Date()
    };

    this.rejectedCitations.update(list =>
      list.map(item =>
        item.id === rejectedId ? { ...item, resolved: true, alternativeProvided: candidate } : item
      )
    );
    this.recordCandidate(candidate, candidate.reason);
    return { success: true };
  }

  public dismissRejection(rejectedId: string): void {
    this.rejectedCitations.update((list) =>
      list.map((item) => (item.id === rejectedId ? { ...item, resolved: true } : item))
    );
  }

  /**
   * Update active text to recompute Quality Score dynamically
   */
  public updateAnalyzedText(text: string): void {
    this.currentAnalyzedText.set(text);
  }

  /**
   * Calculates 'Quality Score' (0-100) based on Claim + Evidence density in paragraphs
   */
  public calculateQualityMetrics(rawText: string): TextQualityMetrics {
    if (!rawText || rawText.trim().length === 0) {
      return {
        totalParagraphs: 0,
        substantiatedParagraphs: 0,
        unsubstantiatedParagraphs: 0,
        densityPercentage: 0,
        qualityScore: 0,
        qualityGrade: 'D',
        gradeColor: 'text-slate-400',
        statusLabelKurdish: 'هیچ دەقێک بۆ پشکنینی بەڵگە بەردەست نییە',
        citationsCount: 0,
        wordsCount: 0,
        ruleFollowed: false
      };
    }

    // Split text into meaningful paragraphs
    const paragraphs = rawText
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length > 30 && !p.startsWith('#') && !p.startsWith('---'));

    const totalParagraphs = Math.max(1, paragraphs.length);
    let substantiatedCount = 0;
    let totalCitationsFound = 0;

    // Regex for evidence markers: footnotes <sup>, citations {{CITE:}}, bracket citations, numbers, quotes
    const citationRegex = /<sup>\(?[٠-٩\d]+\)?<\/sup>|\{\{CITE:[^}]+\}\}|\([A-Za-z\u0600-\u06FF\s]+،\s*[٠-٩\d]{4}\)|«[^»]+»|"[^"]+"/g;

    for (const p of paragraphs) {
      const matches = p.match(citationRegex);
      if (matches && matches.length > 0) {
        substantiatedCount++;
        totalCitationsFound += matches.length;
      }
    }

    const unsubstantiatedParagraphs = totalParagraphs - substantiatedCount;
    const densityPercentage = Math.round((substantiatedCount / totalParagraphs) * 100);

    // Compute Quality Score:
    // 70% weight on paragraph evidence density + 30% on verified citation ratio
    const verifiedBonus = Math.min(30, this.verifiedCitations().length * 3);
    const rawScore = Math.round(densityPercentage * 0.7 + (densityPercentage > 0 ? verifiedBonus : 0));
    const qualityScore = Math.max(10, Math.min(100, rawScore));

    let qualityGrade: 'A+' | 'A' | 'B' | 'C' | 'D' = 'C';
    let gradeColor = 'text-amber-400';
    let statusLabelKurdish = 'پێویستی بە بەڵگە و سەرچاوەی زیاترە';

    if (qualityScore >= 90) {
      qualityGrade = 'A+';
      gradeColor = 'text-emerald-400';
      statusLabelKurdish = 'پێوەری زێڕینی ئەکادیمی (Gold Academic Standard)';
    } else if (qualityScore >= 80) {
      qualityGrade = 'A';
      gradeColor = 'text-emerald-300';
      statusLabelKurdish = 'ئاستی سەلماندنی زۆر بەرز و پتەو';
    } else if (qualityScore >= 65) {
      qualityGrade = 'B';
      gradeColor = 'text-blue-400';
      statusLabelKurdish = 'گونجاوە بەڵام کەمێک بەڵگەی زیاتری دەوێت';
    } else if (qualityScore >= 50) {
      qualityGrade = 'C';
      gradeColor = 'text-amber-400';
      statusLabelKurdish = 'چەندین پەرەگرافی بێ بەڵگەی تێدایە';
    } else {
      qualityGrade = 'D';
      gradeColor = 'text-rose-400';
      statusLabelKurdish = 'پێچەوانەی یاسای ئەکادیمی (بانگەشەی بێ بەڵگە)';
    }

    const wordsCount = rawText.trim().split(/\s+/).filter(Boolean).length;
    const ruleFollowed = densityPercentage >= 75;

    return {
      totalParagraphs,
      substantiatedParagraphs: substantiatedCount,
      unsubstantiatedParagraphs,
      densityPercentage,
      qualityScore,
      qualityGrade,
      gradeColor,
      statusLabelKurdish,
      citationsCount: totalCitationsFound,
      wordsCount,
      ruleFollowed
    };
  }

  /**
   * Reset / Clear tracker
   */
  public reset(): void {
    this.verifiedCitations.set([]);
    this.citationCandidates.set([]);
    this.rejectedCitations.set([]);
    this.totalAttemptedCount.set(0);
    this.currentAnalyzedText.set('');
  }
}
