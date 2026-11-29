// runtime.finalPage is optional and strict: step plus one of four reasons, nothing else.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evidencedRunRecordArb } from './arbitraries.js';
import { RunRecordSchema } from './schema.js';

function sample(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(fc.sample(evidencedRunRecordArb, { numRuns: 1, seed: 66 })[0])) as Record<
    string,
    unknown
  >;
}

function issueText(result: ReturnType<typeof RunRecordSchema.safeParse>): string {
  return result.success ? '' : JSON.stringify(result.error.issues);
}

const REASONS = ['last', 'start-page', 'return-mismatch', 'return-failed'] as const;

function withRuntime(finalPage?: unknown): Record<string, unknown> {
  const record = sample();
  record.schemaVersion = '3';
  const runtime: Record<string, unknown> = { stopReason: 'done', selectedClaim: { status: 'identified', id: 'c2' } };
  if (finalPage !== undefined) runtime['finalPage'] = finalPage;
  record.runtime = runtime;
  return record;
}

describe('runtime.finalPage schema', () => {
  it('accepts a version 3 record with no finalPage', () => {
    expect(RunRecordSchema.safeParse(withRuntime()).success).toBe(true);
  });

  it('accepts each finalPage reason', () => {
    for (const reason of REASONS) {
      const record = withRuntime({ step: reason === 'last' ? 3 : 0, reason });
      expect(RunRecordSchema.safeParse(record).success, reason).toBe(true);
    }
  });

  it('rejects an unknown reason, a negative step, and extra keys', () => {
    const parsedReason = RunRecordSchema.safeParse(withRuntime({ step: 0, reason: 'better' }));
    expect(parsedReason.success).toBe(false);
    expect(issueText(parsedReason)).toContain('finalPage');

    expect(RunRecordSchema.safeParse(withRuntime({ step: -1, reason: 'last' })).success).toBe(false);

    const parsedExtra = RunRecordSchema.safeParse(
      withRuntime({ step: 0, reason: 'start-page', url: 'http://t/a?x=secret' }),
    );
    expect(parsedExtra.success).toBe(false);
    const issues = parsedExtra.success ? [] : parsedExtra.error.issues;
    const unrecognized = issues.find((issue) => issue.code === 'unrecognized_keys');
    expect(unrecognized?.path.join('.')).toContain('finalPage');
    expect(unrecognized && 'keys' in unrecognized ? unrecognized.keys : []).toContain('url');
  });
});
