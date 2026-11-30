import { describe, expect, it } from 'vitest';
import type { RunRecord } from '../schema.js';
import { renderClaims } from './sections/claims.js';

function record(
  claims: { id: string; text: string; provenance: RunRecord['claims'][number]['provenance'] }[],
): RunRecord {
  return {
    outcome: 'EVIDENCED',
    outcomeReason: 'evidence-collected',
    finalState: 'reached',
    subject: 'http://localhost:3000',
    ceVersion: '0.0.0',
    context: {
      change: { title: 'Add login', files: [], commits: 0, claims: [], provenance: [] },
      candidates: [],
      checks: [],
      providers: [],
      truncated: [],
      redactions: [],
    },
    claims: claims.map((c) => ({ ...c, probability: 0.5 })),
    assessment: { claimStatus: 'identified', surface: 'browser_ui' },
    timings: {
      startedAt: '2026-01-01T00:00:00.000Z',
      durationMs: 10,
      stages: { config: 1, context: 1, assessment: 1, runtime: 1 },
    },
    runtime: { stopReason: 'done', selectedClaim: { status: 'identified', id: claims[0]!.id } },
  } as unknown as RunRecord;
}

const WEAK = '<span class="muted claim-weak">from a code comment, weak source</span>';

describe('weak-source label on comment-sourced Claims', () => {
  it('appears only for comment-sourced Claims', () => {
    const html = renderClaims(
      record([
        {
          id: 'c1',
          text: 'The form shows a welcome message.',
          provenance: { provider: 'git', location: 'src/a.ts:10-11' },
        },
        { id: 'c2', text: 'Users can log in.', provenance: { provider: 'github', location: 'title' } },
        { id: 'c3', text: 'Commit sentence.', provenance: { provider: 'git', location: 'message' } },
        { id: 'c4', text: 'File-level provenance.', provenance: { provider: 'git', location: 'src/a.ts' } },
      ]),
    );
    expect(html).toContain(WEAK);
    expect(html.split(WEAK).length - 1).toBe(1);
    const commentCard = html.slice(
      html.indexOf('data-claim-id="c1"'),
      html.indexOf('data-claim-id="c2"'),
    );
    expect(commentCard).toContain(WEAK);
    expect(html.slice(html.indexOf('data-claim-id="c2"'))).not.toContain(WEAK);
  });
});
