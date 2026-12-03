import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { analyze, bootstrapMeanDiff, bootstrapSdRatio, mean, median, parseSamples, renderReport, sd, wilson } from './analyze.js';
import { finalStateOf, type SampleRecord } from './run.js';
import type { VariantId } from './variants.js';

type Values = Array<number | null>;
type Spec = Partial<Record<string, Partial<Record<VariantId, Values>>>>;

const COLOR: Record<string, number | 'jpeg'> = { A: 6, A_prime: 6, B: 2, C: 'jpeg', Control: 2, A_identity: 6 };
const TRUTH = { P: 'expected_reached', N: 'expected_not_reached' } as const;

function header(mode: 'live' | 'dry-run' = 'live', variants: VariantId[] = ['A', 'A_prime', 'B', 'C']): Record<string, unknown> {
  return {
    type: 'header', experimentId: 'test', mode, seed: 91, samplesPerCell: 10, modelRequested: 'typesafe/jev-1.14',
    cases: [
      { id: 'P', claim: 'cp', groundTruth: 'expected_reached', source: 'S', variants },
      { id: 'N', claim: 'cn', groundTruth: 'expected_not_reached', source: 'S', variants },
    ],
  };
}

function records(spec: Spec, mode: 'live' | 'dry-run' = 'live', overrides: (r: SampleRecord) => SampleRecord = (r) => r): SampleRecord[] {
  const out: SampleRecord[] = [];
  for (const [caseId, byVariant] of Object.entries(spec)) {
    for (const [variant, values] of Object.entries(byVariant ?? {}) as Array<[VariantId, Values]>) {
      values.forEach((p, i) => {
        out.push(overrides({
          type: 'sample', phase: 'main', mode, caseId, claimId: caseId, groundTruth: TRUTH[caseId as 'P' | 'N'], screenshotId: 'S', variant,
          sampleNumber: i + 1, scheduleIndex: out.length, imageFormat: variant === 'C' ? 'jpeg' : 'png', colorType: COLOR[variant]!, bitDepth: 8,
          width: 1000, height: 1536, fileBytes: variant === 'A' ? 78000 : 38000, imageSha256: 'a'.repeat(64), modelRequested: 'typesafe/jev-1.14',
          modelReturned: p === null ? null : 'typesafe/jev-1.14-20261014', stateReached: p, finalState: finalStateOf(p), latencyMs: 400 + i, httpAttempts: 1,
          status: p === null ? null : 200, error: p === null ? 'timeout' : null, usage: { inputTokens: 1000, outputTokens: 10 }, costUsd: 0.001, costBasis: 'usage',
        }));
      });
    }
  }
  return out;
}

const text = (h: Record<string, unknown>, rs: SampleRecord[]): string => [JSON.stringify(h), ...rs.map((r) => JSON.stringify(r))].join('\n');
const spread = (centre: number, n = 10, step = 0.01): number[] => Array.from({ length: n }, (_, i) => centre + ((i % 5) - 2) * step);

/** All four variants with the given values; A and the rest equal unless overridden. */
function build(over: Spec = {}): string {
  const base: Spec = {
    P: { A: spread(0.85), A_prime: spread(0.85), B: spread(0.85), C: spread(0.85) },
    N: { A: spread(0.15), A_prime: spread(0.15), B: spread(0.15), C: spread(0.15) },
  };
  const merged: Spec = { P: { ...base['P'], ...over['P'] }, N: { ...base['N'], ...over['N'] } };
  return text(header(), records(merged));
}

describe('statistics', () => {
  it('computes mean, median and sample standard deviation', () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(sd([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
    expect(sd([1])).toBeNull();
    expect(mean([])).toBeNull();
  });

  it('keeps Wilson intervals inside [0, 1] and around the observed rate (property)', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 60 }), fc.double({ min: 0, max: 1, noNaN: true }), (n, q) => {
      const k = Math.round(q * n);
      const w = wilson(k, n)!;
      expect(w.lo).toBeGreaterThanOrEqual(0);
      expect(w.hi).toBeLessThanOrEqual(1);
      expect(w.lo).toBeLessThanOrEqual(k / n + 1e-12);
      expect(w.hi).toBeGreaterThanOrEqual(k / n - 1e-12);
    }));
    expect(wilson(0, 0)).toBeNull();
  });

  it('bootstraps deterministically and orients the difference as first minus second', () => {
    const a = [0.9, 0.91, 0.92, 0.9], b = [0.2, 0.21, 0.22, 0.2];
    expect(bootstrapMeanDiff(a, b, 5)).toEqual(bootstrapMeanDiff(a, b, 5));
    const ci = bootstrapMeanDiff(a, b, 5)!;
    expect(ci.lo).toBeGreaterThan(0.6);
    expect(bootstrapMeanDiff([1, 1, 1], [0, 0, 0], 1)).toEqual({ lo: 1, hi: 1 });
    expect(bootstrapSdRatio([0.5, 0.5, 0.5], [0.2, 0.2, 0.2], 1)).toBeNull();
  });
});

