import { ADDON_ID } from './constants';

/** Storybook's shortcut matcher uses the physical Period key even when macOS reports ≥. */
export const CHROME_SHORTCUT = ['alt', '.'];
export const NESTED_CHROME_SHORTCUT = `${ADDON_ID}/nested-chrome-shortcut`;

export const CHROME_LAYOUT_SESSION_KEY = ADDON_ID + '/chrome-layout';
export const CHROME_VISIBILITY_REQUEST = ADDON_ID + '/chrome-visibility-request';
export const CHROME_VISIBILITY = ADDON_ID + '/chrome-visibility';
export const CHROME_HIDDEN_ATTRIBUTE = 'data-colab-chrome-hidden';

/** Collection-owned UI only; frames, their content, and comments pinned to the canvas are not chrome. */
export const COLLECTION_CHROME =
  '[data-colab-collection-toolbar], [data-colab-progress], [data-colab-canvas-zoom], [data-colab-thread-sidebar]';

export function isChromeShortcut(event: KeyboardEvent): boolean {
  return (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.isComposing &&
    (event.code === 'Period' || (!event.code && event.key === '.'))
  );
}

export function isShortcutInput(event: KeyboardEvent): boolean {
  const target = (event.composedPath()[0] ?? event.target) as Element | null;
  return !!target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog[open]');
}
