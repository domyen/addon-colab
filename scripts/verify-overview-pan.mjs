/* global createImageBitmap, OffscreenCanvas, Blob, atob, console, window, top, sessionStorage, URL, navigator, performance, DOMMatrix, location, devicePixelRatio, requestAnimationFrame, cancelAnimationFrame */
// Opt-in acceptance check against a disposable 19-frame, single-row collection.
// CHROME=<Chromium executable> node scripts/verify-overview-pan.mjs <loopback port> <collection id>
// Requires a matching 2x provider including a native 768px frame.
// PAN_VERIFY_SCHEME=dark and PAN_VERIFY_ZOOM=0.523 select the regional case.
// PAN_VERIFY_BURST=1 primes every body before a fast uninterrupted reversal.
// PAN_VERIFY_RETURN=<other collection id> also checks two sidebar round trips.
// Set PAN_VERIFY_HEADED=1 when the approved browser identity requires it.
// Observations are browser rAF samples, not physical input or display latency.
import assert from 'node:assert/strict';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const [, , port, id] = process.argv;
assert.ok(/^\d+$/.test(port) && +port >= 1024 && +port <= 65535 && id && /^[\w-]+$/.test(id));
const origin = 'http://127.0.0.1:' + port;
const zoom = Number(process.env.PAN_VERIFY_ZOOM ?? 0.26);
const scheme = process.env.PAN_VERIFY_SCHEME ?? 'light';
assert.ok([0.26, 0.523].includes(zoom) && ['light', 'dark'].includes(scheme));
const burst = process.env.PAN_VERIFY_BURST === '1';
const away = process.env.PAN_VERIFY_RETURN;
if (away) assert.ok(burst && away !== id && /^[\w-]+$/.test(away));
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  headless: process.env.PAN_VERIFY_HEADED !== '1',
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
});
try {
  const page = await browser.newPage({
    viewport: burst ? { width: 1680, height: 1030 } : { width: 2100, height: 1280 },
    deviceScaleFactor: 2,
    colorScheme: scheme,
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  });
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()));
  await page.addInitScript(
    ({ id, zoom }) => {
      if (window === top)
        sessionStorage.setItem('addon-colab/canvas-viewport/' + id, JSON.stringify({ x: 45, y: 40, zoom }));
    },
    { id, zoom },
  );
  const activity = {};
  const assets = [];
  page.on('response', (r) => {
    if (r.url() === origin + '/__colab_fit') {
      const type = r.request().headers()['x-colab-fit'] === 'manifest' ? 'manifest' : 'asset';
      if (type === 'asset' && r.ok()) assets.push(r.request().headers()['x-colab-fit']);
      const key = type + ' ' + r.status();
      activity[key] = (activity[key] || 0) + 1;
    }
  });
  const manifest = page.waitForResponse(
    (r) => r.url() === origin + '/__colab_fit' && r.request().headers()['x-colab-fit'] === 'manifest',
  );
  await page.goto(origin + '/?path=/story/colab-collection-' + id + '--collection', { waitUntil: 'domcontentloaded' });
  // Verify the actual profile selected by the preview.
  const index = await (await manifest).json();
  assert.ok(
    index.dpr === 2 &&
      !index.motion &&
      index.scheme === scheme &&
      index.agent === (await page.evaluate(() => navigator.userAgent)),
  );
  const canvas = page
    .frameLocator('#storybook-preview-iframe')
    .locator('[data-colab-kept]:not([inert]) [data-colab-canvas]');
  await canvas.locator('[data-colab-item]').nth(18).waitFor({ state: 'attached' });

  const startTime = await page.evaluate(() => performance.timeOrigin);
  const probe = await canvas.evaluateHandle(
    (root, { rows, zoom, startTime }) => {
      const visible = (el) => el?.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const items = [...root.querySelectorAll('[data-colab-item]')];
      if (items.length !== 19) throw Error('Expected 19 frames');
      const stats = items.map(() => ({ visits: 0, sharp: false, previous: false, gaps: 0, soft: 0, warmSoft: 0 }));
      // A coarse photo is sharp only where its signed native strips jointly cover the visible slice.
      function stripCoverage(body, band, clip, need) {
        // Measure the inner stage, not the rounded/bordered frame chrome.
        const stage = body.querySelector('img[data-colab-photo]')?.parentElement;
        if (!stage) return false;
        const region = stage.getBoundingClientRect();
        let y = Math.max(clip.top, region.top);
        const until = Math.min(clip.bottom, region.bottom);
        for (const img of body.querySelectorAll('img[data-colab-native-strip]')) {
          const rect = img.getBoundingClientRect();
          const strip = band.strips.find((t) => t.y === Number(img.dataset.colabNativeStrip));
          if (
            !strip ||
            !visible(img) ||
            !img.complete ||
            img.naturalWidth !== strip.cols ||
            img.naturalHeight !== strip.rows ||
            strip.cols < need ||
            rect.top > y + 0.25 ||
            rect.left > region.left + 0.25 ||
            rect.right < region.right - 0.25
          )
            continue;
          y = Math.max(y, rect.bottom);
        }
        return y >= until - 0.25;
      }
      let frame,
        samples = 0,
        invalid = 0,
        firstSampleMs,
        reason;
      let parked = false,
        returns = 0;
      function sample() {
        // Follow the same root and document across sidebar navigation.
        // Start checking again on the first frame that can own input.
        if (root.closest('[data-colab-kept][inert], [data-colab-parked]')) {
          parked = true;
          frame = requestAnimationFrame(sample);
          return;
        }
        if (parked) {
          returns++;
          parked = false;
        }
        const clip = root.getBoundingClientRect();
        const scale = new DOMMatrix(root.querySelector('[data-view=canvas]').style.transform).a;
        if (!root.isConnected || !visible(root) || Math.abs(zoom - scale) > 0.0001) {
          invalid++;
          reason ??= 'canvas or zoom';
        }
        samples++;
        items.forEach((tile, i) => {
          const body = tile.querySelector('[data-status]');
          if (!body) {
            invalid++;
            reason ??= 'missing frame';
            return;
          }
          const box = body.getBoundingClientRect();
          const s = stats[i];
          if (
            Math.min(box.right, clip.right) - Math.max(box.left, clip.left) < 2 ||
            Math.min(box.bottom, clip.bottom) - Math.max(box.top, clip.top) < 2
          ) {
            if (s.previous) s.away = true;
            return;
          }
          if (s.away) {
            s.reentries = (s.reentries ?? 0) + 1;
            s.away = false;
          }
          s.visits++;
          const eligible = rows.find(
            (row) =>
              new URL(row.path, location.origin).searchParams.get('id') === tile.dataset.colabItemStory &&
              row.width === body.clientWidth &&
              (row.levels.some((l) => l.zoom >= zoom) || row.band?.zoom >= zoom || row.topDetail?.zoom >= zoom),
          );
          if (eligible) s.signed = true;
          const image = body.querySelector('img[data-colab-photo],img[data-colab-retiring-photo]');
          const child = body.querySelector('iframe[data-story-frame-open]');
          const real =
            visible(child) &&
            body.dataset.status === 'ready' &&
            child.contentDocument?.querySelector('#storybook-root>*');
          const photo = visible(image) && image.complete && image.naturalWidth;
          const now = Math.round(performance.timeOrigin + performance.now() - startTime);
          if (real || photo) firstSampleMs ??= now;
          if (!real && !photo && s.previous) s.gaps++;
          if (!real && !photo && s.signed) s.emptySigned = (s.emptySigned ?? 0) + 1;
          if (real || photo) s.previous = true;
          if (real) {
            s.real = true;
            return;
          }
          if (!photo) return;
          const row = rows.find((r) => r.levels.some((l) => l.key === image.dataset.colabAsset));
          if (
            !row ||
            new URL(row.path, location.origin).searchParams.get('id') !== tile.dataset.colabItemStory ||
            row.width !== body.clientWidth
          ) {
            invalid++;
            reason ??= 'unknown signed frame';
            return;
          }
          const band = row.band?.zoom >= zoom ? row.band : row.topDetail?.zoom >= zoom ? row.topDetail : undefined;
          if (!row.levels.some((l) => l.zoom >= zoom) && !band) return;
          const need = Math.ceil(body.clientWidth * scale * devicePixelRatio - 0.01);
          s.firstPhotoMs ??= now;
          s.need = need;
          const native = photo >= need && photo >= image.getBoundingClientRect().width * devicePixelRatio - 0.01;
          if (band) {
            const images = [...body.querySelectorAll('img[data-colab-native-strip]')];
            if (images.length > (s.maxStrips ?? 0)) {
              s.maxStrips = images.length;
              const bounds = (r) => [r.left, r.top, r.right, r.bottom];
              s.stripDetail = {
                clip: bounds(clip),
                box: bounds(box),
                stage: bounds(image.parentElement.getBoundingClientRect()),
                strips: images.map((x) => [
                  x.dataset.colabNativeStrip,
                  x.complete,
                  x.naturalWidth,
                  x.naturalHeight,
                  visible(x),
                  ...bounds(x.getBoundingClientRect()),
                ]),
              };
            }
          }
          const strips = band && stripCoverage(body, band, clip, need);
          if (strips) s.stripPixels = band.cols;
          if (native || strips) {
            s.sharp = true;
            s.firstSharpMs ??= now;
          } else {
            s.soft++;
            if (s.sharp || s.real) s.warmSoft++;
            s.minimum = Math.min(s.minimum ?? Infinity, photo);
          }
        });
        frame = requestAnimationFrame(sample);
      }
      frame = requestAnimationFrame(sample);
      return {
        edges() {
          const clip = root.getBoundingClientRect();
          const boxes = items.map((t) => t.querySelector('[data-status]').getBoundingClientRect());
          return {
            left: Math.min(...boxes.map((b) => b.left)) - clip.left,
            right: Math.max(...boxes.map((b) => b.right)) - clip.right,
          };
        },
        stop() {
          cancelAnimationFrame(frame);
          return { samples, invalid, reason, firstSampleMs, stats, returns };
        },
        ready() {
          const clip = root.getBoundingClientRect();
          return items.every((tile, i) => {
            const rect = tile.querySelector('[data-status]').getBoundingClientRect();
            return (
              Math.min(rect.right, clip.right) - Math.max(rect.left, clip.left) < 2 || stats[i].sharp || stats[i].real
            );
          });
        },
        capture() {
          return stats.map((s) => ({ ...s }));
        },
      };
    },
    { rows: index.rows, zoom, startTime },
  );

  const cdp = await page.context().newCDPSession(page);
  const b = await canvas.boundingBox();
  const edges = () => probe.evaluate((p) => p.edges());
  try {
    await canvas.locator('img[data-colab-photo]').first().waitFor({ timeout: 6500 });
  } catch (e) {
    console.error(activity);
    throw e;
  }
  // An upper bound on actual first content. Inspect an interior crop of
  // the first photo in memory only, without saving the test site's pixels.
  const first = await canvas.locator('img[data-colab-photo]').first().boundingBox();
  const clip = { x: first.x + 4, y: first.y + 4, width: first.width - 8, height: Math.min(350, first.height - 8) };
  const pixels = await page.screenshot({ clip });
  const capturedMs = await page.evaluate(() => Math.round(performance.now()));
  const painted = await page.evaluate(async (bytes) => {
    const img = await createImageBitmap(
      new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], { type: 'image/png' }),
    );
    const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
    ctx.drawImage(img, 0, 0);
    img.close();
    const data = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
    return new Set(new Uint32Array(data.buffer)).size > 32;
  }, pixels.toString('base64'));
  assert.ok(painted, 'The first decoded photo still showed a flat surface');
  await delay(1800);
  const initial = await edges();
  const initialAssets = assets.slice();
  const served = (uris) =>
    index.rows
      .flatMap((row) => [...row.levels, ...(row.band?.strips ?? []), ...(row.topDetail?.strips ?? [])])
      .filter((level) => uris.includes(level.key))
      .map((l) => [l.cols, l.rows]);
  assert.ok(initial.left >= 0 && initial.left < 100 && initial.right > 0);
  const endpoints = [];
  if (burst) {
    const span = Math.round(initial.right + 70);
    const wheel = (deltaX) =>
      cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: b.x + b.width * 0.5,
        y: b.y + b.height * 0.25,
        deltaX,
        deltaY: 0,
      });
    const sweep = async (direction, prime) => {
      const steps = Math.ceil(span / (prime ? b.width * 0.75 : 380));
      for (let i = 0; i < steps; i++) {
        await wheel(direction * (Math.round(((i + 1) * span) / steps) - Math.round((i * span) / steps)));
        if (!prime) await delay(13);
        else {
          await delay(250);
          const start = performance.now();
          while (!(await probe.evaluate((p) => p.ready())) && performance.now() - start < 10000) await delay(100);
        }
      }
    };
    await sweep(1, true);
    assert.ok(
      (await probe.evaluate((p) => p.capture())).every((s) => s.sharp || s.real),
      'Warm-up missed a body',
    );
    // Do not insert settle waits or screenshots at the turning points.
    for (const direction of [-1, 1, -1]) {
      await sweep(direction, false);
      endpoints.push(await edges());
    }
    await delay(150);
    assert.ok(endpoints[0].left >= 0 && endpoints[1].right <= 2 && (await edges()).left >= 0, 'Missed burst endpoint');
    assert.ok(
      (await probe.evaluate((p) => p.capture())).every((s) => s.reentries),
      'Missing a warm re-entry',
    );
  } else {
    for (const side of ['right', 'left']) {
      for (let attempt = 0; attempt < 6; attempt++) {
        const e = await edges();
        if (side === 'right' ? e.right <= 0 : e.left >= 0 && e.left <= initial.left + 40) break;
        const dx = side === 'right' ? e.right + (attempt ? 96 : 200) : e.left - initial.left;
        const steps = Math.ceil(Math.abs(dx) / 96);
        for (let i = 0; i < steps; i++) {
          const t = performance.now();
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x: b.x + (attempt ? 24 : b.width * 0.55),
            y: b.y + (attempt ? 16 : b.height * 0.22),
            deltaX: dx / steps,
            deltaY: 0,
          });
          await delay(Math.max(0, 12 - (performance.now() - t)));
        }
        await delay(70);
      }
      const e = await edges();
      endpoints.push(e);
      assert.ok(
        side === 'right' ? e.right <= 2 && e.right > -b.width : e.left >= 0 && e.left <= initial.left + 40,
        'Missed ' + side + ' endpoint',
      );
      await delay(side === 'right' ? 1800 : 1200);
    }
  }
  const firstTraverse = await probe.evaluate((p) => p.capture());
  if (process.env.PAN_VERIFY_MIDDLE === '1') {
    for (let i = 0; i < 14; i++) {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: b.x + b.width * 0.6,
        y: b.y + b.height * 0.22,
        deltaX: 96,
        deltaY: 0,
      });
      await delay(14);
    }
    await delay(2300);
  }
  if (away) {
    const visit = async (key) => {
      await page
        .locator('[data-item-id="colab-collection-' + key + '--collection"]')
        .first()
        .click();
      await page
        .frameLocator('#storybook-preview-iframe')
        .locator('[data-colab-kept="' + key + '"]:not([inert]) [data-colab-canvas]')
        .waitFor({ timeout: 6500 });
      await delay(250);
    };
    for (let i = 0; i < 2; i++) {
      await visit(away);
      await visit(id);
    }
  }
  const result = await probe.evaluate((p) => p.stop());
  const { invalid, stats } = result;
  console.log(
    JSON.stringify({
      capturedMs,
      activity,
      startedWith: served(initialAssets),
      initial,
      endpoints,
      firstTraverse,
      ...result,
    }),
  );
  if (away) assert.equal(result.returns, 2, 'Lost the original warm canvas across sidebar switches');
  assert.equal(invalid, 0, 'The canvas, signature or zoom changed');
  assert.ok(
    stats.every((s) => s.visits),
    'Some frames never crossed the viewport',
  );
  assert.ok(
    stats.some((s) => s.need === Math.ceil(768 * zoom * 2) && s.sharp),
    'Missing native 2x detail on the 768px frame',
  );
  assert.ok(
    !stats.some((s) => s.warmSoft || (s.signed && !s.sharp)),
    'A signed image stayed soft or lost previously visible detail',
  );
  assert.ok(!stats.some((s) => s.gaps), 'Previously visible content disappeared');
} finally {
  await browser.close();
}
