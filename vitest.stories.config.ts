import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

import { boxInPage, mouse } from './scripts/vitest/browser-commands';
import { STORYBOOK_STATIC_PORT } from './scripts/vitest/serve-storybook-static';

/**
 * Browser tests, run with `pnpm test:stories` (unit tests are in vitest.config.ts). Kept apart because
 * the Storybook plugin loads .storybook/main.ts, which needs the built addon (dist/).
 *
 * Story frames load Storybook's own preview (`iframe.html`) from the page's origin. Vitest's browser
 * server does not serve it, so these paths go to the built Storybook (storybook-static, from
 * `pnpm build-storybook`), which scripts/vitest/serve-storybook-static.ts serves during the run
 * ($STORYBOOK_STATIC_URL to use another). Same origin, so the page can still reach into each frame,
 * as it does in Storybook.
 */
const storybookPreview = {
  proxy: {
    '^/(iframe\\.html|index\\.json|vite-inject-mocker-entry\\.js|assets/|sb-addons/|sb-common-assets/|nunito-sans-[^/]+\\.woff2)':
      process.env.STORYBOOK_STATIC_URL ?? `http://127.0.0.1:${STORYBOOK_STATIC_PORT}`,
  },
};

/** A fresh object per project: Vitest fills in each project's instances. */
const browser = () => ({
  enabled: true,
  headless: true,
  provider: playwright(),
  instances: [{ browser: 'chromium' as const }],
  viewport: { width: 1280, height: 800 },
  commands: { boxInPage, mouse },
});

export default defineConfig({
  test: {
    // A story inside a story frame logs Storybook actions (a click on its button, say). Serializing the
    // event walks up window.parent into Vitest's own RPC client, which answers any property, toJSON
    // included, by calling the test server. Only under Vitest: in Storybook the parent is a preview.
    onUnhandledError: (error) => !/\[birpc\] function "toJSON" not found/.test(error.message ?? ''),
    projects: [
      // Every story's play function, in a real browser.
      {
        plugins: [storybookTest({ configDir: '.storybook' })],
        server: storybookPreview,
        test: { name: 'storybook', browser: browser(), globalSetup: ['scripts/vitest/serve-storybook-static.ts'] },
      },
      // Tests that need real input (drags, presses inside a story's frame), sent by Playwright.
      {
        server: storybookPreview,
        test: {
          name: 'real-input',
          include: ['src/**/*.browser.test.tsx'],
          browser: browser(),
          globalSetup: ['scripts/vitest/serve-storybook-static.ts'],
        },
      },
    ],
  },
});
