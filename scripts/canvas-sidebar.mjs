import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { install, url, story, viewport, keys } from './canvas-fixture.mjs';
import { film, out } from './canvas-film.mjs';

export async function sidebar(browser, fixture) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme: 'dark' });
  try {
    const { requests, errors } = await install(page, fixture, { zoom: 0.26, paused: true });
    const [a, b, c, d, e] = keys;
    const root = page.frameLocator('#storybook-preview-iframe');
    const active = (k) => root.locator('[data-colab-kept="' + k + '"]:not([inert]) [data-colab-canvas]');
    const row = (k) => page.locator('[data-item-id="' + story(k) + '"]').first();
    const first = (k) => active(k).locator('[data-colab-item]').first().locator('img[data-colab-photo]');
    const ready = async (k) => {
      await page.waitForURL((url) => url.searchParams.get('path') === '/story/' + story(k));
      await first(k).waitFor();
      assert.equal(await root.locator('[data-colab-kept]:not([inert])').count(), 1);
      const level = await first(k).evaluate((im) => [im.dataset.colabAsset, im.naturalWidth, im.naturalHeight]);
      const source = fixture.rows[keys.indexOf(k) * 2].levels.find((l) => l.key === level[0]);
      assert(source && source.zoom >= 0.26, 'missing detail ' + k);
      assert.deepEqual(level, [source.key, source.cols, source.rows]);
      return level;
    };
    await page.goto(url(a), { waitUntil: 'domcontentloaded' });
    const initial = await ready(a);
    await page.waitForTimeout(450);
    const host = await active(a).elementHandle();
    const camera = () =>
      active(a)
        .locator('[data-view=canvas]')
        .evaluate((el) => el.style.transform);
    const transform = await camera();
    const rect = await first(a).boundingBox();
    const clip = { x: Math.round(rect.x + 13), y: Math.round(rect.y + 47), width: 64, height: 35 };
    const doc = await host.evaluate((el) => el.ownerDocument.defaultView.performance.timeOrigin);
    const monitor = await page.evaluateHandle(
      ([key, asset, cols, rows]) => {
        const preview = document.querySelector('#storybook-preview-iframe');
        const doc = preview.contentDocument;
        const issues = new Set(),
          events = [];
        let raf;
        const tick = () => {
          const owners = doc.querySelectorAll('[data-colab-kept]:not([inert])');
          const cover = doc.querySelector('[data-colab-handoff]');
          if (doc !== preview.contentDocument) issues.add('reload');
          if (owners.length !== (cover ? 0 : 1)) issues.add('ambiguous input owner');
          const id = owners[0]?.dataset.colabKept;
          const photo = owners[0]?.querySelector('[data-colab-item] img[data-colab-photo]');
          if (
            id === key &&
            (!photo?.complete ||
              photo.dataset.colabAsset !== asset ||
              photo.naturalWidth < cols ||
              photo.naturalHeight < rows)
          )
            issues.add('warm downgrade');
          events.push([performance.now(), id, !!cover, photo?.naturalWidth]);
          raf = requestAnimationFrame(tick);
        };
        tick();
        return () => {
          cancelAnimationFrame(raf);
          return { events, issues: [...issues] };
        };
      },
      [a, ...initial],
    );
    const finish = await film(page, 'RET-01-03-dark', clip);
    const visits = [];
    for (const k of [b, a, b, c, a, b, c, d, e, a]) {
      const start = performance.now();
      await row(k).click();
      const detail = await ready(k);
      if (k === a) {
        assert.deepEqual(detail, initial);
        assert.equal(await camera(), transform);
        assert.equal(await active(k).evaluate((el) => el.ownerDocument.defaultView.performance.timeOrigin), doc);
        if (visits.length === 1) assert(await host.evaluate((el) => el.isConnected));
      }
      visits.push([k, Math.round(performance.now() - start), detail]);
      await page.waitForTimeout(180);
    }
    for (const target of [a, b, c]) {
      await row(b).click();
      await page.waitForTimeout(45);
      await row(target).click();
      await ready(target);
      await page.waitForTimeout(300);
      await ready(target);
      if (target !== a) {
        await row(a).click();
        await ready(a);
      }
    }
    const result = await monitor.evaluate((stop) => stop());
    writeFileSync(join(out, 'RET-01-03.json'), JSON.stringify({ visits, requests, ...result }));
    console.log(
      'returns',
      visits.map(([id, ms]) => [id, ms]),
      result.issues,
    );
    await finish();
    assert.deepEqual(result.issues, []);
    assert.equal(requests.filter((key) => key === initial[0]).length, 1, 'repeat asset fetch');
    assert.equal(requests.filter((key) => key === 'manifest').length, 1);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(550);
      await ready(a);
    }
    assert.equal(requests.filter((key) => key === 'manifest').length, 3, 'profile re-admission');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}
