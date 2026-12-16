// Comments on the Canvas view work as in the other views (src/collection-page/comments):
// - at 50%, 100% and 200% canvas zoom, a press in comment mode starts a thread on the element under
//   the pointer, and its pin sits on the element's top-right corner; pins stay on their elements
//   after the canvas pans and zooms;
// - a press on an empty part of a story starts a whole-story thread;
// - jumping to a thread from the sidebar pans its story (far off screen) into view, loads it, and
//   shows its pin inside the canvas area; the canvas area never scrolls;
// - in comment mode the wheel over a story's inner scroll box scrolls that box first, not the canvas;
// - dark screenshot with pins and the sidebar.
// Run with `pnpm check:browser collection-canvas-comments`.
import {
  COLLECTION_URL,
  boxInPage,
  check,
  done,
  launch,
  readCollection,
  waitForCollection,
} from './collection-lib.mjs';
import {
  expectedPin,
  pinAt,
  pins,
  startThread,
  storyElement,
  waitForPinState,
  writeCommentCollection,
} from './comments-lib.mjs';

const OUT = process.env.OUT ?? '.';

/** Pins on the same point fan out sideways by this many layer px (FrameComments' STACK_STEP). */
const STACK_STEP = 22;

/**
 * An element thread's pin should sit on the element's top-right corner. Pins are drawn on the canvas
 * like everything else, so they scale with the canvas zoom (the iframe's drawn scale). With `stacked`
 * threads on the same element, the pin may be any of the fanned-out places.
 */
async function elementPinCheck(page, threadId, itemId, find, stacked = 1) {
  const [pin] = await pins(page, threadId);
  const geo = await storyElement(page, itemId, find);
  if (!pin || !geo?.element) return { ok: false, pin, geo };
  const zoom = geo.frame.scale;
  const expected = expectedPin({ x: geo.element.right, y: geo.element.top }, geo.body, zoom, geo.element);
  const places = Array.from({ length: stacked }, (_, i) => ({
    ...expected,
    left: expected.left + i * STACK_STEP * zoom,
  }));
  return {
    ok: pin.state === 'attached' && places.some((place) => pinAt(pin, place)),
    pin,
    expected,
    zoom,
    element: geo.element,
  };
}
const settle = (page, ms = 300) => page.waitForTimeout(ms);

const inPage = (page, fn, arg) =>
  page.evaluate(
    ([source, value]) => {
      const doc = document.querySelector('#storybook-preview-iframe').contentDocument;
      return new Function('doc', 'arg', `return (${source})(doc, arg)`)(doc, value);
    },
    [fn.toString(), arg],
  );

const transform = (page) =>
  inPage(page, (doc) => doc.querySelector('[data-colab-canvas]').firstElementChild.style.transform);

/** Brings an item into view (by focusing its grip, which pans the canvas) and waits for its story. */
async function reveal(page, itemId) {
  await page
    .frameLocator('#storybook-preview-iframe')
    .locator(`[data-colab-item="${itemId}"] [data-colab-item-grip]`)
    .focus();
  await settle(page, 200);
  await page.waitForFunction(
    (itemId) =>
      document
        .querySelector('#storybook-preview-iframe')
        .contentDocument.querySelector(`[data-colab-item="${itemId}"] [data-story-frame]`)
        ?.getAttribute('data-story-frame-status') === 'ready',
    itemId,
    { timeout: 30000 },
  );
  await settle(page, 400);
}

async function zoomTo(page, level) {
  const preview = page.frameLocator('#storybook-preview-iframe');
  await preview.locator('[data-colab-zoom="reset"]').click();
  await settle(page, 150);
  const direction = level > 1 ? 'in' : 'out';
  for (let i = 0; i < 8; i += 1) {
    const now = Number(await preview.locator('[data-colab-zoom-level]').getAttribute('data-colab-zoom-level'));
    if (now === level) break;
    await preview.locator(`[data-colab-zoom="${direction}"]`).click();
    await settle(page, 150);
  }
  return Number(await preview.locator('[data-colab-zoom-level]').getAttribute('data-colab-zoom-level'));
}

