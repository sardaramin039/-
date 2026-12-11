export type UniversityTemplateId =
  | 'general'
  | 'salahaddin'
  | 'sulaimani'
  | 'duhok'
  | 'soran'
  | 'epu'
  | 'hmu';

export interface UniversityTemplateProfile {
  id: UniversityTemplateId;
  nameKu: string;
  headerBannerKu: string;
  recommendedCitationStyle: string;
  marginCm: {
    top: number;
    bottom: number;
    right: number;
    left: number;
  };
  fontFamily: string;
  bodyFontSizePt: number;
  lineSpacing: number;
  accentHex: string;
}

export const UNIVERSITY_TEMPLATE_PROFILES: readonly UniversityTemplateProfile[] = [
  {
    id: 'general',
    nameKu: 'زانکۆی کوردستان — خوێندنی باڵا',
    headerBannerKu: 'هەرێمی کوردستان — وەزارەتی خوێندنی باڵا و توێژینەوەی زانستی',
    recommendedCitationStyle: 'پەراوێزی ژمارەیی کوردی (شیکاگۆ)',
    marginCm: { top: 2.5, bottom: 2.5, right: 3.0, left: 2.5 },
    fontFamily: 'Vazirmatn',
    bodyFontSizePt: 13,
    lineSpacing: 1.5,
    accentHex: '065F46',
  },
  {
    id: 'salahaddin',
    nameKu: 'زانکۆی سەلاحەدین — هەولێر',
    headerBannerKu: 'حکومەتی هەرێمی کوردستان — وەزارەتی خوێندنی باڵا — سەرۆکایەتیی زانکۆی سەلاحەدین-هەولێر',
    recommendedCitationStyle: 'پەراوێزی ژمارەیی کوردی (شیکاگۆ)',
    marginCm: { top: 2.5, bottom: 2.5, right: 3.5, left: 2.5 },
    fontFamily: 'Vazirmatn',
    bodyFontSizePt: 14,
    lineSpacing: 1.5,
    accentHex: '1E3A8A',
  },
  {
    id: 'sulaimani',
    nameKu: 'زانکۆی سلێمانی',
    headerBannerKu: 'حکومەتی هەرێمی کوردستان — وەزارەتی خوێندنی باڵا — زانکۆی سلێمانی',
    recommendedCitationStyle: 'Harvard',
    marginCm: { top: 2.5, bottom: 2.5, right: 3.5, left: 2.5 },
    fontFamily: 'Vazirmatn',
    bodyFontSizePt: 13,
    lineSpacing: 1.5,
    accentHex: '0F766E',
  },
  {
    id: 'duhok',
    nameKu: 'زانکۆی دهۆک (University of Duhok)',
    headerBannerKu: 'حکومەتی هەرێمی کوردستان — وەزارەتی خوێندنی باڵا — زانکۆی دهۆک',
    recommendedCitationStyle: 'APA 7',
    marginCm: { top: 2.54, bottom: 2.54, right: 3.5, left: 2.54 },
    fontFamily: 'Vazirmatn',
    bodyFontSizePt: 13,
    lineSpacing: 1.5,
    accentHex: '1D4ED8',
  },
  {
    id: 'soran',
    nameKu: 'زانکۆی سۆران',
    headerBannerKu: 'حکومەتی هەرێمی کوردستان — وەزارەتی خوێندنی باڵا — زانکۆی سۆران',
    recommendedCitationStyle: 'Harvard',
    marginCm: { top: 2.5, bottom: 2.5, right: 3.2, left: 2.5 },
    fontFamily: 'Vazirmatn',
    bodyFontSizePt: 13,
    lineSpacing: 1.5,
    accentHex: '7C2D12',
  },
  {
    id: 'epu',
    nameKu: 'زانکۆی پۆلیتەکنیکی هەولێر',
    headerBannerKu: 'حکومەتی هەرێمی کوردستان — زانکۆی پۆلیتەکنیکی هەولێر',
    recommendedCitationStyle: 'IEEE',
    marginCm: { top: 2.5, bottom: 2.5, right: 3.0, left: 2.5 },
    fontFamily: 'Vazirmatn',
    bodyFontSizePt: 12,
    lineSpacing: 1.5,
    accentHex: '0369A1',
  },
  {
    id: 'hmu',
    nameKu: 'زانکۆی هەولێری پزیشکی',
    headerBannerKu: 'حکومەتی هەرێمی کوردستان — زانکۆی هەولێری پزیشکی (HMU)',
    recommendedCitationStyle: 'APA 7',
    marginCm: { top: 2.54, bottom: 2.54, right: 3.5, left: 2.54 },
    fontFamily: 'Vazirmatn',
    bodyFontSizePt: 12,
    lineSpacing: 1.5,
    accentHex: '881337',
  },
];

export function resolveUniversityTemplate(idOrName?: string): UniversityTemplateProfile {
  const key = (idOrName || '').trim().toLowerCase();
  if (key) {
    const byId = UNIVERSITY_TEMPLATE_PROFILES.find((p) => p.id === key);
    if (byId) return byId;
    if (/سەلاحەدین|salahaddin/i.test(key)) return UNIVERSITY_TEMPLATE_PROFILES[1];
    if (/سلێمانی|sulaimani/i.test(key)) return UNIVERSITY_TEMPLATE_PROFILES[2];
    if (/دهۆک|duhok/i.test(key)) return UNIVERSITY_TEMPLATE_PROFILES[3];
    if (/سۆران|soran/i.test(key)) return UNIVERSITY_TEMPLATE_PROFILES[4];
    if (/پۆلیتەکنیک|polytechnic|epu/i.test(key)) return UNIVERSITY_TEMPLATE_PROFILES[5];
    if (/پزیشکی|medical|hmu/i.test(key)) return UNIVERSITY_TEMPLATE_PROFILES[6];
  }
  return UNIVERSITY_TEMPLATE_PROFILES[0];
}

export function cmToTwips(cm: number): number {
  return Math.max(567, Math.round(cm * 567));
}
