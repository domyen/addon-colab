// The same Option+Period shortcut works in the manager, a normal Storybook preview and a nested
// CoLab story. It restores the layout that actually preceded it rather than an all-visible preset.
import { COLLECTION_URL, SB, check, done, launch, waitForCollection, writeCollection } from './collection-lib.mjs';

const STORY_ID = 'checks-look-alikes--moves';
const FOCUS = '#storybook-preview-region';
const NAV = '#storybook-sidebar-region';
const TOOLBAR = '[data-testid="sb-preview-toolbar"]';
const PANEL = '#storybook-panel-heading';
const MOBILE = '.sb-bar';
const PREVIEW = '#storybook-preview-iframe';

await writeCollection({ storyIds: [STORY_ID], view: 'canvas' });
const { browser, page, errors } = await launch({ dpr: 1, width: 1440, height: 900 });
const preview = page.frameLocator(PREVIEW);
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
    'CoLab starts with native sidebar only; its own tools stay on the canvas',
    initial.nav && !initial.toolbar && !initial.panel,
    initial,
  );

  await preview.locator('[data-colab-item="item-0"]').getByRole('button', { name: 'Live', exact: true }).click();
  const inner = preview.frameLocator('[data-colab-item="item-0"] iframe[data-story-frame-iframe]');
  const live = inner.locator('button.go');
  await live.waitFor();
  await live.focus();
  await live.press('Alt+Period');
  await idle();
  check('the shortcut reaches the manager from a focused live CoLab iframe', hidden(await manager()), await manager());
  await live.press('Alt+Period');
  await idle();
  check(
    'CoLab restores the native sidebar without showing the suppressed toolbar or addon panel',
    (await manager()).nav && !(await manager()).toolbar && !(await manager()).panel,
    await manager(),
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
