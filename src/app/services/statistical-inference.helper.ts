export type StatisticalTestKind = 't_test' | 'anova' | 'pearson_r' | 'chi_square';

export interface StatisticalInferenceResult {
  kind: StatisticalTestKind;
  testLabelKu: string;
  variableLabel: string;
  statisticName: 't' | 'F' | 'r' | 'χ²';
  statisticValue: number;
  dfLabel: string;
  pValue: number;
  effectSizeLabel?: string;
  significant05: boolean;
  summaryKu: string;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function logGamma(z: number): number {
  const cof = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.1208650973866179e-2,
    -0.5395239384953e-5,
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) {
    y += 1;
    ser += cof[j] / y;
  }
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function betacf(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-7;
  const fpmin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpmin) d = fpmin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpmin) d = fpmin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpmin) c = fpmin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function regularizedBeta(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

function regularizedGammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  const eps = 3e-7;
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * eps) break;
    }
    const p = sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
    return Math.max(0, Math.min(1, 1 - p));
  }
  let b = x + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return Math.max(0, Math.min(1, Math.exp(-x + a * Math.log(x) - logGamma(a)) * h));
}

export function studentTPValue(tAbs: number, df: number): number {
  if (!Number.isFinite(tAbs) || df <= 0) return 1;
  const x = df / (df + tAbs * tAbs);
  return Math.max(0, Math.min(1, regularizedBeta(df / 2, 0.5, x)));
}

export function fDistPValue(fVal: number, df1: number, df2: number): number {
  if (!Number.isFinite(fVal) || fVal <= 0 || df1 <= 0 || df2 <= 0) return 1;
  const x = df2 / (df2 + df1 * fVal);
  return Math.max(0, Math.min(1, regularizedBeta(df2 / 2, df1 / 2, x)));
}

export function chiSquarePValue(chi2: number, df: number): number {
  if (!Number.isFinite(chi2) || chi2 <= 0 || df <= 0) return 1;
  return regularizedGammaQ(df / 2, chi2 / 2);
}

export function computeIndependentTTest(
  groupAName: string,
  groupA: number[],
  groupBName: string,
  groupB: number[],
  metricName: string
): StatisticalInferenceResult | null {
  const n1 = groupA.length;
  const n2 = groupB.length;
  if (n1 < 2 || n2 < 2) return null;

  const m1 = groupA.reduce((s, v) => s + v, 0) / n1;
  const m2 = groupB.reduce((s, v) => s + v, 0) / n2;
  const ss1 = groupA.reduce((s, v) => s + (v - m1) ** 2, 0);
  const ss2 = groupB.reduce((s, v) => s + (v - m2) ** 2, 0);
  const df = n1 + n2 - 2;
  const pooledVar = (ss1 + ss2) / df;
  const se = Math.sqrt(pooledVar * (1 / n1 + 1 / n2));
  const tStat = se > 0 ? (m1 - m2) / se : 0;
  const pValue = se > 0 ? studentTPValue(Math.abs(tStat), df) : 1;
  const cohensD = pooledVar > 0 ? Math.abs(m1 - m2) / Math.sqrt(pooledVar) : 0;
  const significant05 = pValue < 0.05;

  return {
    kind: 't_test',
    testLabelKu: 'تاقیکردنەوەی T بۆ دوو گرووپی سەربەخۆ',
    variableLabel: `${metricName} (${groupAName} vs ${groupBName})`,
    statisticName: 't',
    statisticValue: round3(tStat),
    dfLabel: String(df),
    pValue: round4(pValue),
    effectSizeLabel: `d = ${round3(cohensD)}`,
    significant05,
    summaryKu: `${groupAName} (M=${round3(m1)}) بەراورد بە ${groupBName} (M=${round3(m2)}): t(${df}) = ${round3(tStat)}, p = ${round4(pValue)}.`,
  };
}

