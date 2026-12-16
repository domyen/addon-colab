/**
 * Collections as sidebar entries. Three pieces, wired up in `src/preset.ts`:
 *
 * 1. `collectionStoriesEntry`: adds `<collectionDir>/*.json` to the `stories` list, so Storybook indexes and
 *    watches the collection files like story files.
 * 2. `createCollectionIndexer`: turns each collection file into one story entry titled "Collections". It never
 *    throws: a missing, malformed or invalid file becomes an entry marked invalid, because one error
 *    from an indexer makes `/index.json` fail and blanks the whole sidebar.
 * 3. `collectionVitePlugin`: serves each collection file as an import-free CSF stub whose only story renders
 *    nothing. The collection page itself is drawn by the addon's preview decorator
 *    (`src/collection-page/decorator.ts`) when the story has the `colabCollection` parameter. On the dev
 *    server the stub never reads the file, so a broken file cannot break the preview, and store writes
 *    cause no reload.
 *
 * A static build (`storybook build`) publishes collections read-only, unless the addon option
 * `publishCollections` is `false`: valid collection files are indexed (invalid ones are left out), and
 * each stub carries its collection (`colabPublishedCollection`), read from the file at build time, so the
 * page needs no collection server. Published entries have Chromatic snapshots disabled.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';

import type { Indexer, StoriesEntry, StoryIndexInput } from 'storybook/internal/types';
import type { Plugin, ViteDevServer } from 'vite';

import { type CollectionFile, parseCollectionFile } from '../collection-file';
import {
  COLLECTION_PARAMETER,
  COLLECTION_PUBLISHED_PARAMETER,
  COLLECTION_TAG,
  COLLECTION_TITLE,
  INVALID_COLLECTION_TAG,
  collectionEntryName,
  collectionExportName,
  collectionMetaId,
  collectionNameKey,
  isCollectionStoryId,
} from '../collection-entry';

const FILE_SUFFIX = '.json';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches collection files directly inside `dir` (absolute), on any path separator. Dotfiles (the
 * store's temp files are `.<id>.json.<pid>.<rand>.tmp`) and nested folders do not match.
 */
export function collectionFilePattern(dir: string): RegExp {
  const base = escapeRegExp(dir.replace(/[\\/]+$/, '')).replace(/\\\\|\//g, '[\\\\/]');
  return new RegExp(`^${base}[\\\\/][^\\\\/.][^\\\\/]*\\.json$`);
}

/** The collection file id for a path: the file name without `.json`. */
function collectionFileId(fileName: string): string {
  return basename(fileName.replace(/\\/g, '/'), FILE_SUFFIX);
}

/** The `stories` entry for the collection directory. Creates the directory so the glob has something to watch. */
function collectionStoriesEntry(dir: string): StoriesEntry {
  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    console.error(`[addon-colab] cannot create the collection directory ${dir}`, error);
  }
  return { directory: dir, files: `*${FILE_SUFFIX}`, titlePrefix: '' };
}

/** The `stories` entry for a published build: the same files, without creating the directory. */
function publishedStoriesEntry(dir: string): StoriesEntry {
  return { directory: dir, files: `*${FILE_SUFFIX}`, titlePrefix: '' };
}

/** What the indexer knows about one collection file. Exported for tests. */
type CollectionEntryInfo =
  | { fileId: string; valid: true; name: string; sharedName?: boolean }
  | { fileId: string; valid: false };

/** Reads a collection file for the sidebar. Never throws; `null` when the file is gone. */
async function readCollectionEntryInfo(fileName: string): Promise<CollectionEntryInfo | null> {
  const fileId = collectionFileId(fileName);
  let text: string;
  try {
    text = await readFile(fileName, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    return { fileId, valid: false };
  }
  try {
    const result = parseCollectionFile(text);
    // Same rule as the store: the id inside the file must match its name.
    if (result.ok && result.collection.id === fileId) return { fileId, valid: true, name: result.collection.name };
  } catch {
    // parseCollectionFile reports problems as results; this is only a guard.
  }
  return { fileId, valid: false };
}

/**
 * Whether another valid collection in the same folder has this name. Storybook re-indexes only the file
 * that changed, so the older of two collections with one name keeps its plain label until it is next
 * indexed; the newer one, which is indexed when it appears or is renamed, is the one marked.
 */
async function nameIsShared(fileName: string, fileId: string, name: string): Promise<boolean> {
  const dir = dirname(fileName);
  const key = collectionNameKey(name);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return false;
  }
  for (const file of files) {
    if (file.startsWith('.') || !file.endsWith(FILE_SUFFIX) || collectionFileId(file) === fileId) continue;
    const other = await readCollectionEntryInfo(join(dir, file));
    if (other?.valid && collectionNameKey(other.name) === key) return true;
  }
  return false;
}

