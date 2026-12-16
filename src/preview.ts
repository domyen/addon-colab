/// <reference types="vite/client" />
import { addons } from 'storybook/preview-api';
import type { ProjectAnnotations, Renderer } from 'storybook/internal/types';

import type { ChannelLike } from './channel';
import { COLLECTION_PARAMETER } from './collection-entry';
import { withCollectionRoute } from './collection-page/decorator';
import { installCollectionHandoff, trackCollectionRender } from './collection-page/keep-alive';
import { prepareOverview, expire } from './collection-page/frame/atlas';
import { installEntryReady } from './collection-page/entry-ready';

// Collection entries open without Storybook's error page while the preview's map of story files catches
// up (src/entry-ready.ts). Only adds retries. Waits for the real channel: before one is installed,
// `getChannel()` returns a mock that would never receive anything.
const install = (channel: unknown) => {
  installEntryReady(channel as ChannelLike);
  installCollectionHandoff(channel as ChannelLike);
  if (
    typeof window !== 'undefined' &&
    window.frameElement?.id === 'storybook-preview-iframe' &&
    document.querySelector('meta[name="colab-fit"]')
  ) {
    // A navigating document may not have connected to Vite yet. Its
    // parent's update must revoke that boot too, through the same queue.
    import.meta.hot?.on('vite:beforeUpdate', () => {
      for (const frame of document.querySelectorAll(
        '[data-colab-canvas] [data-story-frame-status="loading"]:not([data-story-frame-live]) iframe[data-story-frame-iframe]',
      )) {
        frame.dispatchEvent(new Event('colab-frozen-update', { cancelable: true }));
      }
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
  import.meta.hot.on('vite:beforeUpdate', () => {
    const frame = window.frameElement;
    if (!frame?.matches('iframe[data-story-frame-iframe]')) return;
    if (frame.dispatchEvent(new Event('colab-frozen-update', { cancelable: true }))) return;
    // The parent is replacing this document with a fresh one. Do not let
    // this retiring realm issue an independent location.reload() meanwhile.
    return new Promise<void>((resolve) => window.addEventListener('pagehide', () => resolve(), { once: true }));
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
