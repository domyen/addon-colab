// After building the CLI, run COLAB_GUIDANCE=1 pnpm check:browser guidance.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { savedPaused, SB, launch, readCollection, writeCollection } from './collection-lib.mjs';

if (process.env.COLAB_GUIDANCE !== '1') {
  console.log('Skipping local guidance without COLAB_GUIDANCE=1');
  process.exit(0);
}

async function guide(...args) {
  const { stdout } = await promisify(execFile)(process.execPath, ['dist/guide.js', new URL(SB).port, ...args]).catch(
    (error) => error,
  );
  return JSON.parse(stdout);
}
const name = 'Pages in Storybook';
const highlighted = (frame) =>
  frame.getByRole('heading', { name }).evaluate((el) => getComputedStyle(el).outlineColor === 'rgb(8, 123, 234)');
const { browser, context, page } = await launch();
try {
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === SB ? route.continue() : route.abort(),
  );
  const before = await writeCollection({ storyIds: ['example-page--logged-out', 'example-page--logged-out'] });
  await savedPaused(page);
  const preview = page.frameLocator('#storybook-preview-iframe');
  await page.goto(SB + '/?path=/story/example-button--primary');
  await preview.getByRole('button', { name: 'Button', exact: true }).waitFor();
  assert.equal((await guide('story', 'example-page--logged-in', 'heading', name)).ok, true);
  assert.ok(await highlighted(preview));
  // LoggedIn's play function clicks Log in. A guided selection must leave it untouched.
  assert.ok(await preview.getByRole('button', { name: 'Log in' }).isVisible());
  assert.equal((await guide('collection', 'collection')).ok, true);
  const frames = preview.locator('[data-story-frame]');
  await frames.nth(1).locator('iframe[data-story-frame-open]').waitFor();
  const jump = (width) => guide('collection', 'collection', 'item-1', width, 'heading', name);
  assert.equal((await jump('390')).error, 'wrong viewport');
  assert.equal(new URL(page.url()).searchParams.get('frame'), null);
  assert.equal((await jump('480')).ok, true);
  assert.equal(new URL(page.url()).searchParams.get('frame'), 'item-1');
  assert.equal(await preview.locator('[data-colab-item][data-selected]').getAttribute('data-colab-item'), 'item-1');
  assert.ok(await highlighted(frames.nth(1).frameLocator('iframe')));
  assert.ok(!(await highlighted(frames.nth(0).frameLocator('iframe'))));
  await page.waitForTimeout(3200);
  assert.ok(!(await highlighted(frames.nth(1).frameLocator('iframe'))));
  assert.deepEqual(readCollection(), before);
  console.log('CANVAS_GUIDE_COMPLETE');
} finally {
  await browser.close();
}
