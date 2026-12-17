// A tab remembers the collection camera independently of the frame in its URL.
// Run with pnpm check:browser collection-frame-links.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import {
  savedPaused,
  COLLECTION_FILE,
  COLLECTION_URL,
  STORIES,
  launch,
  readCollection,
  writeCollection,
} from './collection-lib.mjs';

const fixture = await writeCollection({ storyIds: STORIES.slice(0, 2), view: 'canvas' });
fixture.items.forEach((item, index) => {
  item.position = { x: index * 4000, y: 0 };
});
writeFileSync(COLLECTION_FILE, JSON.stringify(fixture, null, 2) + '\n');
await new Promise((resolve) => setTimeout(resolve, 800));
const { browser, page } = await launch({ width: 1440, height: 900, dpr: 1 });
try {
  const link = (index) => COLLECTION_URL + '&frame=' + fixture.items[index].id;
  const check = async (index) => {
    const { id, storyId } = fixture.items[index];
    const canvas = page
      .frameLocator('#storybook-preview-iframe')
      .locator('[data-colab-kept]:not([inert]) [data-colab-canvas]');
    const selected = canvas.locator('[data-selected][data-colab-item]');
    await selected.locator('iframe[data-story-frame-open]').waitFor({ timeout: 15000 });
    assert.equal(new URL(page.url()).searchParams.get('frame'), id);
    assert.equal(await selected.getAttribute('data-colab-item'), id);
    const state = await canvas.evaluate((el) => {
      const frame = el.querySelector('[data-selected] iframe[data-story-frame-open]');
      const doc = frame.contentDocument;
      const area = el.getBoundingClientRect(),
        rect = frame.getBoundingClientRect();
      return {
        rendered: doc.body.classList.contains('sb-show-main') && !!doc.querySelector('#storybook-root > *'),
        story: new URL(doc.URL).searchParams.get('id'),
        visible:
          Math.min(area.right, rect.right) > Math.max(area.left, rect.left) &&
          Math.min(area.bottom, rect.bottom) > Math.max(area.top, rect.top),
        camera: el.querySelector('[data-view=canvas]').style.transform,
      };
    });
    assert.equal(state.story, storyId);
    assert.ok(state.rendered && state.visible, JSON.stringify(state));
    return state.camera;
  };
  await savedPaused(page);
  await page.goto(link(0));
  const first = await check(0);
  await page.goto(link(1));
  const second = await check(1);
  assert.notEqual(second, first);
  await page.reload();
  assert.equal(await check(1), second);
  await page.goBack();
  await check(0);
  await page.goForward();
  await check(1);
  assert.deepEqual(readCollection(), fixture);
} finally {
  await browser.close();
}
