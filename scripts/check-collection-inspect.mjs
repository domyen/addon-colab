// Browser checks in the throwaway collection only. No real reviews are loaded or written.
import {
  savedPaused,
  check,
  COLLECTION_URL,
  done,
  launch,
  readCollection,
  waitForCollection,
} from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

await writeCommentCollection({
  view: 'canvas',
  items: ['a', 'b', 'c'].map((id, i) => ({
    storyId: 'checks-comment-targets--hot-label',
    id,
    position: { x: 600 * i, y: 0 },
  })),
});
const { browser, page, errors } = await launch({ dpr: 1, width: 2240, height: 1250 });
const doc = page.frameLocator('#storybook-preview-iframe');
const root = doc.locator('[data-colab-canvas]');
const item = (id) => root.locator(`[data-colab-item="${id}"]`);
const title = (id) => item(id).locator('[data-story-frame-title]');
const selected = () =>
  root.locator('[data-selected]').evaluateAll((items) => items.map((el) => el.dataset.colabItem).join(''));
const wait = () => page.waitForTimeout(200);
const draft = doc.locator('[data-colab-draft]');
const box = async (id) => item(id).boundingBox();
const shift = { modifiers: ['Shift'] };
async function area(from, to, extend = false, cancel = false) {
  const start = await box(from),
    end = await box(to);
  if (extend) await page.keyboard.down('Shift');
  await page.mouse.move(start.x - 7, start.y - 12);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + 45, { steps: 6 });
  check('drag from blank canvas shows marquee', (await root.locator('[data-colab-marquee]').count()) === 1);
  if (cancel) await page.keyboard.press('Escape');
  await page.mouse.up();
  if (extend) await page.keyboard.up('Shift');
  await wait();
}
try {
  await savedPaused(page);
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 3);
  await root.locator('iframe[data-story-frame-open]').nth(2).waitFor();
  await root.locator('[data-colab-zoom=reset]').click();
  await wait();
  const initial = JSON.stringify(readCollection());
  await title('a').click();
  await title('b').hover();
  check(
    'title hover outlines only its frame without changing membership',
    (await selected()) === 'a' &&
      (await item('b')
        .locator('[data-story-frame]')
        .evaluate((el) => getComputedStyle(el).outlineStyle === 'solid')),
  );
  await title('b').click(shift);
  check('Shift adds', (await selected()) === 'ab');
  await title('a').click(shift);
  check('Shift removes', (await selected()) === 'b');
  await title('a').click(shift);
  await title('a').click();
  check('plain click collapses to one', (await selected()) === 'a');
  const t = await title('b').boundingBox();
  await page.keyboard.down('Shift');
  await page.mouse.move(t.x + 8, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + 9, t.y + t.height / 2);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  check('one pixel wobble still toggles', (await selected()) === 'ab');
  await area('b', 'c');
  check('marquee overlaps two stories', (await selected()) === 'bc');
  await area('a', 'a', true);
  check('Shift extends marquee', (await selected()) === 'abc');
  await area('b', 'b', false, true);
  check(
    'Escape cancels marquee without committing',
    (await selected()) === 'abc' && !(await root.locator('[data-colab-marquee]').count()),
    await selected(),
  );
  await page.keyboard.press('Delete');
  check('no implicit bulk removal', JSON.stringify(readCollection()) === initial);
  for (const key of ['Space', 'h', 'middle']) {
    const a = await box('a');
    await page.mouse.move(a.x - 9, a.y - 12);
    if (key === 'Space') await page.keyboard.down(key);
    if (key === 'h') await page.keyboard.press(key);
    const button = key === 'middle' ? 'middle' : 'left';
    await page.mouse.down({ button });
    await page.mouse.move(a.x + 15, a.y + 10, { steps: 5 });
    check(
      key + ' overrides selection',
      (await root.locator('[data-colab-marquee]').count()) === 0 &&
        (await root.evaluate((el) => el.hasAttribute('data-panning'))),
    );
    await page.mouse.up({ button });
    if (key === 'Space') await page.keyboard.up(key);
    if (key === 'h') await page.keyboard.press('v');
    await wait();
    check(key + ' preserves membership and creates no draft', (await selected()) === 'abc' && !(await draft.count()));
  }
  await page.keyboard.press('Escape');
  check('Escape clears selection', (await selected()) === '');
  const frame = item('b').locator('iframe[data-story-frame-iframe]');
  const btn = frame.contentFrame().getByRole('button', { name: 'Save draft' });
  // Use an inner span to exercise CoLab’s existing interactive ancestor rule.
  await btn.evaluate((b) => {
    const span = b.ownerDocument.createElement('span');
    span.textContent = b.textContent;
    b.replaceChildren(span);
  });
  for (let i = 0; i < 2; i++) {
    if (i) await root.locator('[data-colab-zoom=out]').click();
    await wait();
    const rect = await btn.boundingBox();
    const x = rect.x + rect.width / 2,
      y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await wait();
    const label = item('b').locator('[data-colab-hover=element]');
    check('hover alone never enables inspection', (await label.count()) === 0);
    if (!i) {
      await page.mouse.click(x, y);
      await wait();
      check('single click selects without a draft', (await selected()) === 'b' && !(await draft.count()));
      await page.keyboard.down('Shift');
      await page.mouse.click(x, y);
      await page.keyboard.up('Shift');
      await wait();
      check('Shift on preview toggles membership', (await selected()) === '');
      const paused = await frame.elementHandle();
      const documentBefore = await paused.evaluate((el) => el.contentWindow.performance.timeOrigin);
      const toggler = doc.locator('[data-colab-comments-toggle]');
      await toggler.click();
      const at = await btn.boundingBox();
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      const composer = draft.locator('textarea');
      await composer.waitFor({ timeout: 1500 });
      check(
        'opted-in comments focus a draft on the same paused document without enabling Live',
        (await composer.evaluate((el) => el.ownerDocument.activeElement === el)) &&
          (await draft.innerText()).includes('Save draft') &&
          (await paused.evaluate(
            (el, start) =>
              el.isConnected &&
              el.hasAttribute('data-story-frame-open') &&
              el.contentWindow.performance.timeOrigin === start,
            documentBefore,
          )) &&
          !(await root.locator('[data-story-frame-live]').count()),
      );
      await draft.getByRole('button', { name: 'Cancel', exact: true }).click();
      await draft.waitFor({ state: 'detached' });
      check('Cancel does not leave explicit Comments', (await toggler.getAttribute('aria-pressed')) === 'true');
      await toggler.click();
      await title('b').focus();
      await page.keyboard.press('i');
    } else {
      await title('b').focus();
      await page.keyboard.press('i');
    }
    await item('b').locator('[data-story-frame-live][data-story-frame-status=ready]').waitFor();
    await wait();
    check(
      'inspection is scoped to one playing frame',
      (await root.locator('[data-inspecting]').count()) === 1 && !(await draft.count()),
    );
    await page.mouse.move(x + 1, y);
    await wait();
    const outline = await label.boundingBox({ timeout: 3000 });
    check(
      'hover at current zoom tracks nested button',
      Math.abs(outline.x - rect.x) < 1 && Math.abs(outline.width - rect.width) < 1 && (await selected()) === 'b',
      { rect, outline },
    );
    await page.mouse.click(x, y);
    await wait();
    check(
      'exact draft with no post',
      (await draft.allTextContents()).join('').includes('Save draft') && JSON.stringify(readCollection()) === initial,
    );
    await page.keyboard.press('Escape');
    await wait();
    check('Escape dismisses empty draft', (await draft.count()) === 0);
    await page.keyboard.press('Escape');
    await wait();
    check('Escape ends inspection', !(await root.locator('[data-inspecting]').count()));
  }
  check(
    'no windows or data writes',
    page.context().pages().length === 1 && JSON.stringify(readCollection()) === initial,
  );
  // Shift-drag must still move only along one axis, without the Shift-click toggle.
  await title('a').click();
  const bar = await title('b').boundingBox(),
    before = await box('b');
  await page.keyboard.down('Shift');
  await page.mouse.move(bar.x + 10, bar.y + 5);
  await page.mouse.down();
  await page.mouse.move(bar.x + 61, bar.y + 14, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await wait();
  const after = await box('b');
  check(
    'Shift-drag locks axis and does not toggle',
    (await selected()) === 'a' && Math.abs(after.y - before.y) < 1 && after.x - before.x > 40,
    { before, after, selection: await selected() },
  );
  check('no page errors', errors.length === 0, errors);
} finally {
  await browser.close();
}
done();
