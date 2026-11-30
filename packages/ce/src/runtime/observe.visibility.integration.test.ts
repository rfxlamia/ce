// Unit test of the visibility computation in observe() (task 3.5).
// Real Chromium, static markup. No Jev call, no API key.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchChromiumForTest, type TestBrowser } from './chromium.testsupport.js';
import { buildOptions } from './decide.js';
import { observe } from './observe.js';
import { SR_ONLY_BOX } from './observe.testsupport.js';
import type { PlaywrightPage } from './playwright-types.js';

interface TestPage {
  setContent(html: string): Promise<void>;
  close(): Promise<void>;
}

const HTML = `<!doctype html><html><head><title>t</title></head><body>
  <button id="shown">Shown</button>
  <button id="none" style="display:none">None</button>
  <div style="height:0;overflow:hidden"><button id="clipped">Clipped</button></div>
</body></html>`;

let browser: TestBrowser;

beforeAll(async () => {
  browser = await launchChromiumForTest();
}, 120000);

afterAll(async () => {
  await browser?.close();
});

describe('observe visibility', () => {
  it('marks a rendered button visible, display:none hidden, and zero-clipped-by-ancestor hidden', async () => {
    const page = (await browser.newPage({ viewport: { width: 800, height: 600 } })) as TestPage;
    try {
      await page.setContent(HTML);
      const observation = await observe({
        page: page as unknown as PlaywrightPage,
        step: 0,
        targetOrigin: 'http://localhost:3000',
        fixtureKeys: [],
      });
      const byName = new Map(observation.elements.map((e) => [e.name, e.visible]));
      expect(byName.get('Shown')).toBe(true);
      expect(byName.get('None')).toBe(false);
      expect(byName.get('Clipped')).toBe(false);
    } finally {
      await page.close();
    }
  }, 60000);

  it('treats the sr-only pattern as not visible but keeps ordinary look-alikes visible', async () => {
    const SR = SR_ONLY_BOX;
    const html = `<!doctype html><html><head><title>t</title></head><body>
      <a href="#a" style="${SR}clip:rect(0,0,0,0)">Skip clip</a>
      <a href="#b" style="${SR}clip:rect(0 0 0 0)">Skip clip spaces</a>
      <a href="#c" style="${SR}clip-path:inset(50%)">Skip path</a>
      <a href="#d" style="position:fixed;top:0;left:0;clip:rect(1px,1px,1px,1px)">Fixed clip</a>
      <a href="#e" style="clip:rect(0,0,0,0)">Static clip</a>
      <a href="#f" style="position:absolute;clip:rect(auto,auto,auto,auto)">Auto clip</a>
      <a href="#g" style="clip-path:polygon(0 0,100% 0,100% 100%)">Polygon</a>
      <a href="#h" style="clip-path:inset(1px)">Inset small</a>
      <span style="${SR}clip:rect(0,0,0,0)"><b><a href="#i">Nested in clipped</a></b></span>
      <div style="height:0"><a href="#j">In zero wrapper</a></div>
      <button id="close"><svg width="10" height="10"></svg><span style="${SR}clip:rect(0,0,0,0)">Close</span></button>
    </body></html>`;
    const page = (await browser.newPage({ viewport: { width: 800, height: 600 } })) as TestPage;
    try {
      await page.setContent(html);
      const observation = await observe({
        page: page as unknown as PlaywrightPage,
        step: 0,
        targetOrigin: 'http://localhost:3000',
        fixtureKeys: [],
      });
      const byName = new Map(observation.elements.map((e) => [e.name, e.visible]));
      expect(byName.get('Skip clip')).toBe(false);
      expect(byName.get('Skip clip spaces')).toBe(false);
      expect(byName.get('Skip path')).toBe(false);
      expect(byName.get('Fixed clip')).toBe(false);
      expect(byName.get('Static clip')).toBe(true);
      expect(byName.get('Auto clip')).toBe(true);
      expect(byName.get('Polygon')).toBe(true);
      expect(byName.get('Inset small')).toBe(true);
      expect(byName.get('Nested in clipped')).toBe(false);
      expect(byName.get('In zero wrapper')).toBe(true);
      expect(byName.get('Close')).toBe(true);
      const button = observation.elements.find((e) => e.role === 'button');
      expect(button?.name).toBe('Close');
      expect(button?.visible).toBe(true);

      const options = buildOptions({
        observation: { ...observation, screenshot: 's.png' },
        routes: [],
        targetOrigin: 'http://localhost:3000',
        fixtures: {},
        changeTerms: new Set(),
      }).map((o) => o.description);
      expect(options.some((d) => d.includes('"Skip clip"'))).toBe(false);
      expect(options.some((d) => d.includes('"Skip path"'))).toBe(false);
      expect(options.some((d) => d.includes('"Close"'))).toBe(true);
    } finally {
      await page.close();
    }
  }, 60000);
});
