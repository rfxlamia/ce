import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderFindingsDraft } from './findings.js';
import { writeSample } from './samples.js';

const FAKE_KEY = 'fake-gateway-key-0123456789';

describe('renderFindingsDraft', () => {
  const doc = renderFindingsDraft({
    models: null,
    primitives: null,
    latency: null,
    mixedState: null,
    runDate: '2026-01-01T00:00:00.000Z',
    sdkVersion: '0.7.0',
    nodeVersion: 'v22.12.0',
    samplesDir: 'spike/jev-vercel/samples/x',
  });

  it('has the six sections in order', () => {
    const titles = ['## Run information', '## Primitive compatibility', '## Image requests', '## Latency', '## Error shapes', '## Conclusion'];
    const idx = titles.map((t) => doc.indexOf(t));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });

  it('leaves the decision to the maintainer and marks absent checks not determined', () => {
    expect(doc).toContain('Go / No-Go: TODO (maintainer)');
    expect(doc).toContain('not determined');
  });
});

describe('writeSample', () => {
  it('throws before writing when the sample contains the key, naming only the variable', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spike-'));
    const env = { AI_GATEWAY_API_KEY: FAKE_KEY };
    expect(() => writeSample(dir, 'leak', { text: `x ${FAKE_KEY}` }, env)).toThrow(/AI_GATEWAY_API_KEY/);
    expect(readdirSync(dir)).toEqual([]);
    try {
      writeSample(dir, 'leak', { text: FAKE_KEY }, env);
    } catch (e) {
      expect(String(e)).not.toContain(FAKE_KEY);
    }
  });

  it('writes a clean sample', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spike-'));
    writeSample(dir, 'ok', { a: 1 }, { AI_GATEWAY_API_KEY: FAKE_KEY });
    expect(readdirSync(dir)).toEqual(['ok.json']);
  });
});