await writeCommentCollection({
  view: 'canvas',
  items: [
    { id: 'item-a', storyId: 'checks-comment-targets--hot-label', position: { x: 0, y: 0 } },
    { id: 'item-b', storyId: 'checks-comment-targets--inner-scroll', position: { x: 600, y: 0 } },
    { id: 'item-c', storyId: 'example-button--primary', position: { x: 4000, y: 3000 } },
    { id: 'item-d', storyId: 'example-button--secondary', position: { x: 0, y: 420 } },
  ],
});
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
await page.goto(COLLECTION_URL);
await waitForCollection(page, 4);
const preview = page.frameLocator('#storybook-preview-iframe');
await preview.locator('[data-colab-comments-toggle]').click();
await settle(page);
const threads = [];
for (const level of [0.5, 1, 2]) {
  const zoom = await zoomTo(page, level);
  check(`at ${level * 100}% zoom`, zoom === level, zoom);
  await reveal(page, 'item-a');
  const geo = await storyElement(page, 'item-a', { selector: 'button', text: 'Save draft' });
  const point = { x: geo.element.left + geo.element.width / 2, y: geo.element.top + geo.element.height / 2 };
  const { thread } = await startThread(page, point, `At ${level * 100}%`);
  threads.push(thread);
  check(
    `at ${level * 100}% a press starts a thread on the element under the pointer`,
    thread.anchor.type === 'element' && thread.anchor.itemId === 'item-a' && thread.anchor.target.text === 'Save draft',
    thread.anchor,
  );
  await waitForPinState(page, thread.id, 'attached');
  const pin = await elementPinCheck(
    page,
    thread.id,
    'item-a',
    { selector: 'button', text: 'Save draft' },
    threads.length,
  );
  check(`at ${level * 100}% its pin sits on the element's corner`, pin.ok, pin);
}

// Pan and zoom: every pin stays on its element.
await preview.locator('[data-colab-canvas]').focus();
check(
  'comment mode is still on',
  (await preview.locator('[data-colab-comments-toggle]').getAttribute('aria-checked')) === 'true',
);
await page.keyboard.press('ArrowLeft');
await page.keyboard.press('ArrowUp');
await settle(page);
await zoomTo(page, 0.75);
await reveal(page, 'item-a');
for (const thread of threads) {
  const pin = await elementPinCheck(
    page,
    thread.id,
    'item-a',
    { selector: 'button', text: 'Save draft' },
    threads.length,
  );
  check(`after panning and zooming, the pin of "${thread.body}" is still on its element`, pin.ok, pin);
}

// A press on a story that is only partly in view starts its draft there: the canvas does not pan
// the story away from under the pointer (focus from a press is not revealed).
await zoomTo(page, 1);
await reveal(page, 'item-b');
const partly = await storyElement(page, 'item-b', { selector: 'p' });
const canvasArea = await boxInPage(page, '[data-colab-canvas]');
check(
  'the inner-scroll story runs past the right edge of the canvas',
  partly.body.right > canvasArea.x + canvasArea.width,
  { body: partly.body, canvasArea },
);
const transformBeforePress = await transform(page);
await page.mouse.click(partly.element.left + 10, partly.element.top + partly.element.height / 2);
await settle(page, 600);
check('a press on a partly visible story does not pan the canvas', (await transform(page)) === transformBeforePress);
await preview.locator('[data-colab-cancel="thread"]').evaluate((button) => button.click());
await preview.locator('[data-colab-draft-pin]').waitFor({ state: 'detached', timeout: 5000 });

// Use the empty padding above the rendered button. The theme decorator
// fills the row beside it, and Storybook also has hidden shell buttons.
await reveal(page, 'item-d');
const button = await storyElement(page, 'item-d', { selector: '#storybook-root button' });
const empty = { x: button.element.right + 60, y: (button.frame.top + button.element.top) / 2 };
const whole = await startThread(page, empty, 'The whole story');
check(
  'a press on an empty part of a story starts a whole-story thread',
  whole.thread.anchor.type === 'story' && whole.thread.anchor.itemId === 'item-d',
  whole.thread.anchor,
);
await waitForPinState(page, whole.thread.id, 'attached');
const [wholePin] = await pins(page, whole.thread.id);
const wholeGeo = await storyElement(page, 'item-d', { selector: '#storybook-root button' });
const wholeExpected = expectedPin(
  {
    x: wholeGeo.frame.left + (whole.thread.anchor.x - wholeGeo.frame.scrollX) * wholeGeo.frame.scale,
    y: wholeGeo.frame.top + (whole.thread.anchor.y - wholeGeo.frame.scrollY) * wholeGeo.frame.scale,
  },
  wholeGeo.body,
  wholeGeo.frame.scale,
);
check('… with its pin where the story was pressed', pinAt(wholePin, wholeExpected), {
  wholePin,
  wholeExpected,
  empty,
  anchor: whole.thread.anchor,
  frame: wholeGeo.frame,
  body: wholeGeo.body,
});