/** The index entry for a collection file. Exported for tests. */
function collectionIndexInput(fileName: string, info: CollectionEntryInfo): StoryIndexInput {
  return {
    type: 'story',
    importPath: fileName,
    exportName: collectionExportName(info.fileId),
    // Stable across renames: the id comes from the file name, the sidebar label from the collection name.
    metaId: collectionMetaId(info.fileId),
    title: COLLECTION_TITLE,
    name: info.valid
      ? collectionEntryName(info.name, info.fileId, !!info.sharedName)
      : `${info.fileId}${FILE_SUFFIX} (invalid)`,
    // Collections are not components: keep them out of docs pages, test runs and the component
    // manifest that other tools (MCP, docs) read.
    tags: [COLLECTION_TAG, ...(info.valid ? [] : [INVALID_COLLECTION_TAG]), '!autodocs', '!test', '!manifest'],
  };
}

/**
 * How collection files are indexed:
 * - `dev` (the dev server): every file, invalid ones as broken entries the page explains.
 * - `published` (a `storybook build` that publishes collections): valid files only; a broken page
 *   in a deployed Storybook could not be fixed from there.
 * - `omitted` (a `storybook build` with `publishCollections: false`): none.
 */
export type CollectionIndexMode = 'dev' | 'published' | 'omitted';

/**
 * The indexer for collection files in `dir`. Outside `dev` it still claims every collection file: the
 * project's own `stories` globs can cover the collection folder (`./collections/*.json`), and without an
 * indexer for them Storybook would fail with "no matching indexer".
 */
export function createCollectionIndexer(dir: string, { mode = 'dev' }: { mode?: CollectionIndexMode } = {}): Indexer {
  return {
    test: collectionFilePattern(dir),
    createIndex: async (fileName) => {
      if (mode === 'omitted') return [];
      try {
        const info = await readCollectionEntryInfo(fileName);
        if (!info) return [];
        if (!info.valid && mode === 'published') {
          console.warn(`[addon-colab] ${fileName} is not a valid collection; it is left out of the build`);
          return [];
        }
        if (info.valid) info.sharedName = await nameIsShared(fileName, info.fileId, info.name);
        return [collectionIndexInput(fileName, info)];
      } catch (error) {
        console.error(`[addon-colab] could not index ${fileName}`, error);
        return [];
      }
    },
  };
}

/** The collection in a file, for a published stub; `undefined` when it cannot be read as one. */
export function readPublishedCollection(fileName: string): CollectionFile | undefined {
  try {
    const result = parseCollectionFile(readFileSync(fileName, 'utf8'));
    return result.ok && result.collection.id === collectionFileId(fileName) ? result.collection : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The CSF module served for a collection file. Import-free: bare imports are not rewritten this late.
 * `published` (a static build) carries the collection itself, so the page shows it read-only, and turns
 * off Chromatic snapshots: a collection page is a view of other stories, which are snapshotted already.
 */
export function collectionCsfStub(fileId: string, published?: CollectionFile, collectionA11y?: 'document'): string {
  const meta = {
    id: collectionMetaId(fileId),
    title: COLLECTION_TITLE,
    parameters: {
      layout: 'fullscreen',
      [COLLECTION_PARAMETER]: fileId,
      // A collection has no args or actions. The manager hides the whole addon panel on collection pages
      // (`src/manager/layout.ts`); this also hides these two panels if a project replaces that.
      controls: { disable: true },
      actions: { disable: true },
      // A recursive axe run can wait on frozen children during afterEach.
      // Leaving a pending story forces Storybook to reload the entire preview.
      ...(collectionA11y === 'document' && !published && { a11y: { options: { iframes: false } } }),
      ...(published && { [COLLECTION_PUBLISHED_PARAMETER]: published, chromatic: { disableSnapshot: true } }),
    },
  };
  return [
    `export default ${JSON.stringify(meta)};`,
    `export const ${collectionExportName(fileId)} = { render: () => null };`,
  ].join('\n');
}

/**
 * Storybook's generated module that imports every stories file (`@storybook/builder-vite`). Storybook
 * regenerates it, as a hot update, whenever any stories file changes, collection files included.
 */
export const STORIES_MODULE_ID = '\0virtual:/@storybook/builder-vite/storybook-stories.js';

const toPosix = (path: string) => path.replace(/\\/g, '/');

/** One `"<path>": () => import("<specifier>")` line of the generated `importers` object. */
const IMPORTER_LINE = /^\s*"(?:[^"\\]|\\.)*":\s*\(\)\s*=>\s*import\(("(?:[^"\\]|\\.)*")\),?\s*$/;
const IMPORTER_CALL = 'importers[path]()';

