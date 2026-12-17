import { useEffect, useRef } from 'react';

import { type State, useStorybookApi, useStorybookState } from 'storybook/manager-api';

import {
  CHROME_LAYOUT_SESSION_KEY,
  CHROME_SHORTCUT,
  CHROME_VISIBILITY,
  CHROME_VISIBILITY_REQUEST,
  isChromeShortcut,
  isShortcutInput,
} from '../chrome-shortcut';
import type { ChannelLike } from '../channel';
import { ADDON_ID } from '../constants';

const ACTION = 'toggleStorybookChrome';

type ChromeLayout = Pick<
  State['layout'],
  'navSize' | 'bottomPanelHeight' | 'rightPanelWidth' | 'showToolbar' | 'showMobileNavigation'
>;

function readLayoutSnapshot(): ChromeLayout | undefined {
  try {
    const layout = JSON.parse(
      window.sessionStorage.getItem(CHROME_LAYOUT_SESSION_KEY) ?? 'null',
    ) as ChromeLayout | null;
    if (
      layout &&
      [layout.navSize, layout.bottomPanelHeight, layout.rightPanelWidth].every(
        (size) => Number.isFinite(size) && size >= 0,
      ) &&
      typeof layout.showToolbar === 'boolean' &&
      typeof layout.showMobileNavigation === 'boolean'
    )
      return layout;
  } catch {
    // Storage can be unavailable; the current manager still toggles normally.
  }
  return undefined;
}

let previous = readLayoutSnapshot();
export const isStorybookChromeHidden = () => previous !== undefined;

/** A new or reloaded preview can ask for the manager's current mode. */
export function installManagerChrome(channel: Pick<ChannelLike, 'on' | 'emit'>) {
  channel.on(CHROME_VISIBILITY_REQUEST, () => channel.emit(CHROME_VISIBILITY, isStorybookChromeHidden()));
}

function writeLayoutSnapshot(layout?: ChromeLayout) {
  previous = layout;
  try {
    // Storybook saves native layout changes in the session. Retain the way back after a reload.
    if (layout) window.sessionStorage.setItem(CHROME_LAYOUT_SESSION_KEY, JSON.stringify(layout));
    else window.sessionStorage.removeItem(CHROME_LAYOUT_SESSION_KEY);
  } catch {
    // No dependency on browser storage for toggling within this document.
  }
}

/**
 * Keep one snapshot of the manager's native layout. Unlike Storybook's fullscreen command, which
 * brings back both the sidebar and panel, this puts independently hidden and resized regions back
 * exactly as they were. The preview hides its own controls in the same mode without unmounting them.
 */
export function StorybookChromeShortcut() {
  const api = useStorybookApi();
  const { layout, ui } = useStorybookState();
  const current = useRef({ layout, ui });
  current.current = { layout, ui };

  useEffect(() => {
    let origin: HTMLElement | null = null;
    const region = () => document.getElementById('storybook-preview-region');

    const toggle = () => {
      if (previous) {
        const { showToolbar, showMobileNavigation, ...sizes } = previous;
        writeLayoutSnapshot();
        api.setSizes(sizes);
        api.toggleToolbar(showToolbar);
        api.setMobileNavigation(showMobileNavigation);
        api.emit(CHROME_VISIBILITY, false);
        const originId = origin?.id;
        origin = null;
        if (originId && document.activeElement === region()) void api.focusOnUIElement(originId);
        return;
      }

      const { navSize, bottomPanelHeight, rightPanelWidth, showToolbar, showMobileNavigation } = current.current.layout;
      writeLayoutSnapshot({ navSize, bottomPanelHeight, rightPanelWidth, showToolbar, showMobileNavigation });
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== document.body && !region()?.contains(focused)) {
        origin = focused;
        // Move focus before its landmark disappears. Keep ordinary story/collection focus intact.
        void api.focusOnUIElement('storybook-preview-region', { forceFocus: true, poll: false });
      }

      api.setSizes({ navSize: 0, bottomPanelHeight: 0, rightPanelWidth: 0 });
      api.toggleToolbar(false);
      api.setMobileNavigation(false);
      api.emit(CHROME_VISIBILITY, true);
    };

    void api.setAddonShortcut(ADDON_ID, {
      actionName: ACTION,
      label: 'Show or hide Storybook chrome',
      defaultShortcut: CHROME_SHORTCUT,
      action: toggle,
    });
    // Native Storybook keyboard dispatch does not carry event.repeat through to addon actions.
    const ignoreRepeat = (event: KeyboardEvent) => {
      if (!current.current.ui.enableShortcuts || !event.repeat || !isChromeShortcut(event) || isShortcutInput(event))
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', ignoreRepeat, true);
    return () => window.removeEventListener('keydown', ignoreRepeat, true);
  }, [api]);

  return null;
}
