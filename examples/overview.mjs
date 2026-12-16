/* global URL, navigator, requestAnimationFrame, location */
// Example project-owned adapter. Requires playwright-core and a local Chromium
// executable. Nothing launches on import. Use only for trusted public stories.
import { chromium } from 'playwright-core';

export function publicOverviews({ executablePath, agent, dpr = 1, motion = false, scheme = 'light', frames }) {
  return {
    agent,
    dpr,
    motion,
    scheme,
    frames,
    async capture({ url, width, height, level, cols, rows, signal }) {
      const { origin, hostname, protocol, pathname, searchParams } = new URL(url);
      if (
        signal.aborted ||
        protocol !== 'http:' ||
        hostname !== '127.0.0.1' ||
        pathname !== '/iframe.html' ||
        searchParams.get('freeze') !== 'finished' ||
        searchParams.get('embed') !== 'true'
      )
        return;
      const browser = await chromium.launch({
        executablePath,
        headless: true,
        args: [
          '--disable-background-networking',
          '--proxy-server=http://127.0.0.1:1',
          '--proxy-bypass-list=127.0.0.1',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
        ],
      });
      const abort = () => void browser.close();
      try {
        if (signal.aborted) return;
        signal.addEventListener('abort', abort, { once: true });
        const page = await browser.newPage({
          viewport: { width: Math.ceil(cols / dpr), height: Math.ceil(rows / dpr) },
          deviceScaleFactor: dpr,
          reducedMotion: motion ? 'reduce' : 'no-preference',
          colorScheme: scheme,
          serviceWorkers: 'block',
        });
        if ((await page.evaluate(() => navigator.userAgent)) !== agent) return;
        const shell = origin + '/__colab_local_capture';
        let unsafe = false;
        // Restrict Storybook's dev sockets to this exact local origin too.
        await page.routeWebSocket('**/*', (socket) => {
          if (new URL(socket.url()).origin === origin.replace('http:', 'ws:')) socket.connectToServer();
          else {
            unsafe = true;
            void socket.close();
          }
        });
        page.on('pageerror', () => {
          unsafe = true;
        });
        page.on('response', (res) => {
          if (res.status() >= 300 && res.status() !== 304) unsafe = true;
        });
        await page.route('**/*', async (route) => {
          const req = route.request(),
            u = new URL(req.url());
          if (req.url() === shell && req.frame() === page.mainFrame())
            return route.fulfill({
              contentType: 'text/html',
              body: '<!doctype html><style>body{margin:0;overflow:hidden;background:white}iframe{border:0;display:block;transform-origin:0 0}</style><iframe></iframe>',
            });
          const headers = await req.allHeaders();
          if (
            u.origin !== origin ||
            !['GET', 'HEAD'].includes(req.method()) ||
            (req.isNavigationRequest() && req.url() !== url) ||
            headers.authorization ||
            headers.cookie
          ) {
            unsafe = true;
            return route.abort();
          }
          return route.continue();
        });
        await page.goto(shell);
        await page.locator('iframe').evaluate(
          (f, { url, width, height, level, dpr }) => {
            f.width = String(width);
            f.height = String(height);
            f.style.transform =
              'translate(' + level.dx / dpr + 'px,' + level.dy / dpr + 'px) scale(' + level.zoom + ')';
            f.src = url;
          },
          { url, width, height, level, dpr },
        );
        const story = page.frameLocator('iframe');
        await story.locator('#storybook-freeze-after-finished').waitFor({ state: 'attached', timeout: 5000 });
        if (unsafe || signal.aborted || !(await page.locator('iframe').evaluate(preparePublicImages))) return;
        const ready = await page.locator('iframe').evaluate(
          async (f, { url, width, height }) => {
            const w = f.contentWindow,
              d = f.contentDocument;
            await d.fonts.ready;
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            return (
              w.innerWidth === width &&
              w.innerHeight === height &&
              d.URL === url &&
              w.scrollX === 0 &&
              w.scrollY === 0 &&
              !d.cookie &&
              d.body.classList.contains('sb-show-main') &&
              !!d.querySelector('#storybook-root>*') &&
              !d.querySelector(
                '#storybook-root :is(iframe,object,embed,video,audio,canvas,form,input,select,textarea,[contenteditable],[data-private]),[data-colab-pin]',
              ) &&
              [...d.images].every(
                (img) =>
                  img.complete &&
                  img.naturalWidth > 0 &&
                  new URL(img.currentSrc || img.src, d.URL).origin === location.origin,
              )
            );
          },
          { url, width, height },
        );
        if (!ready || unsafe || signal.aborted) return;
        const image = await page.screenshot({ type: 'png', scale: 'device' });
        return !unsafe && !signal.aborted ? image : undefined;
      } finally {
        signal.removeEventListener('abort', abort);
        await browser.close();
      }
    },
  };
}

// Run only in a disposable capture document, after allowing the story and
// before the final source and layout checks. The preview itself is untouched.
export async function preparePublicImages(frame) {
  const doc = frame.contentDocument;
  if (!doc || doc.URL !== frame.src || doc.cookie || !doc.getElementById('storybook-freeze-after-finished'))
    return false;
  const lazy = [...doc.images].filter((img) => img.loading === 'lazy' && !img.complete);
  if (!lazy.length) return true;
  if (lazy.some((img) => !img.src || new URL(img.currentSrc || img.src, doc.URL).origin !== location.origin))
    return false;
  const before = lazy.map((img) => ({ loading: img.getAttribute('loading'), box: img.getBoundingClientRect() }));
  let timer;
  try {
    for (const img of lazy) img.loading = 'eager';
    await Promise.race([
      Promise.allSettled(lazy.map((img) => img.decode())),
      new Promise((resolve) => {
        timer = globalThis.setTimeout(resolve, 1250);
      }),
    ]);
  } finally {
    globalThis.clearTimeout(timer);
    lazy.forEach((img, i) => img.setAttribute('loading', before[i].loading));
  }
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return (
    doc === frame.contentDocument &&
    lazy.every((img, i) => {
      const current = img.getBoundingClientRect();
      return (
        img.isConnected &&
        img.complete &&
        img.naturalWidth &&
        ['x', 'y', 'width', 'height'].every((k) => current[k] === before[i].box[k])
      );
    })
  );
}