interface StoriesModuleCollectionOptions {
  /** Whether an import specifier in the module (an absolute file path) is a collection file. */
  isCollectionFile: (specifier: string) => boolean;
  /** How the module names files in the collection folder: `./` + the folder relative to the working directory. */
  keyPrefix: string;
  /** The folder's URL on the dev server, ending in `/` (e.g. `/@fs/abs/collections/`). */
  urlPrefix: string;
}

/**
 * Rewrites Storybook's generated stories module so it lists no collection files: collection paths are
 * imported by URL at run time instead. The module's code then does not change when a collection is
 * created or deleted, so that hot update can be dropped like a collection edit (see `handleHotUpdate`),
 * and frozen story frames, which reload on any hot update, stay put. Returns `null` when the code
 * does not have the expected shape (a different Storybook version); it is then left as it is.
 */
export function withoutCollectionImporters(code: string, options: StoriesModuleCollectionOptions): string | null {
  if (code.split(IMPORTER_CALL).length !== 2) return null;
  const kept: string[] = [];
  for (const line of code.split('\n')) {
    const match = IMPORTER_LINE.exec(line);
    if (!match) {
      kept.push(line);
      continue;
    }
    let specifier: unknown;
    try {
      specifier = JSON.parse(match[1]!);
    } catch {
      // Not a plain string: keep the line.
    }
    if (typeof specifier === 'string' && options.isCollectionFile(specifier)) continue;
    // Every entry ends in a comma (valid in an object literal), so which line was last does not matter.
    kept.push(line.replace(/,?\s*$/, ','));
  }
  const fallback = [
    '',
    `const colabCollectionKeyPrefix = ${JSON.stringify(options.keyPrefix)};`,
    `const colabCollectionUrlPrefix = ${JSON.stringify(options.urlPrefix)};`,
    '/* storybook-addon-colab: collection files are imported by URL, so creating or deleting one does not change this module. */',
    'function colabCollectionImporter(path) {',
    '  const key = String(path).replace(/\\\\/g, "/");',
    '  const file = key.startsWith(colabCollectionKeyPrefix) ? key.slice(colabCollectionKeyPrefix.length) : "";',
    '  if (!/^[^/.][^/]*\\.json$/.test(file)) return undefined;',
    '  return () => import(/* @vite-ignore */ colabCollectionUrlPrefix + encodeURIComponent(file) + "?import");',
    '}',
  ];
  return [...kept, ...fallback]
    .join('\n')
    .replace(IMPORTER_CALL, '(importers[path] ?? colabCollectionImporter(path))()');
}

/**
 * Vite plugin that serves collection files in `dir` as CSF stubs. With `publish` (a static build that
 * publishes collections) each stub carries its collection, read from the file when it is bundled.
 */
