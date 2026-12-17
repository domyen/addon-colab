import { cache } from './canvas-cache.mjs';
import assert from 'node:assert/strict';
import { grid } from './canvas-grid.mjs';
import { launch, SB } from './collection-lib.mjs';
import { prepare } from './canvas-fixture.mjs';
import { direct } from './canvas-direct.mjs';
import { sidebar } from './canvas-sidebar.mjs';
const { browser } = await launch();
try {
  const fixture = await prepare(browser);
  // OPEN-00 tests both the directly loaded preview and the manager path.
  const preview = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  try {
    for (const idle of [0, 1500]) {
      await preview.waitForTimeout(idle);
      const response = await preview.goto(SB + grid[0].path);
      assert(response.ok());
      await preview.locator('[data-grid="0"]').waitFor({ timeout: 10000 });
      assert.equal(await preview.getByRole('button').innerText(), 'Open 0');
      console.log('OPEN-00 direct preview after', idle, 'ms idle', browser.version());
    }
  } finally {
    await preview.close();
  }
  for (const scheme of ['light', 'dark']) {
    for (const profile of ['match', 'miss', 'off']) await direct(browser, fixture, profile, scheme);
    for (const index of [1, 2])
      for (const profile of ['match', 'off']) await direct(browser, fixture, profile, scheme, index);
  }
  await sidebar(browser, fixture);
  await cache(browser, fixture);
} finally {
  await browser.close();
}
