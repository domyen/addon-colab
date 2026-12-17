import { PREVIEW_KEYDOWN } from 'storybook/internal/core-events';

import type { ChannelLike } from './channel';
import {
  CHROME_HIDDEN_ATTRIBUTE,
  CHROME_LAYOUT_SESSION_KEY,
  CHROME_VISIBILITY,
  CHROME_VISIBILITY_REQUEST,
  COLLECTION_CHROME,
  isChromeShortcut,
  isShortcutInput,
  NESTED_CHROME_SHORTCUT,
} from './chrome-shortcut';

function followChromeVisibility(channel: Pick<ChannelLike, 'on' | 'emit'>) {
  const html = document.documentElement;
  const chrome = '[data-colab-collection] :is(' + COLLECTION_CHROME + ')';
  let returnFocus: { control: HTMLElement; canvas: HTMLElement } | undefined;

  const apply = (hidden: unknown) => {
    if (typeof hidden !== 'boolean' || html.hasAttribute(CHROME_HIDDEN_ATTRIBUTE) === hidden) return;
    const active = document.activeElement;
    if (hidden && active instanceof HTMLElement && active.closest(chrome)) {
      const canvas = active.closest('[data-colab-collection]')?.querySelector<HTMLElement>('[data-colab-canvas]');
      if (canvas) {
        returnFocus = { control: active, canvas };
        canvas.focus({ preventScroll: true });
      }
    }
    html.toggleAttribute(CHROME_HIDDEN_ATTRIBUTE, hidden);
    if (!hidden) {
      if (returnFocus?.control.isConnected && document.activeElement === returnFocus.canvas)
        returnFocus.control.focus({ preventScroll: true });
      returnFocus = undefined;
    }
  };

  try {
    // Seed before the story paints on same-tab reload. The manager confirms the authoritative state.
    apply(window.sessionStorage.getItem(CHROME_LAYOUT_SESSION_KEY) !== null);
  } catch {
    // The channel still works if the browser restricts session storage.
  }
  channel.on(CHROME_VISIBILITY, apply);
  channel.emit(CHROME_VISIBILITY_REQUEST);
}

export function installPreviewChromeShortcut(channel: Pick<ChannelLike, 'on' | 'emit'>) {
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
    followChromeVisibility(channel);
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
