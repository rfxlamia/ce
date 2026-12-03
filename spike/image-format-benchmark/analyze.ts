/**
 * Analysis of `samples.jsonl` (Analysis_Plan of the spec). A pure function of the file:
 * the same input gives the same output. The Case is the unit of evidence. Every Sample-level
 * interval is conditional on its Case, and nothing here describes general classifier accuracy.
 */
import { REACHED_THRESHOLD } from '../../packages/ce/src/runtime/constants.js';
import { JEV_IMAGE_MAX_SIDE } from '../../packages/ce/src/jev/limits.js';
import { mulberry32, type GroundTruth, type SampleRecord } from './run.js';
import type { VariantId } from './variants.js';

// ---------------------------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------------------------

export const mean = (xs: readonly number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length);

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Sample standard deviation (n - 1). Null for fewer than 2 values. */
export function sd(xs: readonly number[]): number | null {
  if (xs.length < 2) return null;
  // Identical values have a spread of exactly 0, not the rounding residue of the mean.
  if (xs.every((x) => x === xs[0])) return 0;
  const m = mean(xs)!;
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

export function percentile(xs: readonly number[], q: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))]!;
}

/** 95 percent Wilson interval of k successes in n trials. */
export function wilson(k: number, n: number, z = 1.96): { lo: number; hi: number } | null {
  if (n === 0) return null;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { lo: Math.max(0, centre - half), hi: Math.min(1, centre + half) };
}

function resample(xs: readonly number[], rand: () => number): number[] {
  return xs.map(() => xs[Math.floor(rand() * xs.length)]!);
}

/** 95 percent percentile bootstrap interval of mean(a) - mean(b), cells resampled independently. */
export function bootstrapMeanDiff(a: readonly number[], b: readonly number[], seed: number, rounds = 10000): { lo: number; hi: number } | null {
  if (a.length === 0 || b.length === 0) return null;
  const rand = mulberry32(seed);
  const diffs: number[] = [];
  for (let i = 0; i < rounds; i++) diffs.push(mean(resample(a, rand))! - mean(resample(b, rand))!);
  return { lo: percentile(diffs, 0.025)!, hi: percentile(diffs, 0.975)! };
}

/** 95 percent percentile bootstrap interval of sd(x) / sd(a). Null when sd(a) is 0 or undefined. */
export function bootstrapSdRatio(x: readonly number[], a: readonly number[], seed: number, rounds = 10000): { lo: number; hi: number } | null {
  if (x.length < 2 || a.length < 2 || (sd(a) ?? 0) < 1e-12) return null;
  const rand = mulberry32(seed);
  const ratios: number[] = [];
  for (let i = 0; i < rounds; i++) {
    const sa = sd(resample(a, rand));
    const sx = sd(resample(x, rand));
    if (sa !== null && sx !== null && sa > 1e-12) ratios.push(sx / sa);
  }
  if (ratios.length === 0) return null;
  return { lo: percentile(ratios, 0.025)!, hi: percentile(ratios, 0.975)! };
}

// ---------------------------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------------------------

export interface Header {
  type: 'header';
  experimentId: string;
  mode: 'live' | 'dry-run';
  seed: number;
  samplesPerCell: number;
  modelRequested: string;
  cases: Array<{ id: string; claim: string; groundTruth: GroundTruth; source: string; variants: VariantId[] }>;
  [key: string]: unknown;
}

