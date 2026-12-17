import { ADDON_ID } from './constants';

/** Storybook's shortcut matcher uses the physical Period key even when macOS reports ≥. */
export const CHROME_SHORTCUT = ['alt', '.'];
export const NESTED_CHROME_SHORTCUT = `${ADDON_ID}/nested-chrome-shortcut`;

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
