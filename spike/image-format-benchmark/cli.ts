/**
 * Issue #91 image-format experiment. Run from the repository root:
 *
 *   npx tsx spike/image-format-benchmark/cli.ts <capture|generate|inspect|check-approval|run|analyze> [options]
 *
 *   capture  --dist <built demo app dir> --out <dir>
 *   generate --config <experiment.json>
 *   inspect  --config <experiment.json>
 *   run      --config <experiment.json> --dry-run
 *   check-approval --config <experiment.json> --approval <gate2-approval.json>   (offline review of the file)
 *   run      --config <experiment.json> --approval <gate2-approval.json> [--allow-ci]   (live, needs Gate 2)
 *   analyze  --samples <samples.jsonl>
 *
 * Only `run` without `--dry-run` sends real requests, and only after the CI check, the Gate 2
 * approval file and the key check. Every other mode needs no key and no network.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { JEV_IMAGE_MAX_SIDE } from '../../packages/ce/src/jev/limits.js';
import type { PlaywrightPage } from '../../packages/ce/src/runtime/playwright-types.js';
import { analyze, parseSamples, renderReport } from './analyze.js';
import { capture } from './capture.js';
import { decodePng, inspectImage, sha256Hex } from './inspect.js';
import {
  Budget, approvalProblems, dryRunFetch, guardedFetch, loadExperiment, parseApproval, planLive, probeSender, runExperiment, syntheticApproval, variantFile,
  type ExperimentConfig, type ImageStore,
} from './run.js';
import {
  ENCODER_SETTINGS, makeControlVariants, makeTallVariants, rgbOf, verifyControlVariants, verifyTallVariants,
  type VariantId,
} from './variants.js';

interface Args { command: string; flags: Map<string, string | true> }

function parseArgs(argv: string[]): Args {
  const [command = '', ...rest] = argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith('--')) continue;
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) { flags.set(a.slice(2), next); i++; } else flags.set(a.slice(2), true);
  }
  return { command, flags };
}

const flag = (a: Args, name: string): string | undefined => {
  const v = a.flags.get(name);
  return typeof v === 'string' ? v : undefined;
};

function need(a: Args, name: string): string {
  const v = flag(a, name);
  if (v === undefined) throw new Error(`--${name} is required`);
  return resolve(v);
}

const stamp = (): string => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

interface BrowserLike {
  version(): string;
  newPage(): Promise<unknown>;
  close(): Promise<void>;
}

async function withBrowser<T>(fn: (open: () => Promise<PlaywrightPage>, versions: { chromium: string; playwright: string }) => Promise<T>): Promise<T> {
  const specifier = 'playwright';
  const { chromium } = (await import(specifier)) as { chromium: { launch(o: { headless: boolean }): Promise<BrowserLike> } };
  const browser = await chromium.launch({ headless: true });
  const require = createRequire(import.meta.url);
  let playwright = 'unknown';
  try { playwright = (require('playwright/package.json') as { version: string }).version; } catch { /* version stays unknown */ }
  try {
    return await fn(async () => (await browser.newPage()) as PlaywrightPage, { chromium: browser.version(), playwright });
  } finally {
    await browser.close();
  }
}

function variantsDir(expDir: string): string { return join(expDir, 'variants'); }

async function generate(config: ExperimentConfig, sources: Map<string, Uint8Array>, expDir: string): Promise<number> {
  const dir = variantsDir(expDir);
  mkdirSync(dir, { recursive: true });
  const problems: string[] = [];
  const manifest: Array<{ case: string; variant: VariantId; file: string; sha256: string; bytes: number }> = [];
  const versions = await withBrowser(async (open, v) => {
    for (const c of config.cases) {
      const source = sources.get(c.source)!;
      let files: Partial<Record<VariantId, Uint8Array>>;
      if (c.kind === 'tall') {
        const t = await makeTallVariants(source, open, { jpegQuality: config.jpegQuality });
        problems.push(...verifyTallVariants(source, t).map((p) => `${c.id}: ${p}`));
        files = { A: t.A, A_prime: t.A_prime, B: t.B, C: t.C };
      } else {
        const k = await makeControlVariants(source, open);
        problems.push(...verifyControlVariants(source, k).map((p) => `${c.id}: ${p}`));
        files = { Control: k.Control, A_identity: k.A_identity };
      }
      for (const variant of c.variants) {
        const bytes = files[variant];
        if (bytes === undefined) { problems.push(`${c.id}: variant ${variant} cannot be made for a ${c.kind} case`); continue; }
        const file = variantFile(c.id, variant);
        writeFileSync(join(dir, file), bytes);
        manifest.push({ case: c.id, variant, file, sha256: sha256Hex(bytes), bytes: bytes.length });
      }
    }
    return v;
  });
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ chromiumVersion: versions.chromium, playwrightVersion: versions.playwright, jpegQuality: config.jpegQuality, encoder: ENCODER_SETTINGS, variants: manifest }, null, 2));
  for (const m of manifest) console.log(`${m.file}  ${m.bytes} bytes  ${m.sha256}`);
  if (problems.length > 0) { console.error(`PROBLEMS:\n${problems.map((p) => `  ${p}`).join('\n')}`); return 1; }
  console.log(`generated ${manifest.length} variant files in ${dir}; dimensions and RGB equality verified`);
  return 0;
}

