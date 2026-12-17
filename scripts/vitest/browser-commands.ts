/**
 * Vitest browser commands that send real input through Playwright, for tests that need it: drags
 * (the canvas calls setPointerCapture, which the browser refuses for a pointer that is not really
 * down) and presses inside a story's nested iframe, which Testing Library cannot reach.
 *
 * They run in Node, next to the browser. A target is a path of CSS selectors: every selector but the
 * last picks an iframe, starting in the test's own frame. Coordinates are the top page's, as
 * Playwright's mouse uses them.
 */
/// <reference types="@vitest/browser-playwright" />
import type { Frame, FrameLocator } from 'playwright';
import type { BrowserCommand, BrowserCommandContext } from 'vitest/node';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type MouseStep =
  | { type: 'move'; x: number; y: number; steps?: number }
  | { type: 'down' }
  | { type: 'up' }
  | { type: 'wait'; ms: number };

function playwright(context: BrowserCommandContext) {
  if (context.provider.name !== 'playwright') throw new Error('Real input needs the playwright provider');
  return context;
}

async function locate(context: BrowserCommandContext, path: string[]) {
  let scope: Frame | FrameLocator = await playwright(context).frame();
  const frames = path.slice(0, -1);
  const target = path.at(-1);
  if (!target) throw new Error('A target needs at least one selector');
  for (const selector of frames) scope = scope.frameLocator(selector);
  return scope.locator(target).first();
}

/** The element's box in the top page, or null when it is not shown. */
export const boxInPage: BrowserCommand<[path: string[]]> = async (context, path) =>
  (await locate(context, path)).boundingBox();

/** Moves, presses and releases the real mouse, in order. */
export const mouse: BrowserCommand<[steps: MouseStep[]]> = async (context, steps) => {
  const { page } = playwright(context);
  for (const step of steps) {
    if (step.type === 'move') await page.mouse.move(step.x, step.y, { steps: step.steps ?? 1 });
    else if (step.type === 'down') await page.mouse.down();
    else if (step.type === 'up') await page.mouse.up();
    else await page.waitForTimeout(step.ms);
  }
};

declare module 'vitest/browser' {
  interface BrowserCommands {
    boxInPage: (path: string[]) => Promise<Box | null>;
    mouse: (steps: MouseStep[]) => Promise<void>;
  }
}
