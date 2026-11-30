import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from './env.js';

class Exit extends Error {
  constructor(public code: number) {
    super('exit');
  }
}
const exit = (code: number): never => {
  throw new Exit(code);
};
const tmp = () => mkdtempSync(join(tmpdir(), 'spike-vercel-env-'));
const FAKE = 'fake-gw-key-123';

describe('loadEnv', () => {
  it('returns gatewayKeyPresent and never the key when set', () => {
    const s = loadEnv({ envPath: join(tmp(), 'nope'), env: { AI_GATEWAY_API_KEY: FAKE }, exit, log: () => {} });
    expect(s).toEqual({ gatewayKeyPresent: true });
  });

  it('exits 1 naming AI_GATEWAY_API_KEY, no value, when unset', () => {
    const logs: string[] = [];
    let code = -1;
    expect(() =>
      loadEnv({
        envPath: join(tmp(), 'nope'),
        env: { OPENROUTER_API_KEY: 'other-secret' },
        exit: (c) => {
          code = c;
          return exit(c);
        },
        log: (m) => logs.push(m),
      }),
    ).toThrow(Exit);
    expect(code).toBe(1);
    expect(logs.join('\n')).toContain('AI_GATEWAY_API_KEY');
    expect(logs.join('\n')).not.toContain('other-secret');
  });

  it.each(['', '   '])('exits 1 for an empty or blank key (%j)', (value) => {
    const logs: string[] = [];
    expect(() =>
      loadEnv({ envPath: join(tmp(), 'nope'), env: { AI_GATEWAY_API_KEY: value }, exit, log: (m) => logs.push(m) }),
    ).toThrow(Exit);
    expect(logs.join('\n')).toContain('AI_GATEWAY_API_KEY');
  });

  it('exits when the .env file has an empty value and the env is unset', () => {
    const p = join(tmp(), '.env');
    writeFileSync(p, 'AI_GATEWAY_API_KEY=\n');
    expect(() => loadEnv({ envPath: p, env: {}, exit, log: () => {} })).toThrow(Exit);
  });

  it('loads from file without overriding an already-set variable', () => {
    const p = join(tmp(), '.env');
    writeFileSync(p, `AI_GATEWAY_API_KEY=fromfile-${FAKE}\n`);
    const env: NodeJS.ProcessEnv = { AI_GATEWAY_API_KEY: 'preset' };
    loadEnv({ envPath: p, env, exit, log: () => {} });
    expect(env.AI_GATEWAY_API_KEY).toBe('preset');
  });

  it('reads the key from the file when unset in the environment', () => {
    const p = join(tmp(), '.env');
    writeFileSync(p, `AI_GATEWAY_API_KEY=${FAKE}\n`);
    const env: NodeJS.ProcessEnv = {};
    expect(loadEnv({ envPath: p, env, exit, log: () => {} })).toEqual({ gatewayKeyPresent: true });
    expect(env.AI_GATEWAY_API_KEY).toBe(FAKE);
  });
});