export function computeOneWayAnova(
  groups: Array<{ name: string; values: number[] }>,
  metricName: string
): StatisticalInferenceResult | null {
  const validGroups = groups.filter((g) => g.values.length >= 2);
  const k = validGroups.length;
  const totalN = validGroups.reduce((s, g) => s + g.values.length, 0);
  if (k < 3 || totalN <= k) return null;

  const grandMean =
    validGroups.reduce((s, g) => s + g.values.reduce((gs, v) => gs + v, 0), 0) / totalN;

  let ssBetween = 0;
  let ssWithin = 0;
  for (const g of validGroups) {
    const gMean = g.values.reduce((s, v) => s + v, 0) / g.values.length;
    ssBetween += g.values.length * (gMean - grandMean) ** 2;
    ssWithin += g.values.reduce((s, v) => s + (v - gMean) ** 2, 0);
  }

  const dfBetween = k - 1;
  const dfWithin = totalN - k;
  const msBetween = ssBetween / dfBetween;
  const msWithin = ssWithin / dfWithin;
  const fStat = msWithin > 0 ? msBetween / msWithin : 0;
  const pValue = msWithin > 0 ? fDistPValue(fStat, dfBetween, dfWithin) : 1;
  const ssTotal = ssBetween + ssWithin;
  const etaSq = ssTotal > 0 ? ssBetween / ssTotal : 0;

  return {
    kind: 'anova',
    testLabelKu: 'شیکاریی گۆڕاوەکان (One-Way ANOVA)',
    variableLabel: `${metricName} (${k} گرووپ، N=${totalN})`,
    statisticName: 'F',
    statisticValue: round3(fStat),
    dfLabel: `${dfBetween}, ${dfWithin}`,
    pValue: round4(pValue),
    effectSizeLabel: `η² = ${round3(etaSq)}`,
    significant05: pValue < 0.05,
    summaryKu: `جیاوازیی نێوان ${k} گرووپ لە ${metricName}: F(${dfBetween}, ${dfWithin}) = ${round3(fStat)}, p = ${round4(pValue)}, η² = ${round3(etaSq)}.`,
  };
}

export function computePearsonCorrelation(
  xs: number[],
  ys: number[],
  varX: string,
  varY: string
): StatisticalInferenceResult | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const meanX = xs.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const meanY = ys.slice(0, n).reduce((s, v) => s + v, 0) / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom === 0) return null;

  const r = Math.max(-1, Math.min(1, num / denom));
  const df = n - 2;
  const r2 = r * r;
  const tStat = Math.abs(r) >= 0.999999 ? 1e6 : r * Math.sqrt(df / (1 - r2));
  const pValue = Math.abs(r) >= 0.999999 ? 0 : studentTPValue(Math.abs(tStat), df);

  return {
    kind: 'pearson_r',
    testLabelKu: 'هاوکۆلکەی پەیوەندیی پیرسۆن (Pearson r)',
    variableLabel: `${varX} × ${varY}`,
    statisticName: 'r',
    statisticValue: round3(r),
    dfLabel: String(df),
    pValue: round4(pValue),
    effectSizeLabel: `R² = ${round3(r2)}`,
    significant05: pValue < 0.05,
    summaryKu: `پەیوەندیی نێوان "${varX}" و "${varY}" (N=${n}): r = ${round3(r)}, R² = ${round3(r2)}, p = ${round4(pValue)}.`,
  };
}

export function computeChiSquareTest(
  matrix: number[][],
  label: string
): StatisticalInferenceResult | null {
  const rCount = matrix.length;
  const cCount = matrix[0]?.length ?? 0;
  if (rCount < 2 || cCount < 2) return null;

  const rowSums = matrix.map((r) => r.reduce((s, v) => s + v, 0));
  const colSums = Array.from({ length: cCount }, (_, c) =>
    matrix.reduce((s, r) => s + (r[c] ?? 0), 0)
  );
  const grandTotal = rowSums.reduce((s, v) => s + v, 0);
  if (grandTotal <= 0) return null;

  let chi2 = 0;
  for (let r = 0; r < rCount; r++) {
    for (let c = 0; c < cCount; c++) {
      const expected = (rowSums[r] * colSums[c]) / grandTotal;
      if (expected <= 0) return null;
      chi2 += (matrix[r][c] - expected) ** 2 / expected;
    }
  }
  const df = (rCount - 1) * (cCount - 1);
  const pValue = chiSquarePValue(chi2, df);
  const minDim = Math.min(rCount - 1, cCount - 1);
  const cramersV = minDim > 0 ? Math.sqrt(chi2 / (grandTotal * minDim)) : 0;

  return {
    kind: 'chi_square',
    testLabelKu: 'تاقیکردنەوەی کای-سکوێر (Chi-Square χ²)',
    variableLabel: label,
    statisticName: 'χ²',
    statisticValue: round3(chi2),
    dfLabel: String(df),
    pValue: round4(pValue),
    effectSizeLabel: `V = ${round3(cramersV)}`,
    significant05: pValue < 0.05,
    summaryKu: `تاقیکردنەوەی سەربەخۆیی کای-سکوێر (${rCount}×${cCount}، N=${grandTotal}): χ²(${df}) = ${round3(chi2)}, p = ${round4(pValue)}.`,
  };
}

