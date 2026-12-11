import { studentTPValue } from './statistical-inference.helper';

export interface CronbachAlphaResult {
  itemsCount: number;
  respondentsCount: number;
  alpha: number;
  sumItemVariances: number;
  totalScoreVariance: number;
  interpretationKu: string;
}

export interface LinearRegressionResult {
  predictorName: string;
  outcomeName: string;
  n: number;
  slope: number;
  intercept: number;
  rSquared: number;
  adjRSquared: number;
  tStat: number;
  pValue: number;
  significant05: boolean;
  equation: string;
}

export interface BoxPlotSummary {
  label: string;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
}

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function r4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function sampleVariance(vals: number[]): number {
  if (vals.length < 2) return 0;
  const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
  return vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (vals.length - 1);
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function computeCronbachAlpha(matrix: number[][]): CronbachAlphaResult | null {
  const n = matrix.length;
  const k = matrix[0]?.length ?? 0;
  if (n < 2 || k < 2) return null;

  const itemVariances: number[] = [];
  for (let c = 0; c < k; c++) {
    const colVals = matrix.map((r) => r[c]);
    itemVariances.push(sampleVariance(colVals));
  }
  const sumItemVariances = itemVariances.reduce((s, v) => s + v, 0);
  const rowTotals = matrix.map((r) => r.reduce((s, v) => s + v, 0));
  const totalScoreVariance = sampleVariance(rowTotals);
  if (totalScoreVariance <= 0) return null;

  const rawAlpha = (k / (k - 1)) * (1 - sumItemVariances / totalScoreVariance);
  const alpha = Math.max(-1, Math.min(1, r3(rawAlpha)));

  let interpretationKu = 'جێگیریی لاواز (پێویستی بە پێداچوونەوەی بڕگەکان هەیە)';
  if (alpha >= 0.9) interpretationKu = 'جێگیریی نایاب و زۆر بەرز (α ≥ 0.90)';
  else if (alpha >= 0.8) interpretationKu = 'جێگیریی باش و بەهێز (0.80 ≤ α < 0.90)';
  else if (alpha >= 0.7) interpretationKu = 'جێگیریی پەسەند بۆ توێژینەوەی زانستی (0.70 ≤ α < 0.80)';
  else if (alpha >= 0.6) interpretationKu = 'جێگیریی مامناوەند (0.60 ≤ α < 0.70)';

  return {
    itemsCount: k,
    respondentsCount: n,
    alpha,
    sumItemVariances: r3(sumItemVariances),
    totalScoreVariance: r3(totalScoreVariance),
    interpretationKu,
  };
}

export function computeSimpleLinearRegression(
  xs: number[],
  ys: number[],
  predictorName: string,
  outcomeName: string
): LinearRegressionResult | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;

  const xSlice = xs.slice(0, n);
  const ySlice = ys.slice(0, n);
  const meanX = xSlice.reduce((s, v) => s + v, 0) / n;
  const meanY = ySlice.reduce((s, v) => s + v, 0) / n;

  let ssxx = 0;
  let ssyy = 0;
  let ssxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xSlice[i] - meanX;
    const dy = ySlice[i] - meanY;
    ssxx += dx * dx;
    ssyy += dy * dy;
    ssxy += dx * dy;
  }
  if (ssxx <= 0 || ssyy <= 0) return null;

  const slope = ssxy / ssxx;
  const intercept = meanY - slope * meanX;
  const r2 = Math.max(0, Math.min(1, (ssxy * ssxy) / (ssxx * ssyy)));
  const df = n - 2;
  const adjR2 = n > 2 ? 1 - ((1 - r2) * (n - 1)) / df : r2;

  let sse = 0;
  for (let i = 0; i < n; i++) {
    const resid = ySlice[i] - (intercept + slope * xSlice[i]);
    sse += resid * resid;
  }
  const mse = sse / df;
  const seSlope = mse > 0 ? Math.sqrt(mse / ssxx) : 0;
  const tStat = seSlope > 0 ? slope / seSlope : 0;
  const pValue = seSlope > 0 ? studentTPValue(Math.abs(tStat), df) : r2 >= 0.9999 ? 0 : 1;

  const sign = slope >= 0 ? '+' : '-';
  const equation = `Ŷ = ${r3(intercept)} ${sign} ${r3(Math.abs(slope))}·X`;

  return {
    predictorName,
    outcomeName,
    n,
    slope: r3(slope),
    intercept: r3(intercept),
    rSquared: r3(r2),
    adjRSquared: r3(adjR2),
    tStat: r3(tStat),
    pValue: r4(pValue),
    significant05: pValue < 0.05,
    equation,
  };
}

