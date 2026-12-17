// The same Option+Period shortcut works in the manager, a normal Storybook preview and a nested
// CoLab story. It restores the layout that actually preceded it rather than an all-visible preset.
import { COLLECTION_URL, SB, check, done, launch, readCollection, waitForCollection } from './collection-lib.mjs';
import { writeCommentCollection } from './comments-lib.mjs';

const STORY_ID = 'checks-look-alikes--moves';
const FOCUS = '#storybook-preview-region';
const NAV = '#storybook-sidebar-region';
const TOOLBAR = '[data-testid="sb-preview-toolbar"]';
const PANEL = '#storybook-panel-heading';
const MOBILE = '.sb-bar';
const PREVIEW = '#storybook-preview-iframe';

await writeCommentCollection({
  items: [{ id: 'item-0', storyId: STORY_ID }],
  view: 'canvas',
  threads: [
    {
      id: 'example-thread',
      author: 'agent',
      body: 'Check the canvas',
      status: 'open',
      anchor: { type: 'story', itemId: 'item-0', storyId: STORY_ID, x: 35, y: 65 },
      createdAt: '2026-12-01T10:00:00.000Z',
      replies: [],
    },
  ],
});
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator(PREVIEW);
const colabToolbar = preview.locator('[data-colab-collection-toolbar]');
const colabZoom = preview.locator('[data-colab-canvas-zoom]');
const canvas = preview.locator('[data-colab-canvas]');
const threadSidebar = preview.locator('[data-colab-thread-sidebar]');

const manager = () =>
  page.evaluate(
    ({ NAV, TOOLBAR, PANEL, MOBILE, PREVIEW }) => {
      const visible = (selector) => {
        const element = document.querySelector(selector);
        const box = element?.getBoundingClientRect();
        return !!(box?.width && box?.height && getComputedStyle(element).visibility === 'visible');
      };
      // Panel heading is a screen-reader landmark. Its ancestors own the panel's space.
      const panel = document.querySelector(PANEL)?.closest('#storybook-panel-region');
      return {
        toolbar: visible(TOOLBAR),
        nav: visible(NAV),
        panel: !!(panel?.getBoundingClientRect().height > 20),
        mobile: visible(MOBILE),
        zoom:
          document
            .querySelector(PREVIEW)
            ?.contentDocument?.querySelector('[data-colab-zoom-level]')
            ?.getAttribute('data-colab-zoom-level') ?? null,
      };
    },
    { NAV, TOOLBAR, PANEL, MOBILE, PREVIEW },
  );

const managerKey = (options = {}) =>
  page.evaluate((event) => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', {
        altKey: true,
        key: '≥',
        code: 'Period',
        bubbles: true,
        cancelable: true,
        ...event,
      }),
    );
  }, options);
const shot = (name) => page.screenshot({ path: (process.env.OUT ?? '.') + '/chrome-' + name + '.png' });
const idle = () => page.waitForTimeout(250);
const hidden = (c) => !c.nav && !c.panel && !c.toolbar && !c.mobile;

