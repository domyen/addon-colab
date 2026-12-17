/* global getComputedStyle, Blob, createImageBitmap, OffscreenCanvas, console, window, top, sessionStorage, document, performance, MutationObserver, HTMLImageElement, URL, DOMMatrix, devicePixelRatio, requestAnimationFrame, navigator */
// Disposable loopback only. The optional evidence folder contains private preview pixels.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const [, , port, mode, seedArg = '7166', start = '0.523', scheme = 'light'] = process.argv;
const generated = process.argv[7] === '--generated';
if (process.env.CANVAS_RUN)
  assert(generated && ['mixed', 'cold', 'fixed'].includes(mode), 'Canvas gate requires the generated grid');
const pressure = generated && (mode === 'mixed' || Number(start) > 0.75);
const budget = process.argv[8];
const overflow = generated && budget === 'overflow';
const large = pressure || budget === '96';
if (generated && !pressure) assert(['48', '96', 'overflow'].includes(budget));
const id = generated ? 'grid-a' : 'responsive-page-review';
assert(/^\d+$/.test(port) && +port >= 1024 && +port <= 65535 && +port !== 7166);
assert(['live', 'photo', 'mixed', 'cold', 'fixed'].includes(mode) && ['light', 'dark'].includes(scheme));
const origin = 'http://127.0.0.1:' + port,
  zoom = Number(start);
