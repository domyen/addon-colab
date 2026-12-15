/**
 * Mounts the collection MCP endpoint on the Storybook dev server. Called from the preset's
 * `experimental_devServer` hook, so it runs inside the dev server process and shares the collection
 * store (and its per-collection locks and change events) with the browser channel. Never opened by a
 * second process: two writers in one collection directory lose writes.
 */
import type { IncomingMessage, ServerResponse, Server } from 'node:http';

import { isValidHost } from 'storybook/internal/core-server';
import type { Options } from 'storybook/internal/types';

import { startGuide } from '../../guidance/broker';
import { resolveGuide } from '../../guidance/target';
import packageJson from '../../../package.json' with { type: 'json' };
import { getCollectionStore } from '../collection-store';
import { collectionStoryId } from '../../collection-entry';
import { storiesFromIndex } from './format';
import { waitForIndexEntry } from './index-wait';
import { COLAB_MCP_ENDPOINT, createMcpRequestHandler } from './http';
import type { StoryIndex } from './tools';

export function guidanceEnabled(options: Pick<Options, 'configType' | 'host' | 'port'>) {
  return (
    process.env.COLAB_GUIDANCE === '1' &&
    options.configType === 'DEVELOPMENT' &&
    options.host === '127.0.0.1' &&
    !!options.port
  );
}

/** The part of Storybook's polka app this needs. */
export interface DevServerApp {
  server?: Server;
  all(path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown): unknown;
}

import type { IndexEntry } from './format';

interface StoryIndexGeneratorLike {
  getIndex(): Promise<{ entries: Record<string, IndexEntry> }>;
}

export async function registerColabMcp(app: DevServerApp, options: Options, { dir }: { dir: string }): Promise<void> {
  const core = await options.presets.apply('core', {});
  const hostOptions = {
    host: options.host,
    allowedHosts: core?.allowedHosts,
    localAddress: options.localAddress,
    networkAddress: options.networkAddress,
  };
  const store = getCollectionStore({ dir });

  const index = async () => {
    const generator = (await options.presets.apply<unknown>('storyIndexGenerator')) as StoryIndexGeneratorLike;
    return (await generator.getIndex()).entries;
  };
  // HTTP MCP has no caller authentication. Only an owner-private socket can request a local view change.
  if (app.server && options.port && guidanceEnabled(options)) {
    startGuide(app.server, Number(options.port), async (args) => resolveGuide(args, await index(), store));
  }
  const stories = async (): Promise<StoryIndex> => storiesFromIndex(await index());
  // Storybook picks a new collection file up through its file watcher; wait until the index has it.
  const waitForCollection = async (collectionId: string) => {
    const listed = await waitForIndexEntry(async () => Object.keys(await index()), collectionStoryId(collectionId));
    if (!listed) console.warn(`[addon-colab] MCP: collection "${collectionId}" is not in Storybook's index yet`);
    return listed;
  };

  app.all(
    COLAB_MCP_ENDPOINT,
    createMcpRequestHandler({
      store,
      stories,
      waitForCollection,
      version: packageJson.version,
      isAllowedOriginHost: (host) => isValidHost(host, hostOptions),
    }),
  );
}
