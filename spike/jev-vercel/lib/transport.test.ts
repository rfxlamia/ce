import { describe, expect, it } from 'vitest';
import { checkModels } from '../checks/models.js';
import { sendRaw } from './raw.js';
import { VERCEL_JEV_MODEL } from './client.js';

const json = (body: unknown, status = 200) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('checkModels shapes', () => {
  const env = { AI_GATEWAY_API_KEY: 'k' } as NodeJS.ProcessEnv;
  it('reads {data:[{id}]}', async () => {
    const r = await checkModels(env, { fetchFn: json({ data: [{ id: 'typesafe-ai/jev' }] }) });
    expect(r.modelIds).toEqual(['typesafe-ai/jev']);
    expect(r.jevModelPresent).toBe(true);
  });
  it('reads {models:[...]} and bare arrays', async () => {
    expect((await checkModels(env, { fetchFn: json({ models: [{ id: 'a/jev-20260101' }] }) })).hasDateSuffix).toBe(true);
    expect((await checkModels(env, { fetchFn: json(['x/jev']) })).modelIds).toEqual(['x/jev']);
  });
  it('reads the observed Vercel shape {models:[{name}]}', async () => {
    const r = await checkModels(env, { fetchFn: json({ models: [{ name: 'jev' }, { name: 'jev-1.14.0' }] }) });
    expect(r.modelIds).toEqual(['jev', 'jev-1.14.0']);
    expect(r.jevModelPresent).toBe(true);
  });
  it('reports body shape without values when empty', async () => {
    const r = await checkModels(env, { fetchFn: json({ object: 'list', data: [] }) });
    expect(r.bodyShape).toBe('object{object: string, data: array(length 0)}');
  });
});

describe('sendRaw', () => {
  it('sends the images header and the Vercel model id', async () => {
    let headers: Record<string, string> = {};
    let body = '';
    const fetchFn = (async (_u: unknown, init?: RequestInit) => {
      headers = init?.headers as Record<string, string>;
      body = String(init?.body);
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    await sendRaw({
      model: VERCEL_JEV_MODEL,
      state: 's <shot>',
      questions: {},
      placeholder: '<shot>',
      pngBase64: 'AAAA',
      env: { AI_GATEWAY_API_KEY: 'k' } as NodeJS.ProcessEnv,
      fetchFn,
    });
    expect(headers['TypeSafe-Danger-Zone-Images']).toBe('true');
    expect(JSON.parse(body).model).toBe('typesafe-ai/jev');
  });
});
