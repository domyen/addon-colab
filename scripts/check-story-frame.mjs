// The story frame (src/collection-page/frame): one story per iframe, loaded only near the viewport.
// - with 20 frames on a page, only the frames near the viewport have an iframe, and scrolling loads
//   the next ones and unloads the ones left far behind;
// - a paused frame (freeze=finished) has its animations paused; Live reloads it without freeze;
// - a paused frame stops JavaScript animation loops too, including ones that hold the browser's timer
//   functions from before Storybook's freezer replaced them (src/paused-timers.ts); a live one runs them;
// - the header button names the state ("Paused" with the pause icon, "Live" with the play icon)
//   and keeps its width when toggled;
// - clicking a frame's title opens that story in Storybook.
// Uses the story "Addon/Story frame › Many". Run with `pnpm check:browser story-frame`, or:
//   SB=http://127.0.0.1:6006 COLLECTION_DIR=$TMPDIR/x node scripts/check-story-frame.mjs
import { SB, check, done, launch } from './check-lib.mjs';

const MANY = 'addon-story-frame--many';
const { browser, page, errors } = await launch({ dpr: 1, width: 1200, height: 800 });

// The story page on its own (no manager) so the window is the frames' viewport.
await page.goto(`${SB}/iframe.html?id=${MANY}&viewMode=story`);
await page.waitForFunction(() => document.querySelectorAll('[data-story-frame]').length === 20, null, {
  timeout: 30000,
});
await page.waitForFunction(
  () => document.querySelector('[data-story-frame]')?.getAttribute('data-story-frame-status') === 'ready',
  null,
  { timeout: 20000 },
);
await page.waitForTimeout(2000);

const loaded = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-story-frame]')].map((frame, index) => {
      const rect = frame.getBoundingClientRect();
      return {
        index,
        iframe: !!frame.querySelector('iframe'),
        status: frame.getAttribute('data-story-frame-status'),
        top: rect.top,
        bottom: rect.bottom,
      };
    }),
  );

/** Frames whose distance from the viewport is within `margin` viewport heights. */
const near = (frames, margin, viewport = 800) =>
  frames.filter((f) => f.bottom >= -margin * viewport && f.top <= viewport + margin * viewport);

let frames = await loaded();
let withIframe = frames.filter((f) => f.iframe);
check('20 frames on the page', frames.length === 20, frames.length);
check(
  'only some frames have an iframe at the top of the page',
  withIframe.length > 0 && withIframe.length < 20,
  withIframe.map((f) => f.index),
);
check(
  '… and every one of them is near the viewport (within 50%)',
  withIframe.every((f) => near([f], 0.5).length === 1),
  withIframe.map((f) => [f.index, Math.round(f.top)]),
);
check(
  'frames far below have a same-size placeholder and no iframe',
  frames.slice(-5).every((f) => !f.iframe && f.status === 'idle' && f.bottom - f.top > 40),
  frames.slice(-5),
);

// Scroll to the bottom: the last frames load, the first ones (now far away) unload.
await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
await page.waitForFunction(
  () =>
    [...document.querySelectorAll('[data-story-frame]')].at(-1)?.getAttribute('data-story-frame-status') === 'ready',
  null,
  { timeout: 20000 },
);
await page.waitForTimeout(500);
frames = await loaded();
withIframe = frames.filter((f) => f.iframe);
check(
  'after scrolling to the end the last frame is loaded',
  frames[19].iframe && frames[19].status === 'ready',
  frames[19],
);
check('… the first frame is unloaded', !frames[0].iframe && frames[0].status === 'idle', frames[0]);
check(
  '… and still only frames near the viewport have an iframe',
  withIframe.every((f) => near([f], 1.5).length === 1) && withIframe.length < 20,
  withIframe.map((f) => [f.index, Math.round(f.top)]),
);

// Back to the top: the first frame loads again.
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForFunction(
  () => document.querySelector('[data-story-frame]')?.getAttribute('data-story-frame-status') === 'ready',
  null,
  { timeout: 20000 },
);
await page.waitForTimeout(1500);

// Paused: the spinner's animation is paused, and its iframe is frozen (freeze=finished).
const spinner = async () => {
  // The first frame on the page shows the spinner (so do frames 8 and 15).
  const handle = await page.$('[data-story-frame] iframe');
  const frame = await handle?.contentFrame();
  if (!frame || !frame.url().includes('addon-story-frame-animated-target--spinning')) return null;
  return {
    url: frame.url(),
    state: await frame.evaluate(() => {
      const animations = document.getAnimations();
      const el = document.querySelector('[data-spinner]');
      return {
        animations: animations.length,
        playStates: animations.map((a) => a.playState),
        transform: el ? getComputedStyle(el).transform : null,
        inert: document.documentElement.inert || document.body.inert,
      };
    }),
  };
};
let first = await spinner();
check('the spinner frame loads frozen (freeze=finished)', first?.url.includes('freeze=finished'), first?.url);
check(
  '… its animation is paused',
  first?.state.animations > 0 && first.state.playStates.every((s) => s === 'paused' || s === 'finished'),
  first?.state,
);
const before = first?.state.transform;
await page.waitForTimeout(400);
const after = (await spinner())?.state.transform;
check('… and does not move', before === after, { before, after });

// The header button names the next action and keeps its width.
const toggle = page.locator('[data-story-frame]').first().locator('[data-story-frame-live-toggle]');
const toggleState = () =>
  toggle.evaluate((el) => {
    const label = el.querySelector('span > span:not([aria-hidden])');
    return {
      name: el.getAttribute('aria-label'),
      text: label?.textContent,
      description: el.ownerDocument.getElementById(el.getAttribute('aria-describedby'))?.textContent,
      icon: el.querySelector('svg')?.outerHTML.length,
      width: el.getBoundingClientRect().width,
    };
  });