const dir = process.env.EVIDENCE;
if (dir) fs.mkdirSync(dir, { mode: 0o700 });
let seed = Number(seedArg);
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  headless: generated,
  ignoreDefaultArgs: generated ? [] : ['about:blank'],
  args: [
    ...(generated ? [] : ['--no-startup-window']),
    '--no-activate',
    '--disable-backgrounding-occluded-windows',
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ],
});
try {
  const context = await browser.newContext({
    viewport: { width: 1680, height: 1030 },
    deviceScaleFactor: 2,
    colorScheme: scheme,
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  });
  const control = await browser.newBrowserCDPSession(),
    {
      browserContextIds: [browserContextId],
    } = await control.send('Target.getBrowserContexts');
  if (generated) await context.newPage();
  else
    await control.send('Target.createTarget', {
      url: 'about:blank',
      background: true,
      newWindow: true,
      browserContextId,
      left: -24000,
      top: -24000,
      width: 1680,
      height: 1030,
    });
  const page = context.pages()[0] || (await context.waitForEvent('page', { timeout: 5000 }));
  const net = [],
    film = [],
    inputs = [];
  let slow = false;
  await page.route('**/*', async (r) => {
    const q = r.request(),
      u = new URL(q.url());
    if (u.origin !== origin || !(q.method() === 'GET' || (q.method() === 'POST' && u.pathname === '/__colab_fit')))
      return r.abort();
    if (slow && u.pathname === '/iframe.html' && u.searchParams.has('id') && !u.searchParams.has('freeze'))
      await delay(700);
    return r.continue();
  });
  await page.addInitScript(
    ({ id, zoom }) => {
      if (window === top && id !== 'grid-a')
        sessionStorage.setItem('addon-colab/canvas-viewport/' + id, JSON.stringify({ x: 45, y: 55, zoom }));
      const events = (window.visualEvents = []);
      const decode = HTMLImageElement.prototype.decode,
        revoke = URL.revokeObjectURL;
      HTMLImageElement.prototype.decode = async function () {
        if (!this.src.startsWith('blob:')) return decode.call(this);
        const t = performance.now();
        try {
          return await decode.call(this);
        } finally {
          events.push([t, performance.now(), this.src, this.naturalWidth, this.naturalHeight]);
        }
      };
      URL.revokeObjectURL = function (url) {
        events.push([performance.now(), 'release', url]);
        return revoke.call(URL, url);
      };
    },
    { id, zoom },
  );
  page.on('response', (r) => {
    if (r.url() === origin + '/__colab_fit') net.push([Date.now(), r.request().headers()['x-colab-fit'], r.status()]);
  });
  if (generated) {
    const { prepare, install } = await import('./canvas-fixture.mjs');
    await install(page, await prepare(browser, pressure, budget === '48' && zoom === 0.523), {
      zoom,
      paused: true,
      large,
      regional: pressure,
      highReturns: budget === 'high-returns',
    });
  }
  const manifest = page.waitForResponse((r) => r.request().headers()['x-colab-fit'] === 'manifest');
  const story = (k) => 'colab-collection-' + k + '--collection';
  const cdp = await context.newCDPSession(page);
  cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    film.push([metadata.timestamp * 1000, data]);
  });
  await page.goto(origin + '/?path=/story/' + story(id), { waitUntil: 'domcontentloaded' });
  const profile = await (await manifest).json();
  assert(
    profile.agent === (await page.evaluate(() => navigator.userAgent)) &&
      profile.scheme === scheme &&
      profile.dpr === 2,
  );
  if (generated) {
    assert.equal(profile.regionalDetail, pressure);
    assert.equal(profile.largeDecodedCache, large);
    if (!pressure) {
      const bytes = profile.rows.reduce((sum, row) => {
        if (!row.levels.length) return sum;
        const level = row.levels.find((l) => l.zoom === zoom) ?? row.band;
        assert.equal(level.zoom, zoom);
        return sum + 4 * level.rows * level.cols;
      }, 0);
      console.log('Native working set MiB', bytes / 2 ** 20, 'budget', large ? 96 : 48, 'overflow', overflow);
      assert.equal(bytes > (large ? 96 : 48) * 2 ** 20, overflow);
    }
    assert.equal(profile.rows.length, 19);
    assert.equal(profile.rows.filter((row) => row.levels.length).length, pressure ? 13 : 14);
  }
  const preview = page.frameLocator('#storybook-preview-iframe');
  const active = (k) => preview.locator('[data-colab-kept="' + k + '"]:not([inert]) [data-colab-canvas]');
  const canvas = active(id),
    tiles = canvas.locator('[data-colab-item]');
  await tiles.nth(18).waitFor({ state: 'attached' });
  const box = await canvas.boundingBox();
  const probe = await canvas.evaluateHandle((root) => {
    const rows = [],
      seen = new Set(),
      failures = [],
      wheels = [],
      ids = new WeakMap();
    const offset = window.frameElement.getBoundingClientRect();
    let phase = 'init',
      doc = 0;
    const marker = top.document.createElement('canvas');
    marker.width = 144;
    marker.height = 8;
    marker.style.cssText = 'position:fixed;top:0;left:0;z-index:2147483647;pointer-events:none';
    // The manager can cover the preview toolbar with its Opening banner.
    // Put the stamp above that banner so those submissions remain readable.
    marker.style.left = offset.x + 'px';
    marker.style.top = offset.y + 'px';
    top.document.body.append(marker);
    const ctx = marker.getContext('2d');
    root.addEventListener(
      'wheel',
      (e) => wheels.push([e.timeStamp, performance.now(), e.deltaX, e.deltaY, e.ctrlKey]),
      true,
    );
    function sample() {
      if (root.closest('[inert],[data-colab-parked]') || !root.isConnected) {
        // Stamp a distinct parked value. A different collection can own
        // most of a short replay. Never score it against the old bounds.
        ctx.fillStyle = 'black';
        ctx.fillRect(0, 0, 144, 8);
        ctx.fillStyle = 'white';
        ctx.fillRect(136, 0, 8, 8);
        return;
      }
      const t = performance.now(),
        clip = root.getBoundingClientRect(),
        a = new DOMMatrix(root.querySelector('[data-view=canvas]').style.transform);
      const items = [...root.querySelectorAll('[data-colab-item]')].map((tile, i) => {
        const body = tile.querySelector('[data-status]'),
          host = tile.querySelector('[data-colab-paint]'),
          b = body.getBoundingClientRect();
        const x = Math.max(b.left, clip.left),
          y = Math.max(b.top, clip.top),
          w = Math.min(b.right, clip.right) - x,
          h = Math.min(b.bottom, clip.bottom) - y;
        const frame = body.querySelector('iframe[data-story-frame-iframe]'),
          photo = body.querySelector('[data-colab-photo],[data-colab-retiring-photo]');
        const prior = body.querySelector('[data-colab-retiring]');
        const visible = (el) => el?.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        const owner = visible(prior)
          ? 'prior'
          : visible(frame) &&
              body.dataset.status === 'ready' &&
              frame.contentDocument?.querySelector('#storybook-root>*')
            ? 'story'
            : visible(photo) && photo.complete && photo.naturalWidth
              ? 'photo'
              : host.hasAttribute('data-colab-placeholder')
                ? 'gray'
                : 'empty';
        if (frame && !ids.has(frame)) ids.set(frame, ++doc);
        const show = w >= 2 && h >= 2;
        if (show) {
          if (owner === 'gray' || owner === 'empty') {
            if (seen.has(i)) failures.push([rows.length, phase, i + 1, owner]);
          } else seen.add(i);
        }
        return {
          n: i + 1,
          x: x + offset.x,
          y: y + offset.y,
          w,
          h,
          left: b.left - clip.left,
          top: b.top - clip.top,
          width: b.width,
          height: body.clientHeight,
          show,
          owner,
          paint: host.dataset.colabPaint,
          status: body.dataset.status,
          inView: host.hasAttribute('data-colab-in-view'),
          held: host.hasAttribute('data-colab-paused-return'),
          doc: ids.get(frame),
          key: photo?.dataset.colabAsset,
          url: photo?.src,
          px: photo?.naturalWidth,
          py: photo?.naturalHeight,
          strips: [...body.querySelectorAll('img[data-colab-native-strip]')]
            .filter(visible)
            .map((im) => [im.naturalWidth, im.naturalHeight, im.dataset.colabNativeStrip, im.src]),
        };
      });
      const seq = rows.length;
      for (let j = 0; j < 18; j++) {
        ctx.fillStyle = ((seq | 65536) >> j) & 1 ? 'white' : 'black';
        ctx.fillRect(j * 8, 0, 8, 8);
      }
      rows.push({ seq, t, time: performance.timeOrigin + t, z: a.a, x: a.e, y: a.f, phase, items });
    }
    // A later animation callback may move the camera after the rAF sample.
    // Stamp the final transform in the same compositor submission.
    new MutationObserver(sample).observe(root.querySelector('[data-view=canvas]'), {
      attributes: true,
      attributeFilter: ['style'],
    });
    function tick() {
      sample();
      requestAnimationFrame(tick);
    }
    tick();
    return {
      rows,
      failures,
      wheels,
      events: window.visualEvents,
      offset: [offset.x, offset.y],
      dpr: devicePixelRatio,
      phase: (p) => (phase = p),
      last: () => rows.at(-1),
      seen: () => [...seen],
    };
  });
  const mark = (p) => probe.evaluate((q, p) => q.phase(p), p);
  const last = () => probe.evaluate((q) => q.last());
  // Headless Shell and desktop Chromium interpret CDP wheel deltas differently at DPR 2.
  // Calibrate against the delivered event before the measured gesture starts.
  let correction = 1;
  let calibrated = !generated;
  const wheel = async (dx, dy = 0, ctrl = false, x = 0.5, y = 0.21) => {
    const e = {
      type: 'mouseWheel',
      x: box.x + x * box.width,
      y: box.y + y * box.height,
      deltaX: dx * correction,
      deltaY: dy * correction,
      modifiers: ctrl ? 2 : 0,
    };
    const t = Date.now();
    await cdp.send('Input.dispatchMouseEvent', e);
    inputs.push([t, Date.now(), e]);
    if (!calibrated && dx) {
      await delay(100);
      const received = await probe.evaluate((q) => q.wheels.at(-1)?.[2]);
      correction = dx / received;
      assert(Math.abs(correction - 1) < 0.01 || Math.abs(correction - 2) < 0.01, 'wheel calibration ' + correction);
      console.log('CDP wheel multiplier', correction);
      calibrated = true;
    }
  };
  await cdp.send('Performance.enable');
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 85,
    maxWidth: 1008,
    maxHeight: 618,
    everyNthFrame: 1,
  });
  const sufficient = (i) => {
    const row = profile.rows[i.n - 1];
    const tier = row.levels.find((l) => l.key === i.key);
    if (!tier || tier.cols !== i.px || tier.rows !== i.py) return false;
    const cols = Math.ceil(row.width * zoom * 2),
      rows = Math.ceil(row.height * zoom * 2);
    if (i.px >= cols && i.py >= rows) return true;
    return (
      !!row.band &&
      row.band.cols >= cols &&
      row.band.rows >= rows &&
      row.band.strips.every((s) => i.strips.some(([w, h, y]) => w === s.cols && h === s.rows && +y === s.y))
    );
  };
  const waitVisible = async () => {
    for (let k = 0; k < 80; k++) {
      await delay(100);
      if (
        (await last()).items.every(
          (i) =>
            !i.show ||
            i.owner === 'story' ||
            (i.owner === 'photo' && (!generated || (pressure ? zoom <= 0.75 : sufficient(i)))),
        )
      )
        return;
    }
  };
  try {
    if (mode === 'live' || mode === 'photo') {
      await waitVisible();
      await wheel((await last()).items[3].left - 60);
      await delay(300);
      if (mode === 'live') await wheel(0, -100 * Math.log(0.94 / zoom), true, 0.3, 0.14);
      await delay(400);
      console.log(
        'target',
        (await last()).z,
        (await last()).items.slice(3, 6).map((i) => [i.n, i.left, i.top, i.owner]),
      );
      for (const n of mode === 'live' ? [5, 4, 5, 4] : [5, 4]) {
        const tile = tiles.nth(n - 1),
          button = tile.locator('[data-story-frame-live-toggle]');
        const ready = tile.locator('[data-status="ready"] iframe[data-story-frame-iframe]');
        if (mode === 'live') await ready.waitFor({ timeout: 12000 });
        else await tile.locator('img[data-colab-photo]').first().waitFor();
        if (await tile.locator('[data-story-frame-live]').count()) {
          await mark('pause-' + n);
          await button.click();
          await delay(300);
          await ready.waitFor({ timeout: 10000 });
        }
        slow = n === 5;
        await mark('live-' + n);
        await button.click();
        if (mode === 'live' && n === 5 && (await tile.locator('[data-colab-retiring]').count())) {
          await delay(70);
          await button.click();
          await delay(60);
          await button.click();
        }
        await tile
          .locator('[data-story-frame-live] [data-status="ready"] iframe[data-story-frame-iframe]')
          .waitFor({ timeout: 11000 });
        await delay(160);
        const child = await ready.elementHandle().then((el) => el.contentFrame());
        await child.evaluate(() =>
          document.addEventListener('pointermove', () => (window.gotPointer = true), { once: true }),
        );
        const bounds = await ready.boundingBox();
        await page.mouse.move(Math.max(bounds.x, box.x) + 42, bounds.y + 45, { steps: 3 });
        await child.waitForFunction(() => window.gotPointer, {}, { timeout: 2000 });
        // Exercise an actual control in the newly live document. Its
        // hamburger bar animates to opacity zero when the menu opens.
        const menu = child.locator('[aria-label="Toggle Menu"]').first();
        await menu.click({ timeout: 2500 });
        await child.waitForFunction(
          () =>
            Array.from(document.querySelectorAll('[aria-label="Toggle Menu"] div')).some(
              (el) => getComputedStyle(el).opacity === '0',
            ),
          {},
          { timeout: 2500 },
        );
        await menu.click({ timeout: 2500 });
        assert(
          await ready.evaluate((el) => {
            const b = el.getBoundingClientRect();
            return (
              !el.inert &&
              document.elementFromPoint(Math.max(1, b.left) + 20, b.top + 20) === el &&
              !el.parentElement.querySelector('[data-colab-retiring]')
            );
          }),
        );
      }
    } else {
      await mark('prime');
      if (mode !== 'cold') {
        await waitVisible();
        if (!generated && zoom > 0.75) await delay(1800);
        for (let i = 0; i < 18; i++) {
          const end = (await last()).items.at(-1),
            dx = end.left + end.width - box.width + 55;
          if (dx < 4) break;
          await wheel(Math.min(box.width * 0.72, dx));
          await delay(260);
          await waitVisible();
          if (!generated && zoom > 0.75) await delay(1300);
        }
        await delay(550);
        console.log('primed', await probe.evaluate((q) => q.seen()));
      }
      for (let round = 0; round < 4; round++) {
        const dir = (round % 2 ? 1 : -1) * (mode === 'cold' ? -1 : 1);
        await mark('edge-' + round);
        for (let i = 0; i < (generated ? 64 : 45); i++) {
          const state = await last(),
            edge = dir > 0 ? state.items.at(-1) : state.items[0];
          if (dir > 0 ? edge.left + edge.width < box.width - 8 : edge.left > 5) break;
          const dx = dir * (220 + random() * 365);
          await wheel(dx, mode === 'fixed' ? 0 : Math.sin(i / 3) * 42);
          await delay(3 + random() * 19);
        }
        if (mode !== 'fixed') {
          await mark('reverse-' + round);
          for (const speed of [1, 0.8, 0.57, 0.29, 0.12, 0.03]) await wheel(-dir * speed * 510, dir * speed * 120);
          await mark('zoom-' + round);
          const z = (await last()).z;
          const delta = -100 * Math.log([0.93, 0.235, 0.64, 0.36][round] / z);
          for (let i = 0; i < 5; i++) {
            await wheel(0, delta / 5, true, 0.15 + random() * 0.65, 0.13 + random() * 0.27);
            await wheel(-dir * 95, 25 - dir * 38);
          }
          await delay(65);
          await mark('return-' + round);
          for (const speed of [1, 0.8, 0.6, 0.35, 0.18]) await wheel(dir * speed * 515, -speed * 120);
        }
        await delay(240);
        if (round === 1 || round === 3) {
          await mark('sidebar-' + round);
          for (const k of generated ? ['grid-b', 'grid-c', id] : ['web-review-buttons', 'ui-context-54d727f8', id]) {
            await page
              .locator('[data-item-id="' + story(k) + '"]')
              .first()
              .click();
            await active(k).waitFor({ timeout: 10000 });
            await delay(400);
          }
          await wheel(-dir * 640);
          await wheel(dir * 640);
        }
      }
      if (overflow) {
        // Over the limit, revisit every body after motion. A compressed hit or
        // a permanently softened thumbnail does not establish recovery.
        await mark('recovery');
        const recovered = new Set();
        for (let n = 0; n < 20; n++) {
          await delay(260);
          await waitVisible();
          const { items } = await last();
          for (const item of items.filter((i) => i.show)) {
            assert(item.owner === 'story' || sufficient(item), 'failed recovery ' + item.n);
            recovered.add(item.n);
          }
          const dx = items[0].left - 45;
          if (dx >= -4) break;
          await wheel(Math.max(-box.width * 0.68, dx));
        }
        assert.equal(recovered.size, 19, 'missing recovery');
      }
      await delay(500);
    }
  } finally {
    await cdp.send('Page.stopScreencast');
    const report = await probe.evaluate((q) => ({ ...q, seen: q.seen() }));
    const memory = await cdp.send('Performance.getMetrics');
    const waits = report.wheels.map(([t, at]) => at - t).sort((a, b) => a - b);
    console.log(
      'wheel p95 ms',
      waits[Math.floor(waits.length * 0.95)],
      'peak documents',
      Math.max(...report.rows.map((r) => r.items.filter((i) => i.doc).length)),
    );
    console.log(
      'seq',
      report.rows.length,
      'film',
      film.length,
      'seen',
      report.seen.length,
      'gaps',
      report.failures.length,
      report.failures.slice(0, 3),
      'dpr',
      report.dpr,
    );
    if (dir) {
      fs.writeFileSync(
        dir + '/report.json',
        JSON.stringify({
          mode,
          seed: Number(seedArg),
          zoom,
          scheme,
          ...report,
          net,
          inputs,
          profile,
          memory,
          film: film.map((f) => f[0]),
        }),
      );
      film.forEach(([, bytes], i) => fs.writeFileSync(dir + '/' + i + '.jpg', Buffer.from(bytes, 'base64')));
    }
    // Read the paint stamp in the actual JPEG. Timestamps alone can pair a
    // fast reversal with the previous camera. Measure interior pixels in
    // browser batches after stopping capture, off the gesture path.
    const painted = new Set(),
      bad = [],
      firstPaint = {},
      samples = [];
    let mapped = 0,
      parked = 0;
    const filmRows = report.rows.map((r) =>
      r.items.filter((i) => i.show).map(({ n, x, y, w, h }) => ({ n, x, y, w, h })),
    );
    await page.evaluate((rows) => {
      window.filmRows = rows;
    }, filmRows);
    for (let start = 0; start < film.length; start += 12) {
      const read = await page.evaluate(
        async ({ frames, offset }) => {
          const result = [];
          for (const bytes of frames) {
            const bmp = await createImageBitmap(new Blob([Uint8Array.fromBase64(bytes)], { type: 'image/jpeg' }));
            const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d', { willReadFrequently: true });
            ctx.drawImage(bmp, 0, 0);
            bmp.close();
            const { width, height } = ctx.canvas;
            const data = ctx.getImageData(0, 0, width, height).data;
            const pixel = (x, y) =>
              data[4 * (Math.floor((y * height) / 1030) * width + Math.floor((x * width) / 1680)) + 1];
            let stamp = 0;
            for (let j = 0; j < 18; j++) if (pixel(offset[0] + 4 + j * 8, offset[1] + 4) > 127) stamp |= 1 << j;
            const seq = stamp & 65535;
            if (stamp === 131072) {
              result.push('parked');
              continue;
            }
            if (stamp >> 16 !== 1 || !window.filmRows[seq]) {
              result.push(null);
              continue;
            }
            const crops = [];
            for (const i of window.filmRows[seq]) {
              if (i.w < 16 || i.h < 14) continue;
              let colored = 0;
              let sum = 0,
                q = 0,
                n = 0;
              for (let y = i.y + 3; y < i.y + i.h - 3; y += 3)
                for (let x = i.x + 6; x < i.x + i.w - 6; x += 3) {
                  const p = pixel(x, y);
                  const at = 4 * (Math.floor((y * height) / 1030) * width + Math.floor((x * width) / 1680));
                  if (Math.max(data[at], p, data[at + 2]) - Math.min(data[at], p, data[at + 2]) > 50) colored++;
                  sum += p;
                  q += p * p;
                  n++;
                }
              const mean = sum / n;
              crops.push([i.n, Math.round(mean), +Math.sqrt(Math.max(0, q / n - mean * mean)).toFixed(2), colored / n]);
            }
            result.push({ seq, crops });
          }
          return result;
        },
        { frames: film.slice(start, start + 12).map((f) => f[1]), offset: report.offset },
      );
      read.forEach((frame, j) => {
        if (frame === 'parked') {
          parked++;
          return;
        }
        if (!frame) return;
        mapped++;
        const { seq, crops } = frame,
          row = report.rows[seq];
        for (const [n, mean, sd, saturation] of crops) {
          const i = row.items[n - 1],
            sample = [start + j, seq, row.phase, n, i.owner, mean, sd, saturation];
          samples.push(sample);
          // This fixture uses a neutral rectangle near 221. The two
          // ContextScreen hero crops are dark and varied in both schemes.
          const gray = generated ? i.w >= 80 && i.h >= 45 && saturation < 0.1 : mean >= 218 && mean <= 224 && sd < 10;
          const white = (n === 4 || n === 5) && mean >= 244 && sd < 8 && row.phase.startsWith('live-');
          if (painted.has(n) && (gray || white)) bad.push(sample);
          if (!gray && !white && sd > 6 && i.owner !== 'gray' && i.owner !== 'empty') {
            painted.add(n);
            firstPaint[n] ??= sample;
          }
        }
      });
    }
    console.log({ mapped, parked, painted: painted.size, bad: bad.length, firstBad: bad[0] });
    if (dir) fs.writeFileSync(dir + '/pixels.json', JSON.stringify({ mapped, parked, bad, firstPaint, samples }));
    assert(mapped > 20 && mapped >= (film.length - parked) * 0.98);
    if (generated && mode === 'cold') {
      assert(painted.size > 0, 'No cold content');
      for (let j = 0; j < 4; j++)
        assert(
          samples.some((s) => s[2] === 'edge-' + j),
          'Missing cold edge ' + j,
        );
    }
    if (mode === 'mixed' || mode === 'fixed') {
      assert.equal(painted.size, 19);
      if (generated && !pressure) {
        const sharp = new Set(),
          soft = [];
        for (const row of report.rows)
          for (const item of row.items) {
            if (!item.show) continue;
            if (item.owner === 'story' || sufficient(item)) sharp.add(item.n);
            else if (sharp.has(item.n)) soft.push([row.seq, item.n, item.owner, item.px]);
          }
        console.log('Retina coverage', sharp.size, 'warm downgrade samples', soft.length, soft.slice(0, 3));
        assert.equal(sharp.size, 19);
        if (overflow) {
          const recovery = report.rows.find((row) => row.phase === 'recovery');
          assert(recovery, 'no paced recovery sweep');
          const fastDowngrades = soft.filter(([seq]) => seq < recovery.seq).length;
          const diagnostic = { budgetMiB: 48, fastDowngrades, warmDowngrades: soft.length, samples: soft };
          if (dir) fs.writeFileSync(dir + '/overflow.json', JSON.stringify(diagnostic));
          console.log(
            'OVER BUDGET – fast / paced downgrades',
            fastDowngrades,
            soft.length - fastDowngrades,
            process.env.CANVAS_EXTRA_PRESSURE === '1' ? '(strict)' : '(paced diagnostic)',
          );
          assert.equal(fastDowngrades, 0, 'lost warm detail on the 52.3% reversal');
        }
        if (!overflow || process.env.CANVAS_EXTRA_PRESSURE === '1') assert.equal(soft.length, 0);
        for (const [i, r] of profile.rows.entries())
          if (r.levels.length)
            assert(
              report.rows.some((s) => s.items[i].show && sufficient(s.items[i])),
              'missing signed tier ' + i,
            );
      }
      if (pressure && zoom > 0.75) {
        const ready = report.rows.findLast((r) => r.phase === 'prime');
        const measured = ready.items.filter((i) => i.owner === 'story' && i.height !== profile.rows[i.n - 1].height);
        console.log('measured height disagreements', measured.length);
        assert(measured.length >= 1, 'missing measured fallbacks');
        assert.equal(ready.items.filter((i) => i.owner === 'story').length, 19, 'lost a retained document');
        for (const item of ready.items)
          assert.equal(report.rows.at(-1).items[item.n - 1].doc, item.doc, 'reloaded ' + item.n);
      }
      if (generated) {
        assert.equal(report.seen.length, 19);
        assert(report.rows.some((r) => r.items.some((i) => i.owner === 'story')));
        if (zoom <= 0.75) assert(report.rows.some((r) => r.items.some((i) => i.owner === 'photo')));
        for (let i = 0; i < 19; i++)
          assert(
            report.rows.some(
              (row, k) => k && row.items[i].show && !report.rows[k - 1].items[i].show && row.phase !== 'prime',
            ),
            'No re-entry ' + i,
          );
      }
      for (let j = 0; j < 4; j++)
        assert(
          samples.some((s) => s[2] === 'edge-' + j),
          'Missing edge ' + j,
        );
      if (mode === 'mixed')
        for (let j = 0; j < 4; j++)
          assert(
            samples.some((s) => s[2] === 'zoom-' + j),
            'Missing zoom ' + j,
          );
    }
    if (mode === 'live' || mode === 'photo')
      for (const n of [4, 5]) assert(samples.some((s) => s[2] === 'live-' + n && s[3] === n));
    assert.equal(bad.length, 0, 'A painted frame went gray or Live flashed white');
    assert.equal(report.failures.length, 0);
  }
} finally {
  await browser.close();
}