export function collectionVitePlugin(
  dir: string,
  {
    cwd = process.cwd(),
    publish = false,
    collectionA11y,
    onStoriesChanged,
  }: { onStoriesChanged?: () => void; cwd?: string; publish?: boolean; collectionA11y?: 'document' } = {},
): Plugin {
  const pattern = collectionFilePattern(dir);
  const isCollectionFile = (id: string) => pattern.test(id.split('?')[0] ?? id);
  let server: ViteDevServer | undefined;
  let base = '/';
  const relativeDir = toPosix(relative(cwd, dir));
  const collectionModule: StoriesModuleCollectionOptions = {
    isCollectionFile,
    keyPrefix: `${relativeDir.startsWith('../') ? '' : './'}${relativeDir}/`,
    // `/@fs/` + the absolute path, as Vite serves files by path (`/@fs/C:/…` on Windows).
    get urlPrefix() {
      const abs = toPosix(dir).replace(/\/+$/, '');
      return `${base}@fs${encodeURI(abs.startsWith('/') ? abs : `/${abs}`)}/`;
    },
  };
  /** The stories module's code (from its generator, without collection files) as last sent to the browser. */
  let storiesCode: string | undefined;
  const generateStories = async () => {
    const loaded = await server?.pluginContainer.load(STORIES_MODULE_ID);
    const code = typeof loaded === 'string' ? loaded : (loaded?.code ?? undefined);
    return code === undefined ? undefined : (withoutCollectionImporters(code, collectionModule) ?? code);
  };
  return {
    name: 'storybook-addon-colab:collection-entries',
    enforce: 'post',
    configureServer(devServer) {
      server = devServer;
    },
    configResolved(config) {
      base = config.base.endsWith('/') ? config.base : `${config.base}/`;
    },
    // Resolve collection files even once deleted: right after a delete, Storybook can regenerate its stories
    // module from an index that still lists the file, and an unresolvable import fails that module.
    resolveId: {
      order: 'pre',
      handler(source) {
        return isAbsolute(source) && isCollectionFile(source) ? source : null;
      },
    },
    // Load first with placeholder JSON so vite:json never parses the real (possibly broken) file.
    load: {
      order: 'pre',
      handler(id) {
        return isCollectionFile(id) ? '{}' : null;
      },
    },
    // After vite:json, swap the module for the CSF stub.
    transform(source, id) {
      if (id === STORIES_MODULE_ID && server) {
        void generateStories().then((generated) => (storiesCode = generated));
        const code = withoutCollectionImporters(source, collectionModule);
        return code === null ? null : { code, map: null };
      }
      if (!isCollectionFile(id)) return null;
      const fileName = id.split('?')[0] ?? id;
      const published = publish ? readPublishedCollection(fileName) : undefined;
      return { code: collectionCsfStub(collectionFileId(fileName), published, collectionA11y), map: null };
    },
    // Store writes must not re-import the module (that would remount the page), and a deleted file
    // must not reload the preview. Storybook's own index watcher still updates the sidebar when a
    // collection is added, renamed or removed.
    //
    // Every collection save also makes Storybook regenerate its stories module as a hot update, and a
    // frozen preview (`freeze=finished`, every story frame on a collection page) reloads on any hot update.
    // When the regenerated code is the same without its collection files (a collection edited, added or
    // removed), the update is dropped, so frozen frames do not reload. The preview still learns about
    // new and removed collections from Storybook's index event. Stories files added or removed still
    // update as before.
    handleHotUpdate({ file }) {
      if (isCollectionFile(file)) return [];
      if (file !== STORIES_MODULE_ID) return undefined;
      if (storiesCode === undefined) {
        onStoriesChanged?.();
        return undefined;
      }
      const previous = storiesCode;
      return generateStories().then(
        (code) => {
          storiesCode = code;
          if (code !== undefined && code === previous) return [];
          onStoriesChanged?.();
          return undefined;
        },
        (error) => {
          onStoriesChanged?.();
          throw error;
        },
      );
    },
  };
}

/** Storybook's per-tag options (`tags` in main), as far as these hooks use them. */
type TagsOptions = Record<string, { hideFromFilterPanel?: boolean } & Record<string, unknown>>;

/**
 * Keeps the collection tags out of the sidebar's tag filter (they are how the addon recognises collection
 * entries, not something to filter by), using Storybook's `tags.<tag>.hideFromFilterPanel` option.
 * A project's own options for these tags win.
 */
