import { describe, expect, it } from 'vitest';
import type { EffectiveConfig } from '../config/schema.js';
import { makeRedactText } from './redact-text.js';

// AC14: a configured pattern and an env secret are both removed from page text.

const TOKEN = '0123456789abcdef0123456789abcdef01234567';

describe('makeRedactText', () => {
  it('redacts a configured pattern and an env secret', () => {
    expect(TOKEN).toHaveLength(40);
    const config = { context: { redact: ['ORD-\\d{6}'] } } as EffectiveConfig;
    const env = { OPENROUTER_API_KEY: TOKEN };
    const redactText = makeRedactText(config, env);
    const result = redactText(`Order ORD-123456 placed, key ${TOKEN}.`);
    expect(result).not.toContain('ORD-123456');
    expect(result).not.toContain(TOKEN);
  });
});
