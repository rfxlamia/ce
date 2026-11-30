import { describe, expect, it } from 'vitest';
import { assertNoSecret, sanitize, SECRET_ENV_VARS } from './sanitize.js';

const FAKE = 'fake-gw-key-123';
const env = { AI_GATEWAY_API_KEY: FAKE };

describe('SECRET_ENV_VARS', () => {
  it('lists AI_GATEWAY_API_KEY', () => {
    expect(SECRET_ENV_VARS).toContain('AI_GATEWAY_API_KEY');
  });
});

describe('assertNoSecret', () => {
  it('throws naming the variable, never the value, when the key appears', () => {
    expect(() => assertNoSecret(`header: Bearer ${FAKE}`, env)).toThrow(/AI_GATEWAY_API_KEY/);
    let message = '';
    try {
      assertNoSecret(`x ${FAKE} y`, env);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('AI_GATEWAY_API_KEY');
    expect(message).not.toContain(FAKE);
  });

  it('detects the JSON-escaped form of the key', () => {
    const tricky = 'fake"key\\123';
    const serialized = JSON.stringify({ k: tricky });
    expect(() => assertNoSecret(serialized, { AI_GATEWAY_API_KEY: tricky })).toThrow(/AI_GATEWAY_API_KEY/);
  });

  it('passes when the key does not appear', () => {
    expect(() => assertNoSecret('nothing secret here', env)).not.toThrow();
  });

  it('passes when the variable is unset or empty', () => {
    expect(() => assertNoSecret('anything', {})).not.toThrow();
    expect(() => assertNoSecret('anything', { AI_GATEWAY_API_KEY: '' })).not.toThrow();
  });
});

describe('sanitize', () => {
  it('redacts the key value and Bearer tokens in a string body', () => {
    const out = sanitize(`bad key ${FAKE}; Authorization: Bearer abc.def`, env);
    expect(out).not.toContain(FAKE);
    expect(out).not.toContain('abc.def');
    expect(out).toContain('[redacted]');
  });

  it('redacts inside parsed JSON bodies', () => {
    const out = sanitize({ error: { message: `key ${FAKE} invalid`, type: 'auth' } }, env);
    expect(out).not.toContain(FAKE);
    expect(out).toContain('"type":"auth"');
  });

  it('output passes assertNoSecret', () => {
    expect(() => assertNoSecret(sanitize({ m: FAKE }, env), env)).not.toThrow();
  });
});
