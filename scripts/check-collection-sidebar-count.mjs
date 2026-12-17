// The open-thread count on collection rows in Storybook's sidebar (src/manager/sidebar-count.tsx):
// - a collection with no open threads has no count, and its row reads its plain name;
// - one with more than 99 shows "99+" and reads the full number ("Busy, 120 open threads");
// - a broken collection file has no count;
// - the project's own renderLabel (.storybook/manager.ts fixture) still renders on collection and story rows;
// - a thread started on the page shows "1" on the row and in its accessible name, without a reload;
//   resolving it from the page removes both, reopening brings them back;
// - a thread an agent or another tab writes to the file shows within 3 s, and the count follows;
// - the whole badge is visible, with room to its right and clear of the row's ⋯ button: at rest, hovered,
//   keyboard-focused and selected; with a name that truncates; at the narrowest and a wide sidebar; for
//   counts 1, 12 and 99+; light and dark;
// - no page errors; screenshots, light and dark.
// Run with `pnpm check:browser sidebar-count`.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  COLLECTION_FILE,
  COLLECTION_URL,
  SB,
  check,
  done,
  launch,
  readCollection,
  waitForCollection,
} from './collection-lib.mjs';
import { commentMode, startThread, storyElement, waitForFramesReady, writeCommentCollection } from './comments-lib.mjs';

const OUT = process.env.OUT ?? '.';
const COLLECTION_ROW = 'colab-collection-collection--collection';
const BUSY_ROW = 'colab-collection-busy--collection';
const BROKEN_ROW = 'colab-collection-broken--collection';

const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute)).toISOString();
const openThread = (id, minute = 0) => ({
  id,
  author: 'user',
  body: `Thread ${id}`,
  status: 'open',
  anchor: { type: 'collection' },
  createdAt: at(minute),
  replies: [],
});

const busy = {
  schemaVersion: 3,
  id: 'busy',
  name: 'Busy',
  view: 'grid',
  createdAt: at(0),
  updatedAt: at(0),
  items: [],
  threads: Array.from({ length: 120 }, (_, index) => openThread(`busy-${index}`, index % 60)),
};
writeFileSync(new URL('busy.json', COLLECTION_FILE), JSON.stringify(busy, null, 2) + '\n');

/** Collections for the badge layout checks: id, name, open threads. */
const LAYOUT = [
  ['one', 'One', 1],
  ['twelve', 'Twelve', 12],
  ['long', 'A collection with a name far too long for the sidebar, even at its widest width', 12],
];
const layoutFiles = LAYOUT.map(([id, name, count]) => {
  const url = new URL(`${id}.json`, COLLECTION_FILE);
  const threads = Array.from({ length: count }, (_, index) => openThread(`${id}-${index}`, index));
  writeFileSync(url, JSON.stringify({ ...busy, id, name, threads }, null, 2) + '\n');
  return url;
});
const LAYOUT_ROWS = [...LAYOUT.map(([id]) => `colab-collection-${id}--collection`), BUSY_ROW];
writeFileSync(new URL('broken.json', COLLECTION_FILE), '{ "schemaVersion": 3, "id": "broken"');
await writeCommentCollection({ items: [{ id: 'item-0', storyId: 'example-button--primary' }] });

/** The sidebar row's count (badge text, or null) and accessible name. */
const rowState = (page, id) =>
  page.evaluate((id) => {
    const row = document.querySelector(`[role="row"][data-item-id="${id}"]`);
    if (!row) return null;
    const badge = row.querySelector('[data-colab-thread-count]');
    return {
      count: badge?.textContent ?? null,
      hidden: badge?.getAttribute('aria-hidden') ?? null,
      label: row.getAttribute('aria-label') ?? '',
      projectLabel: !!row.querySelector('[data-project-label]'),
    };
  }, id);

