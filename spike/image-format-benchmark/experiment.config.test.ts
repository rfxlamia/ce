/**
 * The committed experiment.json against the human-approved matrix (Gate 1 record in design.md).
 * Reads the real source files and checks their SHA-256 values. No network, no key.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PINNED_MODELS } from '../../packages/ce/src/jev/gateway.js';
import { buildSchedule, cellsOf, loadExperiment, plannedMainRequests, repoPath } from './run.js';

const CONFIG = join(repoPath('docs/journal/v0.0/samples/issue-91-image-export'), 'experiment.json');

const APPROVED = {
  P1: { claim: 'the theme dropdown is fully visible inside the settings modal', truth: 'expected_reached', source: 'S1', variants: ['A', 'A_prime', 'B', 'C'] },
  N1: { claim: 'the settings modal shows the current theme as Dark', truth: 'expected_not_reached', source: 'S1', variants: ['A', 'A_prime', 'B', 'C'] },
  P2: { claim: 'the settings modal is open and shows both a theme selector and a language selector', truth: 'expected_reached', source: 'S2', variants: ['A', 'A_prime', 'B', 'C'] },
  N2: { claim: 'the language dropdown is fully visible inside the settings modal', truth: 'expected_not_reached', source: 'S2', variants: ['A', 'A_prime', 'B', 'C'] },
  K1: { claim: 'the page shows the Increment button and a counter with the value 0', truth: 'expected_reached', source: 'K1', variants: ['Control', 'A_identity'] },
} as const;

const HASHES = {
  S1: 'df0182819653ad1846eb28eb8a131497bf708839963165c1207e69cf30d18f4a',
  S2: '159890cba94627baa634c5bd84a898f58be56f351bd65aae3909dfb136364595',
  K1: '0021e967f230040b9b6f2be53012023957786b4619f331caecd31fdd679be417',
} as const;

describe('committed experiment.json', () => {
  const { config, sources } = loadExperiment(CONFIG);

  it('matches the approved cases, claims, labels and variants exactly', () => {
    expect(config.cases.map((c) => c.id)).toEqual(['P1', 'N1', 'P2', 'N2', 'K1']);
    for (const c of config.cases) {
      const a = APPROVED[c.id as keyof typeof APPROVED];
      expect({ claim: c.claim, truth: c.groundTruth, source: c.source, variants: c.variants }).toEqual({ claim: a.claim, truth: a.truth, source: a.source, variants: [...a.variants] });
    }
    expect(config.cases.filter((c) => c.kind === 'tall').map((c) => c.id)).toEqual(['P1', 'N1', 'P2', 'N2']);
    expect(config.cases.find((c) => c.kind === 'control')?.id).toBe('K1');
  });

  it('pins the approved source hashes and reads files that match them', () => {
    expect(Object.fromEntries(Object.entries(config.sources).map(([id, s]) => [id, s.sha256]))).toEqual(HASHES);
    expect([...sources.keys()].sort()).toEqual(['K1', 'S1', 'S2']);
  });

  it('plans 160 core + 20 control + 5 preflight = 185 attempts, which is the cap', () => {
    const core = config.cases.filter((c) => c.kind === 'tall').reduce((s, c) => s + c.variants.length * config.samplesPerCell, 0);
    const control = config.cases.filter((c) => c.kind === 'control').reduce((s, c) => s + c.variants.length * config.samplesPerCell, 0);
    expect({ core, control, preflight: config.preflight.length }).toEqual({ core: 160, control: 20, preflight: 5 });
    expect(plannedMainRequests(config) + config.preflight.length).toBe(185);
    expect(config.requestCap).toBe(185);
    expect(config.samplesPerCell).toBe(10);
  });

  it('uses the production provider and pinned model, and JPEG quality 0.92', () => {
    expect(config.provider).toBe('openrouter');
    expect(config.model).toBe(PINNED_MODELS.openrouter);
    expect(config.jpegQuality).toBe(0.92);
  });

  it('schedules every cell exactly 10 times, deterministically', () => {
    const schedule = buildSchedule(cellsOf(config), config.samplesPerCell, config.seed);
    expect(schedule).toHaveLength(180);
    const counts = new Map<string, number>();
    for (const s of schedule) counts.set(`${s.caseId}|${s.variant}`, (counts.get(`${s.caseId}|${s.variant}`) ?? 0) + 1);
    expect([...counts.values()].every((n) => n === 10)).toBe(true);
    expect(counts.size).toBe(18);
    expect(buildSchedule(cellsOf(config), config.samplesPerCell, config.seed)).toEqual(schedule);
  });

  it('keeps the preflight inside the planned cells', () => {
    expect(config.preflight).toEqual([
      { case: 'P1', variant: 'A' }, { case: 'P1', variant: 'A_prime' }, { case: 'P1', variant: 'B' }, { case: 'P1', variant: 'C' }, { case: 'K1', variant: 'Control' },
    ]);
  });
});
