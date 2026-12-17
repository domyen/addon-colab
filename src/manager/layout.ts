/**
 * Manager layout on collection pages: no addon panel and no Storybook toolbar; the collection page has
 * its own toolbar. Uses Storybook's documented `layoutCustomisations.showPanel` and `showToolbar`
 * manager options (https://storybook.js.org/docs/configure/user-interface/features-and-behavior),
 * which Storybook asks on every render with the manager state, and keeps any rule already set.
 * Storybook's zoom still scales the preview with its toolbar hidden, so it is set back to 100% whenever
 * a collection page opens and its zoom shortcuts are held there (`holdStorybookZoomOnCollections`).
 *
 * A project that sets `layoutCustomisations` in its own `.storybook/manager` (loaded after addons)
 * replaces this; the collection stub's parameters still disable Controls and Actions there.
 */
import type { API_LayoutCustomisations } from 'storybook/internal/types';
import type { API } from 'storybook/manager-api';

import { isCollectionEntry, isCollectionStoryId } from '../collection-entry';

/** `showPanel` and `showToolbar` share this signature. */
type ShowRule = NonNullable<API_LayoutCustomisations['showPanel']>;
type LayoutState = Parameters<ShowRule>[0];

/** Whether the manager is showing a collection page. */
export function isShowingCollection(state: Pick<LayoutState, 'storyId' | 'index'>): boolean {
  const { storyId, index } = state;
  if (!storyId) return false;
  const entry = index?.[storyId];
  return entry ? isCollectionEntry(entry as { tags?: string[] }) : isCollectionStoryId(storyId);
}

/** A `showPanel` or `showToolbar` rule: hidden on collection pages, otherwise defers to `previous`. */
export function hideOnCollections(previous?: ShowRule): ShowRule {
  return (state, defaultValue) => (isShowingCollection(state) ? false : previous?.(state, defaultValue));
}

interface ConfigApi {
  getConfig: () => { layoutCustomisations?: API_LayoutCustomisations };
  setConfig: (config: { layoutCustomisations: API_LayoutCustomisations }) => void;
}

/** Hides the panel and the toolbar on collection pages, keeping other layout customisations. */
export function installCollectionLayout(addons: ConfigApi, chromeHidden?: () => boolean): void {
  const current = addons.getConfig().layoutCustomisations ?? {};
  const chromeRule =
    (rule?: ShowRule): ShowRule =>
    (state, defaultValue) =>
      chromeHidden?.() ? false : rule?.(state, defaultValue);
  addons.setConfig({
    layoutCustomisations: {
      ...current,
      ...(chromeHidden ? { showSidebar: chromeRule(current.showSidebar) } : {}),
      showPanel: chromeRule(hideOnCollections(current.showPanel)),
      showToolbar: chromeRule(hideOnCollections(current.showToolbar)),
    },
  });
}

/** The key of Storybook's "Zoom to 100%" shortcut, which its toolbar zoom tool registers. */
export const ZOOM_RESET_SHORTCUT = 'zoom-zoomReset';

interface ZoomApi {
  getAddonsShortcuts: () => Record<string, { action?: () => unknown } | undefined>;
}

/**
 * Sets Storybook's zoom back to 100%. The level has no API of its own; the zoom tool registers its
 * reset as an addon shortcut, which is called here. Does nothing if that shortcut is not there (the
 * zoom tool has not rendered yet, so the zoom is still 100%).
 */
export function resetStorybookZoom(api: ZoomApi): boolean {
  let action: (() => unknown) | undefined;
  try {
    action = api.getAddonsShortcuts()[ZOOM_RESET_SHORTCUT]?.action;
  } catch {
    return false;
  }
  if (typeof action !== 'function') return false;
  action();
  return true;
}

/** The zoom tool's Alt+= / Alt++ / Alt+- shortcuts (their `actionName`s). */
export const ZOOM_STEP_SHORTCUTS = ['zoomIn', 'zoomPlus', 'zoomOut'] as const;

type API_AddonShortcut = Parameters<API['setAddonShortcut']>[1];

interface StoryEventsApi {
  getAddonsShortcuts: () => Record<string, API_AddonShortcut | undefined>;
  setAddonShortcut: (addon: string, shortcut: API_AddonShortcut) => unknown;
  on: (event: string, listener: (payload?: unknown) => void) => unknown;
  getUrlState: () => { storyId?: string };
}

/**
 * Keeps Storybook's zoom at 100% on collection pages: after each of `storyEvents` that leaves a collection
 * page open, the zoom is reset and the zoom tool's step shortcuts do nothing. A zoom would otherwise
 * scale the collection page, with no toolbar there to undo it. The zoom tool registers its shortcuts
 * again when it renders, so they work as before once a story is open.
 */
export function holdStorybookZoomOnCollections(api: StoryEventsApi, storyEvents: string[]): void {
  const onStory = (payload?: unknown) => {
    const storyId =
      typeof payload === 'string'
        ? payload
        : ((payload as { storyId?: string } | undefined)?.storyId ?? api.getUrlState().storyId);
    if (!isCollectionStoryId(storyId)) return;
    resetStorybookZoom(api);
    let shortcuts: Record<string, API_AddonShortcut | undefined>;
    try {
      shortcuts = api.getAddonsShortcuts();
    } catch {
      return;
    }
    for (const actionName of ZOOM_STEP_SHORTCUTS) {
      const shortcut = shortcuts[`zoom-${actionName}`];
      if (shortcut) void api.setAddonShortcut('zoom', { ...shortcut, actionName, action: () => {} });
    }
  };
  for (const event of storyEvents) api.on(event, onStory);
}
