import { AcademicLevel, LEVEL_PROFILES } from './LevelProfiles';

export function generateLevelDesignStylesheet(level: AcademicLevel): string {
  const d = LEVEL_PROFILES[level].designSpec;
  return `
@page {
  size: A4;
  margin-top: ${d.marginsCm.top}cm;
  margin-bottom: ${d.marginsCm.bottom}cm;
  margin-right: ${d.marginsCm.right}cm;
  margin-left: ${d.marginsCm.left}cm;
}
.academic-document-container {
  direction: rtl;
  text-align: justify;
  font-family: ${d.fontFamily};
  font-size: ${d.bodyFontSizePt}pt;
  line-height: ${d.lineHeight};
  color: #1a1a1a;
}
.academic-document-container h1 {
  font-size: ${d.h1SizePt}pt;
  font-weight: bold;
  text-align: center;
  margin-top: 28pt;
  margin-bottom: 18pt;
  page-break-before: always;
}
.academic-document-container h2 {
  font-size: ${d.h2SizePt}pt;
  font-weight: bold;
  margin-top: 20pt;
  margin-bottom: 12pt;
  border-bottom: 1px solid #444;
  padding-bottom: 4pt;
}
.academic-document-container h3 {
  font-size: ${d.h3SizePt}pt;
  font-weight: bold;
  margin-top: 14pt;
  margin-bottom: 8pt;
}
.academic-document-container blockquote {
  margin: 12pt 1.2cm;
  padding: 8pt 14pt;
  border-right: 3px solid #334155;
  background: #f8fafc;
  font-size: 13pt;
  line-height: 1.45;
}
.academic-document-container p {
  text-indent: ${level === "school" ? "0.5cm" : "1cm"};
  margin-bottom: 10pt;
}
`;
}