export function computeBoxPlotSummaries(
  seriesList: Array<{ label: string; values: number[] }>
): BoxPlotSummary[] {
  return seriesList
    .filter((s) => s.values.length >= 2)
    .slice(0, 6)
    .map((s) => {
      const sorted = [...s.values].sort((a, b) => a - b);
      return {
        label: s.label,
        min: r3(sorted[0]),
        q1: r3(percentileSorted(sorted, 0.25)),
        median: r3(percentileSorted(sorted, 0.5)),
        q3: r3(percentileSorted(sorted, 0.75)),
        max: r3(sorted[sorted.length - 1]),
      };
    });
}

export function buildSvgScatterPlot(
  points: Array<{ x: number; y: number }>,
  varX: string,
  varY: string,
  regression?: LinearRegressionResult | null
): string {
  if (points.length < 2) return '';
  const width = 460;
  const height = 240;
  const padL = 46;
  const padR = 24;
  const padT = 34;
  const padB = 36;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const esc = (v: string) => (v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const mapX = (x: number) => padL + ((x - minX) / spanX) * plotW;
  const mapY = (y: number) => padT + plotH - ((y - minY) / spanY) * plotH;

  let trendLine = '';
  if (regression) {
    const x1 = minX;
    const x2 = maxX;
    const y1 = regression.intercept + regression.slope * x1;
    const y2 = regression.intercept + regression.slope * x2;
    trendLine = `<line x1="${mapX(x1).toFixed(1)}" y1="${mapY(y1).toFixed(1)}" x2="${mapX(x2).toFixed(1)}" y2="${mapY(y2).toFixed(1)}" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5,3" />`;
  }

  const dots = points
    .slice(0, 80)
    .map(
      (p) =>
        `<circle cx="${mapX(p.x).toFixed(1)}" cy="${mapY(p.y).toFixed(1)}" r="4.5" fill="#34d399" stroke="#064e3b" stroke-width="1.2" />`
    )
    .join('');

  const subtitle = regression ? ` (R²=${regression.rSquared})` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="240" role="img" aria-label="Scatter Plot ${esc(varX)} vs ${esc(varY)}"><rect width="${width}" height="${height}" rx="12" fill="#0f172a"/><text x="${width / 2}" y="20" text-anchor="middle" fill="#6ee7b7" font-size="12" font-weight="bold" font-family="sans-serif">${esc(varX)} × ${esc(varY)}${esc(subtitle)}</text><line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="#334155" stroke-width="1.5"/><line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#334155" stroke-width="1.5"/>${trendLine}${dots}<text x="${padL + plotW / 2}" y="${height - 10}" text-anchor="middle" fill="#94a3b8" font-size="10" font-family="sans-serif">${esc(varX)}</text><text x="14" y="${padT + plotH / 2}" text-anchor="middle" fill="#94a3b8" font-size="10" font-family="sans-serif" transform="rotate(-90 14 ${padT + plotH / 2})">${esc(varY)}</text></svg>`;
}

export function buildSvgBoxPlot(summaries: BoxPlotSummary[], title: string): string {
  if (!summaries.length) return '';
  const width = Math.max(380, 90 + summaries.length * 88);
  const height = 240;
  const padT = 36;
  const padB = 42;
  const plotH = height - padT - padB;
  const esc = (v: string) => (v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const gMin = Math.min(...summaries.map((s) => s.min));
  const gMax = Math.max(...summaries.map((s) => s.max));
  const span = gMax - gMin || 1;
  const mapY = (v: number) => padT + plotH - ((v - gMin) / span) * plotH;

  const boxes = summaries
    .map((s, idx) => {
      const cx = 64 + idx * 88;
      const yMin = mapY(s.min);
      const yQ1 = mapY(s.q1);
      const yMed = mapY(s.median);
      const yQ3 = mapY(s.q3);
      const yMax = mapY(s.max);
      const boxH = Math.max(4, yQ1 - yQ3);
      const shortLabel = s.label.length > 10 ? s.label.slice(0, 9) + '…' : s.label;
      return [
        `<line x1="${cx}" y1="${yMax.toFixed(1)}" x2="${cx}" y2="${yMin.toFixed(1)}" stroke="#94a3b8" stroke-width="1.5" />`,
        `<line x1="${cx - 10}" y1="${yMax.toFixed(1)}" x2="${cx + 10}" y2="${yMax.toFixed(1)}" stroke="#94a3b8" stroke-width="1.5" />`,
        `<line x1="${cx - 10}" y1="${yMin.toFixed(1)}" x2="${cx + 10}" y2="${yMin.toFixed(1)}" stroke="#94a3b8" stroke-width="1.5" />`,
        `<rect x="${cx - 18}" y="${yQ3.toFixed(1)}" width="36" height="${boxH.toFixed(1)}" rx="4" fill="#065f46" stroke="#34d399" stroke-width="1.5" />`,
        `<line x1="${cx - 18}" y1="${yMed.toFixed(1)}" x2="${cx + 18}" y2="${yMed.toFixed(1)}" stroke="#fde68a" stroke-width="2.5" />`,
        `<text x="${cx}" y="${height - 14}" text-anchor="middle" fill="#cbd5e1" font-size="10" font-family="sans-serif">${esc(shortLabel)}</text>`,
      ].join('');
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="240" role="img" aria-label="${esc(title)}"><rect width="${width}" height="${height}" rx="12" fill="#0f172a"/><text x="${width / 2}" y="22" text-anchor="middle" fill="#6ee7b7" font-size="12" font-weight="bold" font-family="sans-serif">${esc(title || 'Box Plot — دابەشبوونی گۆڕاوەکان')}</text>${boxes}</svg>`;
}

export function buildPsychometricsMarkdownSection(
  alpha: CronbachAlphaResult | null,
  regressions: LinearRegressionResult[]
): string {
  const parts: string[] = [];
  if (alpha) {
    parts.push(
      '',
      '#### پێوانی متمانەپێکراویی ڕاپرسی (Cronbach’s Alpha)',
      `- **ژمارەی بڕگەکانی ڕاپرسی (Items):** ${alpha.itemsCount} | **قەبارەی نموونە (N):** ${alpha.respondentsCount}`,
      `- **هاوکۆلکەی کرۆنباخ ئەلفا (α):** **${alpha.alpha}** — ${alpha.interpretationKu}`
    );
  }
  if (regressions.length > 0) {
    parts.push(
      '',
      '#### شیکاریی پاشەکشەی هێڵی (Simple Linear Regression)',
      '| گۆڕاوی سەربەخۆ (X) | گۆڕاوی پاشکۆ (Y) | هاوکێشە | R² | t | بەهای P | بڕیار |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...regressions.map(
        (reg) =>
          `| ${reg.predictorName} | ${reg.outcomeName} | ${reg.equation} | ${reg.rSquared} | ${reg.tStat} | ${reg.pValue} | ${reg.significant05 ? 'واتادار (p < 0.05)' : 'ناواتادار'} |`
      )
    );
  }
  return parts.join('\n');
}
