// Selecting stories on the collection page, and opening them:
// - a click on a story's title selects it (outlined, `frame` in the manager URL); a click on the canvas
//   background or Escape clears it; Delete removes the selected story, with Undo;
// - a link with `frame` opens the page with that story selected;
// - a double click on the title (or the Open button) opens the story, and "Back to <collection>" in the
//   toolbar goes back with the story selected again;
// - a story's header controls show only on hover, when it is selected, or with keyboard focus.
// Run with `pnpm check:browser collection-select`.
import {
  boxInPage,
  check,
  COLLECTION_URL,
  done,
  itemIds,
  launch,
  waitForCollection,
  writeCollection,
} from './collection-lib.mjs';

await writeCollection({ view: 'grid' });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
await page.goto(COLLECTION_URL);
await waitForCollection(page, 4);
const preview = page.frameLocator('#storybook-preview-iframe');
const item = (id) => preview.locator(`[data-colab-item="${id}"]`);
const frameParam = () => new URL(page.url()).searchParams.get('frame');
const selectedIds = () =>
  page.evaluate(() =>
    [
      ...document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelectorAll('[data-colab-item][data-selected]'),
    ].map((el) => el.getAttribute('data-colab-item')),
  );
/** Opacity of a story's remove button (a hover-only control). */
const removeOpacity = (id) =>
  item(id)
    .locator('button[aria-label="Remove"]')
    .evaluate((el) => Number(getComputedStyle(el).opacity));

// Hover-only controls.
await page.mouse.move(5, 895);
await page.waitForTimeout(300);
check('controls are hidden on a story that is not hovered', (await removeOpacity('item-1')) === 0);
const header1 = await boxInPage(page, '[data-colab-item="item-1"] [data-story-frame] > header');
await page.mouse.move(header1.x + header1.width / 2, header1.y + header1.height / 2);
await page.waitForTimeout(300);
check('… and show while the pointer is over it', (await removeOpacity('item-1')) === 1);

// Click on the title selects.
await item('item-1').locator('[data-story-frame-title]').click();
await page.waitForTimeout(400);
check(
  'a click on the title selects the story',
  JSON.stringify(await selectedIds()) === '["item-1"]',
  await selectedIds(),
);
check('… and puts it in the URL', frameParam() === 'item-1', page.url());
check('… and stays on the collection page', page.url().includes('colab-collection-'), page.url());
await page.mouse.move(5, 895);
await page.waitForTimeout(300);
check('a selected story keeps its controls shown', (await removeOpacity('item-1')) === 1);

// Escape clears it; clicking the title again selects; the canvas background clears.
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check('Escape clears the selection', (await selectedIds()).length === 0 && frameParam() === null, page.url());
await item('item-2').locator('[data-story-frame-title]').click();
await page.waitForTimeout(300);
check('selecting another story', frameParam() === 'item-2', page.url());
const canvas = await boxInPage(page, '[data-colab-canvas]');
await page.mouse.click(canvas.x + canvas.width - 40, canvas.y + canvas.height - 120);
await page.waitForTimeout(300);
check('a click on the canvas background clears it', (await selectedIds()).length === 0 && frameParam() === null);

const grip = item('item-2').locator('[data-colab-item-grip]');
const canvasRoot = preview.locator('[data-colab-canvas]');
const transform = () => canvasRoot.locator('[data-view="canvas"]').evaluate((el) => el.style.transform);
await item('item-2').locator('[data-story-frame-title]').hover();
check(
  'the grip reserves no header space or pointer target',
  await grip.evaluate(
    (el) => getComputedStyle(el).position === 'absolute' && getComputedStyle(el).pointerEvents === 'none',
  ),
);
await item('item-2').locator('[data-story-frame-title]').focus();
await page.keyboard.press('Shift+Tab');
check(
  'keyboard users can see the move handle',
  await grip.evaluate((el) => document.activeElement === el && el.matches(':focus-visible') && el.offsetWidth >= 24),
);
await page.keyboard.press('Escape');
const camera = await transform();
await page.mouse.move(canvas.x + canvas.width - 40, canvas.y + canvas.height - 120);
await page.mouse.down();
await page.mouse.move(canvas.x + canvas.width - 39, canvas.y + canvas.height - 119);
await page.mouse.up();
check(
  'Escape then a background click neither moves nor focuses the canvas',
  (await canvasRoot.evaluate(
    (r) => document.activeElement !== r && !r.hasAttribute('data-panning') && getComputedStyle(r).boxShadow === 'none',
  )) &&
    camera === (await transform()) &&
    !(await selectedIds()).length,
);

// Keyboard: Tab to a title shows its controls; Enter selects; Delete removes; Undo puts it back.
await item('item-3').locator('[data-story-frame-title]').focus();
await page.mouse.move(5, 895);
await page.waitForTimeout(300);
check('keyboard focus in a story shows its controls', (await removeOpacity('item-3')) === 1);
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
check('Enter on the title selects it', frameParam() === 'item-3', page.url());
await page.keyboard.press('Delete');
await page.waitForTimeout(800);
check('Delete removes the selected story', JSON.stringify(itemIds()) === '["item-0","item-1","item-2"]', itemIds());
check('… and clears the selection', frameParam() === null, page.url());
await preview.locator('[data-colab-notice-action]').click();
await page.waitForTimeout(800);
check('Undo puts it back', itemIds().length === 4, itemIds());

