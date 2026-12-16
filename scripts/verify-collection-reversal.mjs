// Against a disposable signed 2x fixture, after warming its dependencies:
// CHROME=... node scripts/verify-collection-reversal.mjs <port> <source> <interrupted> <third>
// Use visually varied signed pages at 26% zoom. No screenshots are written.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const [, , port, a, b, c] = process.argv;
assert(/^\d+$/.test(port) && +port >= 1024 && +port <= 65535);
assert(new Set([a, b, c]).size === 3 && [a, b, c].every((k) => k && /^[a-z0-9-]+$/.test(k)));
const origin = 'http://127.0.0.1:' + port;
const story = (k) => 'colab-collection-' + k + '--collection';
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  headless: false,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 2100, height: 1280 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    reducedMotion: 'no-preference',
    serviceWorkers: 'block',
  });
  await page.route('**/*', (r) => {
    const req = r.request(),
      u = new URL(req.url());
    return u.origin === origin && (req.method() === 'GET' || (u.pathname === '/__colab_fit' && req.method() === 'POST'))
      ? r.continue()
      : r.abort();
  });
  await page.addInitScript(
    (keys) => {
      if (window === top)
        for (const k of keys)
          sessionStorage.setItem('addon-colab/canvas-viewport/' + k, JSON.stringify({ x: 45, y: 40, zoom: 0.26 }));
    },
    [a, b, c],
  );
  const row = (k) => page.locator('[data-item-id="' + story(k) + '"]').first();
  const frame = page.frameLocator('#storybook-preview-iframe');
  const active = (k) => frame.locator('[data-colab-kept="' + k + '"]:not([inert]) [data-colab-canvas]');
  const ready = async (k) => {
    await page.waitForURL((u) => u.searchParams.get('path') === '/story/' + story(k));
    await active(k)
      .locator('img[data-colab-photo], [data-status="ready"] iframe[data-story-frame-iframe]')
      .first()
      .waitFor({ timeout: 10000 });
  };
  await page.goto(origin + '/?path=/story/' + story(c), { waitUntil: 'domcontentloaded' });
  await ready(c);
  await page.waitForTimeout(900);
  await row(a).click();
  await ready(a);
  await page.waitForTimeout(2000);
  assert.ok(await active(a).locator('img[data-colab-photo]').count(), 'Expected signed source photos');
  const monitor = await page.evaluateHandle((interrupted) => {
    const preview = document.querySelector('#storybook-preview-iframe');
    const doc = preview.contentDocument,
      origin = doc.defaultView.performance.timeOrigin;
    const errors = new Set(),
      clicks = [];
    const visible = (e) => e?.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    let samples = 0,
      raf,
      veto = false;
    document.addEventListener(
      'click',
      (event) => {
        const id = event.target.closest('[data-item-id]')?.dataset.itemId;
        if (!id) return;
        clicks.push(performance.now());
        // A destination already on screen at the click is a legitimate source.
        veto = id !== 'colab-collection-' + interrupted + '--collection' && !!doc.querySelector('[data-colab-handoff]');
      },
      true,
    );
    function tick() {
      samples++;
      if (doc !== preview.contentDocument || origin !== preview.contentWindow.performance.timeOrigin) {
        errors.add('preview document replaced');
        return;
      }
      const cover = doc.querySelector('[data-colab-handoff]');
      const owners = doc.querySelectorAll('[data-colab-kept]:not([inert])');
      const host = cover ?? owners[0];
      if (owners.length !== (cover ? 0 : 1) || (cover && !doc.querySelector('[data-colab-handoff-shield]')))
        errors.add('invalid ownership');
      if (veto && !cover && host?.dataset.colabKept === interrupted) errors.add('abandoned destination activated');
      const canvas = host?.querySelector('[data-colab-canvas]');
      const clip = canvas?.getBoundingClientRect();
      const pixels =
        visible(canvas) &&
        [
          ...canvas.querySelectorAll('img[data-colab-photo], [data-status="ready"] iframe[data-story-frame-iframe]'),
        ].some((el) => {
          if (!visible(el) || (el.tagName === 'IMG' && (!el.complete || !el.naturalWidth))) return false;
          const r = el.getBoundingClientRect();
          return (
            Math.min(clip.right, r.right) > Math.max(clip.left, r.left) &&
            Math.min(clip.bottom, r.bottom) > Math.max(clip.top, r.top)
          );
        });
      if (!pixels) errors.add('no visible content');
      raf = requestAnimationFrame(tick);
    }
    tick();
    return {
      stop() {
        cancelAnimationFrame(raf);
        return { samples, errors: [...errors], clicks };
      },
    };
  }, b);
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ sessionId, data }) => {
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    frames.push(data);
  });
  await cdp.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 65,
    maxWidth: 480,
    maxHeight: 300,
    everyNthFrame: 1,
  });
  for (const [delay, last] of [
    [35, a],
    [46, a],
    [38, a],
    [55, a],
    [40, c],
  ]) {
    const [first, end] = await Promise.all([b, last].map((k) => row(k).boundingBox()));
    const click = (r) => page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await click(first);
    await page.waitForTimeout(delay);
    await click(end);
    await page.waitForTimeout(850);
    await ready(last);
  }
  await cdp.send('Page.stopScreencast');
  const result = await monitor.evaluate((m) => m.stop());
  // Sample compositor output independently of DOM readiness. Exclude the sidebar
  // and toolbars. A solid preparing screen can cover a perfectly populated DOM.
  const blank = await page.evaluate(async (images) => {
    const ctx = new OffscreenCanvas(64, 40).getContext('2d', { willReadFrequently: true });
    let count = 0;
    for (const image of images) {
      const bitmap = await createImageBitmap(
        new Blob([Uint8Array.from(atob(image), (x) => x.charCodeAt(0))], { type: 'image/jpeg' }),
      );
      ctx.drawImage(bitmap, 0, 0, 64, 40);
      bitmap.close();
      const bytes = ctx.getImageData(12, 6, 49, 32).data;
      let min = 255,
        max = 0;
      for (let i = 0; i < bytes.length; i += 4) {
        min = Math.min(min, bytes[i]);
        max = Math.max(max, bytes[i]);
      }
      if (max - min < 24) count++;
    }
    return count;
  }, frames);
  const intervals = result.clicks.filter((_, i) => i % 2).map((t, i) => Math.round(t - result.clicks[2 * i]));
  console.log({ samples: result.samples, frames: frames.length, blank, intervals, errors: result.errors });
  assert.deepEqual(result.errors, []);
  assert(frames.length >= 10 && blank === 0);
  assert(intervals.length === 5 && intervals.some((ms) => ms >= 45 && ms <= 80), 'No reversal near 60 ms');
} finally {
  await browser.close();
}