describe('parseSamples', () => {
  it('refuses to mix live and dry-run data', () => {
    const t = text(header('live'), records({ P: { A: [0.8] } }, 'dry-run'));
    expect(() => parseSamples(t)).toThrow(/must not be mixed/);
  });

  it('needs a header first', () => {
    expect(() => parseSamples(JSON.stringify(records({ P: { A: [0.8] } })[0]))).toThrow(/header/);
    expect(() => parseSamples('')).toThrow(/empty/);
  });
});

describe('analyze: cells', () => {
  it('counts failed Samples separately and leaves them out of the statistics', () => {
    const a = analyze(text(header(), records({ P: { A: [0.8, 0.9, 1.0, null, 0.7] } })));
    const cell = a.cells.find((c) => c.caseId === 'P' && c.variant === 'A')!;
    expect(cell).toMatchObject({ samples: 5, valid: 4, failed: 1, min: 0.7, max: 1, correct: 4, distinct: 4 });
    expect(cell.mean).toBeCloseTo(0.85, 12);
    expect(cell.median).toBeCloseTo(0.85, 12);
    expect(cell.sd).toBeCloseTo(sd([0.8, 0.9, 1.0, 0.7])!, 12);
  });

  it('counts false positives on negative Cases and false negatives on positive Cases', () => {
    const a = analyze(text(header(), records({ P: { A: [0.9, 0.5, 0.4] }, N: { A: [0.2, 0.8, 0.9] } })));
    expect(a.cells.find((c) => c.caseId === 'P')).toMatchObject({ falseNegatives: 2, falsePositives: 0, correct: 1 });
    expect(a.cells.find((c) => c.caseId === 'N')).toMatchObject({ falsePositives: 2, falseNegatives: 0, correct: 1 });
  });

  it('excludes preflight records from the analysis', () => {
    const rs = records({ P: { A: [0.9, 0.9] } }).map((r, i) => ({ ...r, phase: i === 0 ? ('preflight' as const) : r.phase }));
    const a = analyze(text(header(), rs));
    expect(a).toMatchObject({ mainRecords: 1, preflightRecords: 1 });
  });

  it('is deterministic for the same file', () => {
    const t = build({ P: { B: spread(0.9) } });
    expect(analyze(t)).toEqual(analyze(t));
    expect(renderReport(analyze(t))).toBe(renderReport(analyze(t)));
  });
});

describe('analyze: caching and noise', () => {
  it('reports a deterministic or cached classifier when every cell has one distinct value', () => {
    const constant = (v: number): number[] => Array(10).fill(v) as number[];
    const a = analyze(build({
      P: { A: constant(0.8), A_prime: constant(0.8), B: constant(0.8), C: constant(0.8) },
      N: { A: constant(0.2), A_prime: constant(0.2), B: constant(0.2), C: constant(0.2) },
    }));
    expect(a.cacheDiagnostics.everyCellConstant).toBe(true);
    expect(a.candidates.every((c) => c.reasons.some((r) => r.includes('effective n = 1')))).toBe(true);
    expect(renderReport(a)).toContain('effective n = 1');
  });

  it('computes the within-cell noise floor from the cell standard deviations', () => {
    const a = analyze(build());
    expect(a.noiseFloor['A']).toBeCloseTo(sd(spread(0.85))!, 10);
  });
});

