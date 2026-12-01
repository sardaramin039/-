/**
 * THE 100-POINT ACADEMIC & TECHNICAL REVOLUTION FOR "MAM PROFESSOR"
 * 10 Columns of Scholarly, Linguistic, Computational, Methodological, and System Excellence.
 */

export interface AcademicPointDefinition {
  id: number;
  column: "I" | "II" | "III" | "IV" | "V" | "VI" | "VII" | "VIII" | "IX" | "X";
  columnTitleKurdish: string;
  columnTitleEnglish: string;
  titleKurdish: string;
  titleEnglish: string;
  systemDirective: string;
}

import { HUNDRED_ACADEMIC_POINTS_PART_1 } from './hundred-academic-revolution-part1';
import { HUNDRED_ACADEMIC_POINTS_PART_2 } from './hundred-academic-revolution-part2';

export const HUNDRED_ACADEMIC_POINTS: AcademicPointDefinition[] = [
  ...HUNDRED_ACADEMIC_POINTS_PART_1,
  ...HUNDRED_ACADEMIC_POINTS_PART_2
];

/**
 * Returns a high-density, authoritative academic prompt directive containing all 100 capabilities
 * formatted to guide WriterAgent, BlueprintAgent, and citation synthesis.
 */
export function getHundredPointsAcademicDirective(): string {
  const groups: Record<string, AcademicPointDefinition[]> = {};
  for (const pt of HUNDRED_ACADEMIC_POINTS) {
    if (!groups[pt.column]) groups[pt.column] = [];
    groups[pt.column].push(pt);
  }

  let text = "\n[شۆڕشی ١٠٠ خاڵیی ئەکادیمی و پێوەرە زانستییەکانی مام پڕۆفیسۆر - THE 100-POINT ACADEMIC CONSTITUTION]:\n";
  for (const [col, pts] of Object.entries(groups)) {
    const colName = pts[0]?.columnTitleKurdish || col;
    text += `\n### تەوەرەی ${col}: ${colName}\n`;
    for (const p of pts) {
      text += `* خاڵی ${p.id}. ${p.titleKurdish} (${p.titleEnglish}): ${p.systemDirective}\n`;
    }
  }
  return text;
}