const paused = await toggleState();
const pausedByName = await page
  .locator('[data-story-frame]')
  .first()
  .getByRole('button', { name: 'Live', exact: true })
  .count();
check(
  'a paused story\'s button reads "Live"',
  paused.text === 'Live' && paused.description === 'Preview is paused.',
  paused,
);
check('… and its accessible name matches the visible action', pausedByName === 1, paused.name);

// Live: reloads without freeze; the animation runs.
await toggle.click();
await page.waitForFunction(
  () => {
    const frame = document.querySelector('[data-story-frame]');
    return frame?.hasAttribute('data-story-frame-live') && frame.getAttribute('data-story-frame-status') === 'ready';
  },
  null,
  { timeout: 20000 },
);
await page.waitForTimeout(500);
const live = await spinner();
check('Live reloads the story without freeze', live && !live.url.includes('freeze'), live?.url);
check('… and without embed, so its play function runs', live && !live.url.includes('embed'), live?.url);
check('… and its animation runs', live?.state.playStates.includes('running'), live?.state);
const liveToggle = await toggleState();
check(
  'a live story\'s button reads "Pause", with a different icon',
  liveToggle.text === 'Pause' &&
    liveToggle.description === 'Preview is live and interactive.' &&
    liveToggle.icon !== paused.icon,
  liveToggle,
);
check('… and its accessible name is "Pause"', liveToggle.name === 'Pause', liveToggle.name);
check('… and the button keeps its width', Math.abs(liveToggle.width - paused.width) < 1, {
  paused: paused.width,
  live: liveToggle.width,
});

// Height follows the story: each loaded frame's iframe is as tall as the story it shows.
const heights = [];
for (const handle of (await page.$$('[data-story-frame] iframe')).slice(1, 4)) {
  const frame = await handle.contentFrame();
  const iframeHeight = await handle.evaluate((el) => el.offsetHeight);
  const story = await frame.evaluate(() => {
    const root = document.getElementById('storybook-root').getBoundingClientRect();
    const body = getComputedStyle(document.body);
    return root.height + parseFloat(body.paddingTop) + parseFloat(body.paddingBottom);
  });
  heights.push({ url: frame.url().replace(/.*id=([^&]+).*/, '$1'), iframeHeight, story: Math.ceil(story) });
}
check(
  'frame heights follow the story (iframe height = story height)',
  heights.length === 3 && heights.every((h) => Math.abs(h.iframeHeight - h.story) <= 1),
  heights,
);

// The title opens the story in Storybook (the manager's story page).
const managerPage = await browser.newPage({ viewport: { width: 1200, height: 800 } });
await managerPage.goto(`${SB}/?path=/story/${MANY}`);
await managerPage.waitForFunction(
  () =>
    document
      .querySelector('#storybook-preview-iframe')
      ?.contentDocument?.querySelectorAll('[data-story-frame]')[1]
      ?.getAttribute('data-story-frame-status') === 'ready',
  null,
  { timeout: 30000 },
);
const preview = managerPage.frames().find((f) => f.url().includes('/iframe.html') && f.url().includes(MANY));
const title = preview.locator('[data-story-frame]').nth(1).locator('[data-story-frame-title]');
const titleText = await title.textContent();
await Promise.all([managerPage.waitForURL(/path=\/story\/example-button--primary/, { timeout: 20000 }), title.click()]);
check('clicking the title opens the story page', managerPage.url().includes('path=/story/example-button--primary'), {
  titleText,
  url: managerPage.url(),
});
await managerPage.waitForFunction(
  () => document.querySelector('#storybook-preview-iframe')?.getAttribute('src')?.includes('example-button--primary'),
  null,
  { timeout: 20000 },
);
check('… and Storybook shows that story', true);
check('the title reads "Button / Primary"', titleText === 'Button / Primary', titleText);

if (process.env.OUT) await page.screenshot({ path: `${process.env.OUT}/story-frame-many.png` });

// JavaScript animations: every loop in "JS animated target" stops in a paused frame, and runs live.
const jsTarget = await browser.newPage({ viewport: { width: 600, height: 400 } });
const jsLoops = async (query) => {
  await jsTarget.goto(`${SB}/iframe.html?id=addon-story-frame-js-animated-target--running&viewMode=story${query}`);
  await jsTarget.waitForSelector('[data-loop="raf"]', { timeout: 20000 });
  await jsTarget.waitForTimeout(800);
  const read = () =>
    jsTarget.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('[data-loop]')].map((el) => [
          el.dataset.loop,
          el.dataset.ticks ?? getComputedStyle(el).width,
        ]),
      ),
    );
  const before = await read();
  await jsTarget.waitForTimeout(600);
  return { before, after: await read() };
};
const pausedLoops = await jsLoops('&embed=true&freeze=finished');
check(
  'a paused frame stops every JavaScript loop, even ones holding timers from before the freezer',
  JSON.stringify(pausedLoops.before) === JSON.stringify(pausedLoops.after),
  pausedLoops,
);
const liveLoops = await jsLoops('');
check(
  '… and a live one runs them all',
  ['raf', 'raf-early', 'interval', 'waapi'].every((loop) => liveLoops.before[loop] !== liveLoops.after[loop]),
  liveLoops,
);
await jsTarget.close();

const serious = errors.filter((e) => !/favicon|Failed to load resource/.test(e));
check('no page errors', serious.length === 0, serious);
await browser.close();
done();
