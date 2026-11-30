import type { LatencyCheckResult } from '../checks/latency.js';
import type { ImageAttempt, ImageCheckReport } from '../checks/mixed-state.js';
import type { ModelsCheckResult } from '../checks/models.js';
import type { PrimitiveCheckResult, PrimitiveSample } from '../checks/primitives.js';

export const DEFAULT_FINDINGS_PATH = 'docs/journal/v0.0/spike-jev-vercel.md';
export const NOT_DETERMINED = 'not determined';
export const NOT_TESTED = 'not tested';

/** A check that threw or was skipped is passed as null and rendered as `not determined`. */
export interface FindingsInput {
  models: ModelsCheckResult | null;
  primitives: PrimitiveCheckResult | null;
  latency: LatencyCheckResult | null;
  mixedState: ImageCheckReport | null;
  /** Sanitized cause per check that did not produce a result. */
  notRunReasons?: { models?: string; primitives?: string; latency?: string; mixedState?: string };
  runDate: string;
  sdkVersion: string;
  nodeVersion: string;
  samplesDir: string;
}

const cell = (v: unknown): string => String(v).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const ms = (n: number): string => (Number.isFinite(n) ? `${Math.round(n)} ms` : NOT_DETERMINED);
const code = (v: unknown): string => '`' + cell(v) + '`';

function absent(what: string, reason: string | undefined): string[] {
  return [`${what}: ${NOT_DETERMINED}. Check did not produce a result${reason ? ` (${cell(reason)})` : ''}.`, ''];
}

function runInformation(i: FindingsInput): string[] {
  const out = [
    '## Run information',
    '',
    `- Run start: ${i.runDate}`,
    `- Samples directory: \`${i.samplesDir}\` (git-ignored)`,
    `- SDK version: \`@typesafe-ai/sdk\` ${i.sdkVersion}`,
    `- Node.js version: ${i.nodeVersion}`,
    `- Requested model: ${i.primitives ? code(i.primitives.requestedModel) : NOT_DETERMINED}`,
    `- Network location and time of day: ${NOT_DETERMINED} (not recorded by the harness)`,
    '',
    '### Models listing (`GET /typesafe/v1/models`)',
    '',
  ];
  if (!i.models) return [...out, ...absent('Models listing', i.notRunReasons?.models)];
  const m = i.models;
  out.push(`- HTTP status: ${m.status === 0 ? NOT_DETERMINED : m.status}`);
  if (m.error !== undefined) out.push(`- Error: ${code(m.error.slice(0, 400))}`);
  out.push(
    `- Jev model listed: ${m.error !== undefined ? NOT_DETERMINED : m.jevModelPresent}`,
    `- Listed ids: ${m.error !== undefined ? NOT_DETERMINED : m.modelIds.length ? m.modelIds.map(code).join(', ') : 'none'}`,
    `- Any id with a date suffix: ${m.error !== undefined ? NOT_DETERMINED : m.hasDateSuffix}`,
    '',
  );
  return out;
}

function primitiveRow(s: PrimitiveSample): string {
  const outcome = s.outcome === 'ok' ? 'ok' : `failed (${[s.httpStatus !== undefined ? `HTTP ${s.httpStatus}` : null, s.errorClass].filter(Boolean).join(', ') || NOT_DETERMINED})`;
  return `| ${s.kind} | ${outcome} | ${ms(s.latencyMs)} | ${s.outcome === 'ok' ? s.matchesSdkTypes : NOT_DETERMINED} | ${s.returnedModelId ? code(s.returnedModelId) : 'none'} | ${code(s.requestUrl)} |`;
}

