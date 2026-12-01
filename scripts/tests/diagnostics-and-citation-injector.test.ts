import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SCHOLARLY_ARCHIVES_40 } from '../../src/server/services/archive-diagnostics.service.ts';
import { AcademicCitationInjectorService } from '../../src/app/services/academic-citation-injector.service.ts';

test('SCHOLARLY_ARCHIVES_40 defines exactly 40 unique real HTTPS scholarly archives', () => {
  assert.equal(SCHOLARLY_ARCHIVES_40.length, 40);
  const ids = new Set(SCHOLARLY_ARCHIVES_40.map((a) => a.id));
  assert.equal(ids.size, 40, 'All 40 archive IDs must be unique');
  for (const arch of SCHOLARLY_ARCHIVES_40) {
    assert.ok(arch.probeUrl.startsWith('https://'), `Archive ${arch.id} must use HTTPS`);
    assert.ok(arch.name.trim().length >= 3, `Archive ${arch.id} must have a valid name`);
  }
});

test('AcademicCitationInjectorService formats [Surname, Year, p. X] and Kurdish citations cleanly', () => {
  const svc = new AcademicCitationInjectorService();
  assert.equal(svc.formatInlineCitation('Sheyholislami', '2021', '42', 'bracket_en'), '[Sheyholislami, 2021, p. 42]');
  assert.equal(svc.formatInlineCitation('ئەحمەدزادە', '٢٠٢٠', '١٥', 'kurdish_paren'), '(ئەحمەدزادە، ٢٠٢٠، ل. ١٥)');
  assert.equal(svc.formatInlineCitation('Haig', '2019', '', 'bracket_en'), '[Haig, 2019]');
});

test('AcademicCitationInjectorService injects formatted citation into the active paragraph accurately', () => {
  const svc = new AcademicCitationInjectorService();
  const content = 'پەرەگرافی یەکەم دەربارەی میتۆدۆلۆژیا.\n\nپەرەگرافی دووەم شیکاریی داتاکان دەکات.';
  const cursorInSecondPara = content.indexOf('دەکات.');
  const res = svc.injectIntoActiveParagraph(content, cursorInSecondPara, cursorInSecondPara, '[Matras, 2019, p. 12]');

  assert.equal(res.activeParagraphIndex, 2);
  assert.ok(res.updatedContent.includes('[Matras, 2019, p. 12] دەکات.'));
  assert.ok(res.updatedContent.startsWith('پەرەگرافی یەکەم'));
});

test('AcademicCitationInjectorService upgrades colloquial Sorani terms while preserving quoted «...» text', () => {
  const svc = new AcademicCitationInjectorService();
  const sample = 'ئەم دیاردەیە زۆر گرنگە و ئەبێت لەبەر ئەوەی کێشەی گەورە هەیە شیکاری بکرێت، بەڵام لە دەقە ڕەسەنەکەدا هاتووە «ئەبێت زۆر گرنگە».';
  const res = svc.refineColloquialToAcademicKurdish(sample);

  assert.ok(res.replacementsCount >= 4);
  assert.ok(res.updatedText.includes('بایەخێکی بنەڕەتی و ستراتیژیی هەیە'));
  assert.ok(res.updatedText.includes('دەبێت'));
  assert.ok(res.updatedText.includes('بەو پێیەی کە'));
  assert.ok(res.updatedText.includes('ئاستەنگی بونیادی'));
  assert.ok(res.updatedText.includes('«ئەبێت زۆر گرنگە»'), 'Verbatim guillemet quotes must remain untouched');
});

test('angular.json allows jszip CommonJS dependency to eliminate build optimization bailout warnings', () => {
  const cfg = JSON.parse(fs.readFileSync('angular.json', 'utf8'));
  const allowed: string[] = cfg?.projects?.app?.architect?.build?.options?.allowedCommonJsDependencies || [];
  assert.ok(allowed.includes('jszip'), 'jszip must be declared in allowedCommonJsDependencies');
});
