import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { COLLECTION_FILE, savedPaused, SB } from './collection-lib.mjs';
import { grid, markup } from './canvas-grid.mjs';

export const keys = ['grid-a', 'grid-b', 'grid-c', 'grid-d', 'grid-e'];
export const story = (k) => 'colab-collection-' + k + '--collection';
export const url = (k) => SB + '/?path=/story/' + story(k);
export const viewport = { width: 1680, height: 1030 };
export async function prepare(browser, pressure = false, bounded = false) {
  // The 48 MiB control uses fixed-height whole-story windows. Leave the
  // native strip, all 19 widths and every footprint unchanged.
  const tiles = grid.map((t) => (bounded && t.kind === 'whole' ? { ...t, height: Math.min(t.height, 740) } : t));
  const { entries } = await (await fetch(SB + '/index.json')).json();
  assert.equal(grid.length, 19);
  assert.equal(grid.filter((t) => t.kind === 'real').length, 5);
  for (const { storyId } of grid) assert(entries[storyId], 'Missing fixture ' + storyId);
  for (const [n, id] of keys.entries()) {
    let left = 0;
    const items = (n ? tiles.slice(n * 2, n * 2 + 2) : tiles).map(({ id, storyId, width, height }) => {
      const position = { x: left, y: 0 };
      left += width + 42;
      return { id, storyId, viewport: { width }, height: pressure ? undefined : height, position };
    });
    writeFileSync(
      new URL(id + '.json', COLLECTION_FILE),
      JSON.stringify({
        id,
        name: 'Grid ' + id.at(-1).toUpperCase(),
        schemaVersion: 3,
        view: 'canvas',
        items,
        threads: [],
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      }),
    );
  }
  // Capture at the projected physical size directly. Never upscale an existing bitmap.
  const page = await browser.newPage({ viewport: { width: 1500, height: 2200 }, deviceScaleFactor: 1 });
  const assets = new Map(),
    rows = [];
  try {
    for (const [i, { width, height, path, kind }] of tiles.entries()) {
      const row = { width, height, path, levels: [] };
      rows.push(row);
      if (kind === 'real' || (pressure && i === 17)) continue;
      if (pressure) row.height -= 37; // signed geometry differs from the child measured above the highest tier
      await page.setContent(
        '<!doctype html><body style="margin:0"><div style="transform-origin:0 0;width:' +
          width +
          'px">' +
          markup(i) +
          '</div></body>',
      );
      for (const zoom of [0.523, 0.26, 0.125]) {
        const cols = Math.ceil(width * zoom * 2),
          rows = Math.ceil(row.height * zoom * 2);
        const level = { cols, rows, zoom, bucket: Math.round(zoom * 1000) / 10, dx: 0, dy: 0 };
        await page.evaluate((z) => (document.body.firstChild.style.transform = 'scale(' + 2 * z + ')'), zoom);
        async function capture(y, h) {
          const png = await page.screenshot({ clip: { x: 0, y, width: cols, height: h }, animations: 'disabled' });
          assert.equal(png.readUInt32BE(16), cols);
          assert.equal(png.readUInt32BE(20), h);
          const key = createHash('sha256').update(png).digest('hex') + '.png';
          assets.set(key, png);
          return key;
        }
        if (kind === 'band' && zoom === 0.523) {
          row.band = { ...level, strips: [] };
          for (let y = 0; y < rows; y += 512) {
            const h = Math.min(rows - y, 512);
            row.band.strips.push({ y, height: h, cropY: y, cols, rows: h, key: await capture(y, h) });
          }
        } else row.levels.push({ ...level, key: await capture(0, rows) });
      }
    }
  } finally {
    await page.close();
  }
  return { rows, assets };
}

export async function install(
  page,
  { rows, assets },
  { zoom, x = 45, highReturns = false, large = false, regional = false, profile = 'match', paused = false },
) {
  const requests = [],
    errors = [];
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(
    ({ keys, zoom, x, away }) => {
      if (window === top)
        for (const id of keys)
          sessionStorage.setItem(
            'addon-colab/canvas-viewport/' + id,
            JSON.stringify({ x, y: 60, zoom: id === keys[0] ? zoom : away }),
          );
    },
    // The compact return destinations have independent cameras. The extra
    // pressure replay also opens these above their highest available tier.
    { keys, zoom, x, away: highReturns ? zoom : Math.min(zoom, 0.523) },
  );
  if (paused)
    await savedPaused(
      page,
      Object.fromEntries(keys.map((id, n) => [id, (n ? grid.slice(n * 2, n * 2 + 2) : grid).map((tile) => tile.id)])),
    );
  if (profile !== 'off') {
    await page.route(
      (u) => u.origin === SB && u.pathname.endsWith('/src/preview.ts'),
      async (r) => {
        const frame = r.request().frame();
        if (new URL(frame.url()).searchParams.get('id')?.startsWith('colab-collection-'))
          await frame.evaluate(() => {
            const meta = document.createElement('meta');
            meta.name = 'colab-fit';
            document.head.append(meta);
          });
        await r.continue();
      },
    );
    await page.route(SB + '/__colab_fit', (r) => {
      const h = r.request().headers(),
        key = h['x-colab-fit'],
        scheme = h['x-colab-scheme'];
      requests.push(key);
      if (key === 'manifest')
        return r.fulfill({
          contentType: 'application/json',
          json: {
            rows,
            scheme,
            agent: h['user-agent'],
            motion: false,
            dpr: profile === 'miss' ? 3 : 2,
            sig: 'canvas-' + scheme,
            largeDecodedCache: large,
            regionalDetail: regional,
          },
        });
      if (!assets.has(key)) {
        errors.push('missing asset ' + key);
        return r.abort();
      }
      return r.fulfill({ contentType: 'image/png', body: assets.get(key) });
    });
  }
  return { requests, errors };
}