function primitivesSection(i: FindingsInput): string[] {
  const out = ['## Primitive compatibility', ''];
  if (!i.primitives) return [...out, ...absent('Primitive compatibility', i.notRunReasons?.primitives)];
  const p = i.primitives;
  out.push(
    'One `choice`, one `noul` and one `score` probe through the SDK transport on a synthetic state.',
    '',
    '| Request | Outcome | Latency | Matches SDK types | Returned model id | Request URL |',
    '| --- | --- | --- | --- | --- | --- |',
    ...p.samples.map(primitiveRow),
    '',
  );
  const mismatches = p.samples.filter((s) => s.typeMismatches.length > 0);
  out.push(
    mismatches.length === 0
      ? 'Type differences: none observed in successful answers.'
      : 'Type differences:',
    ...mismatches.flatMap((s) => s.typeMismatches.map((t) => `- ${s.kind}: ${cell(t)}`)),
    '',
    '### baseURL forms',
    '',
    '| baseURL | Verdict | Expected URL | Observed URLs |',
    '| --- | --- | --- | --- |',
    ...p.baseUrlForms.map((f) => `| ${code(f.baseURL)} | ${f.verdict} | ${code(f.expectedUrl)} | ${f.observedUrls.length ? f.observedUrls.map(code).join(', ') : NOT_DETERMINED} |`),
    '',
  );
  if (p.baseUrlForms.length < 2) out.push(`Alternate baseURL form: ${NOT_TESTED}.`, '');
  out.push(`**Status:** TODO (maintainer): set \`confirmed\`, \`confirmed with differences\` or \`not confirmed\`.`, '');
  return out;
}

function attemptRow(label: string, a: ImageAttempt, modelId: string): string {
  const outcome = a.outcome === 'ok' ? `ok${a.httpStatus !== undefined ? ` (HTTP ${a.httpStatus})` : ''}` : `failed${a.httpStatus !== undefined ? ` (HTTP ${a.httpStatus})` : ''}`;
  return `| ${label} | ${outcome} | ${code(modelId)} | ${a.errorMessage ? code(a.errorMessage.slice(0, 400)) : 'none'} |`;
}

function imageSection(i: FindingsInput): string[] {
  const out = ['## Image requests', ''];
  const r = i.mixedState;
  if (!r) return [...out, ...absent('Image requests', i.notRunReasons?.mixedState)];
  if (r.status === 'not-run') return [...out, `Image requests: ${NOT_TESTED}. ${cell(r.notRunReason ?? '')}`, ''];
  out.push(
    `Fixture: \`${r.fixturePath.split('/').slice(-2).join('/')}\`. Model requested: ${code(r.modelRequested)}. JSON transport request URL: ${code(r.requestUrl)}.`,
    '',
    '| Request | Outcome | Returned model id | Error |',
    '| --- | --- | --- | --- |',
    attemptRow('JSON transport, image `noul`', r.jsonTransport.noul, r.returnedModelIds.noul),
    attemptRow('JSON transport, image `box`', r.jsonTransport.box, r.returnedModelIds.box),
    attemptRow('SDK multipart upload', r.sdkMultipart, r.returnedModelIds.sdkMultipart),
    '',
    `- Transport for image requests: ${NOT_DETERMINED} until the maintainer reads the table above.`,
    `- Image size: ${r.sizeLimit.note}`,
    `- Observed max side: ${r.observedMaxSide}. Oversize probe: ${r.sizeLimit.oversizeProbe}.`,
    `- CE limit \`JEV_IMAGE_MAX_SIDE\`: ${r.sizeLimit.ceMaxSide}. Fixture within limit: ${r.sizeLimit.fixtureWithinCeLimit}.`,
    `- Box usable for the report highlight (structure only): ${r.boxUsableForHighlight}.`,
    `- Box coordinates: ${r.box.coordinates ? code(JSON.stringify(r.box.coordinates)) : NOT_DETERMINED}.`,
    `- Box encloses the subject: ${NOT_DETERMINED} (${r.boxEnclosesSubject}, needs a human look at the saved screenshot). ${cell(r.boxNote)}`,
    '',
  );
  return out;
}

function latencySection(i: FindingsInput): string[] {
  const out = ['## Latency', ''];
  const l = i.latency;
  if (!l) return [...out, ...absent('Latency', i.notRunReasons?.latency)];
  out.push(
    `${l.sampleSize} sequential \`next_action\`-shaped text requests (one \`choice\`, ${l.optionCount} options, model ${code(l.modelRequested)}, no retries). Percentiles use nearest rank over successful samples, as in \`${l.openrouterReference.source}\`.`,
    '',
    '| | Vercel | OpenRouter run 1 | OpenRouter run 2 |',
    '| --- | --- | --- | --- |',
    `| p50 | ${ms(l.p50Ms)} | ${l.openrouterReference.run1.p50Ms} ms | ${l.openrouterReference.run2.p50Ms} ms |`,
    `| p95 | ${ms(l.p95Ms)} | ${l.openrouterReference.run1.p95Ms} ms | ${l.openrouterReference.run2.p95Ms} ms |`,
    '',
    `- Successes: ${l.successes}. Failures: ${l.failures}. Min: ${ms(l.minMs)}. Max: ${ms(l.maxMs)}.`,
    `- p95 difference to OpenRouter run 2: ${Number.isFinite(l.p95DeltaMs) ? `${Math.round(l.p95DeltaMs)} ms` : NOT_DETERMINED}.`,
    '',
  );
  return out;
}

