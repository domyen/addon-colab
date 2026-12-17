/// <reference types="vite/client" />
import { addons } from 'storybook/preview-api';
import type { ProjectAnnotations, Renderer } from 'storybook/internal/types';

import type { ChannelLike } from './channel';
import { COLLECTION_PARAMETER } from './collection-entry';
import { withCollectionRoute } from './collection-page/decorator';
import { installCollectionHandoff, trackCollectionRender } from './collection-page/keep-alive';
import { prepareOverview, expire } from './collection-page/frame/atlas';
import { refreshFrozenFrames, requestFrozenUpdate, updateGeneration } from './collection-page/frame/frozen-update';
import { rememberLiveFocus } from './collection-page/frame/live-focus';
import { confirmLiveUpdate, expectLiveUpdate } from './collection-page/frame/live-update';
import { installEntryReady } from './collection-page/entry-ready';
import { installPreviewChromeShortcut } from './preview-chrome-shortcut';

// Collection entries open without Storybook's error page while the preview's map of story files catches
// up (src/entry-ready.ts). Only adds retries. Waits for the real channel: before one is installed,
// `getChannel()` returns a mock that would never receive anything.
const install = (channel: unknown) => {
  installEntryReady(channel as ChannelLike);
  installPreviewChromeShortcut(channel as ChannelLike);
  installCollectionHandoff(channel as ChannelLike);
  if (
    typeof window !== 'undefined' &&
    window.frameElement?.id === 'storybook-preview-iframe' &&
    document.querySelector('meta[name="colab-fit"]')
  ) {
    // A rendered document can miss its socket handshake. The parent
    // receives the same edit even when the child never joined Vite.
    import.meta.hot?.on('vite:beforeUpdate', (payload) => {
      const generation = updateGeneration(payload);
      expectLiveUpdate(generation);
      refreshFrozenFrames(document, generation);
    });
    // One subscription, including while the last collection is unmounted.
    (channel as ChannelLike).on('colab:overview-expired', expire);
    if (new URLSearchParams(location.search).get('id')?.startsWith('colab-collection-')) prepareOverview();
  }
};
if (addons.hasChannel()) install(addons.getChannel());
else void addons.ready().then(install);

// Vite waits for beforeUpdate listeners. Storybook otherwise reloads every
// frozen document at once on afterUpdate, outside the collection's boot queue.
// Only an owned, same-origin frozen iframe can hand its update to its parent.
// Live, standalone, unmounted and non-Vite previews keep the native path.
if (
  import.meta.hot &&
  typeof window !== 'undefined' &&
  document.querySelector('meta[name="colab-fit"]') &&
  new URLSearchParams(location.search).get('freeze') === 'finished'
) {
  import.meta.hot.on('vite:beforeUpdate', (payload) => {
    const frame = window.frameElement as HTMLIFrameElement | null;
    if (!frame || !requestFrozenUpdate(frame, updateGeneration(payload))) return;
    // The parent is replacing this document with a fresh one. Do not let
    // this retiring realm issue an independent location.reload() meanwhile.
    return new Promise<void>((resolve) => window.addEventListener('pagehide', () => resolve(), { once: true }));
  });
}

// Native Live updates run in the original document. Acknowledge only
// after Vite finishes its update, independently of the parent's timing.
if (
  import.meta.hot &&
  typeof window !== 'undefined' &&
  window.frameElement?.closest('[data-colab-canvas] [data-story-frame-live]') &&
  document.querySelector('meta[name="colab-fit"]')
) {
  import.meta.hot.on('vite:beforeUpdate', () => {
    rememberLiveFocus(document, addons.getChannel());
  });
  import.meta.hot.on('vite:afterUpdate', (payload) => {
    confirmLiveUpdate(window.frameElement, document, updateGeneration(payload));
  });
}

const preview: ProjectAnnotations<Renderer> = {
  // Collection entries render the collection page; other stories are untouched.
  decorators: [withCollectionRoute],
  beforeEach({ id, viewMode, parameters, abortSignal }) {
    if (
      viewMode === 'story' &&
      typeof parameters[COLLECTION_PARAMETER] === 'string' &&
      typeof window !== 'undefined' &&
      window.frameElement?.id === 'storybook-preview-iframe' &&
      document.querySelector('meta[name="colab-fit"]')
    )
      return trackCollectionRender(addons.getChannel(), id, abortSignal);
  },
};

export default preview;
