// Shared helpers for the browser checks: launching the installed Chrome through playwright-core (a
// dev dependency), and reporting results. Run the checks with `pnpm check:browser`
// (scripts/run-browser-checks.mjs), which starts a throwaway Storybook with its own config and
// collection folder and sets $SB and $COLLECTION_DIR for each check.
import { recordPage } from './canvas-evidence.mjs';
import { chromium } from 'playwright-core';

export const CHROME =
  process.env.CHROME ??
  (process.env.CANVAS_RUN ? undefined : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
export const SB = process.env.SB ?? 'http://127.0.0.1:6160';

let failures = 0;
export function check(name, ok, detail) {
  if (ok) console.log(`  ok   ${name}`);
  else {
    failures += 1;
    console.log(`  FAIL ${name}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
  }
}
export function done() {
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
  process.exitCode = failures ? 1 : 0;
}

export async function launch({ headless = true, dpr = 2, colorScheme = 'light', width = 1400, height = 900 } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, colorScheme });
  const page = await context.newPage();
  await recordPage(page);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  return { browser, context, page, errors };
}
