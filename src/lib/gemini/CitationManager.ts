import { AcademicLevel, LEVEL_PROFILES, normalizeKurdishAcademicProse } from "./LevelProfiles";

export type SourceVerificationStatus =
  | "discovery_lead"
  | "registry_recorded"
  | "user_supplied_unverified"
  | "metadata_verified"
  | "full_text_verified";

export interface SourceItem {
  id: string;
  author: string;
  year: string;
  title: string;
  publisherOrLocation: string;
  language: "ku" | "fa" | "ar" | "en" | "tr" | "fr";
  pageOrNote?: string;
  translator?: string;
  edition?: string;
  publicationPlace?: string;
  publisher?: string;
  category?: "primary" | "book" | "thesis" | "journal" | "article";
  verificationOrigin?: "google_search_grounded" | "user_verified_library" | "primary_corpus" | "openalex_registry" | "user_supplied_unverified";
  verificationStatus?: SourceVerificationStatus;
  citationEligible?: boolean;
  verificationReceiptId?: string;
  sourceUrl?: string;
  doi?: string;
  isbn?: string;
  issn?: string;
  isExplanatoryCommentary?: boolean;
  transliteratedAuthor?: string;
}

export class AdaptiveCitationManager {
  private level: AcademicLevel;
  private citationStyle?: string;
  private sourcesMap: Map<string, SourceItem> = new Map();
  private rawIdMap: Map<string, SourceItem> = new Map();
  private citedSources = new Set<string>();
  private sourceNumbers = new Map<string, number>();
  private footnoteCounter = 0;

  private readonly BANNED_FAKE_PATTERNS = [
    "unknown",
    "anonymous",
    "n/a",
    "example",
    "placeholder",
    "نەناسراو",
    "بێ ناو",
    "سەرچاوەی گریمانەیی",
    "کتێبی نموونە",
    "فڵان",
    "test author"
  ];

  constructor(level: AcademicLevel, citationStyle?: string, initialFootnoteNumber = 0) {
    this.level = level;
    this.citationStyle = citationStyle;
    this.footnoteCounter = Math.max(0, Number(initialFootnoteNumber) || 0);
  }

  private toKurdishNum(num: number | string): string {
    const d = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
    return num.toString().replace(/\d/g, (m) => d[parseInt(m, 10)]);
  }

  private makeKey(author: string, title: string): string {
    return `${author.trim()}_${title.trim()}`.toLowerCase().replace(/\s+/g, "_");
  }

  private hasCompleteMetadata(src: SourceItem): boolean {
    if (!src || !src.author || !src.title || !src.year || !src.publisherOrLocation) return false;
    const combined = `${src.author} ${src.title} ${src.publisherOrLocation}`.toLowerCase();
    for (const pattern of this.BANNED_FAKE_PATTERNS) {
      if (combined.includes(pattern.toLowerCase())) return false;
    }
    const cleanYear = src.year.replace(/[^0-9٠-٩]/g, "");
    return cleanYear.length >= 3 && src.author.trim().length >= 3 && src.title.trim().length >= 3;
  }

  private isCitationEligibleSource(src: SourceItem): boolean {
    return this.hasCompleteMetadata(src) &&
      src.citationEligible === true &&
      src.verificationStatus === "full_text_verified" &&
      Boolean(src.verificationReceiptId?.trim());
  }

  public registerSource(src: SourceItem): void {
    if (!this.isCitationEligibleSource(src)) return;
    const key = this.makeKey(src.author, src.title);
    const stored = this.sourcesMap.get(key) || { ...src, id: key };
    if (!this.sourcesMap.has(key)) this.sourcesMap.set(key, stored);
    if (src.id) this.rawIdMap.set(src.id.trim().toLowerCase(), stored);
    this.rawIdMap.set(key, stored);
  }

  public getAllSources(): SourceItem[] {
    return Array.from(this.sourcesMap.values());
  }