/** Waits until the row's badge shows `count` (null: no badge) and its name starts with `label`. */
async function waitForRow(page, id, count, label, timeout = 3000) {
  const started = Date.now();
  await page
    .waitForFunction(
      ([id, count, label]) => {
        const row = document.querySelector(`[role="row"][data-item-id="${id}"]`);
        const shown = row?.querySelector('[data-colab-thread-count]')?.textContent ?? null;
        const name = (row?.getAttribute('aria-label') ?? '').split('. ')[0];
        return shown === count && name === label;
      },
      [id, count, label],
      { timeout, polling: 50 },
    )
    .catch(() => {});
  return { ms: Date.now() - started, state: await rowState(page, id) };
}

/**
 * Where a row's badge is cut off: by the row or any clipping box around it, by fewer than 3 px of room on
 * its right, or by overlapping the row's visible ⋯ button. Returns a list of problems (empty: it fits).
 */
const badgeProblems = (page, id) =>
  page.evaluate((id) => {
    const row = document.querySelector(`[role="row"][data-item-id="${id}"]`);
    const badge = row?.querySelector('[data-colab-thread-count]');
    if (!badge) return [`${id}: no badge`];
    const box = badge.getBoundingClientRect();
    let right = Infinity;
    let left = -Infinity;
    for (let el = badge.parentElement; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).overflowX === 'visible') continue;
      const clip = el.getBoundingClientRect();
      right = Math.min(right, clip.right);
      left = Math.max(left, clip.left);
    }
    for (const button of row.querySelectorAll('button')) {
      const rect = button.getBoundingClientRect();
      if (rect.width > 0 && getComputedStyle(button).display !== 'none') right = Math.min(right, rect.left);
    }
    const room = Math.round((right - box.right) * 10) / 10;
    return box.left >= left && room >= 3 ? [] : [`${id} "${badge.textContent}": ${room} px of room on the right`];
  }, id);

