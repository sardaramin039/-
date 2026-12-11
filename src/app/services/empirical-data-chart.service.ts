import { Injectable } from '@angular/core';
import {
  buildInferenceMarkdownSection,
  runAutoStatisticalInference,
  type StatisticalInferenceResult,
} from './statistical-inference.helper';
import {
  buildPsychometricsMarkdownSection,
  buildSvgBoxPlot,
  buildSvgScatterPlot,
  computeBoxPlotSummaries,
  computeCronbachAlpha,
  computeSimpleLinearRegression,
  type BoxPlotSummary,
  type CronbachAlphaResult,
  type LinearRegressionResult,
} from './psychometrics-regression.helper';

export interface NumericColumnStats {
  columnName: string;
  count: number;
  sum: number;
  mean: number;
  median: number;
  stdDev: number;
  min: number;
  max: number;
}

export interface ParsedEmpiricalDataset {
  headers: string[];
  rows: string[][];
  stats: NumericColumnStats[];
  inferenceResults: StatisticalInferenceResult[];
  cronbachAlpha: CronbachAlphaResult | null;
  regressions: LinearRegressionResult[];
  boxPlots: BoxPlotSummary[];
  scatterSample?: { varX: string; varY: string; points: Array<{ x: number; y: number }> };
  chartPoints: Array<{ label: string; value: number; percentOfMax: number }>;
  chartMetricName: string;
}

