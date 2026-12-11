import { Injectable, signal, computed } from '@angular/core';

export interface TerminologyEntry {
  id: string;
  kurdish: string;
  foreign: string;
  variants?: string[];
  note?: string;
  locked: boolean;
  sourceChapterId?: number;
  updatedAt: string;
}

export interface TerminologyHarmonizationResult {
  updatedText: string;
  replacementsCount: number;
  notes: string[];
}

export interface CrossChapterTerminologyAudit {
  totalConflicts: number;
  findings: string[];
}

interface PersistedGlossaryRecord {
  projectId: string;
  updatedAt: string;
  entries: TerminologyEntry[];
}

const GLOSSARY_DB_NAME = 'MAM_GLOSSARY_DB';
const GLOSSARY_DB_VERSION = 1;
const GLOSSARY_STORE_NAME = 'project_glossaries';
const BILINGUAL_PAIR_RX = /([\u0600-\u06FF][\u0600-\u06FF\s‌\-]{1,36}?)\s*\(([A-Za-z][A-Za-z0-9\s\-/]{2,42})\)/g;

function normalizeKurdishKey(raw: string): string {
  return (raw || '')
    .replace(/ه\u200c/g, 'ە')
    .replace(/ك/g, 'ک')
    .replace(/[يى]/g, 'ی')
    .replace(/ة/g, 'ە')
    .replace(/ھ/g, 'ه')
    .replace(/[\u200d\u0640]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildArabicVariantPattern(canonicalKurdish: string): RegExp | null {
  const clean = normalizeKurdishKey(canonicalKurdish);
  if (clean.length < 3) return null;
  const charPatterns = Array.from(clean).map((ch) => {
    if (ch === 'ک') return '[کك]';
    if (ch === 'ی') return '[ییى]';
    if (ch === 'ە') return '(?:ە|ة|ه\\u200c)';
    if (ch === 'ه') return '[هھ]';
    if (ch === ' ') return '\\s+';
    return escapeRegExp(ch);
  });
  return new RegExp(`(?<![\\u0600-\\u06FF])${charPatterns.join('')}(?![\\u0600-\\u06FF])`, 'g');
}

export function harmonizeTextWithLockedTerms(
  chapterText: string,
  lockedEntries: TerminologyEntry[]
): TerminologyHarmonizationResult {
  let out = chapterText || '';
  if (!out.trim() || lockedEntries.length === 0) {
    return { updatedText: out, replacementsCount: 0, notes: [] };
  }

  let replacementsCount = 0;
  const notes = new Set<string>();

  for (const entry of lockedEntries) {
    const canonical = normalizeKurdishKey(entry.kurdish);
    if (canonical.length < 3) continue;

    // 1. Replace explicit variant spellings with canonical locked term
    for (const variant of entry.variants || []) {
      const cleanVar = (variant || '').trim();
      if (!cleanVar || cleanVar === canonical) continue;
      const varRx = new RegExp(`(?<![\\u0600-\\u06FF])${escapeRegExp(cleanVar)}(?![\\u0600-\\u06FF])`, 'g');
      out = out.replace(varRx, () => {
        replacementsCount += 1;
        notes.add(`یەکخستنی «${cleanVar}» بۆ «${canonical}»`);
        return canonical;
      });
    }

    // 2. Unify mixed-Unicode Arabic/tatweel variants of the locked Kurdish term
    const variantRx = buildArabicVariantPattern(canonical);
    if (variantRx) {
      out = out.replace(variantRx, (matched) => {
        if (matched === canonical) return matched;
        replacementsCount += 1;
        notes.add(`ستانداردکردنی ڕێنووسی زاراوەی «${canonical}»`);
        return canonical;
      });
    }

    // 3. Pair standalone foreign locked term with its Kurdish canonical term if absent nearby
    const foreign = (entry.foreign || '').trim();
    if (foreign.length >= 4 && !normalizeKurdishKey(out).includes(canonical)) {
      const foreignRx = new RegExp(`(?<![A-Za-z])${escapeRegExp(foreign)}(?![A-Za-z])`, 'i');
      if (foreignRx.test(out)) {
        out = out.replace(foreignRx, (matched) => {
          replacementsCount += 1;
          notes.add(`لکاندنی هاوتا کوردییەکە بە «${matched}»ـەوە`);
          return `${canonical} (${matched})`;
        });
      }
    }
  }

  return {
    updatedText: out,
    replacementsCount,
    notes: Array.from(notes),
  };
}

export function auditCrossChapterTerminology(
  parts: Array<{ id: number; title?: string; content: string }>,
  lockedEntries: TerminologyEntry[]
): CrossChapterTerminologyAudit {
  const findings: string[] = [];
  for (const part of parts || []) {
    if (!(part.content || '').trim()) continue;
    const normalized = normalizeKurdishKey(part.content);
    const lowerRaw = part.content.toLowerCase();
    for (const entry of lockedEntries) {
      const canonical = normalizeKurdishKey(entry.kurdish);
      if (!canonical) continue;
      for (const variant of entry.variants || []) {
        const cleanVar = (variant || '').trim();
        if (cleanVar && cleanVar !== canonical && part.content.includes(cleanVar)) {
          findings.push(`بەشی ${part.id}: وشەی نایەکگرتوو «${cleanVar}» لەجیاتی «${canonical}» بەکارهاتووە.`);
        }
      }
      const foreign = (entry.foreign || '').trim();
      if (foreign.length >= 4 && lowerRaw.includes(foreign.toLowerCase()) && !normalized.includes(canonical)) {
        findings.push(`بەشی ${part.id}: زاراوەی «${foreign}» بەبێ هاوتا قفڵکراوەکەی «${canonical}» هاتووە.`);
      }
    }
  }
  return { totalConflicts: findings.length, findings };
}

@Injectable({ providedIn: 'root' })
export class TerminologyGlossaryService {
  private activeProjectId = 'default_project';
  readonly entries = signal<TerminologyEntry[]>([]);
  readonly lockedEntries = computed(() => this.entries().filter((e) => e.locked));
  readonly lockedCount = computed(() => this.lockedEntries().length);

  private normalizeKurdishTerm(raw: string): string {
    return normalizeKurdishKey(raw);
  }

  private makeKey(kurdish: string, foreign: string): string {
    const f = (foreign || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const k = this.normalizeKurdishTerm(kurdish);
    return f ? `f:${f}` : `k:${k}`;
  }

  async setActiveProject(projectId: string): Promise<TerminologyEntry[]> {
    const cleanId = (projectId || 'default_project').trim() || 'default_project';
    this.activeProjectId = cleanId;
    const rec = await this.loadFromIdb(cleanId);
    const loaded = Array.isArray(rec?.entries) ? rec.entries : [];
    this.entries.set(loaded);
    return loaded;
  }

  upsertTerm(kurdish: string, foreign: string, locked = true, note = '', sourceChapterId?: number): boolean {
    const cleanKu = this.normalizeKurdishTerm(kurdish);
    const cleanEn = (foreign || '').replace(/\s+/g, ' ').trim();
    if (!cleanKu) return false;

    const key = this.makeKey(cleanKu, cleanEn);
    const now = new Date().toISOString();
    const list = [...this.entries()];
    const existingIdx = list.findIndex((e) => this.makeKey(e.kurdish, e.foreign) === key);

    if (existingIdx >= 0) {
      list[existingIdx] = {
        ...list[existingIdx],
        kurdish: cleanKu,
        foreign: cleanEn || list[existingIdx].foreign,
        note: note.trim() || list[existingIdx].note,
        locked,
        updatedAt: now,
      };
    } else {
      list.unshift({
        id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        kurdish: cleanKu,
        foreign: cleanEn,
        note: note.trim() || undefined,
        locked,
        sourceChapterId,
        updatedAt: now,
      });
    }

    const bounded = list.slice(0, 120);
    this.entries.set(bounded);
    void this.saveToIdb(this.activeProjectId, bounded);
    return true;
  }

  toggleLock(id: string): void {
    const updated = this.entries().map((e) =>
      e.id === id ? { ...e, locked: !e.locked, updatedAt: new Date().toISOString() } : e
    );
    this.entries.set(updated);
    void this.saveToIdb(this.activeProjectId, updated);
  }

  removeTerm(id: string): void {
    const updated = this.entries().filter((e) => e.id !== id);
    this.entries.set(updated);
    void this.saveToIdb(this.activeProjectId, updated);
  }

  clearAll(): void {
    this.entries.set([]);
    void this.saveToIdb(this.activeProjectId, []);
  }

  autoExtractAndMerge(chapterText: string, chapterId?: number): number {
    const text = (chapterText || '').trim();
    if (!text) return 0;

    const existingKeys = new Set(this.entries().map((e) => this.makeKey(e.kurdish, e.foreign)));
    const added: TerminologyEntry[] = [];
    const now = new Date().toISOString();

    for (const match of text.matchAll(BILINGUAL_PAIR_RX)) {
      const ku = this.normalizeKurdishTerm(match[1]);
      const en = (match[2] || '').replace(/\s+/g, ' ').trim();
      if (ku.length < 3 || en.length < 3 || /^\d+$/.test(en)) continue;
      if (/^(?:APA|MLA|IEEE|DOI|ISBN|ISSN|PDF|DOCX|Page|Fig|Table)$/i.test(en)) continue;

      const key = this.makeKey(ku, en);
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      added.push({
        id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        kurdish: ku,
        foreign: en,
        locked: true,
        sourceChapterId: chapterId,
        updatedAt: now,
      });
      if (added.length >= 16) break;
    }

    if (added.length > 0) {
      const merged = [...this.entries(), ...added].slice(0, 120);
      this.entries.set(merged);
      void this.saveToIdb(this.activeProjectId, merged);
    }
    return added.length;
  }

  formatLockedForPrompt(): string[] {
    return this.lockedEntries()
      .slice(0, 40)
      .map((e) => (e.foreign ? `${e.kurdish} (${e.foreign})` : e.kurdish));
  }

  harmonizeChapterText(chapterText: string): TerminologyHarmonizationResult {
    return harmonizeTextWithLockedTerms(chapterText, this.lockedEntries());
  }

  auditCrossChapterVariants(parts: Array<{ id: number; title?: string; content: string }>): CrossChapterTerminologyAudit {
    return auditCrossChapterTerminology(parts, this.lockedEntries());
  }

  auditTextConsistency(chapterText: string): string[] {
    const raw = (chapterText || '').trim();
    if (!raw) return [];
    const normalized = this.normalizeKurdishTerm(raw);
    const lowerRaw = raw.toLowerCase();
    const issues: string[] = [];

    for (const entry of this.lockedEntries()) {
      for (const variant of entry.variants || []) {
        const cleanVar = (variant || '').trim();
        if (cleanVar && cleanVar !== entry.kurdish && raw.includes(cleanVar)) {
          issues.push(`وشەی «${cleanVar}» پێویستە یەکبخرێت بۆ زاراوەی قفڵکراوی «${entry.kurdish}».`);
        }
      }
      if (!entry.foreign) continue;
      const enLower = entry.foreign.toLowerCase();
      if (enLower.length < 4) continue;
      const appearsForeign = lowerRaw.includes(enLower);
      const appearsKurdish = normalized.includes(this.normalizeKurdishTerm(entry.kurdish));
      if (appearsForeign && !appearsKurdish) {
        issues.push(`زاراوەی بیانی «${entry.foreign}» بەکارهاتووە بەبێ هاوتا قفڵکراوە کوردییەکەی «${entry.kurdish}».`);
      }
    }
    return issues;
  }

  private async loadFromIdb(projectId: string): Promise<PersistedGlossaryRecord | null> {
    if (!projectId || typeof indexedDB === 'undefined') return null;
    try {
      const db = await this.openDb();
      return await new Promise<PersistedGlossaryRecord | null>((resolve) => {
        const tx = db.transaction(GLOSSARY_STORE_NAME, 'readonly');
        const req = tx.objectStore(GLOSSARY_STORE_NAME).get(projectId);
        req.onsuccess = () => resolve((req.result as PersistedGlossaryRecord) || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  private async saveToIdb(projectId: string, entries: TerminologyEntry[]): Promise<void> {
    if (!projectId || typeof indexedDB === 'undefined') return;
    try {
      const db = await this.openDb();
      const record: PersistedGlossaryRecord = {
        projectId,
        updatedAt: new Date().toISOString(),
        entries,
      };
      await new Promise<void>((resolve) => {
        const tx = db.transaction(GLOSSARY_STORE_NAME, 'readwrite');
        tx.objectStore(GLOSSARY_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore IndexedDB private-mode errors
    }
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(GLOSSARY_DB_NAME, GLOSSARY_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(GLOSSARY_STORE_NAME)) {
          db.createObjectStore(GLOSSARY_STORE_NAME, { keyPath: 'projectId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
}
