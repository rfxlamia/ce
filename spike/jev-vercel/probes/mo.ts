// Exploratory probe: is Vercel AI Gateway model `modaic/mo` reachable and does it answer CE's question types?
// Run from spike/jev-vercel/: npx tsx probes/mo.ts. At most 8 requests. No retries.
import { choice, noul, score } from '@typesafe-ai/sdk';
import type { SystemOneRequest } from '@typesafe-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildClient, VERCEL_BASE_URL } from '../lib/client.js';
import { loadEnv } from '../lib/env.js';
import { sendRaw } from '../lib/raw.js';
import { assertNoSecret, sanitize } from '../lib/sanitize.js';

const MODEL = 'modaic/mo';
const STATE = {
  page: 'Checkout',
  elements: [
    { id: 'e1', role: 'button', name: 'Place order', enabled: true },
    { id: 'e2', role: 'link', name: 'Back to cart', enabled: true },
    { id: 'e3', role: 'textbox', name: 'Coupon code', enabled: true },
  ],
  lastAction: 'none',
};
const Q_CHOICE = 'Which element should be activated to complete the purchase?';
const Q_NOUL = 'Does the page contain a button named "Place order"?';
const Q_SCORE = 'How ready is this page for the user to finish checkout?';
const SCORE_LEVELS = [
  'Not ready: nothing actionable',
  'Partly ready: some actions available',
  'Ready: the primary action is available',
];
const CHOICES = { e1: 'Place order button', e2: 'Back to cart link', e3: 'Coupon code textbox' };

type R = Record<string, unknown>;
const isRec = (v: unknown): v is R => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isNumMap = (v: unknown) => isRec(v) && Object.values(v).every(isNum);

function diffSdk(kind: string, a: unknown): string[] {
  if (!isRec(a)) return ['(answer): expected object'];
  const out: string[] = [];
  const need = (f: string, ok: boolean, e: string) => ok || out.push(`${f}: expected ${e}`);
  if (a.type !== kind) out.push(`type: expected "${kind}", got ${JSON.stringify(a.type)}`);
  if (kind === 'noul') need('noul', isNum(a.noul), 'number');
  if (kind === 'choice') {
    need('choice', typeof a.choice === 'string', 'string');
    need('confidence', isNum(a.confidence), 'number');
    need('probabilities', isNumMap(a.probabilities), 'Record<string, number>');
  }
  if (kind === 'score') {
    need('score', isNum(a.score), 'number');
    need('confidence', isNum(a.confidence), 'number');
    need('legend', isRec(a.legend), 'Record');
    need('probabilities', isNumMap(a.probabilities), 'Record<string, number>');
  }
  return out;
}

const shapeOf = (v: unknown): unknown =>
  Array.isArray(v) ? 'array' : isRec(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shapeOf(x)])) : typeof v;

interface Rec {
  path: string;
  kind: string;
  httpStatus?: number;
  latencyMs: number;
  ok: boolean;
  modelId: string | null;
  answerShape?: unknown;
  answer?: unknown;
  matchesSdkTypes?: boolean;
  typeMismatches?: string[];
  errorType?: string;
  errorMessage?: string;
  rawBody?: unknown;
}

function errInfo(err: unknown): { status?: number; type?: string; message: string; body?: unknown } {
  const e = isRec(err) ? err : {};
  const message = err instanceof Error ? err.message : String(err);
  let body: unknown = e.body ?? e.error;
  if (body === undefined) {
    const i = message.indexOf('{');
    if (i >= 0) try { body = JSON.parse(message.slice(i)); } catch { /* ignore */ }
  }
  const b = isRec(body) ? body : {};
  const inner = isRec(b.error) ? b.error : b;
  const type = [inner.error_type, inner.type, inner.code].find((x) => typeof x === 'string') as string | undefined;
  const status = typeof e.status === 'number' ? e.status : typeof e.statusCode === 'number' ? e.statusCode : undefined;
  return { status, type, message: message.slice(0, 2000), body };
}

const records: Rec[] = [];
const ms = (t: number) => Math.round(performance.now() - t);

async function pathA(kind: 'choice' | 'noul' | 'score', name: string, q: SystemOneRequest['questions']) {
  const { client } = buildClient({ baseURL: VERCEL_BASE_URL });
  const t = performance.now();
  try {
    const res = (await client.systemOne({ model: MODEL, state: STATE, questions: q })) as unknown as R;
    const ans = isRec(res.answers) ? res.answers[name] : undefined;
    const mm = diffSdk(kind, ans);
    records.push({
      path: 'A typesafe/v1/systemone', kind, httpStatus: 200, latencyMs: ms(t), ok: true,
      modelId: typeof res.model === 'string' ? res.model : null,
      answerShape: shapeOf(ans), answer: ans, matchesSdkTypes: mm.length === 0, typeMismatches: mm,
    });
  } catch (err) {
    const i = errInfo(err);
    records.push({
      path: 'A typesafe/v1/systemone', kind, httpStatus: i.status, latencyMs: ms(t), ok: false, modelId: null,
      errorType: i.type, errorMessage: i.message, rawBody: i.body,
    });
  }
}

