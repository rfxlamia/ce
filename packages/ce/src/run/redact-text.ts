import { compileRedactPattern } from '../config/redact-pattern.js';
import type { EffectiveConfig } from '../config/schema.js';
import { collectSecretValues } from '../config/secrets.js';
import { redact } from '../context/redact.js';

/**
 * Page-text redactor for one run. Secrets come from `env`; configured patterns
 * come from `config.context.redact`. The runtime receives this function per run
 * and does not import `context/` itself.
 */
export function makeRedactText(
  config: EffectiveConfig,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): (text: string) => string {
  const secrets = collectSecretValues(env);
  // Patterns come from validated config; compile errors are caught earlier at config load.
  const configuredPatterns = (config.context?.redact ?? []).map((item) => compileRedactPattern(item));
  return (text) => redact(text, { secrets, configuredPatterns, textKind: 'text' }).text;
}
