import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';

/** Default .env location: the repo-root .env (lib -> jev-vercel -> spike -> root). Git-ignored. */
export const DEFAULT_ENV_PATH = fileURLToPath(new URL('../../../.env', import.meta.url));

export interface EnvDeps {
  /** Path to the dotenv file. Injectable so tests never touch the real .env. */
  envPath?: string;
  /** Target environment. Defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Exit function. Defaults to process.exit. */
  exit?: (code: number) => never;
  /** Message sink. Defaults to console.error. Receives variable names only, never values. */
  log?: (message: string) => void;
}

export interface EnvStatus {
  gatewayKeyPresent: true;
}

/**
 * Load .env without overriding variables already set, then require AI_GATEWAY_API_KEY.
 * A missing .env file is not an error. When the key is unset or blank, logs the variable
 * name only (never a value), sends no request, and exits with code 1.
 * The key itself is never returned; callers read it from the environment and pass it
 * to the clients as an argument.
 */
export function loadEnv(deps: EnvDeps = {}): EnvStatus {
  const env = deps.env ?? process.env;
  const exit = deps.exit ?? ((code: number): never => process.exit(code));
  const log = deps.log ?? ((m: string) => console.error(m));

  // dotenv returns { error } for a missing file instead of throwing.
  loadDotenv({
    path: deps.envPath ?? DEFAULT_ENV_PATH,
    processEnv: env as Record<string, string>,
    override: false,
    quiet: true,
  });

  const value = env.AI_GATEWAY_API_KEY;
  if (typeof value !== 'string' || value.trim() === '') {
    log('AI_GATEWAY_API_KEY is not set (checked process environment and .env). No request was sent.');
    return exit(1);
  }
  return { gatewayKeyPresent: true };
}
