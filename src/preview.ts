import { addons } from 'storybook/preview-api';
import type { ProjectAnnotations, Renderer } from 'storybook/internal/types';

import type { ChannelLike } from './channel';
import { withCollectionRoute } from './collection-page/decorator';
import { installCollectionHandoff } from './collection-page/keep-alive';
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
    // One subscription, including while the last collection is unmounted.
    (channel as ChannelLike).on('colab:overview-expired', expire);
    if (new URLSearchParams(location.search).get('id')?.startsWith('colab-collection-')) prepareOverview();
  }
};
if (addons.hasChannel()) install(addons.getChannel());
else void addons.ready().then(install);

const preview: ProjectAnnotations<Renderer> = {
  // Collection entries render the collection page; other stories are untouched.
  decorators: [withCollectionRoute],
};

export default preview;
