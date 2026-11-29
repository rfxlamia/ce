// Banner fact and claim-card mark for the Selected_Claim.
import { describe, expect, it } from 'vitest';
import type { RunRecord } from '../schema.js';
import { escapeHtml } from './escape.js';
import { renderBanner } from './sections/banner.js';
import { renderClaims } from './sections/claims.js';

type Selected =
  | { status: 'identified'; id: string }
  | { status: 'not_identified' };

interface Options {
  runtime: { stopReason: 'done' | 'give_up'; selectedClaim: Selected } | null;
  claims?: { id: string; text: string }[];
  claimStatus?: 'identified' | 'not_identified';
}

function record(options: Options): RunRecord {
  const claims = (options.claims ?? [
    { id: 'c1', text: 'First claim' },
    { id: 'c2', text: 'Second claim' },
  ]).map((c) => ({
    id: c.id,
    text: c.text,
    probability: 0.9,
    provenance: { provider: 'cli' as const },
  }));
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
    claims,
    assessment: { claimStatus: options.claimStatus ?? 'identified', surface: 'browser_ui' },
    timings: {
      startedAt: '2026-01-01T00:00:00.000Z',
      durationMs: 10,
      stages: { config: 1, context: 1, assessment: 1, runtime: 1 },
    },
    runtime: options.runtime,
  } as unknown as RunRecord;
}

function cards(html: string): { id: string; selected: boolean; label: boolean }[] {
  return [...html.matchAll(/<div class="claim"([^>]*)>([\s\S]*?)<\/div>/g)].map((m) => {
    const attrs = m[1] ?? '';
    const body = m[2] ?? '';
    return {
      id: /data-claim-id="([^"]*)"/.exec(attrs)?.[1] ?? '',
      selected: /\bdata-selected="true"/.test(attrs),
      label: body.includes('Claim the loop worked on'),
    };
  });
}

describe('Selected claim in the report', () => {
  it('shows the identified id in the banner and marks only that card', () => {
    const r = record({
      runtime: { stopReason: 'done', selectedClaim: { status: 'identified', id: 'c2' } },
    });
    const banner = renderBanner(r);
    const html = renderClaims(r);
    expect(banner).toContain('Selected claim');
    expect(banner).toContain('c2');
    const found = cards(html);
    expect(found.filter((c) => c.selected)).toEqual([{ id: 'c2', selected: true, label: true }]);
    expect(found.find((c) => c.id === 'c1')?.selected).toBe(false);
  });

  it('shows the not_identified fallback and marks no card', () => {
    const r = record({
      runtime: { stopReason: 'give_up', selectedClaim: { status: 'not_identified' } },
    });
    const banner = renderBanner(r);
    expect(banner).toContain('Selected claim');
    expect(banner).toContain('none identified (loop used the Change text)');
    expect(cards(renderClaims(r)).every((c) => !c.selected && !c.label)).toBe(true);
  });

  it('escapes a hostile id in the banner text and in the card attribute', () => {
    const id = '"><script>alert(1)</script>\'';
    const escaped = escapeHtml(id);
    const r = record({
      runtime: { stopReason: 'done', selectedClaim: { status: 'identified', id } },
      claims: [{ id, text: 'Hostile claim' }],
    });
    const banner = renderBanner(r);
    const html = renderClaims(r);
    expect(banner).toContain(escaped);
    expect(banner).not.toContain('<script');
    expect(html).toContain(`data-claim-id="${escaped}"`);
    expect(html).toContain('data-selected="true"');
    expect(html).not.toContain('<script');
  });

  it('shows an id that is not in claims[] and marks no card', () => {
    const r = record({
      runtime: { stopReason: 'done', selectedClaim: { status: 'identified', id: 'c-missing' } },
    });
    expect(() => renderBanner(r)).not.toThrow();
    expect(() => renderClaims(r)).not.toThrow();
    expect(renderBanner(r)).toContain('c-missing');
    expect(renderClaims(r)).not.toContain('data-selected');
  });

  it('keeps the no-claim branch when claimStatus is not_identified and still shows the id', () => {
    const r = record({
      runtime: { stopReason: 'done', selectedClaim: { status: 'identified', id: 'c2' } },
      claimStatus: 'not_identified',
    });
    expect(() => renderBanner(r)).not.toThrow();
    expect(() => renderClaims(r)).not.toThrow();
    expect(renderBanner(r)).toContain('Selected claim');
    expect(renderBanner(r)).toContain('c2');
    const html = renderClaims(r);
    expect(html).toContain('No claim identified.');
    expect(html).not.toContain('data-selected');
    expect(html).not.toContain('Claim the loop worked on');
  });

  it('omits the Selected claim fact when runtime is null', () => {
    const r = record({ runtime: null });
    expect(() => renderBanner(r)).not.toThrow();
    expect(() => renderClaims(r)).not.toThrow();
    expect(renderBanner(r)).not.toContain('Selected claim');
    expect(renderClaims(r)).not.toContain('data-selected');
  });
});
