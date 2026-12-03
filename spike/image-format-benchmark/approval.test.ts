import { describe, expect, it } from 'vitest';
import { JEV_CONTEXT_TOKENS, approvalProblems, parseApproval, type Approval } from './run.js';

/** The values proposed for review in the Gate 2 preparation. They are not an approval. */
function proposed(over: Partial<Approval> = {}, pricing: Partial<Approval['pricing']> = {}): Approval {
  return {
    gate: 2,
    approvedBy: 'A Person',
    approvedAt: '2026-12-02',
    maxRequests: 185,
    maxTotalCostUsd: 2.04,
    maxRequestCostUsd: 0.01102,
    pricing: {
      inputPerMillionUsd: 0.042, outputPerMillionUsd: 0, perImageFeeUsd: 0, minimumChargeUsd: 0,
      source: 'https://openrouter.ai/api/v1/models/typesafe/jev-1.14/endpoints', readOn: '2026-12-02',
      unverifiedCharges: ['per-request fee or minimum charge: not listed in the catalog, absence is not proof of zero'], ...pricing,
    },
    providerKeyLimitUsd: 2.04,
    ...over,
  };
}

describe('the conservative per-request bound', () => {
  it('is the context window at the listed input price, rounded up', () => {
    expect(JEV_CONTEXT_TOKENS * (0.042 / 1_000_000)).toBeCloseTo(0.011010048, 12);
    expect(0.01102).toBeGreaterThanOrEqual(0.011010048);
    expect(185 * 0.01102).toBeLessThanOrEqual(2.04);
  });
});

describe('approvalProblems', () => {
  const config = { requestCap: 185 };

  it('accepts the proposed values, with only the assumption warning', () => {
    const r = approvalProblems(proposed(), config);
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('no image fee and no minimum charge');
  });

  it('warns when no provider key limit is recorded, or when it is above or below the local total', () => {
    expect(approvalProblems(proposed({ providerKeyLimitUsd: null }), config).warnings.join(' ')).toContain('only spending control');
    expect(approvalProblems(proposed({ providerKeyLimitUsd: 10 }), config).warnings.join(' ')).toContain('adds little control');
    expect(approvalProblems(proposed({ providerKeyLimitUsd: 1 }), config).warnings.join(' ')).toContain('before the local budget');
  });

  it('warns when the file claims that every charge is verified', () => {
    expect(approvalProblems(proposed({}, { unverifiedCharges: [] }), config).warnings.join(' ')).toContain('every charge is verified');
  });

  it('rejects more requests than planned, and a request bound above the total', () => {
    expect(approvalProblems(proposed({ maxRequests: 200 }), config).errors.join(' ')).toContain('above the planned cap');
    expect(approvalProblems(proposed({ maxTotalCostUsd: 0.001 }), config).errors.join(' ')).toContain('no request could be sent');
  });

  it('rejects a source that is not an https URL, an unreadable date, and a placeholder', () => {
    expect(approvalProblems(proposed({}, { source: 'a website' }), config).errors.join(' ')).toContain('https URL');
    expect(approvalProblems(proposed({}, { readOn: 'today' }), config).errors.join(' ')).toContain('YYYY-MM-DD');
    expect(approvalProblems(proposed({ approvedAt: 'soon' }), config).errors.join(' ')).toContain('approvedAt');
    expect(approvalProblems(proposed({ approvedBy: '<your name>' }), config).errors.join(' ')).toContain('placeholder');
  });

  it('never treats a missing input price as a free price', () => {
    expect(approvalProblems(proposed({}, { inputPerMillionUsd: 0 }), config).errors.join(' ')).toContain('not a free price');
  });

  it('warns when the total budget cannot cover every request at the bound, and when the bound is below the context window', () => {
    const w = approvalProblems(proposed({ maxTotalCostUsd: 0.5, maxRequestCostUsd: 0.005 }), config).warnings.join(' ');
    expect(w).toContain('stop the run early');
    expect(w).toContain('context-window upper bound');
  });
});

describe('parseApproval', () => {
  it('needs gate 2 and positive limits', () => {
    const base = JSON.parse(JSON.stringify(proposed())) as Record<string, unknown>;
    expect(parseApproval(JSON.stringify(base)).maxRequests).toBe(185);
    expect(() => parseApproval(JSON.stringify({ ...base, gate: 3 }))).toThrow(/gate/);
    expect(() => parseApproval(JSON.stringify({ ...base, maxTotalCostUsd: 0 }))).toThrow(/greater than 0/);
    expect(() => parseApproval(JSON.stringify({ ...base, pricing: { ...(base['pricing'] as object), source: '' } }))).toThrow(/source/);
  });

  it('makes the disclosure of unknown charges and the key limit explicit and required', () => {
    const base = JSON.parse(JSON.stringify(proposed())) as Record<string, unknown>;
    const pricing = base['pricing'] as Record<string, unknown>;
    const { unverifiedCharges: _u, ...withoutList } = pricing;
    expect(() => parseApproval(JSON.stringify({ ...base, pricing: withoutList }))).toThrow(/unverifiedCharges/);
    expect(() => parseApproval(JSON.stringify({ ...base, pricing: { ...pricing, unverifiedCharges: [''] } }))).toThrow(/unverifiedCharges/);
    const { providerKeyLimitUsd: _k, ...withoutKey } = base;
    expect(() => parseApproval(JSON.stringify(withoutKey))).toThrow(/providerKeyLimitUsd/);
    expect(parseApproval(JSON.stringify({ ...base, providerKeyLimitUsd: null })).providerKeyLimitUsd).toBeNull();
    expect(() => parseApproval(JSON.stringify({ ...base, providerKeyLimitUsd: 0 }))).toThrow(/greater than 0/);
    expect(parseApproval(JSON.stringify(base)).pricing.unverifiedCharges).toHaveLength(1);
  });
});