// A link with `frame`, opened in a new tab, selects that story and fits it in view.
{
  const tab = await page.context().newPage();
  await tab.goto(`${COLLECTION_URL}&frame=item-3`);
  await waitForCollection(tab, 4);
  await tab.waitForTimeout(1500);
  const shown = await tab.evaluate(() => {
    const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
    const el = doc.querySelector('[data-colab-item][data-selected]');
    const canvas = doc.querySelector('[data-colab-canvas]').getBoundingClientRect();
    const box = el?.getBoundingClientRect();
    return {
      id: el?.getAttribute('data-colab-item'),
      inView: !!box && box.left >= canvas.left && box.right <= canvas.right && box.top >= canvas.top,
    };
  });
  check('a link with frame, in a new tab, selects that story', shown.id === 'item-3', shown);
  check('… and fits it in view', shown.inView, shown);
  await tab.close();
}

// Reloading with `frame` keeps the selection (and this tab's view of the canvas).
await page.goto(`${COLLECTION_URL}&frame=item-2`);
await waitForCollection(page, 4);
await page.waitForTimeout(500);
check(
  'a reload with frame selects that story',
  JSON.stringify(await selectedIds()) === '["item-2"]',
  await selectedIds(),
);

// Double click opens the story; Back returns with it selected.
await item('item-2').locator('[data-story-frame-title]').dblclick();
await page.waitForFunction(() => location.href.includes('example-page--logged-out'), null, { timeout: 10000 });
check(
  'a double click on the title opens the story',
  page.url().includes('path=/story/example-page--logged-out'),
  page.url(),
);
await page
  .waitForFunction(() => !new URL(location.href).searchParams.has('frame'), null, { timeout: 3000 })
  .catch(() => {});
check("… without the collection's frame in its URL", frameParam() === null, page.url());
const back = page.locator('[data-colab-back-to-collection="collection"]');
await back.waitFor({ timeout: 5000 });
check(
  'the toolbar offers Back to the collection',
  (await back.textContent()).includes('Back to'),
  await back.textContent(),
);
check(
  'Back leads the toolbar in DOM and visual order',
  await back.evaluate((button) => {
    const bar = button.closest('[data-testid=sb-preview-toolbar]');
    const controls = [...bar.querySelectorAll('button')].filter((el) => el.offsetWidth);
    return (
      controls[0] === button &&
      controls.every((el) => el.getBoundingClientRect().left >= button.getBoundingClientRect().left)
    );
  }),
);
// The collection page is kept (hidden) while the story is shown; its selection keys must not act there.
await page.locator('#storybook-preview-iframe').focus();
await page.keyboard.press('Backspace');
await page.keyboard.press('Delete');
await page.keyboard.press('Escape');
await page.waitForTimeout(800);
check(
  "Backspace, Delete and Escape on the story's page leave the collection alone",
  JSON.stringify([...itemIds()].sort()) === JSON.stringify(['item-0', 'item-1', 'item-2', 'item-3']),
  itemIds(),
);
await back.click();
await waitForCollection(page, 4);
check('Back removes its toolbar mount', (await page.locator('[data-colab-back-slot]').count()) === 0);
await page.waitForTimeout(500);
check('Back returns to the collection', page.url().includes('colab-collection-collection'), page.url());
check('… with the story selected again', JSON.stringify(await selectedIds()) === '["item-2"]', await selectedIds());
check('… and in the URL', frameParam() === 'item-2', page.url());
check('the Back button is gone on the collection page', (await back.count()) === 0);

// The Open button does the same, with nothing selected first: Back selects the story it opened. (The
// collection page is kept while the story is shown, so this is not a fresh page asking on mount.)
const canvasAgain = await boxInPage(page, '[data-colab-canvas]');
await page.mouse.click(canvasAgain.x + canvasAgain.width - 40, canvasAgain.y + canvasAgain.height - 120);
await page.waitForTimeout(300);
check('nothing is selected before Open', (await selectedIds()).length === 0 && frameParam() === null, {
  selected: await selectedIds(),
  url: page.url(),
});
await item('item-1').hover();
await item('item-1').locator('[data-story-frame-open-button]').click();
await page.waitForFunction(() => location.href.includes('example-header--logged-in'), null, { timeout: 10000 });
check('the Open button opens the story', page.url().includes('example-header--logged-in'), page.url());
await back.waitFor({ timeout: 5000 });
await back.click();
await waitForCollection(page, 4);
check('Back removes its toolbar mount', (await page.locator('[data-colab-back-slot]').count()) === 0);
await page.waitForTimeout(500);
check(
  'Back after Open selects the opened story',
  JSON.stringify(await selectedIds()) === '["item-1"]',
  await selectedIds(),
);
check('… and puts it in the URL', frameParam() === 'item-1', page.url());
check('… and the Back button is gone', (await back.count()) === 0);

check('no page errors', errors.length === 0, errors);
await browser.close();
done();