/** Drags the sidebar's resize handle to `width` and returns the width Storybook reports. */
async function setSidebarWidth(page, width) {
  const handle = page.locator('[aria-label="Sidebar resize handle"]');
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(width, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(900, 450);
  await page.waitForTimeout(200);
  return Number(await handle.getAttribute('aria-valuenow'));
}

/** The badge layout at rest, hovered, keyboard-focused and selected, at the narrowest and a wide sidebar. */
async function checkBadgeLayout(page, theme, out) {
  const sidebar = async () => {
    const box = await page.locator('[aria-label="Sidebar resize handle"]').boundingBox();
    return { x: 0, y: 0, width: Math.ceil(box.x + box.width), height: 420 };
  };
  const row = (id) => page.locator(`[role="row"][data-item-id="${id}"]`);
  const all = async () => (await Promise.all(LAYOUT_ROWS.map((id) => badgeProblems(page, id)))).flat();
  for (const width of [240, 480]) {
    await page.goto(COLLECTION_URL);
    await page
      .locator(`[role="row"][data-item-id="${BUSY_ROW}"] [data-colab-thread-count]`)
      .waitFor({ timeout: 30000 });
    await page
      .locator(`[role="row"][data-item-id="${LAYOUT_ROWS[0]}"] [data-colab-thread-count]`)
      .waitFor({ timeout: 15000 });
    const actual = await setSidebarWidth(page, width);
    check(`${theme}, ${width} px sidebar: the sidebar is ${width} px wide`, Math.abs(actual - width) <= 2, actual);
    const at = `${theme}, ${width} px sidebar`;

    check(`${at}: badges fit at rest`, (await all()).length === 0, await all());
    const name = await row(LAYOUT_ROWS[2]).evaluate((el) => {
      const span = el.querySelector('[data-colab-thread-count]').previousElementSibling;
      return span.scrollWidth > span.clientWidth;
    });
    check(`${at}: the long name truncates`, name);
    if (width === 240)
      await page.screenshot({ path: join(out, `sidebar-count-${theme}-rest.png`), clip: await sidebar() });

    const hovered = [];
    for (const id of LAYOUT_ROWS) {
      await row(id).hover();
      const shown = await row(id).evaluate((el) => [...el.querySelectorAll('button')].some((b) => b.offsetWidth > 0));
      if (!shown) hovered.push(`${id}: no ⋯ button on hover`);
      hovered.push(...(await badgeProblems(page, id)));
      if (width === 240 && id === LAYOUT_ROWS[1]) {
        await page.screenshot({ path: join(out, `sidebar-count-${theme}-hover.png`), clip: await sidebar() });
      }
    }
    check(`${at}: badges fit on hover, beside the ⋯ button`, hovered.length === 0, hovered);
    await page.mouse.move(900, 450);

    const focused = [];
    for (const id of LAYOUT_ROWS) {
      await row(id).focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowUp');
      const visible = await row(id).evaluate((el) => el.hasAttribute('data-focus-visible'));
      if (!visible) focused.push(`${id}: not keyboard-focused`);
      focused.push(...(await badgeProblems(page, id)));
    }
    check(`${at}: badges fit with keyboard focus`, focused.length === 0, focused);

    await page.goto(`${SB}/?path=/story/${LAYOUT_ROWS[2]}`);
    await row(LAYOUT_ROWS[2]).locator('[data-colab-thread-count]').waitFor({ timeout: 30000 });
    await page.mouse.move(900, 450);
    const selected = await row(LAYOUT_ROWS[2]).getAttribute('data-selected');
    check(`${at}: the long-named row is selected`, selected === 'true', selected);
    check(`${at}: badges fit on a selected row`, (await all()).length === 0, await all());
    if (width === 240)
      await page.screenshot({ path: join(out, `sidebar-count-${theme}-selected.png`), clip: await sidebar() });
  }
}

const expect = (state, count, label) => state?.count === count && state.label.split('. ')[0] === label;

const { browser, page, errors } = await launch();
const preview = page.frameLocator('#storybook-preview-iframe');

try {
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 1);
  await waitForFramesReady(page);
  await page.locator(`[role="row"][data-item-id="${BUSY_ROW}"]`).waitFor({ timeout: 15000 });

  // ---- Rows as loaded --------------------------------------------------------------------------------
  let { state } = await waitForRow(page, BUSY_ROW, '99+', 'Busy, 120 open threads');
  check('more than 99 open threads shows "99+"', state?.count === '99+', state);
  check('and the row reads the full number', state?.label.startsWith('Busy, 120 open threads'), state);
  check('the badge itself is not read out', state?.hidden === 'true', state);

  state = await rowState(page, COLLECTION_ROW);
  check('no open threads: no count', expect(state, null, 'Collection'), state);
  check('the project renderLabel still renders on a collection row', state?.projectLabel, state);

  const broken = await rowState(page, BROKEN_ROW);
  check('a broken collection file is listed', !!broken, broken);
  check('and has no count', broken?.count === null && !/open thread/.test(broken.label), broken);

  // ---- Open a thread from the page -------------------------------------------------------------------
  await preview.locator('[data-colab-comments-toggle]').click();
  check('comment mode is on', await commentMode(page));
  const button = await storyElement(page, 'item-0', { selector: 'button' });
  const { thread } = await startThread(page, button.element, 'The label is cut off');
  let result = await waitForRow(page, COLLECTION_ROW, '1', 'Collection, 1 open thread');
  check(`a thread started on the page shows "1" (${result.ms} ms)`, result.state?.count === '1', result.state);
  check(
    'and the row reads "Collection, 1 open thread"',
    expect(result.state, '1', 'Collection, 1 open thread'),
    result.state,
  );
  check('the project label is still in the row', result.state?.projectLabel, result.state);
  await page.screenshot({ path: join(OUT, 'sidebar-count-light.png') });

  // ---- Resolve and reopen from the page -------------------------------------------------------------
  await preview.locator('[data-colab-thread-filter="all"]').click();
  const conversation = preview.locator(`[data-colab-thread="${thread.id}"]`);
  if ((await conversation.count()) === 0) await preview.locator(`[data-colab-thread-row="${thread.id}"]`).click();
  await conversation.locator('[data-colab-thread-status-toggle="resolve"]').click();
  await conversation.locator('[data-colab-thread-status-toggle="reopen"]').waitFor({ timeout: 5000 });
  check('Resolve saves the thread', readCollection().threads.find((t) => t.id === thread.id)?.status === 'resolved');
  result = await waitForRow(page, COLLECTION_ROW, null, 'Collection');
  check(`resolving removes the count (${result.ms} ms)`, result.state?.count === null, result.state);
  check('and the row reads its plain name again', expect(result.state, null, 'Collection'), result.state);

  await conversation.locator('[data-colab-thread-status-toggle="reopen"]').click();
  result = await waitForRow(page, COLLECTION_ROW, '1', 'Collection, 1 open thread');
  check(
    `reopening brings it back (${result.ms} ms)`,
    expect(result.state, '1', 'Collection, 1 open thread'),
    result.state,
  );

  // ---- An agent or another tab writes the file ------------------------------------------------------
  const file = readCollection();
  writeFileSync(
    COLLECTION_FILE,
    JSON.stringify(
      { ...file, threads: [...file.threads, openThread('agent-1', 30), openThread('agent-2', 31)] },
      null,
      2,
    ) + '\n',
  );
  result = await waitForRow(page, COLLECTION_ROW, '3', 'Collection, 3 open threads');
  check(
    `threads written to the file show (${result.ms} ms)`,
    expect(result.state, '3', 'Collection, 3 open threads'),
    result.state,
  );

  const after = readCollection();
  writeFileSync(
    COLLECTION_FILE,
    JSON.stringify(
      { ...after, threads: after.threads.map((t) => ({ ...t, status: 'resolved', resolvedAt: at(40) })) },
      null,
      2,
    ) + '\n',
  );
  result = await waitForRow(page, COLLECTION_ROW, null, 'Collection');
  check(`all resolved in the file: no count (${result.ms} ms)`, expect(result.state, null, 'Collection'), result.state);
  check('the busy collection keeps its count', (await rowState(page, BUSY_ROW))?.count === '99+');

  await page.goto(`${SB}/?path=/story/example-button--primary`);
  await page.locator('[role="row"][data-item-id="example-button--primary"]').waitFor({ timeout: 15000 });
  state = await rowState(page, 'example-button--primary');
  check('a story row keeps the project label and has no count', state?.projectLabel && state.count === null, state);

  // ---- Badge layout ----------------------------------------------------------------------------------
  await checkBadgeLayout(page, 'light', OUT);

  // ---- Dark ------------------------------------------------------------------------------------------
  const dark = await launch({ colorScheme: 'dark' });
  try {
    await dark.page.goto(COLLECTION_URL);
    await dark.page
      .locator(`[role="row"][data-item-id="${BUSY_ROW}"] [data-colab-thread-count]`)
      .waitFor({ timeout: 30000 });
    await dark.page.locator(`[role="row"][data-item-id="${BUSY_ROW}"]`).hover();
    await dark.page.screenshot({ path: join(OUT, 'sidebar-count-dark.png') });
    await checkBadgeLayout(dark.page, 'dark', OUT);
    check('dark: no page errors', dark.errors.length === 0, dark.errors);
  } finally {
    await dark.browser.close();
  }

  check('no page errors', errors.length === 0, errors);
} catch (error) {
  check('the check ran to the end', false, error.message);
  await page.screenshot({ path: join(OUT, 'sidebar-count-failure.png') }).catch(() => {});
} finally {
  await browser.close();
  for (const url of layoutFiles) rmSync(url, { force: true });
}
done();