async function pathBOne(kind: string, qname: string, question: R) {
  const t = performance.now();
  const res = await fetch('https://ai-gateway.vercel.sh/v1/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.AI_GATEWAY_API_KEY ?? ''}` },
    body: JSON.stringify({ model: MODEL, state: STATE, questions: { [qname]: question } }),
  });
  const text = await res.text();
  let body: unknown;
  try { body = JSON.parse(text); } catch { body = sanitize(text); }
  const b = isRec(body) ? body : {};
  const ans = isRec(b.answers) ? b.answers[qname] : undefined;
  const inner = isRec(b.error) ? b.error : b;
  records.push({
    path: 'B v1/evaluate', kind, httpStatus: res.status, latencyMs: ms(t), ok: res.ok,
    modelId: typeof b.model === 'string' ? b.model : null,
    ...(res.ok ? { answerShape: shapeOf(ans), answer: ans } : {
      errorType: [inner.error_type, inner.type, inner.code].find((x) => typeof x === 'string') as string | undefined,
      errorMessage: typeof inner.message === 'string' ? inner.message : undefined,
      rawBody: body,
    }),
  });
}

async function main() {
  loadEnv();
  await pathA('choice', 'next', { next: choice(Q_CHOICE, CHOICES) });
  await pathA('noul', 'has_button', { has_button: noul(Q_NOUL) });
  await pathA('score', 'readiness', { readiness: score(Q_SCORE, SCORE_LEVELS) });

  // B only when A failed for a reason other than auth (401/403) or tier.
  const failed = records.filter((r) => !r.ok);
  const nonAuth = failed.filter((r) => r.httpStatus !== 401 && r.httpStatus !== 403 && !/restricted|tier|payment|credit/i.test(`${r.errorType} ${r.errorMessage}`));
  let bRan = false;
  if (nonAuth.length > 0) {
    bRan = true;
    await pathBOne('boolean', 'has_button', { type: 'boolean', instructions: Q_NOUL });
    await pathBOne('choice', 'next', { type: 'choice', instructions: Q_CHOICE, criteria: CHOICES });
    await pathBOne('score', 'readiness', { type: 'score', instructions: Q_SCORE, criteria: SCORE_LEVELS });
  }

  // C: one image request on a working path (A only; B has no image shape documented in this probe).
  let cRan = false;
  if (records.some((r) => r.path.startsWith('A') && r.ok)) {
    cRan = true;
    const png = readFileSync(fileURLToPath(new URL('../fixtures/demo-app-screenshot.png', import.meta.url))).toString('base64');
    const t = performance.now();
    const r = await sendRaw({
      model: MODEL,
      state: 'Claim: the demo page renders a main heading. A screenshot of the page is attached. <shot>',
      questions: { noul: { type: 'noul', instructions: 'Does the screenshot show a page with a visible heading?' } },
      placeholder: '<shot>',
      pngBase64: png,
    });
    const b = isRec(r.body) ? r.body : {};
    const ans = isRec(b.answers) ? b.answers.noul : undefined;
    records.push({
      path: 'A typesafe/v1/systemone (image, raw JSON)', kind: 'noul+image', httpStatus: r.status, latencyMs: ms(t), ok: r.ok,
      modelId: typeof b.model === 'string' ? b.model : null,
      ...(r.ok ? { answerShape: shapeOf(ans), answer: ans, matchesSdkTypes: diffSdk('noul', ans).length === 0 } : { errorMessage: r.errorText?.slice(0, 2000) }),
    });
  }

  const out = JSON.stringify({ requestedModel: MODEL, requests: records.length, bRan, cRan, records }, null, 2);
  const text = sanitize(out);
  assertNoSecret(text);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const dir = fileURLToPath(new URL(`../samples/${stamp}-mo/`, import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}mo.json`, text);
  for (const r of records) {
    console.log(`${r.path} | ${r.kind} | ${r.httpStatus ?? '-'} | ${r.latencyMs}ms | model=${r.modelId} | ok=${r.ok}` +
      (r.ok ? ` | sdkMatch=${r.matchesSdkTypes ?? 'n/a'} | ${JSON.stringify(r.answer)}` : ` | ${r.errorType}: ${r.errorMessage?.slice(0, 300)}`));
  }
  console.log(`written: ${dir}mo.json`);
}

main().catch((e) => { console.error(sanitize(e instanceof Error ? e.message : String(e))); process.exit(1); });
