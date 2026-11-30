// Keeps AI_GATEWAY_API_KEY out of anything written to disk (R2.5, R2.6).
// Never prints or returns the credential value. Request headers are never serialized.

export const SECRET_ENV_VARS = ['AI_GATEWAY_API_KEY'] as const;

export type SecretEnv = Record<string, string | undefined>;

function serialize(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    const s = JSON.stringify(value, (_k, v) =>
      v instanceof Error ? { name: v.name, message: v.message } : v,
    );
    return s ?? String(value);
  } catch {
    return String(value);
  }
}

/** Both the raw secret and its JSON-escaped form, for matching inside serialized text. */
function forms(secret: string): string[] {
  return [secret, JSON.stringify(secret).slice(1, -1)];
}

/**
 * Sanitizes an HTTP error body (string or parsed JSON) to text that is safe to store.
 * Replaces the current secret value and any `Bearer <token>` string with `[redacted]`.
 * Only the body is accepted; request headers must never be passed in.
 */
export function sanitize(body: unknown, env: SecretEnv = process.env): string {
  let text = serialize(body);
  for (const name of SECRET_ENV_VARS) {
    const secret = env[name];
    if (!secret) continue;
    for (const form of forms(secret)) text = text.split(form).join('[redacted]');
  }
  return text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]');
}

/**
 * Throws if the serialized sample contains the current value of a secret variable.
 * Empty or unset variables are ignored. The error names the variable, never the value.
 */
export function assertNoSecret(serialized: string, env: SecretEnv = process.env): void {
  for (const name of SECRET_ENV_VARS) {
    const secret = env[name];
    if (!secret) continue;
    if (forms(secret).some((f) => serialized.includes(f))) {
      throw new Error(`Credential leak detected: value of ${name} found in output`);
    }
  }
}