export function runAutoStatisticalInference(
  headers: string[],
  rows: string[][],
  normalizeNum: (raw: string) => number | null
): StatisticalInferenceResult[] {
  if (!headers.length || rows.length < 2) return [];
  const results: StatisticalInferenceResult[] = [];

  const numericColIndices: number[] = [];
  for (let col = 0; col < headers.length; col++) {
    let validCount = 0;
    for (const row of rows) {
      if (normalizeNum(row[col] || '') !== null) validCount++;
    }
    if (validCount >= 2) numericColIndices.push(col);
  }
  if (numericColIndices.length === 0) return [];

  // 1. Group comparison (T-Test or One-Way ANOVA) if a categorical label column has repeated group labels
  const labelColIdx = headers.findIndex((_, idx) => !numericColIndices.includes(idx));
  if (labelColIdx >= 0) {
    const groupNamesOrder: string[] = [];
    const seenGroups = new Set<string>();
    for (const row of rows) {
      const g = (row[labelColIdx] || '').trim();
      if (g && !seenGroups.has(g)) {
        seenGroups.add(g);
        groupNamesOrder.push(g);
      }
    }

    for (const numCol of numericColIndices.slice(0, 3)) {
      const groups = groupNamesOrder
        .map((name) => ({
          name,
          values: rows
            .filter((r) => (r[labelColIdx] || '').trim() === name)
            .map((r) => normalizeNum(r[numCol] || ''))
            .filter((v): v is number => v !== null),
        }))
        .filter((g) => g.values.length >= 2);

      if (groups.length === 2) {
        const tRes = computeIndependentTTest(
          groups[0].name,
          groups[0].values,
          groups[1].name,
          groups[1].values,
          headers[numCol]
        );
        if (tRes) results.push(tRes);
      } else if (groups.length >= 3) {
        const fRes = computeOneWayAnova(groups, headers[numCol]);
        if (fRes) results.push(fRes);
      }
    }
  }

  // 2. Pearson correlation across pairs of numeric columns
  for (let i = 0; i < numericColIndices.length && i < 3; i++) {
    for (let j = i + 1; j < numericColIndices.length && j < 4; j++) {
      const cA = numericColIndices[i];
      const cB = numericColIndices[j];
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of rows) {
        const vx = normalizeNum(row[cA] || '');
        const vy = normalizeNum(row[cB] || '');
        if (vx !== null && vy !== null) {
          xs.push(vx);
          ys.push(vy);
        }
      }
      const rRes = computePearsonCorrelation(xs, ys, headers[cA], headers[cB]);
      if (rRes) results.push(rRes);
    }
  }

  // 3. Chi-Square contingency test when numeric columns hold non-negative integer counts across >=2 rows
  if (numericColIndices.length >= 2 && rows.length >= 2) {
    const matrix: number[][] = [];
    let allNonNegInts = true;
    for (const row of rows.slice(0, 12)) {
      const matRow: number[] = [];
      for (const col of numericColIndices.slice(0, 6)) {
        const val = normalizeNum(row[col] || '');
        if (val === null || val < 0 || !Number.isInteger(val)) {
          allNonNegInts = false;
          break;
        }
        matRow.push(val);
      }
      if (!allNonNegInts) break;
      matrix.push(matRow);
    }
    if (allNonNegInts && matrix.length >= 2) {
      const colNames = numericColIndices.slice(0, 6).map((c) => headers[c]).join(' × ');
      const chiRes = computeChiSquareTest(matrix, colNames);
      if (chiRes) results.push(chiRes);
    }
  }

  return results;
}

export function buildInferenceMarkdownSection(results: StatisticalInferenceResult[]): string {
  if (!results.length) return '';
  const rows = results.map(
    (r) =>
      `| ${r.testLabelKu} | ${r.variableLabel} | ${r.statisticName} = ${r.statisticValue} | ${r.dfLabel} | ${r.pValue} | ${r.effectSizeLabel || '—'} | ${r.significant05 ? 'واتادار (p < 0.05)' : 'ناواتادار (p ≥ 0.05)'} |`
  );
  return [
    '',
    '#### ئەنجامە ئامارییە ئینفرێنشاڵەکان (SPSS Inferential Analysis)',
    '| تاقیکردنەوە | گۆڕاوەکان | بەهای ئاماری | df | بەهای P | قەبارەی کاریگەری | بڕیاری ئاماری (α=0.05) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}