function errorShapesSection(i: FindingsInput): string[] {
  const out = ['## Error shapes', ''];
  const rows: string[] = [];
  for (const s of i.primitives?.samples ?? []) {
    if (s.outcome === 'error') rows.push(`| primitive ${s.kind} | ${s.httpStatus ?? NOT_DETERMINED} | ${s.errorShapeKind ?? NOT_DETERMINED} | ${code((s.errorMessage ?? '').slice(0, 300))} |`);
  }
  for (const s of i.primitives?.alternateSamples ?? []) {
    if (s.outcome === 'error') rows.push(`| alternate baseURL ${s.kind} | ${s.httpStatus ?? NOT_DETERMINED} | ${s.errorShapeKind ?? NOT_DETERMINED} | ${code((s.errorMessage ?? '').slice(0, 300))} |`);
  }
  for (const f of i.latency?.failureDetails ?? []) {
    rows.push(`| latency sample ${f.sampleIndex} | ${f.httpStatus ?? NOT_DETERMINED} | ${NOT_DETERMINED} | ${code(f.errorMessage.slice(0, 300))} |`);
  }
  if (i.models?.error !== undefined) rows.push(`| models listing | ${i.models.status || NOT_DETERMINED} | ${NOT_DETERMINED} | ${code(i.models.error.slice(0, 300))} |`);
  const r = i.mixedState;
  if (r && r.status === 'ran') {
    const imgs: [string, ImageAttempt][] = [['image noul (JSON)', r.jsonTransport.noul], ['image box (JSON)', r.jsonTransport.box], ['image (SDK multipart)', r.sdkMultipart]];
    for (const [label, a] of imgs) if (a.outcome === 'error') rows.push(`| ${label} | ${a.httpStatus ?? NOT_DETERMINED} | ${NOT_DETERMINED} | ${code((a.errorMessage ?? '').slice(0, 300))} |`);
  }
  if (rows.length === 0) {
    out.push(`No failure was observed, so the error body shape is ${NOT_DETERMINED}. Error categories (authentication, rate limit, insufficient credits, unknown model): ${NOT_TESTED}.`, '');
    return out;
  }
  out.push(
    'Shapes: `typesafe` is `{message, error_type}`, `gateway` is `{error: {message, type}}`. `not determined` means the body was not available to classify.',
    '',
    '| Source | HTTP status | Shape | Sanitized text |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    `Error categories not triggered by this run (authentication, rate limit, insufficient credits, unknown model): ${NOT_TESTED}.`,
    '',
  );
  return out;
}

function conclusionSection(): string[] {
  return [
    '## Conclusion',
    '',
    '**Go / No-Go: TODO (maintainer). Replace this line with `Go` or `No-Go`.**',
    '',
    '_This draft was generated by `spike/jev-vercel/run.ts`. The harness does not decide._',
    '',
    '- Pinned_Model and reason: TODO (maintainer)',
    '- Transport for image requests and evidence: TODO (maintainer)',
    '- Confirmed baseURL form: TODO (maintainer)',
    '- Open items (any capability marked `not determined` above): TODO (maintainer)',
    '- Reasons, if No-Go: TODO (maintainer)',
    '',
  ];
}

/** Renders the draft findings document. Pure: no I/O. */
export function renderFindingsDraft(i: FindingsInput): string {
  return [
    '# Spike findings: Jev via Vercel AI Gateway',
    '',
    'Findings for GitHub issue #90. Every statement below comes from the sample files of one harness run. Anything a sample does not show is marked `not determined` or `not tested`.',
    '',
    ...runInformation(i),
    ...primitivesSection(i),
    ...imageSection(i),
    ...latencySection(i),
    ...errorShapesSection(i),
    ...conclusionSection(),
  ].join('\n');
}
