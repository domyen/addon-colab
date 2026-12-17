import { readFileSync } from 'node:fs';
import { mkdtemp, open, readdir, readFile, rm, unlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  type ElementAnchor,
  MAX_MESSAGE_LENGTH,
  parseCollectionFile,
  serializeCollectionFile,
} from '../collection-file';
import type { CollectionChangeEvent } from '../channel';
import {
  type CollectionStore,
  createCollectionStore,
  getCollectionStore,
  CollectionStoreError,
} from './collection-store';

const T0 = new Date('2026-11-25T10:00:00.000Z');

let dir: string;
let clock: Date;
let store: CollectionStore;

const now = () => clock;
const tick = () => (clock = new Date(clock.getTime() + 1000));
const fileOf = (id: string) => join(dir, `${id}.json`);
const readCollectionText = (id: string) => readFile(fileOf(id), 'utf8');

const elementAnchor: ElementAnchor = {
  type: 'element',
  itemId: 'item-1',
  target: {
    storyId: 'example-header--logged-out',
    title: 'Example/Header',
    importPath: './src/stories/Header.stories.ts',
    selector: 'button:nth-of-type(1)',
    html: '<button>Log in</button>',
    text: 'Log in',
  },
};

async function expectStoreError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(CollectionStoreError);
  expect((error as CollectionStoreError).code).toBe(code);
  return error as CollectionStoreError;
}

/**
 * Collects change events; `next()` returns the next one matching `filter` that no earlier `next()`
 * returned, including one that arrived before the call: the watcher can report a file operation
 * before the test's `await` on it resumes. The limit is generous: it only decides how long a
 * missing event takes to fail, and CI runners can stall for seconds.
 */
function recorder(target: CollectionStore) {
  const events: CollectionChangeEvent[] = [];
  /** Events at or after this index have not been returned by `next()`. */
  let unread = 0;
  const waiters: { filter: (e: CollectionChangeEvent) => boolean; resolve: (e: CollectionChangeEvent) => void }[] = [];
  const unsubscribe = target.subscribe((event) => {
    events.push(event);
    const waiter = waiters.find((w) => w.filter(event));
    if (waiter) {
      waiters.splice(waiters.indexOf(waiter), 1);
      unread = events.length;
      waiter.resolve(event);
    }
  });
  return {
    events,
    unsubscribe,
    next(filter: (e: CollectionChangeEvent) => boolean = () => true, timeout = 8000) {
      const index = events.findIndex((e, i) => i >= unread && filter(e));
      if (index !== -1) {
        unread = index + 1;
        return Promise.resolve(events[index]!);
      }
      return new Promise<CollectionChangeEvent>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out waiting for a change event')), timeout);
        waiters.push({
          filter,
          resolve: (e) => {
            clearTimeout(timer);
            resolve(e);
          },
        });
      });
    },
  };
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'colab-store-'));
  clock = T0;
  store = createCollectionStore({ dir, now });
});

afterEach(async () => {
  await store.close();
  await rm(dir, { recursive: true, force: true });
});