@Injectable({ providedIn: 'root' })
export class EmpiricalDataChartService {
  normalizeNumericString(raw: string): number | null {
    const cleaned = (raw || '')
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٪%,\s]/g, '')
      .trim();
    if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  parseDelimitedData(rawText: string): ParsedEmpiricalDataset {
    const lines = (rawText || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      return {
        headers: [],
        rows: [],
        stats: [],
        inferenceResults: [],
        cronbachAlpha: null,
        regressions: [],
        boxPlots: [],
        chartPoints: [],
        chartMetricName: '',
      };
    }

    const first = lines[0];
    const delimiter = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
    const splitRow = (line: string) =>
      line.split(delimiter).map((cell) => cell.trim().replace(/^["']|["']$/g, ''));

    const headers = splitRow(lines[0]);
    const rows = lines.slice(1).map(splitRow).filter((r) => r.some((c) => c.length > 0));
    const stats: NumericColumnStats[] = [];

    for (let col = 0; col < headers.length; col++) {
      const nums: number[] = [];
      for (const row of rows) {
        const parsed = this.normalizeNumericString(row[col] || '');
        if (parsed !== null) nums.push(parsed);
      }
      if (nums.length >= 2) {
        const sorted = [...nums].sort((a, b) => a - b);
        const count = nums.length;
        const sum = nums.reduce((a, b) => a + b, 0);
        const mean = sum / count;
        const mid = Math.floor(count / 2);
        const median = count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
        const variance = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (count > 1 ? count - 1 : 1);
        const stdDev = Math.sqrt(variance);
        stats.push({
          columnName: headers[col] || `ستوون ${col + 1}`,
          count,
          sum: this.round2(sum),
          mean: this.round2(mean),
          median: this.round2(median),
          stdDev: this.round2(stdDev),
          min: this.round2(sorted[0]),
          max: this.round2(sorted[count - 1])
        });
      }
    }

    const primaryNumericColIdx = headers.findIndex((h) => stats.some((s) => s.columnName === h));
    const chartMetricName = primaryNumericColIdx >= 0 ? headers[primaryNumericColIdx] : '';
    const rawPoints = primaryNumericColIdx >= 0
      ? rows
          .slice(0, 12)
          .map((row, idx) => {
            const label = primaryNumericColIdx === 0 ? `نموونە ${idx + 1}` : (row[0] || `بڕگە ${idx + 1}`);
            const value = this.normalizeNumericString(row[primaryNumericColIdx] || '');
            return value !== null ? { label, value } : null;
          })
          .filter((p): p is { label: string; value: number } => p !== null)
      : [];

    const maxVal = rawPoints.reduce((m, p) => Math.max(m, Math.abs(p.value)), 0) || 1;
    const chartPoints = rawPoints.map((p) => ({
      label: p.label,
      value: this.round2(p.value),
      percentOfMax: Math.max(4, Math.round((Math.abs(p.value) / maxVal) * 100))
    }));

    const inferenceResults = runAutoStatisticalInference(headers, rows, (raw) =>
      this.normalizeNumericString(raw)
    );

    const numericColIndices = headers
      .map((_, col) => ({
        col,
        vals: rows
          .map((r) => this.normalizeNumericString(r[col] || ''))
          .filter((v): v is number => v !== null),
      }))
      .filter((entry) => entry.vals.length >= 2);

    const boxPlots = computeBoxPlotSummaries(
      numericColIndices.map((entry) => ({
        label: headers[entry.col] || `ستوون ${entry.col + 1}`,
        values: entry.vals,
      }))
    );

    const regressions: LinearRegressionResult[] = [];
    let scatterSample: { varX: string; varY: string; points: Array<{ x: number; y: number }> } | undefined;
    for (let i = 0; i < numericColIndices.length && i < 2; i++) {
      for (let j = i + 1; j < numericColIndices.length && j < 3; j++) {
        const colX = numericColIndices[i].col;
        const colY = numericColIndices[j].col;
        const pts: Array<{ x: number; y: number }> = [];
        for (const r of rows) {
          const vx = this.normalizeNumericString(r[colX] || '');
          const vy = this.normalizeNumericString(r[colY] || '');
          if (vx !== null && vy !== null) pts.push({ x: vx, y: vy });
        }
        const reg = computeSimpleLinearRegression(
          pts.map((p) => p.x),
          pts.map((p) => p.y),
          headers[colX],
          headers[colY]
        );
        if (reg) regressions.push(reg);
        if (!scatterSample && pts.length >= 3) {
          scatterSample = { varX: headers[colX], varY: headers[colY], points: pts };
        }
      }
    }

    let cronbachAlpha: CronbachAlphaResult | null = null;
    if (numericColIndices.length >= 2 && rows.length >= 2) {
      const completeMatrix: number[][] = [];
      for (const r of rows) {
        const vec: number[] = [];
        let ok = true;
        for (const entry of numericColIndices) {
          const v = this.normalizeNumericString(r[entry.col] || '');
          if (v === null) { ok = false; break; }
          vec.push(v);
        }
        if (ok) completeMatrix.push(vec);
      }
      cronbachAlpha = computeCronbachAlpha(completeMatrix);
    }

    return {
      headers,
      rows,
      stats,
      inferenceResults,
      cronbachAlpha,
      regressions,
      boxPlots,
      scatterSample,
      chartPoints,
      chartMetricName,
    };
  }

  buildAcademicMarkdownBlock(
    dataset: ParsedEmpiricalDataset,
    tableTitle: string,
    interpretationParagraph?: string
  ): string {
    if (!dataset.headers.length || !dataset.rows.length) return '';
    const title = (tableTitle || 'خشتەی شیکاریی داتای مەیدانی').trim();
    const headerRow = `| ${dataset.headers.join(' | ')} |`;
    const sepRow = `| ${dataset.headers.map(() => '---').join(' | ')} |`;
    const bodyRows = dataset.rows.map((r) => `| ${dataset.headers.map((_, i) => r[i] ?? '—').join(' | ')} |`);

    const parts: string[] = [
      `### ${title}`,
      headerRow,
      sepRow,
      ...bodyRows
    ];

    if (dataset.stats.length > 0) {
      parts.push(
        '',
        '#### پوختەی شیکاریی ئاماریی وەسفی (Descriptive Statistics)',
        '| گۆڕاو (Variable) | ژمارە (N) | تێکڕا (Mean) | ناوەند (Median) | لادانی پێوانەیی (SD) | کەمترین (Min) | زۆرترین (Max) |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        ...dataset.stats.map(
          (s) => `| ${s.columnName} | ${s.count} | ${s.mean} | ${s.median} | ${s.stdDev} | ${s.min} | ${s.max} |`
        )
      );
    }

    const inferenceSection = buildInferenceMarkdownSection(dataset.inferenceResults);
    if (inferenceSection) {
      parts.push(inferenceSection);
    }

    const psychoSection = buildPsychometricsMarkdownSection(dataset.cronbachAlpha, dataset.regressions);
    if (psychoSection) {
      parts.push(psychoSection);
    }

    const cleanNote = (interpretationParagraph || '').trim();
    if (cleanNote) {
      parts.push('', '#### لێکدانەوەی ئەکادیمیی دەرئەنجامە ئامارییەکان', cleanNote);
    }

    return parts.join('\n');
  }

  buildXeLaTeXTable(dataset: ParsedEmpiricalDataset, caption: string): string {
    if (!dataset.headers.length || !dataset.rows.length) return '';
    const esc = (v: string) =>
      (v || '')
        .replace(/\\/g, '\\textbackslash{}')
        .replace(/([#$%&_{}])/g, '\\$1');
    const colSpec = dataset.headers.map(() => 'c').join(' ');
    const headerLine = dataset.headers.map(esc).join(' & ') + ' \\\\';
    const rowLines = dataset.rows.map((r) => dataset.headers.map((_, i) => esc(r[i] ?? '')).join(' & ') + ' \\\\');
    return [
      '\\begin{table}[htbp]',
      '  \\centering',
      `  \\caption{${esc(caption || 'خشتەی ئاماریی توێژینەوە')}}`,
      `  \\begin{tabular}{${colSpec}}`,
      '    \\hline',
      `    ${headerLine}`,
      '    \\hline',
      ...rowLines.map((l) => `    ${l}`),
      '    \\hline',
      '  \\end{tabular}',
      '\\end{table}'
    ].join('\n');
  }

  buildSvgBarChart(dataset: ParsedEmpiricalDataset, title: string): string {
    if (!dataset.chartPoints.length) return '';
    const barW = 46;
    const gap = 18;
    const padX = 36;
    const width = Math.max(360, padX * 2 + dataset.chartPoints.length * (barW + gap));
    const height = 220;
    const chartBottom = 175;
    const maxBarH = 125;
    const esc = (v: string) => (v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const bars = dataset.chartPoints
      .map((pt, i) => {
        const x = padX + i * (barW + gap);
        const h = Math.max(6, Math.round((pt.percentOfMax / 100) * maxBarH));
        const y = chartBottom - h;
        const shortLabel = pt.label.length > 9 ? pt.label.slice(0, 8) + '…' : pt.label;
        return [
          `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="6" fill="#10b981" />`,
          `<text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" fill="#fde68a" font-size="11" font-family="sans-serif">${pt.value}</text>`,
          `<text x="${x + barW / 2}" y="${chartBottom + 18}" text-anchor="middle" fill="#cbd5e1" font-size="10" font-family="sans-serif">${esc(shortLabel)}</text>`
        ].join('');
      })
      .join('');

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="220" role="img" aria-label="${esc(title)}"><rect width="${width}" height="${height}" rx="12" fill="#0f172a"/><text x="${width / 2}" y="24" text-anchor="middle" fill="#6ee7b7" font-size="13" font-weight="bold" font-family="sans-serif">${esc(title || dataset.chartMetricName)}</text><line x1="${padX - 10}" y1="${chartBottom}" x2="${width - padX + 10}" y2="${chartBottom}" stroke="#334155" stroke-width="1.5"/>${bars}</svg>`;
  }

  buildSvgScatterChart(dataset: ParsedEmpiricalDataset): string {
    if (!dataset.scatterSample) return '';
    return buildSvgScatterPlot(
      dataset.scatterSample.points,
      dataset.scatterSample.varX,
      dataset.scatterSample.varY,
      dataset.regressions[0] || null
    );
  }

  buildSvgBoxPlotChart(dataset: ParsedEmpiricalDataset, title: string): string {
    return buildSvgBoxPlot(dataset.boxPlots, title);
  }

  private round2(n: number): number {
    return Math.round(n * 100) / 100;
  }
}
