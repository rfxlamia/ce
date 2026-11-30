// Integration test of visible text collection in observe() (task T1).
// Real Chromium, static markup. No Jev call, no API key.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchChromiumForTest, type TestBrowser } from './chromium.testsupport.js';
import { observe } from './observe.js';
import { SR_ONLY_BOX } from './observe.testsupport.js';
import type { PlaywrightPage } from './playwright-types.js';

interface TestPage {
  setContent(html: string): Promise<void>;
  close(): Promise<void>;
  evaluate(fn: () => void): Promise<void>;
}

function documentHtml(body: string): string {
  return `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`;
}

let browser: TestBrowser;

beforeAll(async () => {
  browser = await launchChromiumForTest();
}, 120000);

afterAll(async () => {
  await browser?.close();
});

async function observeBody(body: string) {
  const page = (await browser.newPage({ viewport: { width: 800, height: 600 } })) as TestPage;
  try {
    await page.setContent(documentHtml(body));
    return await observe({
      page: page as unknown as PlaywrightPage,
      step: 0,
      targetOrigin: 'http://localhost:3000',
      fixtureKeys: [],
    });
  } finally {
    await page.close();
  }
}

describe('observe text blocks', () => {
  it('AC2: inline links stay in their paragraph', async () => {
    const observation = await observeBody('<p>See the <a href="#x">latest report</a> page.</p>');
    expect(observation.textBlocks).toEqual(['See the latest report page.']);
    const link = observation.elements.find((element) => element.role === 'link');
    expect(link?.name).toBe('latest report');
  }, 60000);

  it('AC3: hidden text is excluded', async () => {
    const observation = await observeBody(
      '<p style="display:none">A.</p><p style="visibility:hidden">B.</p><div style="height:0;overflow:hidden"><p>C.</p></div><div aria-hidden="true"><p>D.</p></div><p>E.</p>',
    );
    expect(observation.textBlocks).toEqual(['E.']);
  }, 60000);

  it('AC3: hidden inline text inside a visible block is excluded', async () => {
    const observation = await observeBody(
      '<p>A <span style="visibility:hidden">Hidden.</span> B</p><p>C <em style="visibility:hidden"><b>Nested.</b></em> D</p>',
    );
    expect(observation.textBlocks).toEqual(['A B', 'C D']);
  }, 60000);

  it('#77: sr-only text (clip or clip-path) is excluded', async () => {
    const sr = SR_ONLY_BOX;
    const withClip = await observeBody(`<p>A <span style="${sr}clip:rect(0,0,0,0)">SrOnly.</span> B</p>`);
    expect(withClip.textBlocks).toEqual(['A B']);
    const withPath = await observeBody(`<p>A <span style="${sr}clip-path:inset(50%)">SrOnly.</span> B</p>`);
    expect(withPath.textBlocks).toEqual(['A B']);
    const nested = await observeBody(`<p>A</p><span style="${sr}clip:rect(0,0,0,0)"><b>Nested.</b></span>`);
    expect(nested.textBlocks).toEqual(['A']);
  }, 60000);

  it('AC4: form control text is never read', async () => {
    const observation = await observeBody(
      '<input value="secretval"><textarea>typed secret</textarea><select><option>Opt one</option></select><p>Kept.</p>',
    );
    expect(observation.textBlocks).toEqual(['Kept.']);
    const joined = (observation.textBlocks ?? []).join('\n');
    expect(joined).not.toContain('secretval');
    expect(joined).not.toContain('typed secret');
    expect(joined).not.toContain('Opt one');
  }, 60000);

  it('AC5: blocks equal to actionable names are dropped', async () => {
    const sentence = 'Read the full quarterly summary before you leave this long block link for the reviewers today. Please keep this sentence';
    const observation = await observeBody(
      `<div><button>Menu</button></div><a href="#y" style="display:block">${sentence}</a>`,
    );
    expect(sentence).toHaveLength(120);
    expect(observation.textBlocks ?? []).not.toContain('Menu');
    expect(observation.textBlocks ?? []).not.toContain(sentence);
    expect(observation.elements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'button', name: 'Menu' }),
        expect.objectContaining({ role: 'link' }),
      ]),
    );
    const link = observation.elements.find((element) => element.role === 'link');
    expect(link?.locator).toContain(sentence);
  }, 60000);

  it('AC19: display contents wrapper still yields its text', async () => {
    const observation = await observeBody('<div style="display:contents"><span>Saved.</span></div>');
    expect(observation.textBlocks).toEqual(['Saved.']);
  }, 60000);

  it('AC20: a br does not fuse the words around it', async () => {
    const observation = await observeBody('<p>Line one<br>Line two</p>');
    expect(observation.textBlocks).toEqual(['Line one Line two']);
  }, 60000);

  it('AC9 order: CJK paragraphs stay in document order', async () => {
    const observation = await observeBody('<p>第一</p><p>第二</p><p>第三</p>');
    expect(observation.textBlocks).toEqual(['第一', '第二', '第三']);
  }, 60000);

  it('AC16: collector failure leaves elements intact', async () => {
    const page = (await browser.newPage({ viewport: { width: 800, height: 600 } })) as TestPage;
    try {
      await page.setContent(documentHtml('<button>Go</button><p>Hello.</p>'));
      const options = {
        page: page as unknown as PlaywrightPage,
        step: 0,
        targetOrigin: 'http://localhost:3000',
        fixtureKeys: [],
      };
      const first = await observe(options);
      await page.evaluate(() => {
        const pageGlobal = globalThis as unknown as { document: { createTreeWalker: () => never } };
        pageGlobal.document.createTreeWalker = () => {
          throw new Error('x');
        };
      });
      const second = await observe(options);
      expect(second.textBlocks).toEqual([]);
      expect(second.elements).toEqual(first.elements);
    } finally {
      await page.close();
    }
  }, 60000);
});
