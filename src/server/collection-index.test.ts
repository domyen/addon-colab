import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { toId } from 'storybook/internal/csf';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCollectionFile, serializeCollectionFile } from '../collection-file';
import { COLLECTION_TAG, INVALID_COLLECTION_TAG, collectionMetaId, collectionStoryId } from '../collection-entry';
import {
  collectionCsfStub,
  collectionEntryPresets,
  collectionTagOptions,
  collectionFilePattern,
  STORIES_MODULE_ID,
  collectionVitePlugin,
  createCollectionIndexer,
  readPublishedCollection,
  collectionsFirst,
  sortCollectionsFirst,
  withoutCollectionImporters,
} from './collection-index';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'colab-index-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function write(name: string, text: string) {
  const file = join(dir, name);
  await writeFile(file, text, 'utf8');
  return file;
}

async function index(file: string) {
  return createCollectionIndexer(dir).createIndex(file, { makeTitle: (title?: string) => title ?? '' });
}

/** The id Storybook gives an index input, computed the way StoryIndexGenerator does. */
function storybookId(input: { metaId?: string; title?: string; exportName: string }) {
  return toId(input.metaId ?? input.title ?? '', input.exportName);
}

describe('collection indexer', () => {
  it('turns a valid collection into one "Collections" entry named after the collection', async () => {
    const file = await write(
      'design-review.json',
      serializeCollectionFile(createCollectionFile({ id: 'design-review', name: 'Design / Review' })),
    );
    const entries = await index(file);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry).toMatchObject({
      type: 'story',
      importPath: file,
      title: 'Collections',
      name: 'Design / Review',
      exportName: 'Collection',
      metaId: 'colab-collection-design-review',
    });
    expect(entry!.tags).toEqual([COLLECTION_TAG, '!autodocs', '!test', '!manifest']);
    expect(storybookId(entry!)).toBe('colab-collection-design-review--collection');
    expect(storybookId(entry!)).toBe(collectionStoryId('design-review'));
  });

  it.each(['v1-0.1.0.json', 'v2-0.2.0-pre.json', 'v2-with-canvas-view.json'])(
    'lists a file from an older version of the addon (%s) as a broken entry, keeping its URL',
    async (fixture) => {
      const text = await readFile(new URL(`../__fixtures__/older/${fixture}`, import.meta.url), 'utf8');
      const file = await write('design-review.json', text);
      const [entry] = await index(file);
      expect(entry).toMatchObject({ title: 'Collections', name: 'design-review.json (invalid)' });
      expect(entry!.tags).toContain(INVALID_COLLECTION_TAG);
      expect(storybookId(entry!)).toBe(collectionStoryId('design-review'));
      expect(await readFile(file, 'utf8')).toBe(text);
    },
  );

  it.each([
    ['malformed JSON', 'broken.json', '{ "schemaVersion": 1, '],
    ['a file that does not validate', 'broken.json', JSON.stringify({ schemaVersion: 1, id: 'broken' })],
    ['an unknown schema version', 'broken.json', JSON.stringify({ schemaVersion: 99, id: 'broken', name: 'x' })],
    [
      'an id that does not match the file name',
      'broken.json',
      serializeCollectionFile(createCollectionFile({ id: 'other', name: 'Other' })),
    ],
    ['an empty file', 'broken.json', ''],
    ['a JSON array', 'broken.json', '[]'],
  ])('never throws, and marks %s as invalid', async (_label, name, text) => {
    const file = await write(name, text);
    const entries = await index(file);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: 'broken.json (invalid)', exportName: 'Collection', title: 'Collections' });
    expect(entries[0]!.tags).toContain(INVALID_COLLECTION_TAG);
    // A broken file keeps the URL it will have once fixed.
    expect(storybookId(entries[0]!)).toBe(collectionStoryId('broken'));
  });

  it('gives files whose name is not a collection id a distinct, sanitised id', async () => {
    const a = await write('My Board.json', '{}');
    const b = await write('my-board .json', '{}');
    const [ea] = await index(a);
    const [eb] = await index(b);
    expect(ea).toMatchObject({ exportName: 'Invalid', name: 'My Board.json (invalid)' });
    expect(storybookId(ea!)).toBe(collectionStoryId('My Board'));
    expect(storybookId(ea!)).toMatch(/^colab-collection-my-board-[a-z0-9]+--invalid$/);
    expect(storybookId(ea!)).not.toBe(storybookId(eb!));
    expect(storybookId(ea!)).not.toBe(collectionStoryId('my-board'));
  });

  it('returns no entry for a file that is gone', async () => {
    expect(await index(join(dir, 'gone.json'))).toEqual([]);
  });

  it('matches only collection files directly inside the directory', () => {
    const pattern = collectionFilePattern(dir);
    expect(pattern.test(join(dir, 'a.json'))).toBe(true);
    expect(pattern.test(join(dir, 'My Board.json'))).toBe(true);
    expect(pattern.test(join(dir, '.a.json.123.abc.tmp'))).toBe(false);
    expect(pattern.test(join(dir, '.a.json'))).toBe(false);
    expect(pattern.test(join(dir, 'nested', 'a.json'))).toBe(false);
    expect(pattern.test(join(dir, 'a.json5'))).toBe(false);
    expect(pattern.test(join(`${dir}-other`, 'a.json'))).toBe(false);
    expect(pattern.test(`${dir}/a.json`.replace(/\//g, '\\'))).toBe(true);
  });
});

describe('collection CSF stub', () => {
  it('has no imports and ids that match the index entry', async () => {
    for (const fileId of ['design-review', 'My Board']) {
      const code = collectionCsfStub(fileId);
      expect(code).not.toMatch(/\bimport\b/);
      const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
      const mod = await import(/* @vite-ignore */ url);
      const [exportName] = Object.keys(mod).filter((key) => key !== 'default');
      expect(mod.default.id).toBe(collectionMetaId(fileId));
      expect(mod.default.parameters).toEqual({
        layout: 'fullscreen',
        colabCollection: fileId,
        controls: { disable: true },
        actions: { disable: true },
      });
      expect(toId(mod.default.id, exportName!)).toBe(collectionStoryId(fileId));
      expect(mod[exportName!].render()).toBeNull();
    }
  });

  it('serves collection files as stubs without reading them and skips their hot updates', () => {
    const plugin = collectionVitePlugin(dir);
    const load = plugin.load as { handler: (id: string) => string | null };
    const transform = plugin.transform as (code: string, id: string) => { code: string } | null;
    const hot = plugin.handleHotUpdate as (ctx: { file: string }) => unknown;
    const file = join(dir, 'design-review.json');
    expect(load.handler(file)).toBe('{}');
    expect(load.handler(`${file}?t=123`)).toBe('{}');
    expect(load.handler(join(dir, '..', 'package.json'))).toBeNull();
    expect(transform('export default {}', file)!.code).toBe(collectionCsfStub('design-review'));
    expect(transform('x', join(dir, '..', 'package.json'))).toBeNull();
    expect(hot({ file })).toEqual([]);
    expect(hot({ file: join(dir, '..', 'x.ts') })).toBeUndefined();
    expect(hot({ file: join(dir, 'gone.json') })).toEqual([]);
    const resolve = plugin.resolveId as { handler: (source: string) => string | null };
    expect(resolve.handler(join(dir, 'gone.json'))).toBe(join(dir, 'gone.json'));
    expect(resolve.handler('./gone.json')).toBeNull();
    expect(resolve.handler(join(dir, '..', 'x.json'))).toBeNull();
  });

  it("drops Storybook's stories-module hot update when its code is unchanged (a collection edited)", async () => {
    let invalidations = 0;
    const plugin = collectionVitePlugin(dir, {
      onStoriesChanged: () => {
        invalidations++;
      },
    });
    let generated = 'const importers = { "./a.stories.ts": () => import("./a.stories.ts") };';
    const server = { pluginContainer: { load: async () => ({ code: generated }) } };
    (plugin.configureServer as (server: unknown) => void)(server);
    const transform = plugin.transform as (code: string, id: string) => unknown;
    const hot = plugin.handleHotUpdate as (ctx: { file: string }) => unknown;
    // Before the module was ever served there is nothing to compare with.
    expect(hot({ file: STORIES_MODULE_ID })).toBeUndefined();
    expect(invalidations).toBe(1);
    expect(transform(generated, STORIES_MODULE_ID)).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Same code (a collection file's contents changed): no update, so frozen story frames do not reload.
    await expect(hot({ file: STORIES_MODULE_ID })).resolves.toEqual([]);
    expect(invalidations).toBe(1);
    // A collection or stories file added: the code changes and the update goes through.
    generated += ' const more = 1;';
    await expect(hot({ file: STORIES_MODULE_ID })).resolves.toBeUndefined();
    expect(invalidations).toBe(2);
    await expect(hot({ file: STORIES_MODULE_ID })).resolves.toEqual([]);
  });
});

/** Storybook 11's generated stories module (`generateImportFnScriptCode`) for these files. */
function storiesModule(files: Record<string, string>): string {
  const entries = Object.entries(files).map(
    ([key, file]) => `  ${JSON.stringify(key)}: () => import(${JSON.stringify(file)})`,
  );
  return [
    `const importers = {\n${entries.join(',\n')}\n};`,
    '',
    'export async function importFn(path) {',
    '  return await importers[path]();',
    '}',
  ].join('\n');
}

describe('collection files in the stories module', () => {
  const cwd = '/work/project';
  const collectionDir = '/work/project/.storybook/collections';
  const options = {
    isCollectionFile: (specifier: string) => collectionFilePattern(collectionDir).test(specifier),
    keyPrefix: './.storybook/collections/',
    urlPrefix: '/@fs/work/project/.storybook/collections/',
  };
  const button = { './src/Button.stories.ts': '/work/project/src/Button.stories.ts' };
  const collection = (id: string) => ({ [`./.storybook/collections/${id}.json`]: `${collectionDir}/${id}.json` });

  it('is the same code whichever collections exist', () => {
    const none = withoutCollectionImporters(storiesModule(button), options);
    const one = withoutCollectionImporters(storiesModule({ ...collection('a'), ...button }), options);
    const two = withoutCollectionImporters(
      storiesModule({ ...button, ...collection('a'), ...collection('b') }),
      options,
    );
    expect(none).not.toBeNull();
    // Only collection lines go; the rest keep their order.
    expect(one).toBe(none);
    expect(two).toBe(none);
    expect(none).toContain('./src/Button.stories.ts');
    expect(none).not.toContain('collections/a.json"');
    expect(withoutCollectionImporters(storiesModule({ ...button, ...collection('c') }), options)).not.toBe(
      withoutCollectionImporters(
        storiesModule({ ...button, './src/Other.stories.ts': '/work/project/src/Other.stories.ts' }),
        options,
      ),
    );
  });

  it('imports stories files as before and collection files by URL', async () => {
    const code = withoutCollectionImporters(storiesModule({ ...button, ...collection('a') }), options)!;
    const imported: string[] = [];
    // Run the module with `import()` swapped for a recorder.
    const body = code
      .replace('export async function importFn', 'async function importFn')
      .replace(/import\(/g, 'load(');
    const importFn = new Function('load', `${body}\nreturn importFn;`)(async (url: string) => {
      imported.push(url);
      return { url };
    }) as (path: string) => Promise<unknown>;
    await importFn('./src/Button.stories.ts');
    // Collections that were never in the module (created later) and ones that were.
    await importFn('./.storybook/collections/new-board.json');
    await importFn('./.storybook/collections/a.json');
    await expect(importFn('./.storybook/collections/.tmp.json')).rejects.toThrow(TypeError);
    await expect(importFn('./.storybook/collections/nested/x.json')).rejects.toThrow(TypeError);
    await expect(importFn('./src/Missing.stories.ts')).rejects.toThrow(TypeError);
    expect(imported).toEqual([
      '/work/project/src/Button.stories.ts',
      '/@fs/work/project/.storybook/collections/new-board.json?import',
      '/@fs/work/project/.storybook/collections/a.json?import',
    ]);
  });

  it('leaves code of another shape alone', () => {
    expect(withoutCollectionImporters('export const importFn = (p) => map.get(p)();', options)).toBeNull();
  });

  it('serves the rewritten module and drops the hot update when only collections changed', async () => {
    const plugin = collectionVitePlugin(join(cwd, '.storybook/collections'), { cwd });
    let generated = storiesModule({ ...button, ...collection('a') });
    const server = { pluginContainer: { load: async () => ({ code: generated }) } };
    (plugin.configureServer as (server: unknown) => void)(server);
    (plugin.configResolved as (config: { base: string }) => void)({ base: '/' });
    const transform = plugin.transform as (code: string, id: string) => { code: string } | null;
    const hot = plugin.handleHotUpdate as (ctx: { file: string }) => unknown;
    const served = transform(generated, STORIES_MODULE_ID)!.code;
    expect(served).toContain('"./.storybook/collections/"');
    expect(served).toContain('"/@fs/work/project/.storybook/collections/"');
    expect(served).not.toContain('collections/a.json');
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A collection created, then deleted: no update, so frozen story frames do not reload.
    generated = storiesModule({ ...button, ...collection('a'), ...collection('b') });
    await expect(hot({ file: STORIES_MODULE_ID })).resolves.toEqual([]);
    generated = storiesModule(button);
    await expect(hot({ file: STORIES_MODULE_ID })).resolves.toEqual([]);
    // A stories file added: the update goes through.
    generated = storiesModule({ ...button, './src/Other.stories.ts': '/work/project/src/Other.stories.ts' });
    await expect(hot({ file: STORIES_MODULE_ID })).resolves.toBeUndefined();
  });
});

describe('collection entries in a static build', () => {
  type Options = { configType?: 'DEVELOPMENT' | 'PRODUCTION'; publish?: boolean };
  const presets = () =>
    collectionEntryPresets<Options>(
      () => dir,
      (options) => options.publish !== false,
    );
  const makeTitle = (title?: string) => title ?? '';

  it('indexes collection files on the dev server', async () => {
    const file = await write(
      'board.json',
      serializeCollectionFile(createCollectionFile({ id: 'board', name: 'Board' })),
    );
    const [indexer] = await presets().experimental_indexers([], { configType: 'DEVELOPMENT' });
    expect(await indexer!.createIndex(file, { makeTitle })).toHaveLength(1);
    expect(await presets().stories([], { configType: 'DEVELOPMENT' })).toHaveLength(1);
  });

  it('scopes recursive axe checks only on explicitly configured dev collections', async () => {
    const plugin = collectionEntryPresets(() => dir);
    for (const configType of ['DEVELOPMENT', 'PRODUCTION'] as const) {
      const { plugins } = await plugin.viteFinal(
        { plugins: [] as unknown[] },
        { configType, collectionA11y: 'document' },
      );
      const { transform } = plugins[0] as { transform: (code: string, id: string) => { code: string } };
      const { code } = transform('{}', join(dir, 'board.json'));
      const url = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
      const mod = await import(/* @vite-ignore */ url);
      expect(mod.default.parameters.a11y).toEqual(
        configType === 'DEVELOPMENT' ? { options: { iframes: false } } : undefined,
      );
    }
  });

  it('publishes valid collections by default and leaves invalid files out', async () => {
    const file = await write(
      'board.json',
      serializeCollectionFile(createCollectionFile({ id: 'board', name: 'Board' })),
    );
    const broken = await write('broken.json', '{');
    expect(await presets().stories([], { configType: 'PRODUCTION' })).toEqual([
      { directory: dir, files: '*.json', titlePrefix: '' },
    ]);
    const [indexer] = await presets().experimental_indexers([], { configType: 'PRODUCTION' });
    const [entry] = await indexer!.createIndex(file, { makeTitle });
    expect(entry).toMatchObject({
      title: 'Collections',
      name: 'Board',
      tags: expect.arrayContaining([COLLECTION_TAG]),
    });
    expect(await indexer!.createIndex(broken, { makeTitle })).toEqual([]);
  });

  it('adds no stories entry for a collection folder that does not exist, and does not create it', async () => {
    const missing = join(dir, 'missing');
    const options = { configType: 'PRODUCTION' as const };
    expect(await collectionEntryPresets<Options>(() => missing).stories([], options)).toEqual([]);
    expect(existsSync(missing)).toBe(false);
  });

  it('with publishing off, adds no stories entry and indexes nothing, even for files a project glob covers', async () => {
    const file = await write(
      'board.json',
      serializeCollectionFile(createCollectionFile({ id: 'board', name: 'Board' })),
    );
    const broken = await write('broken.json', '{');
    const options = { configType: 'PRODUCTION' as const, publish: false };
    expect(await presets().stories([], options)).toEqual([]);
    const [indexer] = await presets().experimental_indexers([], options);
    // Still claims the files, so Storybook does not fail with "no matching indexer".
    expect(indexer!.test.test(file)).toBe(true);
    for (const fileName of [file, broken]) {
      expect(await indexer!.createIndex(fileName, { makeTitle })).toEqual([]);
    }
  });

  it('bundles a published collection into its stub, with Chromatic snapshots off', async () => {
    const collection = createCollectionFile({ id: 'board', name: 'Board' });
    const file = await write('board.json', serializeCollectionFile(collection));
    const broken = await write('broken.json', '{');
    const plugin = collectionVitePlugin(dir, { publish: true });
    const transform = plugin.transform as (code: string, id: string) => { code: string } | null;
    expect(transform('export default {}', file)!.code).toBe(collectionCsfStub('board', collection));
    expect(transform('export default {}', broken)!.code).toBe(collectionCsfStub('broken'));
    const code = collectionCsfStub('board', collection);
    const mod = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    expect(mod.default.parameters).toMatchObject({
      colabCollection: 'board',
      colabPublishedCollection: JSON.parse(serializeCollectionFile(collection)),
      chromatic: { disableSnapshot: true },
    });
  });

  it('reads a published collection only when its id matches its file name', async () => {
    const collection = createCollectionFile({ id: 'board', name: 'Board' });
    expect(readPublishedCollection(await write('board.json', serializeCollectionFile(collection)))).toEqual(collection);
    expect(readPublishedCollection(await write('other.json', serializeCollectionFile(collection)))).toBeUndefined();
    expect(readPublishedCollection(join(dir, 'gone.json'))).toBeUndefined();
  });
});

describe('collections that share a name', () => {
  it('adds the file id to the sidebar label when another collection has the same name', async () => {
    const first = await write(
      'board.json',
      serializeCollectionFile(createCollectionFile({ id: 'board', name: 'Board' })),
    );
    const second = await write(
      'board-2.json',
      serializeCollectionFile(createCollectionFile({ id: 'board-2', name: ' board ' })),
    );
    const other = await write(
      'other.json',
      serializeCollectionFile(createCollectionFile({ id: 'other', name: 'Other' })),
    );
    await write('broken.json', '{');
    expect((await index(first))[0]!.name).toBe('Board (board)');
    expect((await index(second))[0]!.name).toBe('board (board-2)');
    expect((await index(other))[0]!.name).toBe('Other');
  });
});

describe('collection tags in the sidebar filter', () => {
  it('hides both collection tags from the filter panel and keeps other tag options', async () => {
    const options = await collectionEntryPresets(() => dir).tags({ beta: { defaultFilterSelection: 'exclude' } });
    expect(options[COLLECTION_TAG]).toEqual({ hideFromFilterPanel: true });
    expect(options[INVALID_COLLECTION_TAG]).toEqual({ hideFromFilterPanel: true });
    expect(options.beta).toEqual({ defaultFilterSelection: 'exclude' });
  });

  it("lets the project's own options for a collection tag win", () => {
    expect(collectionTagOptions({ [COLLECTION_TAG]: { hideFromFilterPanel: false } })[COLLECTION_TAG]).toEqual({
      hideFromFilterPanel: false,
    });
  });
});

describe('the Collections section sorts first', () => {
  const entry = (id: string) => ({ id });
  const ids = (list: { id: string }[]) => list.map((item) => item.id);

  it('puts collection entries before every other entry and leaves ties alone', () => {
    const list = [
      entry('a-intro--docs'),
      entry('colab-collection-review--collection'),
      entry('b-button--primary'),
      entry('colab-collection-board--collection'),
    ];
    expect(ids([...list].sort(collectionsFirst))).toEqual([
      'colab-collection-review--collection',
      'colab-collection-board--collection',
      'a-intro--docs',
      'b-button--primary',
    ]);
  });

  it("goes ahead of the project's sorters, once", async () => {
    const project = ['Intro', '*'];
    const generator = { options: { storySorts: [project] as object[] } };
    const presets = collectionEntryPresets(() => dir);
    expect(await presets.storyIndexGenerator(Promise.resolve(generator))).toBe(generator);
    sortCollectionsFirst(generator);
    expect(generator.options.storySorts).toEqual([collectionsFirst, project]);
    const bare: { options: { storySorts?: object[] } } = { options: {} };
    expect(sortCollectionsFirst(bare).options.storySorts).toEqual([collectionsFirst]);
    expect(sortCollectionsFirst(undefined)).toBeUndefined();
  });
});
