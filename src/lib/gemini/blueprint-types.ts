import { AcademicLevel } from "./LevelProfiles";

export interface SubSectionPlan {
  code: string;
  title: string;
  targetWords: number;
  microTopicsToCover: string[];
  transitionFromPreviousGoal: string;
  transitionToNextGoal: string;
}

export interface SectionPlan {
  title: string;
  axisCentralArgument: string;
  axisIntroBridge: string;
  targetWords: number;
  subSections: SubSectionPlan[];
}

export interface ChapterPlan {
  chapterType: "intro" | "core" | "conclusion";
  title: string;
  chapterObjective: string;
  chapterOpeningBridge: string;
  chapterClosingSynthesisGoal: string;
  targetWords: number;
  sections: SectionPlan[];
}

export interface GlossaryTermItem {
  termKurdish: string;
  termEnglish: string;
  termArabic: string;
  scholarlyDefinition: string;
}

export interface TocEntry {
  levelType: "front" | "chapter" | "section" | "subsection" | "end";
  title: string;
  pageLabel: string;
}

export interface AcademicBlueprint {
  level: AcademicLevel;
  domainName: string;
  titleAnalysis: {
    coreSubject: string;
    primaryDimension: string;
    secondaryDimension: string;
    recommendedApproach: string;
    centralThesisThread: string;
    lockedTerminology: string[];
  };
  frontMatterAndIntro: {
    dedicationMarkdown: string;
    acknowledgmentMarkdown: string;
    abstractKurdish: string;
    abstractEnglish: string;
    abstractArabic: string;
    fullIntroductionMarkdown: string;
  };
  tocMarkdown: string;
  tocEntries: TocEntry[];
  chapters: ChapterPlan[];
  glossaryTerms: GlossaryTermItem[];
  glossaryMarkdown: string;
}

export interface RawSubSectionPlan {
  code?: string;
  title?: string;
  microTopicsToCover?: string[];
  transitionFromPreviousGoal?: string;
  transitionToNextGoal?: string;
}

export interface RawSectionPlan {
  title?: string;
  axisCentralArgument?: string;
  axisIntroBridge?: string;
  subSections?: RawSubSectionPlan[];
}

export interface RawChapterPlan {
  title?: string;
  chapterObjective?: string;
  chapterOpeningBridge?: string;
  chapterClosingSynthesisGoal?: string;
  sections?: RawSectionPlan[];
}

export interface RawBlueprintPayload {
  titleAnalysis: AcademicBlueprint["titleAnalysis"];
  frontMatterAndIntro?: Partial<AcademicBlueprint["frontMatterAndIntro"]>;
  chapters?: RawChapterPlan[];
  glossaryTerms?: GlossaryTermItem[];
}

export interface WindowWithAcademicMatrix {
  __MAM_ACADEMIC_MATRIX__?: {
    config?: Record<string, unknown>;
    getDirectives?: () => string;
  };
}