export function collectionTagOptions(existing: TagsOptions = {}): TagsOptions {
  return {
    ...existing,
    [COLLECTION_TAG]: { hideFromFilterPanel: true, ...existing[COLLECTION_TAG] },
    [INVALID_COLLECTION_TAG]: { hideFromFilterPanel: true, ...existing[INVALID_COLLECTION_TAG] },
  };
}

/** A sorter in Storybook's `storySorts` list: a comparator, a sort object or an order array. */
type StorySorter = ((a: { id: string }, b: { id: string }) => number) | object;

/** Puts collection entries before every other entry; ties are left to the sorters after it. */
export const collectionsFirst = (a: { id: string }, b: { id: string }): number =>
  Number(!isCollectionStoryId(a.id)) - Number(!isCollectionStoryId(b.id));

/** The part of Storybook's story index generator `sortCollectionsFirst` changes. */
interface SortableIndexGenerator {
  options?: { storySorts?: StorySorter[] };
}

/**
 * Makes the "Collections" section the first in the sidebar, on the dev server and in a static build,
 * whatever the project's own `storySorts` say: collections come before everything else, and the
 * project's sorters still order the rest. This is done on the index generator rather than in the
 * `storySorts` preset because a project that sets `storySorts` to a plain list in `.storybook/main`
 * replaces every addon's sorters; the generator is created after that, from the final list.
 */
export function sortCollectionsFirst<G>(generator: G): G {
  const options = (generator as SortableIndexGenerator | undefined)?.options;
  if (options && !options.storySorts?.includes(collectionsFirst)) {
    options.storySorts = [collectionsFirst, ...(options.storySorts ?? [])];
  }
  return generator;
}

/** Preset options these hooks read. */
type CollectionPresetOptions = { configType?: 'DEVELOPMENT' | 'PRODUCTION'; collectionA11y?: 'document' };

/**
 * The preset hooks for collection entries, given how the preset finds the collection directory and
 * whether a static build publishes collections (`publishFor`, default yes).
 *
 * The dev server indexes the collection folder and serves each file as a stub that loads the collection
 * over the channel. A publishing `storybook build` indexes the folder when it exists (it is not created)
 * and bundles each valid collection into its stub, read-only. A build that does not publish gets no
 * collection entries at all: the folder is not added to `stories`, and the indexer returns nothing even
 * when the project's own globs cover it. The Vite plugin always stays, so a covered collection file is
 * bundled as a stub instead of being parsed as JSON.
 */
export function collectionEntryPresets<O extends CollectionPresetOptions>(
  dirFor: (options: O) => string,
  publishFor: (options: O) => boolean = () => true,
  onStoriesChanged?: (options: O) => void,
) {
  const modeFor = (options: O): CollectionIndexMode =>
    options.configType !== 'PRODUCTION' ? 'dev' : publishFor(options) ? 'published' : 'omitted';
  return {
    stories: async (entries: StoriesEntry[] = [], options: O): Promise<StoriesEntry[]> => {
      const mode = modeFor(options);
      const dir = dirFor(options);
      if (mode === 'omitted' || (mode === 'published' && !existsSync(dir))) return entries;
      return [...entries, mode === 'dev' ? collectionStoriesEntry(dir) : publishedStoriesEntry(dir)];
    },
    experimental_indexers: async (existing: Indexer[] = [], options: O): Promise<Indexer[]> => [
      createCollectionIndexer(dirFor(options), { mode: modeFor(options) }),
      ...existing,
    ],
    tags: async (existing: TagsOptions = {}): Promise<TagsOptions> => collectionTagOptions(existing),
    storyIndexGenerator: async <G>(generator: G): Promise<G> => sortCollectionsFirst(await generator),
    viteFinal: async <C extends { plugins?: unknown[] }>(config: C, options: O): Promise<C> => ({
      ...config,
      plugins: [
        ...(config.plugins ?? []),
        collectionVitePlugin(dirFor(options), {
          publish: modeFor(options) === 'published',
          onStoriesChanged: onStoriesChanged && (() => onStoriesChanged(options)),
          collectionA11y: modeFor(options) === 'dev' ? options.collectionA11y : undefined,
        }),
      ],
    }),
  };
}
