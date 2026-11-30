// Fake page for the final-image page tests. `url()` changes on click. `goto` can
// succeed, time out, or answer with an off-origin redirect through `route`, which is
// what `withOriginGuard` needs in order to block that redirect. Not a test file.
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { ActionableElementSnapshot } from './observe.js';
import type { PlaywrightPage, PlaywrightRouteLike, PlaywrightScreenshotOptions } from './playwright-types.js';

export const LOOP_PAGE_ORIGIN = 'http://t';
export const LOOP_PAGE_START = 'http://t/a';
export const LOOP_PAGE_AWAY = 'http://t/b';
export const LOOP_PAGE_OFF_ORIGIN = 'http://evil.example/away';

/**
 * `page.evaluate` for a fake page. Answers the loop's full-page size probe and its
 * filled-values probe, and returns `snapshot()` as the Observation for any other script.
 * Fakes that need a page change per click put the click count in `texts`.
 */
export function snapshotEvaluate(
  snapshot: () => { elements: readonly unknown[]; texts: readonly string[] },
): (script: unknown) => Promise<unknown> {
  return async (script) => {
    if (typeof script === 'string' && script.includes('scrollHeight')) return [1280, 800];
    if (typeof script === 'string' && script.includes('values.some')) return [];
    return snapshot();
  };
}

export type LoopPageGoto = 'succeed' | 'timeout' | 'off-origin' | 'abort';

export interface LoopPageOptions {
  /** Raw `page.url()` before any click. Default `http://t/a`. */
  startUrl?: string;
  /** Raw URL after the first click. Omit to stay on the start URL. */
  urlAfterClick?: string;
  /** Nest the path with the click count on every click (`/a` → `/a/1` → `/a/1/2`). */
  nestUrlOnClick?: boolean;
  /** A password textbox plus the button, so a fill can be recorded. */
  withField?: boolean;
  /** Extra buttons after the primary one, in document order. */
  extraButtons?: readonly string[];
  /**
   * Opt-in: a text block includes the click count so each click counts as
   * progress (digest and locators stay stable).
   */
  progressOnClick?: boolean;
  /** Throw Playwright `TimeoutError` from every click. */
  timeoutEveryClick?: boolean;
  /** After this many clicks (1-based), the primary button name changes so the digest differs. */
  digestChangeOnClick?: number;
  /** What the replay `goto` does. Default `succeed`. */
  goto?: LoopPageGoto;
  /** After a successful reload, the button name changes so the digest differs. */
  digestMismatch?: boolean;
  /** `locator.count()` becomes 0 once `goto` has been attempted. */
  locatorMissAfterGoto?: boolean;
  /** Aborted at the start of `goto`, while that call is still in flight. */
  abortOnGoto?: AbortController;
  /** Aborted during click number `at` (1-based), while that click is still in flight. */
  abortOnClick?: { controller: AbortController; at: number };
}

export interface LoopPage {
  page: PlaywrightPage;
  /** URLs passed to `goto`, in order. */
  gotos: string[];
  /** `goto:<url>` and `screenshot:<basename>`, in order. */
  trace: string[];
  screenshotPaths: string[];
  /** `page.url()` at each screenshot. */
  screenshotUrls: string[];
  /** Completed clicks (timeouts still count). */
  clicks: () => number;
}

const BUTTON = 'Latest CE report';

function button(name: string, index = 1, id = 'latest'): ActionableElementSnapshot {
  return {
    tag: 'button',
    role: 'button',
    name,
    visible: true,
    enabled: true,
    cssPath: `html > body > button:nth-of-type(${index})`,
    id,
    idUnique: true,
  };
}

function passwordField(): ActionableElementSnapshot {
  return {
    tag: 'input',
    role: 'textbox',
    name: 'Password',
    id: 'password',
    idUnique: true,
    nameAttr: 'password',
    type: 'text',
    visible: true,
    enabled: true,
    cssPath: 'html > body > input:nth-of-type(1)',
  };
}

interface RouteHandler {
  (route: PlaywrightRouteLike): void | Promise<void>;
}

/**
 * Page double. A click moves `url()` to `urlAfterClick` when that is set. `goto` records
 * the target, then either loads it, throws `TimeoutError`, or serves a same-origin
 * navigation whose `Location` is off-origin so the origin guard can abort it.
 */
