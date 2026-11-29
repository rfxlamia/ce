// schemaVersion 3 requires runtime.selectedClaim and rejects the previous version.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evidencedRunRecordArb } from './arbitraries.js';
import { RunRecordSchema } from './schema.js';

function sample(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(fc.sample(evidencedRunRecordArb, { numRuns: 1, seed: 21 })[0])) as Record<
    string,
    unknown
  >;
}

function issueText(result: ReturnType<typeof RunRecordSchema.safeParse>): string {
  return result.success ? '' : JSON.stringify(result.error.issues);
}

describe('runtime.selectedClaim schema', () => {
  it('accepts a version 3 EVIDENCED record with either selectedClaim shape', () => {
    const identified = sample();
    identified.schemaVersion = '3';
    identified.runtime = { stopReason: 'done', selectedClaim: { status: 'identified', id: 'c2' } };
    expect(RunRecordSchema.safeParse(identified).success).toBe(true);

    const missing = sample();
    missing.schemaVersion = '3';
    missing.runtime = { stopReason: 'give_up', selectedClaim: { status: 'not_identified' } };
    expect(RunRecordSchema.safeParse(missing).success).toBe(true);
  });

  it('rejects a version 3 EVIDENCED record whose runtime lacks selectedClaim', () => {
    const record = sample();
    record.schemaVersion = '3';
    record.runtime = { stopReason: 'done' };
    const parsed = RunRecordSchema.safeParse(record);
    expect(parsed.success).toBe(false);
    expect(issueText(parsed)).toContain('selectedClaim');
  });

  it('rejects extra keys inside selectedClaim', () => {
    const identified = sample();
    identified.schemaVersion = '3';
    identified.runtime = {
      stopReason: 'done',
      selectedClaim: { status: 'identified', id: 'c2', text: 'must not be stored' },
    };
    const parsed = RunRecordSchema.safeParse(identified);
    expect(parsed.success).toBe(false);
    const issues = parsed.success ? [] : parsed.error.issues;
    const extra = issues.find((issue) => issue.code === 'unrecognized_keys');
    expect(extra?.path.join('.')).toContain('selectedClaim');
    expect(extra && 'keys' in extra ? extra.keys : []).toContain('text');

    const notIdentified = sample();
    notIdentified.schemaVersion = '3';
    notIdentified.runtime = {
      stopReason: 'done',
      selectedClaim: { status: 'not_identified', id: 'c2' },
    };
    const parsedNone = RunRecordSchema.safeParse(notIdentified);
    expect(parsedNone.success).toBe(false);
    const extraNone = parsedNone.success ? undefined : parsedNone.error.issues.find((issue) => issue.code === 'unrecognized_keys');
    expect(extraNone?.path.join('.')).toContain('selectedClaim');
    expect(extraNone && 'keys' in extraNone ? extraNone.keys : []).toContain('id');
  });

  it('rejects a version 2 record', () => {
    const record = sample();
    record.schemaVersion = '2';
    if (record.runtime !== null && typeof record.runtime === 'object') {
      delete (record.runtime as { selectedClaim?: unknown }).selectedClaim;
    }
    expect(RunRecordSchema.safeParse(record).success).toBe(false);
  });
});