  public registerAndFormatCitations(
    rawMarkdown: string,
    sources: SourceItem[]
  ): { cleanMarkdown: string; footnotesBlock: string; unresolvedCitationCount: number } {
    const mode = LEVEL_PROFILES[this.level].citationMode;
    const style = (this.citationStyle || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const styleIsExplicit = ["apa", "apa7", "mla", "mla9", "harvard", "ieee", "chicago", "chicagoturabian"].includes(style);
    const useInTextStyle = styleIsExplicit && style !== "chicago" && style !== "chicagoturabian";
    const isIeee = style === "ieee";
    const isMla = style === "mla" || style === "mla9";
    let text = normalizeKurdishAcademicProse(rawMarkdown)
      .replace(/“([^”\n]{12,450})”/g, "«$1»")
      .replace(/(^|[\s:،(])"([^"\n=<>]{14,450})"(?=[\s.,،؛:!؟)\]\n]|$)/gm, "$1«$2»");
    const localFootnotes: string[] = [];
    const sourcesById = new Map<string, SourceItem>(this.rawIdMap);
    for (const source of sources || []) {
      if (!this.isCitationEligibleSource(source)) continue;
      this.registerSource(source);
      if (source.id) sourcesById.set(source.id.trim().toLowerCase(), source);
      sourcesById.set(this.makeKey(source.author, source.title), source);
    }
    let sectionLastCitedKey: string | null = null;
    let unresolvedCitationCount = 0;

    text = text.replace(/\{\{CITE:([^}]+)\}\}/g, (_citation, sourceId: string) => {
      const cleanId = (sourceId || "").trim().toLowerCase();
      const src = sourcesById.get(cleanId);
      if (!src) {
        unresolvedCitationCount += 1;
        return _citation;
      }

      const key = this.makeKey(src.author, src.title);
      if (!this.sourcesMap.has(key)) this.sourcesMap.set(key, { ...src, id: key });
      if (useInTextStyle || (!styleIsExplicit && mode === "simple_list")) {
        this.citedSources.add(key);
        if (isIeee) {
          let number = this.sourceNumbers.get(key);
          if (!number) {
            number = this.sourceNumbers.size + 1;
            this.sourceNumbers.set(key, number);
          }
          return ` [${this.toKurdishNum(number)}]`;
        }
        return isMla
          ? ` (${src.author}${src.pageOrNote ? ` ${src.pageOrNote}` : ""})`
          : ` (${src.author}، ${src.year})`;
      }

      this.footnoteCounter += 1;
      const fnNum = this.toKurdishNum(this.footnoteCounter);
      const wasCitedBefore = this.citedSources.has(key);
      const isImmediateRepeat = sectionLastCitedKey === key;
      const pagePart = src.pageOrNote && src.pageOrNote !== "—" ? `، ل ${src.pageOrNote}` : "";
      const doiPart = src.doi ? ` DOI: <bdi dir="ltr">${src.doi}</bdi>` : "";
      const commentaryPrefix = src.isExplanatoryCommentary ? " [تێبینیی ڕوونکردنەوەیی]: " : "";
      const publication = src.publisher
        ? `${src.publicationPlace || src.publisherOrLocation}: ${src.publisher}`
        : src.publicationPlace || src.publisherOrLocation;
      const translator = src.translator ? `، وەرگێڕ: ${src.translator}` : "";
      const edition = src.edition ? `، چاپی ${src.edition}` : "";
      const fnLine = !wasCitedBefore
        ? `(${fnNum}) ${commentaryPrefix}${src.author} (${src.year})، *${src.title}*${translator}${edition}، ${publication}${pagePart}.${doiPart}`
        : isImmediateRepeat
          ? `(${fnNum}) هەمان سەرچاوە${pagePart}.${doiPart}`
          : `(${fnNum}) ${src.author}، *${src.title}*، (سەرچاوەی پێشوو)${pagePart}.${doiPart}`;
      localFootnotes.push(fnLine);
      this.citedSources.add(key);
      sectionLastCitedKey = key;
      return `<sup>(${fnNum})</sup>`;
    });

    const footnotesBlock =
      localFootnotes.length > 0
        ? `\n\n---\n**پەراوێز و سەرچاوەکان:**\n` + localFootnotes.join("\n")
        : "";

    return { cleanMarkdown: text, footnotesBlock, unresolvedCitationCount };
  }

  public buildBibliographySection(): string {
    const all = Array.from(this.sourcesMap.values());
    if (all.length === 0) return "";

    if (this.level === "school") {
      return (
        "# لیستی سەرچاوەکان\n\n" +
        all
          .map((s, i) => `${this.toKurdishNum(i + 1)}. ${s.author} (${s.year})، *${s.title}*، ${s.publisherOrLocation}.`)
          .join("\n")
      );
    }

    const primarySources = all
      .filter((s) => s.category === "primary" || s.verificationOrigin === "primary_corpus")
      .sort((a, b) => a.author.localeCompare(b.author));

    const secondaryAll = all.filter((s) => !primarySources.includes(s));
    const languageOrder: Record<SourceItem["language"], number> = {
      ku: 0,
      fa: 1,
      ar: 2,
      en: 3,
      tr: 4,
      fr: 5
    };
    const sortByLanguageThenAuthor = (a: SourceItem, b: SourceItem) =>
      languageOrder[a.language] - languageOrder[b.language] || a.author.localeCompare(b.author);
    const bookSources = secondaryAll
      .filter((s) => !s.category || s.category === "book")
      .sort(sortByLanguageThenAuthor);
    const academicSources = secondaryAll
      .filter((s) => s.category === "thesis" || s.category === "journal" || s.category === "article")
      .sort(sortByLanguageThenAuthor);

    const sections: { title: string; list: SourceItem[]; rtl: boolean }[] = [
      { title: "یەکەم: سەرچاوە بنەڕەتی و دەقەکان (Primary Sources & Manuscripts)", list: primarySources, rtl: true },
      { title: "دووەم: کتێب و سەرچاوە تیۆرییەکان (بە زمانی کوردی، فارسی، عەرەبی، ئینگلیزی)", list: bookSources, rtl: true },
      { title: "سێیەم: نامە ئەکادیمییەکان (ماستەر و دکتۆرا) و گۆڤارە زانستییەکان", list: academicSources, rtl: true }
    ];

    let out = "# لیستی سەرچاوە و ژێدەرەکان\n\n";
    const style = (this.citationStyle || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    for (const sec of sections) {
      if (sec.list.length > 0) {
        out +=
          `## ${sec.title}\n` +
          sec.list
            .map((s, i) => {
              const num = sec.rtl ? this.toKurdishNum(i + 1) : i + 1;
              if (style === "ieee") {
                const key = this.makeKey(s.author, s.title);
                const ieeeNumber = this.sourceNumbers.get(key) || i + 1;
                return `[${this.toKurdishNum(ieeeNumber)}] ${s.author}, *${s.title}*, ${s.publisherOrLocation}, ${s.year}.`;
              }
              if (style === "mla" || style === "mla9") {
                return `${num}. ${s.author}. *${s.title}*. ${s.publisherOrLocation}, ${s.year}.`;
              }
              if (style === "apa" || style === "apa7" || style === "harvard") {
                return `${num}. ${s.author} (${s.year}). *${s.title}*. ${s.publisherOrLocation}.`;
              }
              return `${num}. ${s.author} (${s.year})، *${s.title}*، ${s.publisherOrLocation}.`;
            })
            .join("\n") +
          "\n\n";
      }
    }
    return out;
  }
}
