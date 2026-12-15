// Node-side preset: collection storage over Storybook's server channel. The MCP endpoint is added here too.
import { fileURLToPath } from 'node:url';
import { isAbsolute, join, resolve } from 'node:path';

import type { Options } from 'storybook/internal/types';

import type { ChannelLike } from './channel';
import { PAUSED_TIMERS_SCRIPT } from './paused-timers';
import { registerCollectionChannel } from './server/collection-channel';
import { collectionEntryPresets } from './server/collection-index';
import { getCollectionStore } from './server/collection-store';
import { type DevServerApp, guidanceEnabled, registerColabMcp } from './server/mcp/dev-server';

/** Addon options, set in `.storybook/main` as `{ name: 'storybook-addon-colab', options: { collectionDir } }`. */
export interface ColabAddonOptions {
  /** Where collection files live. Relative paths resolve against the project root. Default `<configDir>/collections`. */
  collectionDir?: string;
  /**
   * Whether a static build (`storybook build`) includes the collections, read-only. Default `true`;
   * `false` leaves them out. The dev server always has them.
   */
  publishCollections?: boolean;
}

/** The collection directory for these preset options. */
export function collectionDirFor(options: Pick<Options, 'configDir'> & ColabAddonOptions): string {
  if (options.collectionDir) {
    return isAbsolute(options.collectionDir) ? options.collectionDir : resolve(process.cwd(), options.collectionDir);
  }
  return join(resolve(options.configDir), 'collections');
}

// Same hook Storybook's core features (save story, create story, open in editor) use; dev server only.
export const experimental_serverChannel = async <C extends ChannelLike>(
  channel: C,
  options: Options & ColabAddonOptions,
): Promise<C> => {
  const store = getCollectionStore({ dir: collectionDirFor(options) });
  try {
    await store.watch();
  } catch (error) {
    console.error(
      `[addon-colab] cannot watch ${store.dir}; edits made outside Storybook will not show until reload`,
      error,
    );
  }
  registerCollectionChannel(channel, store);
  return channel;
};

// MCP endpoint for coding agents: served by this dev server and backed by the same store.
export const experimental_devServer = async <A extends DevServerApp>(
  app: A,
  options: Options & ColabAddonOptions,
): Promise<A> => {
  await registerColabMcp(app, options, { dir: collectionDirFor(options) });
  return app;
};

// Collections as sidebar entries: one "Collections" entry per collection file. A static build has them
// read-only unless `publishCollections` is false. `tags` keeps the collection tags out of the sidebar's tag filter;
// `storyIndexGenerator` puts the Collections section first in the sidebar, whatever the project's sort.
export const { stories, experimental_indexers, viteFinal, tags, storyIndexGenerator } = collectionEntryPresets<
  Options & ColabAddonOptions
>(collectionDirFor, (options) => options.publishCollections !== false);

// Paused story frames stop JavaScript animations too, including loops that hold the browser's timer
// functions from before Storybook's freezer replaced them. Must run before any module, so it goes
// first in the preview's <head>. See src/paused-timers.ts.
export const previewHead = (head = '', options?: Options) =>
  `${PAUSED_TIMERS_SCRIPT}\n${options && guidanceEnabled(options) ? '<meta name="colab-guidance">' : ''}${head}`;

export const managerEntries = (entries: string[], options: Options) =>
  guidanceEnabled(options) ? [...entries, fileURLToPath(new URL('./guide-manager.js', import.meta.url))] : entries;

// The same preset loads in the dev server and its attached CLI. No actions are exposed without opt-in.
export async function services<T>(entries: T): Promise<T> {
  if (process.env.COLAB_GUIDANCE === '1') {
    const { registerGuideToolset } = await import('./guidance/toolset');
    registerGuideToolset();
  }
  return entries;
}