function loadImages(config: ExperimentConfig, sources: Map<string, Uint8Array>, expDir: string): ImageStore {
  const dir = variantsDir(expDir);
  const store = new Map<string, Uint8Array>();
  for (const c of config.cases) {
    for (const v of c.variants) {
      const file = join(dir, variantFile(c.id, v));
      if (!existsSync(file)) throw new Error(`${file} is missing; run generate first`);
      const bytes = new Uint8Array(readFileSync(file));
      if (v === 'Control' && sha256Hex(bytes) !== sha256Hex(sources.get(c.source)!)) throw new Error(`Control for ${c.id} differs from its source`);
      store.set(`${c.id}|${v}`, bytes);
    }
  }
  return (caseId, variant) => store.get(`${caseId}|${variant}`) ?? (() => { throw new Error(`no image for ${caseId} ${variant}`); })();
}

function inspectAll(config: ExperimentConfig, sources: Map<string, Uint8Array>, expDir: string): number {
  const images = loadImages(config, sources, expDir);
  const out: Record<string, unknown> = { limit: JEV_IMAGE_MAX_SIDE, sources: {}, variants: {}, checks: [] as string[] };
  const checks: string[] = [];
  for (const [id, bytes] of sources) {
    const info = inspectImage(bytes);
    (out['sources'] as Record<string, unknown>)[id] = { ...info, productionPath: info.format !== 'unknown' && Math.max(info.format === 'png' ? info.width : 0, info.format === 'png' ? info.height : 0) > JEV_IMAGE_MAX_SIDE ? 'resize (canvas export)' : 'original bytes, no resize' };
  }
  for (const c of config.cases) {
    for (const v of c.variants) (out['variants'] as Record<string, unknown>)[`${c.id}-${v}`] = inspectImage(images(c.id, v));
    if (c.kind === 'tall') {
      try {
        const [a, ap, b] = (['A', 'A_prime', 'B'] as const).map((v) => rgbOf(decodePng(images(c.id, v))));
        checks.push(`${c.id}: RGB(A) == RGB(A_prime): ${Buffer.from(a!).equals(Buffer.from(ap!))}; RGB(A_prime) == RGB(B): ${Buffer.from(ap!).equals(Buffer.from(b!))}`);
      } catch (error) { checks.push(`${c.id}: RGB equality check failed: ${String(error)}`); }
    }
  }
  out['checks'] = checks;
  const dir = join(expDir, 'inspection');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'inspection.json'), JSON.stringify(out, null, 2));
  const rows = ['| Image | format | WxH | color type | bit depth | alpha min/max (below 255) | chunks | bytes | sha256 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'];
  const row = (name: string, info: ReturnType<typeof inspectImage>): string => {
    if (info.format === 'png') return `| ${name} | png | ${info.width}x${info.height} | ${info.colorType} | ${info.bitDepth} | ${info.alpha ? `${info.alpha.min}/${info.alpha.max} (${info.alpha.below255})` : 'no alpha channel'} | ${info.chunks.join(',')} | ${info.fileBytes} | ${info.sha256} |`;
    if (info.format === 'jpeg') return `| ${name} | jpeg | ${info.width}x${info.height} | ${info.components} components | ${info.precision} | no alpha channel | SOI ${info.hasSoi}, EOI ${info.hasEoi} | ${info.fileBytes} | ${info.sha256} |`;
    return `| ${name} | unknown | | | | | | ${info.fileBytes} | ${info.sha256} |`;
  };
  for (const [id, bytes] of sources) rows.push(row(`source ${id}`, inspectImage(bytes)));
  for (const c of config.cases) for (const v of c.variants) rows.push(row(`${c.id}-${v}`, inspectImage(images(c.id, v))));
  writeFileSync(join(dir, 'inspection.md'), `# Input inspection\n\nRead from bytes. Extensions and MIME types are not used.\n\n${rows.join('\n')}\n\n${checks.map((c) => `- ${c}`).join('\n')}\n`);
  console.log(rows.join('\n'));
  for (const c of checks) console.log(c);
  return checks.every((c) => !c.includes('false') && !c.includes('failed')) ? 0 : 1;
}

