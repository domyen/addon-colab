// pnpm check:browser collection-pin-focus. The optional --reply-preview mode only reads
// the already seeded Reply preview story at $SB, and never writes collection files.
import { strict as assert } from 'node:assert';
import { recordPage } from './canvas-evidence.mjs';
import { launch, SB } from './check-lib.mjs';

const existing = process.argv.includes('--reply-preview');
if (!existing) {
  const { writeCommentCollection } = await import('./comments-lib.mjs');
  const items = ['example-header--logged-in', 'example-button--primary', 'example-page--logged-out'].map(
    (storyId, i) => ({ id: 'example-' + i, storyId }),
  );
  const message = (id, body, i) => ({
    id,
    body,
    author: i % 2 ? 'agent' : 'user',
    createdAt: new Date(Date.UTC(2026, 11, 1, 9, i)).toISOString(),
  });
  await writeCommentCollection({
    items,
    threads: [
      {
        ...message('logout', 'Should Log out be a secondary button?', 0),
        status: 'open',
        anchor: { type: 'story', itemId: items[0].id, storyId: items[0].storyId, x: 443, y: 44 },
        replies: [
          'Changed it to secondary.',
          'Can it move closer to the avatar?',
          'The gap is now 8 px.',
          'Thanks.',
        ].map((body, i) => message('r' + i, body, i + 1)),
      },
    ],
  });
}
const url = SB + '/?path=/story/colab-collection-' + (existing ? 'reply-preview' : 'collection') + '--collection';
const { browser } = await launch({ dpr: 1 });
try {
  for (const width of [860, 960, 1090]) {
    const page = await browser.newPage({ viewport: { width, height: 540 } });
    if (!existing) await recordPage(page);
    page.setDefaultTimeout(8000);
    await page.goto(url);
    const f = page.frameLocator('#storybook-preview-iframe');
    await f.locator('[data-colab-comments-toggle]').click();
    const pin = f.locator('[data-colab-pin="logout"]');
    const row = f.locator('[data-colab-thread-row="logout"]');
    const card = f.locator('[data-colab-discussion="logout"]');
    const focused = (target) => target.evaluate((el) => el.ownerDocument.activeElement === el);
    await pin.waitFor();
    await page.waitForTimeout(350);
    await pin.press('Enter');
    await f.locator('[data-colab-thread="logout"]').waitFor();
    // Sample after the 240 ms canvas animation, not when the card first appears.
    await page.waitForTimeout(600);
    assert.equal(await card.isVisible(), width === 1090);
    if (width === 1090) {
      assert.ok(await focused(card.locator('[data-pin-messages]')));
      await page.keyboard.press('Tab');
      assert.ok(await focused(card.getByRole('textbox')));
      console.log(width, 'pin → card messages → Reply');
    } else {
      assert.ok(await focused(row));
      await page.keyboard.press('Tab');
      assert.ok(await focused(row.locator('..').getByRole('button', { name: 'Resolve' })));
      await page.keyboard.press('Tab');
      assert.ok(await focused(row.locator('..').getByRole('button', { name: 'Show 1 earlier reply' })));
      console.log(width, 'pin → inline row → Resolve → Show 1 earlier reply');
    }
    await page.close();
  }
} finally {
  await browser.close();
}
