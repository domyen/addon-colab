// Run with pnpm check:browser collection-shortcut-focus. Canvas shortcuts (Space-drag, C) with keyboard
// focus outside the collection page: on the manager after a fresh load, on a sidebar row after a click,
// and after a click on empty canvas. Issues #76 and #77. Real mouse/keyboard input.
import { check, COLLECTION_URL, done, launch, STORIES, waitForCollection, writeCollection } from './collection-lib.mjs';

await writeCollection({ storyIds: STORIES.slice(0, 2), view: 'canvas' });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator('#storybook-preview-iframe');
const root = preview.locator('[data-colab-canvas]');
const settle = () => page.waitForTimeout(250);
const view = () =>
  root.evaluate((r) => {
    const m = new DOMMatrix(r.querySelector('[data-view=canvas]').style.transform);
    return { x: m.e, y: m.f };
  });
const commenting = () =>
  preview
    .locator('[data-colab-comment-mode]')
    .count()
    .then((n) => n > 0);
/** Where keyboard focus is: 'manager' (body), 'sidebar', 'page' or 'story'. */
const focusIn = () =>
  page.evaluate(() => {
    const a = document.activeElement;
    if (a?.id === 'storybook-preview-iframe') {
      const inner = a.contentDocument?.activeElement;
      return inner?.tagName === 'IFRAME' ? 'story' : 'page:' + (inner?.tagName ?? '?');
    }
    if (a?.closest?.('#storybook-explorer-tree, nav, [data-nodetype]')) return 'sidebar';
    return 'manager:' + (a?.tagName ?? '?');
  });
/** An empty point on the canvas, in page coordinates: just inside the canvas's lower-left corner. */
async function emptyCanvas() {
  const iframe = await page.locator('#storybook-preview-iframe').boundingBox();
  const r = await root.evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { x: b.left, y: b.bottom };
  });
  return { x: iframe.x + r.x + 40, y: iframe.y + r.y - 40 };
}
async function spaceDrag(name) {
  const p = await emptyCanvas();
  await page.mouse.move(p.x, p.y);
  const start = await view();
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(p.x + 60, p.y - 30, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await settle();
  const end = await view();
  check(`${name}: Space-drag pans`, Math.abs(end.x - start.x - 60) < 1 && Math.abs(end.y - start.y + 30) < 1, {
    start,
    end,
    focus: await focusIn(),
  });
}
async function pressC(name) {
  const p = await emptyCanvas();
  await page.mouse.move(p.x, p.y);
  const before = await commenting();
  await page.keyboard.press('c');
  await settle();
  const on = await commenting();
  await page.keyboard.press('c');
  await settle();
  const off = await commenting();
  check(`${name}: C toggles comment mode`, !before && on && !off, { before, on, off, focus: await focusIn() });
}
async function clickSidebar() {
  // A sidebar row other than the collection's own: a component group, which expands in place.
  const row = page.locator('#storybook-explorer-tree [data-nodetype="component"]').first();
  await row.click();
  await settle();
  // Clicking a group can change the URL; come back without reloading if so.
  if (!(await root.count())) throw new Error('Sidebar click left the collection page');
}

try {
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 2);
  await settle();

  await pressC('fresh page');
  await spaceDrag('fresh page');

  await clickSidebar();
  check('sidebar click leaves focus on the sidebar', (await focusIn()) === 'sidebar', { focus: await focusIn() });
  await spaceDrag('after a sidebar click');
  await clickSidebar();
  await pressC('after a sidebar click');

  const p = await emptyCanvas();
  await page.mouse.click(p.x, p.y);
  await settle();
  await pressC('after a click on empty canvas');
  await spaceDrag('after a click on empty canvas');

  // The collection's own row, as in #76.
  await page.locator('[role="row"][data-item-id="colab-collection-collection--collection"]').first().click();
  await settle();
  await spaceDrag("after a click on the collection's sidebar row");
  await pressC("after a click on the collection's sidebar row");

  // With the pointer over the sidebar, a focused row keeps its keys.
  await clickSidebar();
  const sidebarBox = await page.locator('#storybook-explorer-tree').boundingBox();
  await page.mouse.move(sidebarBox.x + 20, sidebarBox.y + 5);
  await settle();
  const still = await view();
  await page.keyboard.down('Space');
  const armed = await root.evaluate((r) => r.hasAttribute('data-space'));
  await page.keyboard.up('Space');
  await page.keyboard.press('c');
  await settle();
  check('pointer over the sidebar: Space and C are left to the sidebar', !armed && !(await commenting()), {
    armed,
    commenting: await commenting(),
    moved: JSON.stringify(still) !== JSON.stringify(await view()),
  });

  // Typing in the sidebar's search with the pointer over the canvas is typing.
  const search = page.locator('input[type="search"], #storybook-explorer-searchfield').first();
  await search.click();
  const q = await emptyCanvas();
  await page.mouse.move(q.x, q.y);
  await page.keyboard.type('c ');
  await settle();
  check(
    'typing in the sidebar search is not a shortcut',
    (await search.inputValue()) === 'c ' && !(await commenting()),
    {
      value: await search.inputValue(),
      commenting: await commenting(),
    },
  );
  await search.fill('');

  check('no page errors', errors.length === 0, errors.list());
} finally {
  await browser.close();
}
done();