async function run(args: Args): Promise<number> {
  const configPath = need(args, 'config');
  const expDir = dirname(configPath);
  const { config, sources, configSha256 } = loadExperiment(configPath);
  const images = loadImages(config, sources, expDir);
  const manifestPath = join(variantsDir(expDir), 'manifest.json');
  const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>) : null;
  const dry = args.flags.has('dry-run');
  let budget: Budget;
  let send: ReturnType<typeof probeSender>;
  let secrets: string[] = [];
  let header: Record<string, unknown>;
  let outFile: string;
  if (dry) {
    const approval = syntheticApproval(config.requestCap);
    budget = new Budget(approval, approval.pricing);
    send = probeSender({ provider: config.provider, apiKey: 'dry-run', model: config.model, fetch: guardedFetch(budget, dryRunFetch()) });
    header = { configSha256, variantManifest: manifest, approval: { synthetic: true } };
    outFile = join(expDir, 'dry-run', stamp(), 'samples.jsonl');
  } else {
    const plan = planLive({ env: process.env, allowCi: args.flags.has('allow-ci'), provider: config.provider, approvalPath: flag(args, 'approval'), requestCap: config.requestCap });
    if (!plan.ok) { console.error(plan.message); return plan.exitCode; }
    const { approval, apiKey } = plan;
    budget = new Budget({ maxRequests: approval.maxRequests, maxTotalCostUsd: approval.maxTotalCostUsd, maxRequestCostUsd: approval.maxRequestCostUsd }, approval.pricing);
    send = probeSender({ provider: config.provider, apiKey, model: config.model, fetch: guardedFetch(budget, (input, init) => fetch(input, init)) });
    secrets = [apiKey];
    header = { configSha256, variantManifest: manifest, approval: { approvedBy: approval.approvedBy, approvedAt: approval.approvedAt, pricingSource: approval.pricing.source, pricingReadOn: approval.pricing.readOn, unverifiedCharges: approval.pricing.unverifiedCharges, providerKeyLimitUsd: approval.providerKeyLimitUsd } };
    outFile = join(expDir, 'runs', `${stamp()}-live`, 'samples.jsonl');
  }
  console.log(`${dry ? 'DRY-RUN (synthetic, no key, no network)' : 'LIVE'}: planned ${config.cases.reduce((s, c) => s + c.variants.length * config.samplesPerCell, 0)} main + ${config.preflight.length} preflight, cap ${budget.limits.maxRequests}`);
  const summary = await runExperiment({ config, mode: dry ? 'dry-run' : 'live', images, send, budget, outFile, secrets, header });
  console.log(JSON.stringify({ outFile, ...summary }, null, 2));
  const text = readFileSync(outFile, 'utf8');
  const analysis = analyze(text);
  writeFileSync(join(dirname(outFile), 'analysis.json'), JSON.stringify(analysis, null, 2));
  writeFileSync(join(dirname(outFile), 'report.md'), renderReport(analysis));
  return summary.stopReason === undefined ? 0 : 1;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  switch (args.command) {
    case 'capture': {
      const results = await capture(need(args, 'dist'), need(args, 'out'));
      for (const r of results) console.log(`${r.id}  ${r.width}x${r.height}  colorType=${String(r.colorType)}  ${r.sha256}  ${r.path}`);
      return 0;
    }
    case 'generate': {
      const configPath = need(args, 'config');
      const { config, sources } = loadExperiment(configPath);
      return generate(config, sources, dirname(configPath));
    }
    case 'inspect': {
      const configPath = need(args, 'config');
      const { config, sources } = loadExperiment(configPath);
      return inspectAll(config, sources, dirname(configPath));
    }
    case 'check-approval': {
      const { config } = loadExperiment(need(args, 'config'));
      let approval;
      try {
        approval = parseApproval(readFileSync(need(args, 'approval'), 'utf8'));
      } catch (error) {
        console.error(`approval file is not valid: ${error instanceof Error ? error.message : String(error)}`);
        return 2;
      }
      const { errors, warnings } = approvalProblems(approval, config);
      console.log(JSON.stringify({ gate: approval.gate, approvedBy: approval.approvedBy, approvedAt: approval.approvedAt, maxRequests: approval.maxRequests, maxTotalCostUsd: approval.maxTotalCostUsd, maxRequestCostUsd: approval.maxRequestCostUsd, providerKeyLimitUsd: approval.providerKeyLimitUsd, pricing: approval.pricing, plannedAttempts: config.requestCap }, null, 2));
      for (const item of approval.pricing.unverifiedCharges) console.log(`UNVERIFIED (disclosed, not treated as zero): ${item}`);
      for (const w of warnings) console.log(`WARNING: ${w}`);
      for (const e of errors) console.error(`ERROR: ${e}`);
      console.log(errors.length === 0 ? 'approval file is structurally valid (prices are not verified by this check)' : 'approval file is NOT valid');
      return errors.length === 0 ? 0 : 2;
    }
    case 'run': return run(args);
    case 'analyze': {
      const samples = need(args, 'samples');
      const text = readFileSync(samples, 'utf8');
      parseSamples(text);
      const analysis = analyze(text);
      writeFileSync(join(dirname(samples), 'analysis.json'), JSON.stringify(analysis, null, 2));
      writeFileSync(join(dirname(samples), 'report.md'), renderReport(analysis));
      console.log(`wrote analysis.json and report.md next to ${samples}`);
      return 0;
    }
    default:
      console.error('usage: cli.ts <capture|generate|inspect|check-approval|run|analyze> [options]');
      return 2;
  }
}

main().then((code) => { process.exitCode = code; }, (error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