describe('analyze: decision classes', () => {
  it('does not let a higher mean raise a variant that adds false positives (contra-indicated)', () => {
    const a = analyze(build({ P: { B: spread(0.95) }, N: { B: [0.15, 0.2, 0.75, 0.8, 0.2, 0.15, 0.2, 0.15, 0.2, 0.15] } }));
    const b = a.candidates.find((c) => c.variant === 'B')!;
    expect(b.flags.falsePositive).toBe(true);
    expect(b.decision).toBe('contra-indicated');
    expect(b.reasons.join(' ')).toContain('FP flag');
  });

  it('flags false negatives on a positive Case', () => {
    const a = analyze(build({ P: { C: [0.9, 0.9, 0.5, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9] } }));
    const c = a.candidates.find((x) => x.variant === 'C')!;
    expect(c.flags.falseNegative).toBe(true);
    expect(c.decision).toBe('contra-indicated');
  });

  it('reports "no difference detected" when the candidate matches A everywhere and A was already correct', () => {
    const a = analyze(build({ P: { B: spread(0.86) }, N: { B: spread(0.16) } }));
    const b = a.candidates.find((c) => c.variant === 'B')!;
    expect(b.decision).toBe('no difference detected');
    expect(JSON.stringify(a)).not.toContain('non-inferior');
  });

  it('reports "supported for these cases" only when A erred and the candidate does not, beyond noise', () => {
    const a = analyze(build({ P: { A: [0.6, 0.65, 0.6, 0.65, 0.6, 0.65, 0.6, 0.65, 0.6, 0.65], B: [0.85, 0.9, 0.85, 0.9, 0.85, 0.9, 0.85, 0.9, 0.85, 0.9] } }));
    const b = a.candidates.find((c) => c.variant === 'B')!;
    expect(b.decision).toBe('supported for these cases');
    expect(b.perCase.find((p) => p.caseId === 'P')).toMatchObject({ improved: true, favorable: true });
  });

  it('fails the opaque gate when an output still has an alpha channel', () => {
    const rs = records({ P: { A: spread(0.85), B: spread(0.85) }, N: { A: spread(0.15), B: spread(0.15) } }, 'live', (r) => (r.variant === 'B' ? { ...r, colorType: 6 } : r));
    const b = analyze(text(header('live', ['A', 'B']), rs)).candidates.find((c) => c.variant === 'B')!;
    expect(b.gates.G1_opaque).toBe(false);
    expect(b.decision).toBe('contra-indicated');
  });

  it('fails the JPEG gate when the longest side exceeds the Jev limit', () => {
    const rs = records({ P: { A: spread(0.85), C: spread(0.85) }, N: { A: spread(0.15), C: spread(0.15) } }, 'live', (r) => (r.variant === 'C' ? { ...r, height: 1600 } : r));
    const c = analyze(text(header('live', ['A', 'C']), rs)).candidates.find((x) => x.variant === 'C')!;
    expect(c.gates.G4_jpeg_longest_side).toBe(false);
    expect(c.decision).toBe('contra-indicated');
  });

  it('is inconclusive when a Case has no valid Samples for both A and the candidate', () => {
    const allFailed: Values = Array(10).fill(null) as Values;
    const a = analyze(build({ N: { A: allFailed, B: allFailed } }));
    expect(a.candidates.find((c) => c.variant === 'B')!.decision).toBe('inconclusive');
  });

  it('counts more failures than A as a gate failure', () => {
    const a = analyze(build({ P: { B: [0.85, null, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85] } }));
    const b = a.candidates.find((c) => c.variant === 'B')!;
    expect(b.gates.G2_failures).toBe(false);
    expect(b.decision).toBe('contra-indicated');
  });
});

describe('analyze: pairs and report', () => {
  it('labels each factor pair and pairs by sample number', () => {
    const a = analyze(build({ P: { A_prime: spread(0.9) } }));
    const encoder = a.pairs.find((p) => p.label === 'A -> A_prime')!;
    expect(encoder.factor).toContain('encoder');
    const p = encoder.perCase.find((c) => c.caseId === 'P')!;
    expect(p.pairedSamples).toBe(10);
    expect(p.meanDifference).toBeCloseTo(0.05, 10);
    expect(a.pairs.map((x) => x.label)).toEqual(['A -> A_prime', 'A_prime -> B', 'B -> C']);
  });

  it('states the evidence scope, "not tested" for resampling, and file size as a secondary measurement', () => {
    const r = renderReport(analyze(build()));
    expect(r).toContain('The Case is the unit of evidence');
    expect(r).toContain('no statistical non-inferiority is claimed');
    expect(r).toContain('**not tested**');
    expect(r).toContain('mean bytes');
    expect(r).not.toContain('SYNTHETIC DATA');
  });
});