export function parseSamples(text: string): { header: Header; records: SampleRecord[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new Error('samples file is empty');
  const header = JSON.parse(lines[0]!) as Header;
  if (header.type !== 'header') throw new Error('first line must be the header record');
  const records: SampleRecord[] = [];
  for (const [i, line] of lines.slice(1).entries()) {
    const r = JSON.parse(line) as SampleRecord;
    if (r.type !== 'sample') throw new Error(`line ${i + 2} is not a sample record`);
    if (r.mode !== header.mode) throw new Error(`line ${i + 2} has mode ${r.mode} but the header says ${header.mode}; live and dry-run data must not be mixed`);
    records.push(r);
  }
  return { header, records };
}

// ---------------------------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------------------------

export interface CellStats {
  caseId: string;
  variant: VariantId;
  groundTruth: GroundTruth;
  samples: number;
  valid: number;
  failed: number;
  mean: number | null;
  median: number | null;
  sd: number | null;
  min: number | null;
  max: number | null;
  distinct: number;
  correct: number;
  falsePositives: number;
  falseNegatives: number;
  correctRate: number | null;
  correctRateInterval: { lo: number; hi: number } | null;
  meanFileBytes: number | null;
  meanLatencyMs: number | null;
  firstSampleLatencyMs: number | null;
  laterSamplesLatencyMs: number | null;
}

export interface PairResult {
  label: string;
  factor: string;
  from: VariantId;
  to: VariantId;
  perCase: Array<{
    caseId: string;
    groundTruth: GroundTruth;
    pairedSamples: number;
    meanDifference: number | null;
    minDifference: number | null;
    maxDifference: number | null;
    interval: { lo: number; hi: number } | null;
  }>;
}

export type DecisionClass = 'contra-indicated' | 'supported for these cases' | 'no difference detected' | 'inconclusive';

export interface CandidateResult {
  variant: VariantId;
  gates: { G1_opaque: boolean; G2_failures: boolean; G3_portability: 'not evaluated by this tool'; G4_jpeg_longest_side: boolean | 'not applicable' };
  perCase: Array<{
    caseId: string;
    groundTruth: GroundTruth;
    correctRateA: number | null;
    correctRateX: number | null;
    falsePositivesA: number;
    falsePositivesX: number;
    falseNegativesA: number;
    falseNegativesX: number;
    meanDifference: number | null;
    interval: { lo: number; hi: number } | null;
    sdRatioInterval: { lo: number; hi: number } | null;
    worse: boolean;
    improved: boolean;
    favorable: boolean;
    unfavorable: boolean;
  }>;
  flags: { falsePositive: boolean; falseNegative: boolean; stability: boolean };
  decision: DecisionClass;
  reasons: string[];
}

export interface Analysis {
  mode: 'live' | 'dry-run';
  experimentId: string;
  modelRequested: string;
  modelsReturned: string[];
  reachedThreshold: number;
  samplesPerCell: number;
  totalRecords: number;
  mainRecords: number;
  preflightRecords: number;
  cells: CellStats[];
  noiseFloor: Record<string, number | null>;
  betweenCaseSd: Record<string, Record<string, number | null>>;
  cacheDiagnostics: { everyCellConstant: boolean; note: string };
  flipMargin: Array<{ caseId: string; variant: VariantId; mean: number; distanceFromThreshold: number }>;
  pairs: PairResult[];
  candidates: CandidateResult[];
  variantSummary: Array<{ variant: VariantId; meanFileBytes: number | null; fileBytesRatioToA: number | null; meanLatencyMs: number | null; medianLatencyMs: number | null; p95LatencyMs: number | null; failed: number; spentUsd: number }>;
  totalCostUsd: number;
}

const isFailed = (r: SampleRecord): boolean => r.stateReached === null;

function cellStats(caseId: string, variant: VariantId, groundTruth: GroundTruth, rs: SampleRecord[]): CellStats {
  const valid = rs.filter((r) => r.stateReached !== null);
  const values = valid.map((r) => r.stateReached as number);
  const expected = groundTruth === 'expected_reached' ? 'reached' : 'not_reached';
  const correct = valid.filter((r) => r.finalState === expected).length;
  const ok = rs.filter((r) => !isFailed(r));
  const first = ok.filter((r) => r.sampleNumber === 1).map((r) => r.latencyMs);
  const later = ok.filter((r) => r.sampleNumber > 1).map((r) => r.latencyMs);
  return {
    caseId, variant, groundTruth,
    samples: rs.length,
    valid: valid.length,
    failed: rs.length - valid.length,
    mean: mean(values), median: median(values), sd: sd(values),
    min: values.length ? Math.min(...values) : null,
    max: values.length ? Math.max(...values) : null,
    distinct: new Set(values).size,
    correct,
    falsePositives: groundTruth === 'expected_not_reached' ? valid.filter((r) => r.finalState === 'reached').length : 0,
    falseNegatives: groundTruth === 'expected_reached' ? valid.filter((r) => r.finalState === 'not_reached').length : 0,
    correctRate: valid.length ? correct / valid.length : null,
    correctRateInterval: wilson(correct, valid.length),
    meanFileBytes: mean(rs.map((r) => r.fileBytes)),
    meanLatencyMs: mean(ok.map((r) => r.latencyMs)),
    firstSampleLatencyMs: mean(first),
    laterSamplesLatencyMs: mean(later),
  };
}

function valuesOf(rs: SampleRecord[], caseId: string, variant: VariantId): Map<number, number> {
  const out = new Map<number, number>();
  for (const r of rs) if (r.caseId === caseId && r.variant === variant && r.stateReached !== null) out.set(r.sampleNumber, r.stateReached);
  return out;
}

function pairResult(rs: SampleRecord[], header: Header, from: VariantId, to: VariantId, factor: string, seed: number): PairResult {
  const perCase: PairResult['perCase'] = [];
  for (const c of header.cases) {
    if (!c.variants.includes(from) || !c.variants.includes(to)) continue;
    const a = valuesOf(rs, c.id, from);
    const b = valuesOf(rs, c.id, to);
    const diffs: number[] = [];
    for (const [k, v] of b) if (a.has(k)) diffs.push(v - a.get(k)!);
    perCase.push({
      caseId: c.id, groundTruth: c.groundTruth, pairedSamples: diffs.length,
      meanDifference: mean(diffs),
      minDifference: diffs.length ? Math.min(...diffs) : null,
      maxDifference: diffs.length ? Math.max(...diffs) : null,
      interval: bootstrapMeanDiff([...b.values()], [...a.values()], seed),
    });
  }
  return { label: `${from} -> ${to}`, factor, from, to, perCase };
}

function classify(rs: SampleRecord[], header: Header, cells: CellStats[], variant: VariantId, seed: number, everyCellConstant: boolean): CandidateResult {
  const tall = header.cases.filter((c) => c.variants.includes('A') && c.variants.includes(variant));
  const find = (caseId: string, v: VariantId): CellStats | undefined => cells.find((c) => c.caseId === caseId && c.variant === v);
  const reasons: string[] = [];
  const xRecords = rs.filter((r) => r.variant === variant);
  const aRecords = rs.filter((r) => r.variant === 'A' && tall.some((c) => c.id === r.caseId));
  const g1 = xRecords.length > 0 && xRecords.every((r) => r.colorType === 2 || r.colorType === 0 || r.colorType === 'jpeg');
  const g2 = xRecords.filter(isFailed).length <= aRecords.filter(isFailed).length;
  const g4 = variant === 'C' ? xRecords.every((r) => Math.max(r.width ?? Infinity, r.height ?? Infinity) <= JEV_IMAGE_MAX_SIDE) : ('not applicable' as const);
  if (!g1) reasons.push('G1: an output has an alpha channel or its format could not be read');
  if (!g2) reasons.push('G2: more failed Samples than variant A');
  if (g4 === false) reasons.push('G4: a JPEG longest side exceeds the Jev limit');

  const perCase: CandidateResult['perCase'] = tall.map((c) => {
    const cellA = find(c.id, 'A');
    const cellX = find(c.id, variant);
    const a = valuesOf(rs, c.id, 'A');
    const x = valuesOf(rs, c.id, variant);
    const interval = bootstrapMeanDiff([...x.values()], [...a.values()], seed);
    const meanDifference = cellA?.mean != null && cellX?.mean != null ? cellX.mean - cellA.mean : null;
    const reached = c.groundTruth === 'expected_reached';
    const favorable = interval !== null && (reached ? interval.lo > 0 : interval.hi < 0);
    const unfavorable = interval !== null && (reached ? interval.hi < 0 : interval.lo > 0);
    const rA = cellA?.correctRate ?? null;
    const rX = cellX?.correctRate ?? null;
    return {
      caseId: c.id, groundTruth: c.groundTruth,
      correctRateA: rA, correctRateX: rX,
      falsePositivesA: cellA?.falsePositives ?? 0, falsePositivesX: cellX?.falsePositives ?? 0,
      falseNegativesA: cellA?.falseNegatives ?? 0, falseNegativesX: cellX?.falseNegatives ?? 0,
      meanDifference, interval,
      sdRatioInterval: bootstrapSdRatio([...x.values()], [...a.values()], seed + 1),
      worse: rA !== null && rX !== null && rX < rA,
      improved: rA !== null && rX !== null && rX > rA,
      favorable, unfavorable,
    };
  });

  const flags = {
    falsePositive: perCase.some((p) => p.groundTruth === 'expected_not_reached' && p.falsePositivesX > p.falsePositivesA),
    falseNegative: perCase.some((p) => p.groundTruth === 'expected_reached' && p.falseNegativesX > p.falseNegativesA),
    stability: perCase.some((p) => p.sdRatioInterval !== null && p.sdRatioInterval.lo > 1),
  };
  if (flags.falsePositive) reasons.push('FP flag: more false positives than A on a negative Case');
  if (flags.falseNegative) reasons.push('FN flag: more false negatives than A on a positive Case');
  if (flags.stability) reasons.push('stability flag: noisier than A on a Case');

  const noData = perCase.length === 0 || perCase.some((p) => p.correctRateA === null || p.correctRateX === null);
  const gateFail = !g1 || !g2 || g4 === false;
  let decision: DecisionClass;
  if (gateFail || flags.falsePositive || flags.falseNegative || perCase.some((p) => p.worse && p.unfavorable)) {
    decision = 'contra-indicated';
  } else if (noData) {
    decision = 'inconclusive';
    reasons.push('a Case has no valid Samples for A or the candidate');
  } else if (flags.stability) {
    decision = 'inconclusive';
  } else {
    const allGE = perCase.every((p) => !p.worse);
    if (allGE && perCase.some((p) => p.improved && p.favorable)) decision = 'supported for these cases';
    else if (allGE && !perCase.some((p) => p.improved)) decision = 'no difference detected';
    else {
      decision = 'inconclusive';
      reasons.push(allGE ? 'a Case improved but the interval does not exclude 0' : 'a Case is worse but the interval includes 0');
    }
  }
  if (everyCellConstant) reasons.push('every cell returned one distinct value: deterministic or cached, effective n = 1 per cell');

  return { variant, gates: { G1_opaque: g1, G2_failures: g2, G3_portability: 'not evaluated by this tool', G4_jpeg_longest_side: g4 }, perCase, flags, decision, reasons };
}

export function analyze(text: string): Analysis {
  const { header, records: all } = parseSamples(text);
  const rs = all.filter((r) => r.phase === 'main');
  const seed = header.seed;
  const cells: CellStats[] = [];
  for (const c of header.cases) {
    for (const v of c.variants) cells.push(cellStats(c.id, v, c.groundTruth, rs.filter((r) => r.caseId === c.id && r.variant === v)));
  }
  const withData = cells.filter((c) => c.valid > 0);
  const everyCellConstant = withData.length > 0 && withData.every((c) => c.distinct === 1);

  const variants = [...new Set(cells.map((c) => c.variant))];
  const noiseFloor: Record<string, number | null> = {};
  const betweenCaseSd: Record<string, Record<string, number | null>> = {};
  for (const v of variants) {
    const sds = cells.filter((c) => c.variant === v && c.sd !== null).map((c) => c.sd as number);
    noiseFloor[v] = sds.length ? Math.sqrt(sds.reduce((a, s) => a + s * s, 0) / sds.length) : null;
    betweenCaseSd[v] = {};
    for (const gt of ['expected_reached', 'expected_not_reached'] as const) {
      betweenCaseSd[v]![gt] = sd(cells.filter((c) => c.variant === v && c.groundTruth === gt && c.mean !== null).map((c) => c.mean as number));
    }
  }

  const margin = 2 * (noiseFloor['A'] ?? 0);
  const flipMargin = cells
    .filter((c) => c.variant === 'A' && c.mean !== null && Math.abs((c.mean as number) - REACHED_THRESHOLD) < margin)
    .map((c) => ({ caseId: c.caseId, variant: c.variant, mean: c.mean as number, distanceFromThreshold: Math.abs((c.mean as number) - REACHED_THRESHOLD) }));

  const pairs = [
    pairResult(rs, header, 'A', 'A_prime', 'encoder (Chromium against repository encoder), same decoded pixels and color type', seed),
    pairResult(rs, header, 'A_prime', 'B', 'alpha channel (color type 6 against 2), same RGB values and encoder', seed),
    pairResult(rs, header, 'B', 'C', 'JPEG compression, lossy and not pixel-identical', seed),
    pairResult(rs, header, 'Control', 'A_identity', 'canvas round trip (RGB to RGBA), no resampling', seed),
  ].filter((p) => p.perCase.length > 0);

  const candidates = (['B', 'C'] as const)
    .filter((v) => header.cases.some((c) => c.variants.includes('A') && c.variants.includes(v)))
    .map((v) => classify(rs, header, cells, v, seed, everyCellConstant));

  const aBytes = mean(rs.filter((r) => r.variant === 'A').map((r) => r.fileBytes));
  const variantSummary = variants.map((v) => {
    const vr = rs.filter((r) => r.variant === v);
    const lat = vr.filter((r) => !isFailed(r)).map((r) => r.latencyMs);
    const bytes = mean(vr.map((r) => r.fileBytes));
    return {
      variant: v, meanFileBytes: bytes,
      fileBytesRatioToA: bytes !== null && aBytes !== null && v !== 'Control' && v !== 'A_identity' ? bytes / aBytes : null,
      meanLatencyMs: mean(lat), medianLatencyMs: median(lat), p95LatencyMs: percentile(lat, 0.95),
      failed: vr.filter(isFailed).length,
      spentUsd: vr.reduce((a, r) => a + r.costUsd, 0),
    };
  });

  return {
    mode: header.mode,
    experimentId: header.experimentId,
    modelRequested: header.modelRequested,
    modelsReturned: [...new Set(all.map((r) => r.modelReturned).filter((m): m is string => m !== null))],
    reachedThreshold: REACHED_THRESHOLD,
    samplesPerCell: header.samplesPerCell,
    totalRecords: all.length,
    mainRecords: rs.length,
    preflightRecords: all.length - rs.length,
    cells, noiseFloor, betweenCaseSd,
    cacheDiagnostics: {
      everyCellConstant,
      note: everyCellConstant
        ? 'Every cell returned one distinct value. The classifier looked deterministic or the provider cached identical requests, so each cell carries the weight of one observation.'
        : 'At least one cell returned more than one distinct value.',
    },
    flipMargin, pairs, candidates, variantSummary,
    totalCostUsd: all.reduce((a, r) => a + r.costUsd, 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------

const f = (x: number | null, d = 3): string => (x === null ? 'n/a' : x.toFixed(d));
const iv = (i: { lo: number; hi: number } | null): string => (i === null ? 'n/a' : `[${f(i.lo)}, ${f(i.hi)}]`);

export function renderReport(a: Analysis): string {
  const out: string[] = [];
  if (a.mode === 'dry-run') out.push('> **SYNTHETIC DATA, NOT A MEASUREMENT.** This report comes from a dry-run. The probabilities carry no information about Jev.', '');
  out.push(`# Image export experiment: ${a.experimentId}`, '');
  out.push(`Mode: ${a.mode}. Model requested: ${a.modelRequested}. Models returned: ${a.modelsReturned.join(', ') || 'none'}. Reached_Threshold: ${a.reachedThreshold}. Samples per cell: ${a.samplesPerCell}. Main records: ${a.mainRecords}, preflight records (excluded): ${a.preflightRecords}. Total cost recorded: ${f(a.totalCostUsd, 6)} USD.`, '');
  out.push('**Scope of the evidence.** The Case is the unit of evidence. Repeated requests on the same screenshot are byte-identical and measure classifier noise on that screenshot only. Every interval below is conditional on its Case. Nothing here is general classifier accuracy, and no statistical non-inferiority is claimed.', '');
  out.push('## Cells', '', '| Case | Variant | Truth | n valid | failed | mean | median | sd | min | max | distinct | correct | FP | FN |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const c of a.cells) out.push(`| ${c.caseId} | ${c.variant} | ${c.groundTruth.replace('expected_', '')} | ${c.valid} | ${c.failed} | ${f(c.mean)} | ${f(c.median)} | ${f(c.sd)} | ${f(c.min)} | ${f(c.max)} | ${c.distinct} | ${c.correct}/${c.valid} ${iv(c.correctRateInterval)} | ${c.falsePositives} | ${c.falseNegatives} |`);
  out.push('', '## Noise and variation', '', '| Variant | within-cell noise (RMS sd) | between-case sd, reached | between-case sd, not reached |', '| --- | --- | --- | --- |');
  for (const [v, s] of Object.entries(a.noiseFloor)) out.push(`| ${v} | ${f(s)} | ${f(a.betweenCaseSd[v]?.['expected_reached'] ?? null)} | ${f(a.betweenCaseSd[v]?.['expected_not_reached'] ?? null)} |`);
  out.push('', `Between-case values use 2 Cases per class, so they describe and do not estimate.`, '', '## Factor pairs (paired by sample number, interval is the 95 percent bootstrap interval of the difference of cell means)', '');
  for (const p of a.pairs) {
    out.push(`**${p.label}**: ${p.factor}.`, '', '| Case | paired n | mean diff | min | max | interval |', '| --- | --- | --- | --- | --- | --- |');
    for (const c of p.perCase) out.push(`| ${c.caseId} | ${c.pairedSamples} | ${f(c.meanDifference)} | ${f(c.minDifference)} | ${f(c.maxDifference)} | ${iv(c.interval)} |`);
    out.push('');
  }
  out.push('Resampling is **not tested** in this experiment.', '', '## Candidates against A', '');
  for (const c of a.candidates) {
    out.push(`### ${c.variant}: **${c.decision}**`, '');
    out.push(`Gates: G1 opaque ${c.gates.G1_opaque}, G2 failures ${c.gates.G2_failures}, G3 portability ${c.gates.G3_portability}, G4 JPEG longest side ${String(c.gates.G4_jpeg_longest_side)}. Flags: false positive ${c.flags.falsePositive}, false negative ${c.flags.falseNegative}, stability ${c.flags.stability}.`, '');
    out.push('| Case | rate A | rate X | FP A/X | FN A/X | mean diff | interval | sd ratio interval |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const p of c.perCase) out.push(`| ${p.caseId} | ${f(p.correctRateA, 2)} | ${f(p.correctRateX, 2)} | ${p.falsePositivesA}/${p.falsePositivesX} | ${p.falseNegativesA}/${p.falseNegativesX} | ${f(p.meanDifference)} | ${iv(p.interval)} | ${iv(p.sdRatioInterval)} |`);
    if (c.reasons.length) out.push('', ...c.reasons.map((r) => `- ${r}`));
    out.push('');
  }
  out.push('A higher mean `state_reached` never changes a decision class.', '', '## Diagnostics (not gates)', '');
  out.push(`- Caching or determinism: ${a.cacheDiagnostics.note}`);
  out.push(`- Flip margin: ${a.flipMargin.length === 0 ? 'no A cell lies within 2 x noise of the threshold' : a.flipMargin.map((m) => `${m.caseId} (mean ${f(m.mean)}, distance ${f(m.distanceFromThreshold)})`).join('; ')}. The factor 2 is a convention.`);
  out.push('', '## Payload, latency, failures, cost', '', '| Variant | mean bytes | ratio to A | mean latency ms | median | p95 | failed | cost USD |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const v of a.variantSummary) out.push(`| ${v.variant} | ${f(v.meanFileBytes, 0)} | ${f(v.fileBytesRatioToA, 2)} | ${f(v.meanLatencyMs, 0)} | ${f(v.medianLatencyMs, 0)} | ${f(v.p95LatencyMs, 0)} | ${v.failed} | ${f(v.spentUsd, 6)} |`);
  out.push('', 'File size is a secondary measurement. Fidelity of C against B is not computed by this tool (Node cannot decode JPEG without a dependency).', '');
  return out.join('\n');
}