describe('collections', () => {
  it('lists nothing when the directory does not exist yet', async () => {
    const missing = createCollectionStore({ dir: join(dir, 'nope') });
    expect(await missing.list()).toEqual({ collections: [], invalid: [] });
  });

  it('creates a collection file named after a slug of the name, formatted by serializeCollectionFile', async () => {
    const collection = await store.create({ name: 'Sprint 12 review!' });
    expect(collection).toMatchObject({
      id: 'sprint-12-review',
      name: 'Sprint 12 review!',
      createdAt: T0.toISOString(),
    });
    const text = await readCollectionText('sprint-12-review');
    expect(text).toBe(serializeCollectionFile(collection));
    expect(text).toContain('\n  "schemaVersion": 3,\n');
    expect(collection.view).toBe('grid');
  });

  it('creates a collection with a description and a view', async () => {
    const collection = await store.create({ name: 'Rows', description: '  Why  ', view: 'rows' });
    expect(collection).toMatchObject({ description: 'Why', view: 'rows' });
    await expectStoreError(store.create({ name: 'Bad', view: 'board' as never }), 'INVALID_INPUT');
    await expectStoreError(store.create({ name: 'Bad', description: ' ' }), 'INVALID_INPUT');
  });

  it('creates the collection directory on demand', async () => {
    const nested = createCollectionStore({ dir: join(dir, 'a', 'b'), now });
    await nested.create({ name: 'Deep' });
    expect(await readdir(join(dir, 'a', 'b'))).toEqual(['deep.json']);
  });

  it('appends a number when the slug is taken, and rejects a taken explicit id', async () => {
    await store.create({ name: 'Review' });
    expect((await store.create({ name: 'Review' })).id).toBe('review-2');
    expect((await store.create({ name: 'review' })).id).toBe('review-3');
    await expectStoreError(store.create({ name: 'Other', id: 'review' }), 'ALREADY_EXISTS');
    expect((await store.create({ name: 'Other', id: 'other-id' })).id).toBe('other-id');
  });

  it('gives concurrent creates of the same name distinct ids', async () => {
    const created = await Promise.all(Array.from({ length: 5 }, () => store.create({ name: 'Same' })));
    expect(new Set(created.map((c) => c.id)).size).toBe(5);
    expect((await store.list()).collections).toHaveLength(5);
  });

  it('falls back to "collection" when the name has no usable characters', async () => {
    expect((await store.create({ name: '!!!' })).id).toBe('collection');
  });

  it('rejects an empty name and a malformed id', async () => {
    await expectStoreError(store.create({ name: '   ' }), 'INVALID_INPUT');
    await expectStoreError(store.create({ name: 'Ok', id: '../escape' }), 'INVALID_INPUT');
  });

  it('lists collections sorted by name with counts', async () => {
    await store.create({ name: 'Zeta' });
    const alpha = await store.create({ name: 'Alpha' });
    await store.addItems({ collectionId: alpha.id, items: [{ storyId: 'a--b' }] });
    const { thread } = await store.addThread({
      collectionId: alpha.id,
      thread: { author: 'user', body: 'one', anchor: { type: 'collection' } },
    });
    await store.addThread({ collectionId: alpha.id, thread: { author: 'user', body: 'two', anchor: elementAnchor } });
    await store.resolveThread({ collectionId: alpha.id, threadId: thread.id });

    const { collections: collections, invalid } = await store.list();
    expect(invalid).toEqual([]);
    expect(collections.map((c) => c.name)).toEqual(['Alpha', 'Zeta']);
    expect(collections[0]).toMatchObject({
      id: 'alpha',
      view: 'grid',
      itemCount: 1,
      threadCount: 2,
      openThreadCount: 1,
    });
  });

  it('gets a collection, or NOT_FOUND', async () => {
    const created = await store.create({ name: 'Board' });
    expect(await store.get({ id: 'board' })).toEqual(created);
    await expectStoreError(store.get({ id: 'missing' }), 'NOT_FOUND');
    await expectStoreError(store.get({ id: '../etc/passwd' }), 'NOT_FOUND');
  });

  it('renames without changing the id and bumps updatedAt', async () => {
    await store.create({ name: 'Old' });
    tick();
    const renamed = await store.rename({ id: 'old', name: 'New name' });
    expect(renamed).toMatchObject({
      id: 'old',
      name: 'New name',
      createdAt: T0.toISOString(),
      updatedAt: clock.toISOString(),
    });
    expect(parseCollectionFile(await readCollectionText('old'))).toEqual({ ok: true, collection: renamed });
    await expectStoreError(store.rename({ id: 'old', name: '' }), 'INVALID_INPUT');
  });

  it('sets and removes the description, and sets the view, writing nothing when unchanged', async () => {
    await store.create({ name: 'Board' });
    tick();
    const described = await store.setDescription({ id: 'board', description: '  For the 0.2 review ' });
    expect(described).toMatchObject({ description: 'For the 0.2 review', updatedAt: clock.toISOString() });
    tick();
    expect((await store.setDescription({ id: 'board', description: 'For the 0.2 review' })).updatedAt).toBe(
      described.updatedAt,
    );
    expect(await store.setDescription({ id: 'board', description: null })).not.toHaveProperty('description');
    expect(await store.setDescription({ id: 'board', description: '' })).not.toHaveProperty('description');
    await expectStoreError(store.setDescription({ id: 'board', description: 'x'.repeat(2001) }), 'INVALID_INPUT');

    tick();
    const rows = await store.setView({ id: 'board', view: 'rows' });
    expect(rows).toMatchObject({ view: 'rows', updatedAt: clock.toISOString() });
    tick();
    const before = await readCollectionText('board');
    expect((await store.setView({ id: 'board', view: 'rows' })).updatedAt).toBe(rows.updatedAt);
    expect(await readCollectionText('board')).toBe(before);
    expect(parseCollectionFile(before)).toEqual({ ok: true, collection: rows });
    tick();
    expect(await store.setView({ id: 'board', view: 'columns' })).toMatchObject({ view: 'columns' });
    await expectStoreError(store.setView({ id: 'board', view: 'board' as never }), 'INVALID_INPUT');
    await expectStoreError(store.setView({ id: 'nope', view: 'grid' }), 'NOT_FOUND');
  });

  it('sets and removes the collection-wide viewport, writing nothing when unchanged', async () => {
    const created = await store.create({ name: 'Phones', viewport: { name: 'mobile1' } });
    expect(created.viewport).toEqual({ name: 'mobile1' });
    tick();
    const same = await store.setViewport({ id: created.id, viewport: { name: 'mobile1' } });
    expect(same.updatedAt).toBe(created.updatedAt);
    const wide = await store.setViewport({ id: created.id, viewport: { width: 1024 } });
    expect(wide.viewport).toEqual({ width: 1024 });
    expect(JSON.parse(await readCollectionText(created.id)).viewport).toEqual({ width: 1024 });
    const auto = await store.setViewport({ id: created.id, viewport: null });
    expect(auto).not.toHaveProperty('viewport');
    expect(await readCollectionText(created.id)).not.toContain('viewport');
    await expectStoreError(store.setViewport({ id: created.id, viewport: { name: '' } }), 'INVALID_INPUT');
    await expectStoreError(store.create({ name: 'Bad', viewport: { width: 0 } }), 'INVALID_INPUT');
    await expectStoreError(store.setViewport({ id: 'nope', viewport: null }), 'NOT_FOUND');
  });

  it('with applyToAll, also removes every per-story viewport in the same write', async () => {
    const created = await store.create({ name: 'Mixed', viewport: { name: 'tablet' } });
    await store.addItems({
      collectionId: created.id,
      items: [
        { storyId: 'a--one', viewport: { name: 'mobile1' } },
        { storyId: 'a--two' },
        { storyId: 'a--three', viewport: { width: 600 } },
      ],
    });
    tick();
    const rec = recorder(store);
    const all = await store.setViewport({ id: created.id, viewport: { name: 'tablet' }, applyToAll: true });
    expect(all.viewport).toEqual({ name: 'tablet' });
    expect(all.items.every((item) => !item.viewport)).toBe(true);
    expect(rec.events.filter((event) => event.type === 'changed')).toHaveLength(1);
    rec.unsubscribe();
    const file = JSON.parse(await readCollectionText(created.id));
    expect(file.items.map((item: { viewport?: unknown }) => item.viewport)).toEqual([undefined, undefined, undefined]);
    tick();
    const again = await store.setViewport({ id: created.id, viewport: { name: 'tablet' }, applyToAll: true });
    expect(again.updatedAt).toBe(all.updatedAt);
    await expectStoreError(
      store.setViewport({ id: created.id, viewport: null, applyToAll: 'yes' as never }),
      'INVALID_INPUT',
    );
  });

  it("keeps the project's viewport list a page reported, in memory, falling back to Storybook's", async () => {
    expect(store.viewportOptions()).toMatchObject({ known: false });
    expect(store.viewportOptions().options.map((option) => option.key)).toEqual([
      'mobile1',
      'mobile2',
      'tablet',
      'desktop',
    ]);
    const phone = { key: 'phone', name: 'Phone', width: 375, height: 667, type: 'mobile' };
    expect(await store.reportViewportOptions({ options: [phone] })).toEqual({ count: 1 });
    expect(store.viewportOptions()).toEqual({ options: [phone], known: true });
    await expectStoreError(store.reportViewportOptions({ options: [{ ...phone, width: -1 }] }), 'INVALID_INPUT');
    expect(store.viewportOptions().known).toBe(true);
    await store.reportViewportOptions({ options: [] });
    expect(store.viewportOptions().known).toBe(false);
  });

  it("keeps what a page reported an element thread's target matched, in memory, without writing", async () => {
    await store.create({ name: 'Matches' });
    const before = await readFile(join(dir, 'matches.json'), 'utf8');
    expect(store.threadMatch('matches', 'thread-1')).toBeUndefined();
    expect(
      await store.reportThreadMatch({
        collectionId: 'matches',
        threadId: 'thread-1',
        match: { state: 'ambiguous', matches: 3 },
      }),
    ).toEqual({ match: { state: 'ambiguous', matches: 3 } });
    expect(store.threadMatch('matches', 'thread-1')).toEqual({ state: 'ambiguous', matches: 3 });
    await store.reportThreadMatch({ collectionId: 'matches', threadId: 'thread-1', match: { state: 'matched' } });
    expect(store.threadMatch('matches', 'thread-1')).toEqual({ state: 'matched' });
    expect(store.threadMatch('other', 'thread-1')).toBeUndefined();
    await expectStoreError(
      store.reportThreadMatch({
        collectionId: 'matches',
        threadId: 'thread-1',
        match: { state: 'ambiguous', matches: 1 },
      }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.reportThreadMatch({ collectionId: 'matches', threadId: 'thread-1', match: { state: 'nope' } as never }),
      'INVALID_INPUT',
    );
    expect(store.threadMatch('matches', 'thread-1')).toEqual({ state: 'matched' });
    expect(await readFile(join(dir, 'matches.json'), 'utf8')).toBe(before);
  });

  it('deletes a collection file', async () => {
    await store.create({ name: 'Gone' });
    expect(await store.delete({ id: 'gone' })).toEqual({ id: 'gone' });
    expect(await readdir(dir)).toEqual([]);
    await expectStoreError(store.delete({ id: 'gone' }), 'NOT_FOUND');
  });

  it('leaves no temp files behind', async () => {
    await store.create({ name: 'Clean' });
    await store.rename({ id: 'clean', name: 'Still clean' });
    expect(await readdir(dir)).toEqual(['clean.json']);
  });
});

describe('story items', () => {
  beforeEach(async () => {
    await store.create({ name: 'Board' });
  });

  const ids = (collection: { items: { id: string }[] }) => collection.items.map((item) => item.id);
  const addOne = async (storyId: string, extra: object = {}) =>
    (await store.addItems({ collectionId: 'board', items: [{ storyId, ...extra }] })).items[0]!;

  it('adds stories in order in one write, at the end or at an index', async () => {
    const writes: CollectionChangeEvent[] = [];
    const unsubscribe = store.subscribe((event) => writes.push(event));
    const { items, collection: collection } = await store.addItems({
      collectionId: 'board',
      items: [
        { storyId: 'example-button--primary', note: '  Check the focus ring ' },
        { storyId: 'example-header--logged-in' },
        { storyId: 'example-button--primary' },
      ],
    });
    unsubscribe();
    expect(writes).toHaveLength(1);
    expect(items).toEqual([
      { id: expect.stringMatching(/^item-/), storyId: 'example-button--primary', note: 'Check the focus ring' },
      { id: expect.stringMatching(/^item-/), storyId: 'example-header--logged-in' },
      { id: expect.stringMatching(/^item-/), storyId: 'example-button--primary' },
    ]);
    expect(collection.items).toEqual(items);
    expect((await store.get({ id: 'board' })).items).toEqual(items);

    const first = (await store.addItems({ collectionId: 'board', items: [{ storyId: 's--first' }], index: 0 }))
      .items[0]!;
    expect(ids(await store.get({ id: 'board' }))).toEqual([first.id, ...items.map((item) => item.id)]);
  });

  it('removes an item, keeping threads anchored to it, and restores it in place', async () => {
    const a = await addOne('s--a');
    const b = await addOne('s--b', { note: 'b', viewport: { width: 320 } });
    const c = await addOne('s--c');
    await store.addThread({
      collectionId: 'board',
      thread: { author: 'user', body: 'hi', anchor: { type: 'story', itemId: b.id, storyId: 's--b' } },
    });

    const removed = await store.removeItem({ collectionId: 'board', itemId: b.id });
    expect(removed).toMatchObject({ item: b, index: 1 });
    expect(ids(removed.collection)).toEqual([a.id, c.id]);
    expect(removed.collection.threads).toHaveLength(1);

    const restored = await store.restoreItem({ collectionId: 'board', item: removed.item, index: removed.index });
    expect(restored.item).toEqual(b);
    expect(restored.collection.items).toEqual([a, b, c]);
    await expectStoreError(store.restoreItem({ collectionId: 'board', item: b }), 'ALREADY_EXISTS');
    await expectStoreError(
      store.restoreItem({ collectionId: 'board', item: { ...b, id: 'item-new', storyId: '' } }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.restoreItem({ collectionId: 'board', item: { ...b, id: 'item-new' }, index: -1 }),
      'INVALID_INPUT',
    );

    // Without an index (or with one past the end) the item goes last.
    await store.removeItem({ collectionId: 'board', itemId: a.id });
    expect(ids((await store.restoreItem({ collectionId: 'board', item: a, index: 99 })).collection)).toEqual([
      b.id,
      c.id,
      a.id,
    ]);
  });

  it('moves an item, and writes nothing when it is already there', async () => {
    const a = await addOne('s--a');
    const b = await addOne('s--b');
    const c = await addOne('s--c');
    const moved = await store.moveItem({ collectionId: 'board', itemId: c.id, index: 0 });
    expect(moved.item).toEqual(c);
    expect(ids(moved.collection)).toEqual([c.id, a.id, b.id]);

    tick();
    const before = await readCollectionText('board');
    const again = await store.moveItem({ collectionId: 'board', itemId: c.id, index: 0 });
    expect(again.collection.updatedAt).toBe(moved.collection.updatedAt);
    expect(await readCollectionText('board')).toBe(before);

    expect(ids((await store.moveItem({ collectionId: 'board', itemId: c.id, index: 99 })).collection)).toEqual([
      a.id,
      b.id,
      c.id,
    ]);
    await expectStoreError(store.moveItem({ collectionId: 'board', itemId: 'item-x', index: 0 }), 'NOT_FOUND');
    await expectStoreError(store.moveItem({ collectionId: 'board', itemId: a.id, index: -1 }), 'INVALID_INPUT');
    await expectStoreError(store.moveItem({ collectionId: 'board', itemId: '', index: 0 }), 'INVALID_INPUT');
  });

  it('reorders several items in one write, and writes nothing when the order is already right', async () => {
    const a = await addOne('s--a');
    const b = await addOne('s--b');
    const c = await addOne('s--c');
    const d = await addOne('s--d');
    const writes: CollectionChangeEvent[] = [];
    const unsubscribe = store.subscribe((event) => writes.push(event));
    tick();
    const reordered = await store.reorderItems({ collectionId: 'board', itemIds: [d.id, b.id, d.id] });
    // Listed first (duplicates ignored), the rest after in their order.
    expect(ids(reordered.collection)).toEqual([d.id, b.id, a.id, c.id]);
    expect(reordered.collection.updatedAt).toBe(clock.toISOString());
    expect(writes).toHaveLength(1);

    tick();
    const before = await readCollectionText('board');
    const again = await store.reorderItems({ collectionId: 'board', itemIds: [d.id, b.id, a.id] });
    expect(again.collection.updatedAt).toBe(reordered.collection.updatedAt);
    expect(await readCollectionText('board')).toBe(before);
    expect(writes).toHaveLength(1);
    unsubscribe();

    await expectStoreError(store.reorderItems({ collectionId: 'board', itemIds: [a.id, 'item-x'] }), 'NOT_FOUND');
    await expectStoreError(store.reorderItems({ collectionId: 'board', itemIds: [] }), 'INVALID_INPUT');
    await expectStoreError(store.reorderItems({ collectionId: 'board', itemIds: [''] }), 'INVALID_INPUT');
    expect(await readCollectionText('board')).toBe(before);
  });

  it('keeps one order when the same item is moved many times at once', async () => {
    const a = await addOne('s--a');
    const b = await addOne('s--b');
    const writes: CollectionChangeEvent[] = [];
    const unsubscribe = store.subscribe((event) => writes.push(event));
    const results = await Promise.all(
      Array.from({ length: 5 }, () => store.moveItem({ collectionId: 'board', itemId: a.id, index: 1 })),
    );
    unsubscribe();
    expect(writes).toHaveLength(1);
    expect(results.every((result) => ids(result.collection).join() === [b.id, a.id].join())).toBe(true);
  });

  it('sets and removes a note', async () => {
    const a = await addOne('s--a');
    tick();
    const noted = await store.setItemNote({ collectionId: 'board', itemId: a.id, note: '  Look at the hover state ' });
    expect(noted.item).toEqual({ ...a, note: 'Look at the hover state' });
    expect(noted.collection.updatedAt).toBe(clock.toISOString());
    tick();
    const same = await store.setItemNote({ collectionId: 'board', itemId: a.id, note: 'Look at the hover state' });
    expect(same.collection.updatedAt).toBe(noted.collection.updatedAt);
    expect((await store.setItemNote({ collectionId: 'board', itemId: a.id, note: null })).item).toEqual(a);
    expect((await store.setItemNote({ collectionId: 'board', itemId: a.id, note: '   ' })).item).toEqual(a);
    await expectStoreError(
      store.setItemNote({ collectionId: 'board', itemId: a.id, note: 'x'.repeat(501) }),
      'INVALID_INPUT',
    );
    await expectStoreError(store.setItemNote({ collectionId: 'board', itemId: 'item-x', note: 'x' }), 'NOT_FOUND');
  });

  it('sets and removes a viewport, writing nothing when unchanged', async () => {
    const a = await addOne('s--a', { viewport: { name: 'mobile1' } });
    expect(a.viewport).toEqual({ name: 'mobile1' });
    tick();
    const set = await store.setItemViewport({ collectionId: 'board', itemId: a.id, viewport: { width: 390 } });
    expect(set.item).toEqual({ ...a, viewport: { width: 390 } });
    expect(set.collection.updatedAt).toBe(clock.toISOString());
    tick();
    const same = await store.setItemViewport({ collectionId: 'board', itemId: a.id, viewport: { width: 390 } });
    expect(same.collection.updatedAt).toBe(set.collection.updatedAt);
    const reset = await store.setItemViewport({ collectionId: 'board', itemId: a.id, viewport: null });
    expect(reset.item).toEqual({ id: a.id, storyId: 's--a' });
    expect(await readCollectionText('board')).not.toContain('viewport');
    await expectStoreError(
      store.setItemViewport({ collectionId: 'board', itemId: a.id, viewport: { width: 10 } }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.setItemViewport({ collectionId: 'board', itemId: a.id, viewport: 'mobile1' as never }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.setItemViewport({ collectionId: 'board', itemId: 'item-x', viewport: null }),
      'NOT_FOUND',
    );
  });

  it('sets and removes a canvas height, writing nothing when unchanged', async () => {
    const a = await addOne('s--a');
    tick();
    const set = await store.setItemHeight({ collectionId: 'board', itemId: a.id, height: 600 });
    expect(set.item).toEqual({ ...a, height: 600 });
    expect(set.collection.updatedAt).toBe(clock.toISOString());
    expect(await readCollectionText('board')).toContain('"height": 600');
    tick();
    const same = await store.setItemHeight({ collectionId: 'board', itemId: a.id, height: 600 });
    expect(same.collection.updatedAt).toBe(set.collection.updatedAt);
    const reset = await store.setItemHeight({ collectionId: 'board', itemId: a.id, height: null });
    expect(reset.item).toEqual({ id: a.id, storyId: 's--a' });
    expect(await readCollectionText('board')).not.toContain('height');
    for (const height of [10, 600.5, 1_000_000]) {
      await expectStoreError(store.setItemHeight({ collectionId: 'board', itemId: a.id, height }), 'INVALID_INPUT');
    }
    await expectStoreError(store.setItemHeight({ collectionId: 'board', itemId: 'item-x', height: 600 }), 'NOT_FOUND');
  });

  it('rejects invalid items and unknown ids', async () => {
    await expectStoreError(store.addItems({ collectionId: 'board', items: [{ storyId: '' }] }), 'INVALID_INPUT');
    await expectStoreError(store.addItems({ collectionId: 'board', items: [] }), 'INVALID_INPUT');
    await expectStoreError(
      store.addItems({ collectionId: 'board', items: [{ storyId: 's', id: 'item-mine' } as never] }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.addItems({
        collectionId: 'board',
        items: [{ storyId: 's', placement: { x: 0, y: 0, width: 300 } } as never],
      }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.addItems({ collectionId: 'board', items: [{ storyId: 's' }], index: -1 }),
      'INVALID_INPUT',
    );
    await expectStoreError(store.removeItem({ collectionId: 'board', itemId: 'item-x' }), 'NOT_FOUND');
    await expectStoreError(store.addItems({ collectionId: 'nope', items: [{ storyId: 's' }] }), 'NOT_FOUND');
    expect((await store.get({ id: 'board' })).items).toEqual([]);
  });
});

describe('threads', () => {
  beforeEach(async () => {
    await store.create({ name: 'Board' });
  });

  it('fills in a selector-only target once, and never overwrites one', async () => {
    const bare: ElementAnchor = { ...elementAnchor, target: { ...elementAnchor.target, html: '', text: '' } };
    const { thread } = await store.addThread({
      collectionId: 'board',
      thread: { author: 'agent', body: 'Is this right?', anchor: bare },
    });
    tick();
    const facts = { html: '<button>Log in</button>', text: 'Log in', role: 'button', name: 'Log in' };
    const filled = await store.fillThreadTarget({ collectionId: 'board', threadId: thread.id, facts });
    expect(filled.thread.anchor).toEqual({ ...bare, target: { ...bare.target, ...facts } });
    expect(filled.collection.updatedAt).toBe(clock.toISOString());
    const saved = await readCollectionText('board');

    tick();
    const again = await store.fillThreadTarget({
      collectionId: 'board',
      threadId: thread.id,
      facts: { html: '<b>Other</b>', text: 'Other' },
    });
    expect(again.thread).toEqual(filled.thread);
    expect(await readCollectionText('board')).toBe(saved);

    await expectStoreError(store.fillThreadTarget({ collectionId: 'board', threadId: 'thread-x', facts }), 'NOT_FOUND');
    await expectStoreError(
      store.fillThreadTarget({ collectionId: 'board', threadId: thread.id, facts: { html: 1 } as never }),
      'INVALID_INPUT',
    );
  });

  it('retries only the submitted reply id, even when another message has the same text', async () => {
    const { thread } = await store.addThread({
      collectionId: 'board',
      thread: { author: 'user', body: 'Check', anchor: elementAnchor },
    });
    const request = {
      collectionId: 'board',
      threadId: thread.id,
      replyId: 'reply-123456789abc',
      reply: { author: 'user' as const, body: 'Same' },
    };
    const first = await store.addReply(request);
    tick();
    expect(await store.addReply(request)).toEqual(first);
    await expectStoreError(store.addReply({ ...request, reply: { ...request.reply, body: 'Other' } }), 'CONFLICT');
    await expectStoreError(store.addReply({ ...request, replyId: 'bad' }), 'INVALID_INPUT');
    const second = await store.addReply({ ...request, replyId: 'reply-123456789abd' });
    expect(second.thread.replies).toEqual([first.reply, second.reply]);
  });

  it('adds a thread, replies, resolves, reopens and deletes', async () => {
    tick();
    const { thread } = await store.addThread({
      collectionId: 'board',
      thread: { author: 'user', body: '  Make this bigger  ', anchor: elementAnchor },
    });
    expect(thread).toMatchObject({
      id: expect.stringMatching(/^thread-/),
      author: 'user',
      body: 'Make this bigger',
      status: 'open',
      anchor: elementAnchor,
      createdAt: clock.toISOString(),
      replies: [],
    });

    tick();
    const replied = await store.addReply({
      collectionId: 'board',
      threadId: thread.id,
      reply: { author: 'agent', body: 'Done' },
    });
    expect(replied.reply).toMatchObject({ author: 'agent', body: 'Done', createdAt: clock.toISOString() });
    expect(replied.thread.replies).toEqual([replied.reply]);

    tick();
    const resolved = await store.resolveThread({ collectionId: 'board', threadId: thread.id });
    expect(resolved.thread).toMatchObject({ status: 'resolved', resolvedAt: clock.toISOString() });
    tick();
    const resolvedAgain = await store.resolveThread({ collectionId: 'board', threadId: thread.id });
    expect(resolvedAgain.thread.resolvedAt).toBe(resolved.thread.resolvedAt);
    expect(resolvedAgain.collection.updatedAt).toBe(resolved.collection.updatedAt);

    const reopened = await store.reopenThread({ collectionId: 'board', threadId: thread.id });
    expect(reopened.thread.status).toBe('open');
    expect(reopened.thread).not.toHaveProperty('resolvedAt');

    const deleted = await store.deleteThread({ collectionId: 'board', threadId: thread.id });
    expect(deleted.collection.threads).toEqual([]);
  });

  it('accepts story and position anchors', async () => {
    const story = await store.addThread({
      collectionId: 'board',
      thread: {
        author: 'agent',
        body: 'Story',
        anchor: { type: 'story', itemId: 'item-1', storyId: 's--a', x: 4, y: 5 },
      },
    });
    expect(story.thread.anchor).toEqual({ type: 'story', itemId: 'item-1', storyId: 's--a', x: 4, y: 5 });
    const whole = await store.addThread({
      collectionId: 'board',
      thread: { author: 'user', body: 'Whole collection', anchor: { type: 'collection' } },
    });
    expect(whole.thread.anchor).toEqual({ type: 'collection' });
    await expectStoreError(
      store.addThread({
        collectionId: 'board',
        thread: { author: 'user', body: 'Spot', anchor: { type: 'position', x: -4, y: 5 } as never },
      }),
      'INVALID_INPUT',
    );
  });

  it('takes a message of up to MAX_MESSAGE_LENGTH characters and refuses a longer one, writing nothing', async () => {
    const longest = 'x'.repeat(MAX_MESSAGE_LENGTH);
    const { thread } = await store.addThread({
      collectionId: 'board',
      thread: { author: 'user', body: `${longest}  `, anchor: elementAnchor },
    });
    expect(thread.body).toBe(longest);
    const before = await readFile(join(dir, 'board.json'), 'utf8');
    const tooLong = 'x'.repeat(MAX_MESSAGE_LENGTH + 1);
    for (const attempt of [
      store.addThread({ collectionId: 'board', thread: { author: 'user', body: tooLong, anchor: elementAnchor } }),
      store.addReply({ collectionId: 'board', threadId: thread.id, reply: { author: 'agent', body: tooLong } }),
    ]) {
      const error = await attempt.then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(CollectionStoreError);
      expect((error as CollectionStoreError).code).toBe('INVALID_INPUT');
      expect((error as CollectionStoreError).errors).toEqual([
        'body: must be at most 10,000 characters; this one has 10,001. Split it into a shorter message and replies',
      ]);
    }
    expect(await readFile(join(dir, 'board.json'), 'utf8')).toBe(before);
  });

  it('rejects bad thread input and unknown threads', async () => {
    await expectStoreError(
      store.addThread({ collectionId: 'board', thread: { author: 'user', body: ' ', anchor: elementAnchor } }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.addThread({
        collectionId: 'board',
        // @ts-expect-error: invalid author on purpose
        thread: { author: 'robot', body: 'x', anchor: elementAnchor },
      }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.addThread({
        collectionId: 'board',
        thread: { author: 'user', body: 'x', anchor: { type: 'frame', frameId: 'f', storyId: 's' } as never },
      }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.addReply({ collectionId: 'board', threadId: 'thread-x', reply: { author: 'agent', body: 'x' } }),
      'NOT_FOUND',
    );
    await expectStoreError(store.resolveThread({ collectionId: 'board', threadId: 'thread-x' }), 'NOT_FOUND');
    await expectStoreError(store.reopenThread({ collectionId: 'board', threadId: 'thread-x' }), 'NOT_FOUND');
    await expectStoreError(store.deleteThread({ collectionId: 'board', threadId: 'thread-x' }), 'NOT_FOUND');
  });

  it('restores a deleted thread with its id, replies, status and place (undo of delete)', async () => {
    const first = (
      await store.addThread({ collectionId: 'board', thread: { author: 'user', body: 'a', anchor: elementAnchor } })
    ).thread;
    const second = (
      await store.addThread({ collectionId: 'board', thread: { author: 'agent', body: 'b', anchor: elementAnchor } })
    ).thread;
    await store.addReply({ collectionId: 'board', threadId: first.id, reply: { author: 'agent', body: 'r' } });
    const full = (await store.resolveThread({ collectionId: 'board', threadId: first.id })).thread;
    await store.deleteThread({ collectionId: 'board', threadId: first.id });

    const restored = await store.restoreThread({ collectionId: 'board', thread: full, index: 0 });
    expect(restored.thread).toEqual(full);
    expect(restored.collection.threads).toEqual([full, second]);
    await expectStoreError(store.restoreThread({ collectionId: 'board', thread: full }), 'ALREADY_EXISTS');
    await expectStoreError(
      store.restoreThread({ collectionId: 'board', thread: { ...full, id: 'thread-new', body: '' } }),
      'INVALID_INPUT',
    );
    await expectStoreError(store.restoreThread({ collectionId: 'board', thread: full, index: -1 }), 'INVALID_INPUT');
    await store.deleteThread({ collectionId: 'board', threadId: full.id });
    expect((await store.restoreThread({ collectionId: 'board', thread: full, index: 99 })).collection.threads).toEqual([
      second,
      full,
    ]);
  });
});

describe('invalid files', () => {
  it('reports corrupt and mismatched files in the list and never overwrites them', async () => {
    await store.create({ name: 'Good' });
    await writeFile(fileOf('broken'), '{ "schemaVersion": 1, ');
    await writeFile(fileOf('other'), serializeCollectionFile({ ...(await store.get({ id: 'good' })), id: 'good' }));
    await writeFile(join(dir, 'Not A Slug.json'), '{}');
    await writeFile(join(dir, 'notes.txt'), 'ignored');

    const { collections: collections, invalid } = await store.list();
    expect(collections.map((c) => c.id)).toEqual(['good']);
    expect(invalid.map((i) => i.file)).toEqual(['Not A Slug.json', 'broken.json', 'other.json']);
    expect(invalid[1]!.errors[0]).toMatch(/^invalid JSON/);
    expect(invalid[2]!.errors[0]).toMatch(/does not match the file name/);

    const error = await expectStoreError(store.get({ id: 'broken' }), 'INVALID_FILE');
    expect(error.errors[0]).toMatch(/^invalid JSON/);
    await expectStoreError(store.rename({ id: 'broken', name: 'Fixed' }), 'INVALID_FILE');
    await expectStoreError(store.addItems({ collectionId: 'broken', items: [{ storyId: 's' }] }), 'INVALID_FILE');
    expect(await readCollectionText('broken')).toBe('{ "schemaVersion": 1, ');
  });

  it('reports a file with another schemaVersion', async () => {
    const collection = await store.create({ name: 'Old' });
    await writeFile(fileOf('old'), JSON.stringify({ ...collection, schemaVersion: 4 }));
    const error = await expectStoreError(store.get({ id: 'old' }), 'INVALID_FILE');
    expect(error.errors[0]).toMatch(/unsupported version 4/);
    expect((await store.list()).invalid.map((i) => i.id)).toEqual(['old']);
  });
});

/** Files written by older versions of the addon (0.1.0 and 0.2.0 pre-releases): never opened, never written. */
describe('files from older versions of the addon', () => {
  const olderText = (name: string) => readFileSync(new URL(`../__fixtures__/older/${name}`, import.meta.url), 'utf8');
  const OLDER = ['v1-0.1.0.json', 'v2-0.2.0-pre.json', 'v2-with-canvas-view.json'];
  const OLDER_ERROR = /^schemaVersion: this file was written by an older version of the addon .*CHANGELOG$/;

  it.each(OLDER)('lists %s as invalid with an error naming the file, next to the good ones', async (name) => {
    await store.create({ name: 'Good' });
    await writeFile(fileOf('design-review'), olderText(name));
    const { collections: collections, invalid } = await store.list();
    expect(collections.map((c) => c.id)).toEqual(['good']);
    expect(invalid).toEqual([
      { id: 'design-review', file: 'design-review.json', errors: [expect.stringMatching(OLDER_ERROR)] },
    ]);
  });

  it.each(OLDER)('does not open %s, and refuses every change without touching it', async (name) => {
    const text = olderText(name);
    await writeFile(fileOf('design-review'), text);
    const error = await expectStoreError(store.get({ id: 'design-review' }), 'INVALID_FILE');
    expect(error.message).toMatch(/design-review\.json/);
    expect(error.errors).toEqual([expect.stringMatching(OLDER_ERROR)]);
    await expectStoreError(store.rename({ id: 'design-review', name: 'Renamed' }), 'INVALID_FILE');
    await expectStoreError(store.setView({ id: 'design-review', view: 'rows' }), 'INVALID_FILE');
    await expectStoreError(
      store.addItems({ collectionId: 'design-review', items: [{ storyId: 's' }] }),
      'INVALID_FILE',
    );
    await expectStoreError(
      store.addThread({
        collectionId: 'design-review',
        thread: { author: 'user', body: 'x', anchor: { type: 'collection' } },
      }),
      'INVALID_FILE',
    );
    expect(await readCollectionText('design-review')).toBe(text);
  });

  it('does not take an older file over when a new collection gets the same name', async () => {
    const text = olderText('v2-0.2.0-pre.json');
    await writeFile(fileOf('design-review'), text);
    const created = await store.create({ name: 'Design review' });
    expect(created.id).not.toBe('design-review');
    expect(await readCollectionText('design-review')).toBe(text);
  });
});

describe('the canvas view and positions', () => {
  it('sets the canvas view, and still refuses an unknown view naming the valid ones', async () => {
    await store.create({ name: 'Board' });
    expect((await store.setView({ id: 'board', view: 'canvas' })).view).toBe('canvas');
    expect(JSON.parse(await readCollectionText('board')).view).toBe('canvas');
    expect((await store.create({ name: 'Other', view: 'canvas' })).view).toBe('canvas');
    const error = await expectStoreError(store.setView({ id: 'board', view: 'board' as never }), 'INVALID_INPUT');
    expect(error.message).toMatch(/grid.*rows.*columns.*canvas/);
    expect('setItemPlacement' in store).toBe(false);
    expect('addStroke' in store).toBe(false);
  });

  it('places several stories in one write, removes a position with null, and keeps everything else', async () => {
    await store.create({ name: 'Board' });
    const { items } = await store.addItems({
      collectionId: 'board',
      items: [
        { storyId: 'a--one', note: 'Look', viewport: { width: 390 } },
        { storyId: 'b--two' },
        { storyId: 'c--three' },
      ],
    });
    const [a, b, c] = items.map((item) => item.id) as [string, string, string];
    const events: unknown[] = [];
    const stop = store.subscribe((event) => events.push(event));
    const placed = await store.setItemPositions({
      collectionId: 'board',
      positions: [
        { itemId: a, position: { x: 10, y: -20 } },
        { itemId: b, position: { x: 600, y: 0 } },
      ],
    });
    expect(events).toHaveLength(1);
    expect(placed.items.map((item) => item.position)).toEqual([
      { x: 10, y: -20 },
      { x: 600, y: 0 },
    ]);
    const file = JSON.parse(await readCollectionText('board'));
    expect(file.items[0]).toEqual({
      id: a,
      storyId: 'a--one',
      note: 'Look',
      viewport: { width: 390 },
      position: { x: 10, y: -20 },
    });
    expect(file.items[2]).toEqual({ id: c, storyId: 'c--three' });
    expect(file.view).toBe('grid');

    await store.setItemPositions({ collectionId: 'board', positions: [{ itemId: a, position: null }] });
    expect(JSON.parse(await readCollectionText('board')).items[0]).toEqual({
      id: a,
      storyId: 'a--one',
      note: 'Look',
      viewport: { width: 390 },
    });
    stop();
  });

  it('arranges: sets the view and removes every position in one write; plain setView keeps positions', async () => {
    await store.create({ name: 'Board' });
    const { items } = await store.addItems({
      collectionId: 'board',
      items: [{ storyId: 'a--one', position: { x: 1, y: 2 }, viewport: { width: 390 } }, { storyId: 'b--two' }],
    });
    const [a] = items.map((item) => item.id) as [string];
    await store.setView({ id: 'board', view: 'columns' });
    expect(JSON.parse(await readCollectionText('board')).items[0].position).toEqual({ x: 1, y: 2 });

    const events: unknown[] = [];
    const stop = store.subscribe((event) => events.push(event));
    const arranged = await store.setView({ id: 'board', view: 'columns', arrange: true });
    expect(events).toHaveLength(1);
    expect(arranged.view).toBe('columns');
    expect(arranged.items[0]).toEqual({ id: a, storyId: 'a--one', viewport: { width: 390 } });
    expect(arranged.items.some((item) => item.position)).toBe(false);

    const before = await readCollectionText('board');
    await store.setView({ id: 'board', view: 'columns', arrange: true });
    expect(events).toHaveLength(1);
    expect(await readCollectionText('board')).toBe(before);
    await expectStoreError(store.setView({ id: 'board', view: 'rows', arrange: 'yes' as never }), 'INVALID_INPUT');
    stop();
  });

  it('arranges in the given reading order, in one write; arranging again in that order writes nothing', async () => {
    await store.create({ name: 'Board' });
    const { items } = await store.addItems({
      collectionId: 'board',
      items: [
        { storyId: 'a--one', position: { x: 0, y: 500 } },
        { storyId: 'b--two', position: { x: 0, y: 0 } },
        { storyId: 'c--three' },
      ],
    });
    const [a, b, c] = items.map((item) => item.id) as [string, string, string];
    const events: unknown[] = [];
    const stop = store.subscribe((event) => events.push(event));
    const arranged = await store.setView({ id: 'board', view: 'rows', arrange: true, order: [b, a, c, 'gone'] });
    expect(events).toHaveLength(1);
    expect(arranged.items.map((item) => item.id)).toEqual([b, a, c]);
    expect(arranged.items.some((item) => item.position)).toBe(false);

    const before = await readCollectionText('board');
    await store.setView({ id: 'board', view: 'rows', arrange: true, order: [b, a, c] });
    expect(events).toHaveLength(1);
    expect(await readCollectionText('board')).toBe(before);
    await store.setView({ id: 'board', view: 'rows', arrange: true, order: [c] });
    expect(events).toHaveLength(2);
    expect((await store.get({ id: 'board' })).items.map((item) => item.id)).toEqual([c, b, a]);
    await expectStoreError(
      store.setView({ id: 'board', view: 'rows', arrange: true, order: 'x' as never }),
      'INVALID_INPUT',
    );
    stop();
  });

  it('writes nothing when every position is already right', async () => {
    await store.create({ name: 'Board' });
    const { items } = await store.addItems({
      collectionId: 'board',
      items: [{ storyId: 'a--one', position: { x: 1, y: 2 } }],
    });
    const before = await readCollectionText('board');
    const events: unknown[] = [];
    const stop = store.subscribe((event) => events.push(event));
    await store.setItemPositions({
      collectionId: 'board',
      positions: [{ itemId: items[0]!.id, position: { x: 1, y: 2 } }],
    });
    expect(events).toEqual([]);
    expect(await readCollectionText('board')).toBe(before);
    stop();
  });

  it('refuses unknown items and bad positions without writing', async () => {
    await store.create({ name: 'Board' });
    const { items } = await store.addItems({ collectionId: 'board', items: [{ storyId: 'a--one' }] });
    const before = await readCollectionText('board');
    await expectStoreError(
      store.setItemPositions({ collectionId: 'board', positions: [{ itemId: 'item-nope', position: { x: 0, y: 0 } }] }),
      'NOT_FOUND',
    );
    await expectStoreError(
      store.setItemPositions({
        collectionId: 'board',
        positions: [{ itemId: items[0]!.id, position: { x: 1.5, y: 0 } }],
      }),
      'INVALID_INPUT',
    );
    await expectStoreError(
      store.setItemPositions({
        collectionId: 'board',
        positions: [{ itemId: items[0]!.id, position: { x: 0, y: 0, width: 3 } as never }],
      }),
      'INVALID_INPUT',
    );
    await expectStoreError(store.setItemPositions({ collectionId: 'board', positions: [] }), 'INVALID_INPUT');
    expect(await readCollectionText('board')).toBe(before);
  });

  it('keeps positions when the view changes and when a removed story is restored', async () => {
    await store.create({ name: 'Board', view: 'canvas' });
    const { items } = await store.addItems({
      collectionId: 'board',
      items: [{ storyId: 'a--one', position: { x: 5, y: 6 } }],
    });
    await store.setView({ id: 'board', view: 'rows' });
    await store.setView({ id: 'board', view: 'canvas' });
    const removed = await store.removeItem({ collectionId: 'board', itemId: items[0]!.id });
    await store.restoreItem({ collectionId: 'board', item: removed.item, index: removed.index });
    expect((await store.get({ id: 'board' })).items[0]!.position).toEqual({ x: 5, y: 6 });
  });
});

describe('concurrent writers', () => {
  it('keeps every change when many operations run at once', async () => {
    await store.create({ name: 'Board' });
    await Promise.all([
      ...Array.from({ length: 10 }, (_, i) =>
        store.addThread({
          collectionId: 'board',
          thread: { author: i % 2 ? 'agent' : 'user', body: `c${i}`, anchor: elementAnchor },
        }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        store.addItems({ collectionId: 'board', items: [{ storyId: `s--${i}` }] }),
      ),
      store.rename({ id: 'board', name: 'Renamed' }),
    ]);
    const collection = await store.get({ id: 'board' });
    expect(collection.name).toBe('Renamed');
    expect(collection.threads.map((c) => c.body).sort()).toEqual(Array.from({ length: 10 }, (_, i) => `c${i}`).sort());
    expect(collection.items).toHaveLength(10);
  });

  it('shares one store per directory through getCollectionStore', () => {
    expect(getCollectionStore({ dir })).toBe(getCollectionStore({ dir: `${dir}/.` }));
  });

  it('re-applies its change when the file is edited by hand mid-operation', async () => {
    let edited = false;
    const racing = createCollectionStore({
      dir,
      now,
      beforeCommit: async (id) => {
        if (edited) return;
        edited = true;
        // A person renames the collection in their editor while the store is adding an item.
        const collection = parseCollectionFile(await readCollectionText(id));
        if (!collection.ok) throw new Error('fixture');
        await writeFile(fileOf(id), serializeCollectionFile({ ...collection.collection, name: 'Hand edit' }));
      },
    });
    await racing.create({ name: 'Board' });
    const { collection: collection } = await racing.addItems({ collectionId: 'board', items: [{ storyId: 's--a' }] });
    expect(collection.name).toBe('Hand edit');
    expect(collection.items).toHaveLength(1);
    expect(await racing.get({ id: 'board' })).toEqual(collection);
  });

  it('gives up with CONFLICT, writing nothing, if the file never stops changing', async () => {
    let n = 0;
    const racing = createCollectionStore({
      dir,
      now,
      beforeCommit: async (id) => {
        const collection = parseCollectionFile(await readCollectionText(id));
        if (!collection.ok) throw new Error('fixture');
        await writeFile(fileOf(id), serializeCollectionFile({ ...collection.collection, name: `Edit ${++n}` }));
      },
    });
    await racing.create({ name: 'Board' });
    await expectStoreError(racing.rename({ id: 'board', name: 'Mine' }), 'CONFLICT');
    expect((await racing.get({ id: 'board' })).name).toBe(`Edit ${n}`);
  });
});

describe('change events', () => {
  it('notifies subscribers of the store’s own writes', async () => {
    const rec = recorder(store);
    const collection = await store.create({ name: 'Board' });
    const { collection: renamed } = { collection: await store.rename({ id: 'board', name: 'B' }) };
    await store.delete({ id: 'board' });
    expect(rec.events).toEqual([
      { type: 'changed', id: 'board', collection: collection, source: 'store' },
      { type: 'changed', id: 'board', collection: renamed, source: 'store' },
      { type: 'deleted', id: 'board', source: 'store' },
    ]);
    rec.unsubscribe();
    await store.create({ name: 'Quiet' });
    expect(rec.events).toHaveLength(3);
  });

  it('(test helper) recorder.next() returns events that arrived before it was called, each once', async () => {
    // On a slow Linux runner the watcher's event can arrive before the test's `await unlink()`
    // resumes and calls next(); a next() that only waited for later events then timed out.
    const rec = recorder(store);
    await store.create({ name: 'One' });
    await store.create({ name: 'Two' });
    expect(await rec.next(undefined, 100)).toMatchObject({ id: 'one' });
    expect(await rec.next((e) => e.id === 'two', 100)).toMatchObject({ id: 'two' });
    await expect(rec.next(undefined, 100)).rejects.toThrow('timed out');
  });

  describe('while watching', () => {
    beforeEach(async () => {
      await store.watch();
    });

    it('resolves watch() once the watcher reports events, leaving no probe file behind', async () => {
      expect(await readdir(dir)).toEqual([]);
      await store.watch(); // idempotent
      expect(await readdir(dir)).toEqual([]);
    });

    it('broadcasts an external edit once', async () => {
      const collection = await store.create({ name: 'Board' });
      const rec = recorder(store);
      const edited = { ...collection, name: 'Edited by hand' };
      await writeFile(fileOf('board'), serializeCollectionFile(edited));
      expect(await rec.next()).toEqual({ type: 'changed', id: 'board', collection: edited, source: 'external' });
      await delay(150);
      expect(rec.events).toHaveLength(1);
    });

    it('broadcasts a collection file added by hand', async () => {
      const rec = recorder(store);
      const other = createCollectionStore({ dir, now }); // e.g. another process
      const collection = await other.create({ name: 'From elsewhere' });
      expect(await rec.next()).toEqual({
        type: 'changed',
        id: collection.id,
        collection: collection,
        source: 'external',
      });
    });

    it('does not re-broadcast its own writes as external edits', async () => {
      const rec = recorder(store);
      await store.create({ name: 'Board' });
      for (let i = 0; i < 5; i++) {
        await store.addItems({ collectionId: 'board', items: [{ storyId: `s--${i}` }] });
      }
      await store.delete({ id: 'board' });
      await delay(200);
      expect(rec.events.map((e) => e.source)).toEqual(Array(7).fill('store'));
    });

    it('broadcasts an external delete', async () => {
      await store.create({ name: 'Board' });
      const rec = recorder(store);
      await unlink(fileOf('board'));
      expect(await rec.next()).toEqual({ type: 'deleted', id: 'board', source: 'external' });
    });

    it('broadcasts an external delete of a collection created a while ago', async () => {
      // On macOS, fs.watch never reported deleting a file the store had created as a hard link;
      // the immediate delete above only passed because the create's own events were still arriving.
      await store.create({ name: 'Board' });
      await delay(300);
      const rec = recorder(store);
      await unlink(fileOf('board'));
      expect(await rec.next()).toEqual({ type: 'deleted', id: 'board', source: 'external' });
    });

    it('broadcasts a corrupt external edit as invalid, then the fix', async () => {
      const collection = await store.create({ name: 'Board' });
      const rec = recorder(store);
      await writeFile(fileOf('board'), '{ oops');
      const invalid = await rec.next();
      expect(invalid).toMatchObject({ type: 'invalid', id: 'board', source: 'external' });
      expect((invalid as { errors: string[] }).errors[0]).toMatch(/^invalid JSON/);

      await writeFile(fileOf('board'), serializeCollectionFile(collection));
      expect(await rec.next()).toEqual({ type: 'changed', id: 'board', collection: collection, source: 'external' });
    });

    /**
     * Saves the collection in place the way an editor does: truncate, write part of it, pause
     * (`whilePartial`), write the rest. Expects one 'changed' event and no 'invalid' one.
     */
    async function expectHalfSavedFileNotReportedInvalid(whilePartial: () => Promise<unknown>) {
      const collection = await store.create({ name: 'Board' });
      const rec = recorder(store);
      const text = serializeCollectionFile({ ...collection, name: 'Saved in place' });
      const file = await open(fileOf('board'), 'r+');
      try {
        await file.truncate(0);
        await file.write(text.slice(0, 20), 0);
        await whilePartial();
        await file.write(text.slice(20), 20);
      } finally {
        await file.close();
      }
      expect(await rec.next()).toMatchObject({ type: 'changed', id: 'board', collection: { name: 'Saved in place' } });
      await delay(700); // past the settle time, in case a late 'invalid' were coming
      expect(rec.events.map((e) => e.type)).toEqual(['changed']);
    }

    it('does not report a file caught half-saved as invalid', async () => {
      // If the watcher reads between the truncate and the rest of the write (a slow disk, a
      // stalled CI runner), the file is briefly cut off.
      await expectHalfSavedFileNotReportedInvalid(() => delay(80)); // longer than the watch debounce
    });

    it('does not report a half-saved file as invalid when another event arrives while it settles', async () => {
      // e.g. an editor setting attributes after writing, or FSEvents repeating an event.
      await expectHalfSavedFileNotReportedInvalid(async () => {
        await delay(80); // the watcher reads the cut-off file
        const touched = new Date();
        await utimes(fileOf('board'), touched, touched); // same content, a new event
        await delay(100); // the watcher reads the same cut-off file again
      });
    });

    it('ignores temp and non-collection files', async () => {
      const rec = recorder(store);
      await writeFile(join(dir, '.board.json.1.abc.tmp'), 'x');
      await writeFile(join(dir, 'readme.txt'), 'x');
      await delay(200);
      expect(rec.events).toEqual([]);
    });

    it('stops watching after close', async () => {
      const collection = await store.create({ name: 'Board' });
      await store.close();
      const rec = recorder(store);
      await writeFile(fileOf('board'), serializeCollectionFile({ ...collection, name: 'Unseen' }));
      await delay(200);
      expect(rec.events).toEqual([]);
    });
  });
});