export function loopPage(options: LoopPageOptions = {}): LoopPage {
  const startUrl = options.startUrl ?? LOOP_PAGE_START;
  const gotos: string[] = [];
  const trace: string[] = [];
  const screenshotPaths: string[] = [];
  const screenshotUrls: string[] = [];
  const handlers: RouteHandler[] = [];
  let urlNow = startUrl;
  let clicks = 0;
  let gotoAttempted = false;
  let reloaded = false;

  const primaryName = (): string => {
    if (reloaded && options.digestMismatch === true) return 'Drifted heading';
    if (options.digestChangeOnClick !== undefined && clicks >= options.digestChangeOnClick) return 'Changed heading';
    return BUTTON;
  };

  const elements = (): ActionableElementSnapshot[] => {
    const extras = (options.extraButtons ?? []).map((name, i) => button(name, i + 2, `extra-${i + 1}`));
    const primary = button(primaryName());
    return options.withField === true ? [passwordField(), primary, ...extras] : [primary, ...extras];
  };

  const texts = (): string[] => (options.progressOnClick === true ? [`clicks ${clicks}`] : []);

  const locator = {
    count: async () => (gotoAttempted && options.locatorMissAfterGoto === true ? 0 : 1),
    click: async () => {
      clicks += 1;
      if (options.timeoutEveryClick === true) {
        const error = new Error('click timed out');
        error.name = 'TimeoutError';
        throw error;
      }
      if (options.nestUrlOnClick === true) {
        urlNow = `${urlNow.replace(/\/$/, '')}/${clicks}`;
      } else if (clicks === 1 && options.urlAfterClick !== undefined) {
        urlNow = options.urlAfterClick;
      }
      if (options.abortOnClick !== undefined && clicks === options.abortOnClick.at) {
        options.abortOnClick.controller.abort();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    },
    fill: async () => undefined,
    isVisible: async () => true,
    isEnabled: async () => true,
    first: () => locator,
    locator: () => locator,
  };

  const dispatchRedirect = async (requestUrl: string): Promise<boolean> => {
    let aborted = false;
    for (const handler of [...handlers]) {
      const route: PlaywrightRouteLike = {
        request: () => ({
          url: () => requestUrl,
          isNavigationRequest: () => true,
          resourceType: () => 'document',
        }),
        abort: async () => {
          aborted = true;
        },
        continue: async () => undefined,
        fetch: async () => ({
          status: () => 302,
          headers: () => ({ location: 'http://evil.example/redirected' }),
        }),
        fulfill: async () => undefined,
      };
      await handler(route);
    }
    return aborted;
  };

  const page = {
    url: () => urlNow,
    title: async () => 'Unit',
    locator: () => locator,
    goto: async (url: string) => {
      gotos.push(url);
      trace.push(`goto:${url}`);
      gotoAttempted = true;
      const mode = options.goto ?? 'succeed';
      if (mode === 'timeout') {
        const error = new Error(`goto timed out: ${url}`);
        error.name = 'TimeoutError';
        throw error;
      }
      if (mode === 'abort') {
        options.abortOnGoto?.abort();
        await new Promise((resolve) => setTimeout(resolve, 0));
        return null;
      }
      if (mode === 'off-origin') {
        const aborted = await dispatchRedirect(url);
        if (aborted) throw new Error('net::ERR_BLOCKED_BY_CLIENT');
      }
      urlNow = url;
      reloaded = true;
      return null;
    },
    evaluate: snapshotEvaluate(() => ({ elements: elements(), texts: texts() })),
    screenshot: async (opts?: PlaywrightScreenshotOptions) => {
      const file = opts?.path ?? '';
      trace.push(`screenshot:${path.basename(file)}`);
      screenshotUrls.push(urlNow);
      const bytes = new Uint8Array([137, 80, 78, 71]);
      if (file !== '') {
        screenshotPaths.push(file);
        await writeFile(file, bytes);
      }
      return bytes;
    },
    route: async (_pattern: string, handler: RouteHandler) => {
      handlers.push(handler);
    },
    unroute: async (_pattern: string, handler?: RouteHandler) => {
      if (handler === undefined) {
        handlers.length = 0;
        return;
      }
      const index = handlers.indexOf(handler);
      if (index >= 0) handlers.splice(index, 1);
    },
    on: () => undefined,
    off: () => undefined,
    close: async () => undefined,
    isClosed: () => false,
  };

  return {
    page: page as unknown as PlaywrightPage,
    gotos,
    trace,
    screenshotPaths,
    screenshotUrls,
    clicks: () => clicks,
  };
}