try {
  await page.goto(SB + '/?path=/story/' + STORY_ID);
  await preview.locator('button.go').waitFor();
  check(
    'a regular story begins with all desktop chrome visible',
    (await manager()).nav && (await manager()).panel && (await manager()).toolbar,
    await manager(),
  );

  const dimensions = () =>
    page.locator(PREVIEW).evaluate((frame) => {
      const { x, y, width, height } = frame.getBoundingClientRect();
      return [x, y, width, height];
    });
  const shownDimensions = await dimensions();
  await shot('before');
  await managerKey();
  await idle();
  const hiddenChrome = await manager();
  if (!hidden(hiddenChrome))
    throw Error('Mac Option+Period did not hide Storybook chrome: ' + JSON.stringify(hiddenChrome));
  check('Mac Option+Period (key ≥) hides the three native regions', true);
  await shot('hidden');

  await managerKey({ repeat: true });
  await managerKey({ key: '/', code: 'Slash' });
  await idle();
  check('a key repeat or an unrelated physical key does not exit the mode', hidden(await manager()), await manager());
  await page.keyboard.press('Alt+Period');
  await idle();
  check(
    'pressing it again restores the desktop layout',
    (await manager()).nav && (await manager()).panel && (await manager()).toolbar,
    await manager(),
  );

  check(
    'the viewport returns to its exact preceding dimensions',
    JSON.stringify(await dimensions()) === JSON.stringify(shownDimensions),
    await dimensions(),
  );

  await page.keyboard.press('Alt+S');
  await idle();
  check(
    'the separate Storybook sidebar shortcut still works',
    !(await manager()).nav && (await manager()).panel,
    await manager(),
  );

  const storyButton = preview.locator('button.go');
  await storyButton.focus();
  await storyButton.press('Alt+Period');
  await idle();
  check('a focused plain story invokes the same native shortcut', hidden(await manager()), await manager());
  await storyButton.evaluate((el) =>
    el.dispatchEvent(
      new KeyboardEvent('keydown', {
        altKey: true,
        key: '≥',
        code: 'Period',
        repeat: true,
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await idle();
  check('repeats from the preview do not exit the mode either', hidden(await manager()), await manager());

  await storyButton.press('Alt+Period');
  await idle();
  check(
    'restoring from the story keeps the previously hidden sidebar hidden',
    !(await manager()).nav && (await manager()).panel && (await manager()).toolbar,
    await manager(),
  );
  check(
    'opening and closing chrome does not steal story focus',
    await storyButton.evaluate((el) => el.ownerDocument.activeElement === el),
  );

  const textbox = preview.locator('input').first();
  await textbox.fill('still typing');
  await textbox.press('Alt+Period');
  await idle();
  check(
    'editing inside a story does not invoke the chrome shortcut',
    (await manager()).toolbar && (await textbox.inputValue()) === 'still typing',
    await manager(),
  );

  // Storybook persists its native layout during a reload. The toggle also retains the way back.
  await page.locator(FOCUS).evaluate((el) => {
    el.tabIndex = -1;
    el.focus();
  });
  await managerKey();
  await idle();
  await page.reload();
  await preview.locator('button.go').waitFor();
  await idle();
  check('a manager reload preserves hidden chrome', hidden(await manager()), await manager());
  await managerKey();
  await idle();
  check(
    'the pre-reload independent sidebar setting is restored',
    !(await manager()).nav && (await manager()).panel && (await manager()).toolbar,
    await manager(),
  );

  await page.locator(FOCUS).evaluate((el) => {
    el.tabIndex = -1;
    el.focus();
  });
  await page.keyboard.press('Alt+S');
  await idle();
  await page.goto(COLLECTION_URL);
  await waitForCollection(page, 1);
  const initial = await manager();
  check(
    'CoLab starts with only the native sidebar and its own canvas controls',
    initial.nav &&
      !initial.toolbar &&
      !initial.panel &&
      (await colabToolbar.isVisible()) &&
      (await colabZoom.isVisible()),
    initial,
  );

  const originalFrame = preview.locator('[data-colab-item="item-0"] [data-colab-auto-live] iframe[tabindex="0"]');
  await originalFrame.waitFor();
  const inner = preview.frameLocator('[data-colab-item="item-0"] iframe[data-story-frame-iframe]');
  const live = inner.locator('button.go');
  await live.waitFor();
  const liveTextbox = inner.locator('input').first();
  await liveTextbox.fill('Live state');
  await live.focus();
  await live.press('Alt+Period');
  await idle();
  check('the shortcut reaches the manager from a focused live CoLab iframe', hidden(await manager()), await manager());
  check(
    'canvas-only mode hides both CoLab control bars while retaining the canvas',
    !(await colabToolbar.isVisible()) && !(await colabZoom.isVisible()) && (await canvas.isVisible()),
  );
  check(
    'the Live iframe was not remounted and still has keyboard focus',
    (await liveTextbox.inputValue()) === 'Live state' &&
      (await live.evaluate((el) => el.ownerDocument.activeElement === el)),
  );
  await liveTextbox.fill('Still interactive');
  await live.focus();
  await live.press('Alt+Period');
  await idle();
  check(
    'CoLab restores the native sidebar without showing the suppressed toolbar or addon panel',
    (await manager()).nav && !(await manager()).toolbar && !(await manager()).panel,
    await manager(),
  );

  check(
    'both CoLab control bars are restored and the story keeps its edits',
    (await colabToolbar.isVisible()) &&
      (await colabZoom.isVisible()) &&
      (await liveTextbox.inputValue()) === 'Still interactive',
  );

  const toggleComments = colabToolbar.locator('[data-colab-comments-toggle]');
  await toggleComments.click();
  await threadSidebar.locator('[data-colab-thread-row="example-thread"]').click();
  const reply = threadSidebar.locator('[data-colab-composer="reply"]');
  await reply.fill('Unsaved reply');
  const before = readCollection();
  await toggleComments.focus();
  await toggleComments.press('Alt+Period');
  await idle();
  check(
    'canvas-only mode hides an open comment sidebar without closing the comment mode',
    !(await threadSidebar.isVisible()) && (await preview.locator('[data-colab-comment-mode]').count()) === 1,
  );
  check(
    'focus in the hidden toolbar moves to the canvas',
    await canvas.evaluate((el) => el.ownerDocument.activeElement === el),
  );
  await canvas.press('Alt+Period');
  await idle();
  check(
    'restoring shows the same thread and unsent draft',
    (await threadSidebar.isVisible()) &&
      (await reply.inputValue()) === 'Unsaved reply' &&
      JSON.stringify(readCollection()) === JSON.stringify(before),
  );
  check(
    'restoring returns focus to the toolbar control when it has not moved elsewhere',
    await toggleComments.evaluate((el) => el.ownerDocument.activeElement === el),
  );
  await toggleComments.click();

  await canvas.focus();
  await canvas.press('Alt+Period');
  await idle();
  await shot('colab-canvas-only');
  const plane = canvas.locator('[data-view="canvas"]');
  const matrix = () => plane.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).toJSON());
  const camera = await matrix();
  await canvas.press('ArrowRight');
  await idle();
  check('canvas keyboard pan still works without the floating controls', (await matrix()).m41 < camera.m41);
  await canvas.press('0');
  await idle();
  check('canvas keyboard zoom still works without the floating controls', Math.abs((await matrix()).m11 - 1) < 0.001);
  await page.reload();
  await waitForCollection(page, 1);
  check(
    'collection reload keeps canvas-only mode',
    hidden(await manager()) &&
      !(await colabToolbar.isVisible()) &&
      !(await colabZoom.isVisible()) &&
      (await canvas.isVisible()),
  );
  await canvas.press('Alt+Period');
  await idle();
  check(
    'after a collection reload the shortcut restores both collection control bars',
    (await colabToolbar.isVisible()) && (await colabZoom.isVisible()),
  );

  await page.setViewportSize({ width: 480, height: 820 });
  await page.goto(SB + '/?path=/story/' + STORY_ID);
  await preview.locator('button.go').waitFor();
  await idle();
  const mobile = await manager();
  check('narrow Storybook begins with the mobile navigation/toolbar', mobile.mobile && mobile.toolbar, mobile);
  await managerKey();
  await idle();
  check('narrow Storybook hides its mobile controls together', hidden(await manager()), await manager());
  await managerKey();
  await idle();
  check(
    'narrow Storybook restores its prior controls',
    (await manager()).mobile && (await manager()).toolbar,
    await manager(),
  );

  check('no browser errors', errors.length === 0, errors.list());
} finally {
  await browser.close();
}
done();