// Wheel in comment mode over an inner scroll box scrolls it, not the canvas.
// A bounded pool may have retired B while editing D. Focus it before
// checking that its real internal scroll container consumes wheel input.
await reveal(page, 'item-b');
const list = await storyElement(page, 'item-b', { selector: '[data-testid="inbox-list"]' });
const before = await transform(page);
const scrollTopOf = () =>
  inPage(
    page,
    (doc) =>
      doc.querySelector('[data-colab-item="item-b"] iframe').contentDocument.querySelector('[data-testid="inbox-list"]')
        .scrollTop,
  );
await page.mouse.move(list.element.left + 40, list.element.top + 40);
await page.mouse.wheel(0, 120);
await settle(page);
check(
  'in comment mode the wheel over an inner scroll box scrolls the box',
  (await scrollTopOf()) > 0,
  await scrollTopOf(),
);
check('… and does not pan the canvas', (await transform(page)) === before);
// The canvas background: a spot no story covers.
const background = await inPage(page, (doc) => {
  const canvas = doc.querySelector('[data-colab-canvas]');
  const box = canvas.getBoundingClientRect();
  for (let y = box.bottom - 10; y > box.top; y -= 40) {
    for (let x = box.left + 10; x < box.right; x += 40) {
      const hit = doc.elementFromPoint(x, y);
      if (hit === canvas || hit === canvas.firstElementChild) return { x, y };
    }
  }
  return null;
});
const frameBox = await (await page.$('#storybook-preview-iframe')).boundingBox();
await page.mouse.move(frameBox.x + background.x, frameBox.y + background.y);
await page.mouse.wheel(0, 120);
await settle(page);
check('the wheel elsewhere on the canvas pans it', (await transform(page)) !== before);

// Jump from the sidebar to a thread on a story far off screen.
await writeCommentCollection({
  view: 'canvas',
  items: readCollection().items,
  threads: [
    ...readCollection().threads,
    {
      id: 'thread-far',
      author: 'agent',
      body: 'Is this the right blue?',
      status: 'open',
      anchor: {
        type: 'element',
        itemId: 'item-c',
        target: {
          storyId: 'example-button--primary',
          title: 'Example/Button',
          importPath: './src/stories/Button.stories.ts',
          selector: 'button',
          html: '',
          text: '',
        },
      },
      createdAt: '2026-12-01T10:00:00.000Z',
      replies: [],
    },
  ],
});
await settle(page, 800);
await zoomTo(page, 1);
const farBefore = await inPage(page, (doc) => !!doc.querySelector('[data-colab-item="item-c"] iframe'));
check('the far story is not loaded before the jump', !farBefore);
if ((await preview.locator('[data-colab-thread-sidebar]').count()) === 0) {
  await preview.locator('[data-colab-comments-toggle]').click();
}
await preview.locator('[data-colab-thread-row="thread-far"]').click();
await page.waitForFunction(
  () =>
    document
      .querySelector('#storybook-preview-iframe')
      .contentDocument.querySelector('[data-colab-item="item-c"] [data-story-frame]')
      ?.getAttribute('data-story-frame-status') === 'ready',
  null,
  { timeout: 30000 },
);
await waitForPinState(page, 'thread-far', 'attached');
await settle(page, 800);
const [farPin] = await pins(page, 'thread-far');
const area = await boxInPage(page, '[data-colab-canvas]');
check(
  'jumping to the thread pans its story into view and shows its pin inside the canvas',
  !!farPin &&
    farPin.left >= area.x &&
    farPin.right <= area.x + area.width &&
    farPin.top >= area.y &&
    farPin.bottom <= area.y + area.height,
  { farPin, area },
);
const farCheck = await elementPinCheck(page, 'thread-far', 'item-c', { selector: 'button', text: 'Button' });
check('… on its element', farCheck.ok, farCheck);
check(
  'the canvas area never scrolls',
  await inPage(page, (doc) => {
    const canvas = doc.querySelector('[data-colab-canvas]');
    return canvas.scrollLeft === 0 && canvas.scrollTop === 0;
  }),
);
check('no page errors', errors.length === 0, errors);
await browser.close();

const dark = await launch({ dpr: 1, width: 1440, height: 900, colorScheme: 'dark' });
await dark.page.goto(COLLECTION_URL);
await waitForCollection(dark.page, 4);
await dark.page.frameLocator('#storybook-preview-iframe').locator('[data-colab-zoom="fit"]').click();
await settle(dark.page, 2500);
await dark.page.screenshot({ path: `${OUT}/collection-canvas-comments-dark.png` });
check('no page errors (dark)', dark.errors.length === 0, dark.errors);
await dark.browser.close();
done();
