import { PREVIEW_KEYDOWN } from 'storybook/internal/core-events';

import { isChromeShortcut, isShortcutInput, NESTED_CHROME_SHORTCUT } from './chrome-shortcut';

export function installPreviewChromeShortcut(channel: { emit: (event: string, ...args: unknown[]) => void }) {
  if (typeof window === 'undefined') return;
  let role: 'preview' | 'nested';
  try {
    if (window.frameElement?.id === 'storybook-preview-iframe') role = 'preview';
    else if (
      window.frameElement?.closest('[data-colab-canvas]') &&
      window.parent.frameElement?.id === 'storybook-preview-iframe'
    )
      role = 'nested';
    else return;
  } catch {
    // Embedded stories hosted by a different origin do not control the parent manager.
    return;
  }

  if (role === 'preview') {
    // Storybook's normal PREVIEW_KEYDOWN is sent to the immediate parent. Only the outer preview
    // can forward the CoLab child document's request over the Storybook manager channel.
    window.addEventListener(NESTED_CHROME_SHORTCUT, () => {
      channel.emit(PREVIEW_KEYDOWN, { event: { altKey: true, code: 'Period', key: '.' } });
    });
  }

  window.addEventListener(
    'keydown',
    (event) => {
      if (!isChromeShortcut(event) || isShortcutInput(event) || event.defaultPrevented) return;
      if (role === 'preview' && !event.repeat) return; // Keep native ordinary-story shortcut dispatch.
      event.preventDefault();
      event.stopImmediatePropagation();
      // This runs on window capture before a paused iframe's document-level input freeze.
      if (role === 'nested' && !event.repeat)
        window.frameElement?.dispatchEvent(new CustomEvent(NESTED_CHROME_SHORTCUT, { bubbles: true }));
    },
    true,
  );
}
