import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import { createCollectionFile } from '../collection-file';
import { guidanceEnabled } from '../server/mcp/dev-server';
import { startGuide } from './broker';
import { guidePath } from './path';
import { resolveGuide } from './target';

const storyId = 'example--base';
const collection = 'colab-collection-demo--collection';
const index = {
  [storyId]: { type: 'story' },
  [collection]: { type: 'story', tags: ['colab-collection'] },
  docs: { type: 'docs' },
};

it('requires an explicitly opted-in, loopback-only dev server', () => {
  const local = { host: '127.0.0.1', port: 6006, configType: 'DEVELOPMENT' as const };
  try {
    vi.stubEnv('COLAB_GUIDANCE', '');
    expect(guidanceEnabled(local)).toBe(false);
    vi.stubEnv('COLAB_GUIDANCE', '1');
    expect(guidanceEnabled(local)).toBe(true);
    expect(guidanceEnabled({ ...local, configType: 'PRODUCTION' })).toBe(false);
    expect(guidanceEnabled({ ...local, host: '0.0.0.0' })).toBe(false);
  } finally {
    vi.unstubAllEnvs();
  }
});

it('uses indexed stories and exact collection item ids, with no fallback to another viewport', async () => {
  const file = createCollectionFile({ id: 'demo', name: 'Demo' });
  file.items.push({ id: 'large', storyId }, { id: 'small', storyId });
  const resolve = (args: string[]) => resolveGuide(args, index, { get: async () => file });
  expect(await resolve(['collection', 'demo', 'small', '390', 'heading', 'Hello'])).toEqual({
    storyId: collection,
    collectionId: 'demo',
    frame: { storyId, itemId: 'small', width: 390 },
    anchor: ['heading', 'Hello'],
  });
  for (const args of [
    ['story', 'docs'],
    ['story', 'unknown'],
    ['story', collection],
    ['collection', 'demo', 'other', '390', 'id', 'test'],
    ['collection', 'demo', 'small', 'id', 'test'],
    ['url', 'https://example.org'],
    ['story', storyId, 'selector', '*'],
    ['story', storyId, 'id', 'a, b'],
  ]) {
    await expect(resolve(args)).rejects.toThrow();
  }
});

it('requires fresh answers from every manager, sends only to the visible one and verifies its acknowledgement', async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const host = '127.0.0.1:' + port;
  const peers: WebSocket[] = [];
  const open = async (origin = 'http://' + host) => {
    const peer = new WebSocket('ws://' + host + '/__colab-guide', { origin });
    peers.push(peer);
    await once(peer, 'open');
    return peer;
  };
  const call = async () => {
    const socket = connect(guidePath(String(port)));
    socket.write('[]\n');
    let response = '';
    for await (const chunk of socket) response += chunk;
    return JSON.parse(response);
  };
  try {
    startGuide(server, port, async () => ({ storyId }));
    await expect(open('http://localhost:' + port)).rejects.toThrow();
    expect(await call()).toEqual({ ok: false, error: 'no visible tab' });
    const first = await open();
    const second = await open();
    let mode = 'ambiguous';
    let requests = 0;
    first.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.probe) first.send(JSON.stringify({ id: msg.probe, visible: true }));
      if (msg.target) {
        requests++;
        first.send(
          JSON.stringify({ id: msg.id, storyId: mode === 'wrong' ? 'other' : storyId, ok: true, visible: true }),
        );
      }
    });
    let leaked = false;
    second.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.target) leaked = true;
      if (msg.probe && mode !== 'stale') second.send(JSON.stringify({ id: msg.probe, visible: mode === 'ambiguous' }));
    });
    expect((await call()).error).toBe('ambiguous tabs');
    mode = 'stale';
    expect((await call()).error).toBe('stale tab');
    expect(requests).toBe(0);
    mode = 'wrong';
    expect((await call()).error).toBe('not confirmed');
    mode = 'ok';
    expect(await call()).toEqual({ ok: true, storyId, visible: true });
    expect(leaked).toBe(false);
  } finally {
    for (const peer of peers) peer.terminate();
    server.close();
  }
});

it('limits tours to ordered open element pins in the named frame without sending private comments', async () => {
  const file = createCollectionFile({ id: 'demo', name: 'Demo' });
  file.items.push({ id: 'tablet', storyId });
  file.threads.push({
    id: 'one',
    author: 'agent',
    status: 'open',
    body: 'private text',
    createdAt: file.createdAt,
    replies: [],
    anchor: {
      type: 'element',
      itemId: 'tablet',
      target: { storyId, title: 'secret', text: 'hidden', selector: 'h1', html: '<h1>', importPath: './file' },
    },
  });
  const resolve = (ids: string, pin = 'one') =>
    resolveGuide(['tour', 'demo', 'show', ids, pin], index, { get: async () => file });
  expect(await resolve('one')).toEqual({
    storyId: collection,
    collectionId: 'demo',
    tour: { action: 'show', pinId: 'one', stops: [{ pinId: 'one', itemId: 'tablet', storyId }] },
  });
  for (const ids of ['one,one', 'one,unknown', 'one,*', 'one,']) await expect(resolve(ids)).rejects.toThrow();
  await expect(resolve('one', 'unknown')).rejects.toThrow();
  const anchor = file.threads[0]!.anchor;
  if (anchor.type !== 'element') throw Error('unexpected fixture');
  const old = { ...anchor.target };
  anchor.target = { ...old, text: '', html: '' };
  await expect(resolve('one')).rejects.toThrow();
  anchor.target = old;
  file.threads[0]!.status = 'resolved';
  await expect(resolve('one')).rejects.toThrow();
  file.threads.push({ ...file.threads[0]!, id: 'two', status: 'open' });
  expect((await resolve('one,two', 'two')).tour?.resolved).toEqual(['one']);
  expect(
    (await resolveGuide(['tour', 'demo', 'next', 'one,two', ''], index, { get: async () => file })).tour?.stops.map(
      (t) => t.pinId,
    ),
  ).toEqual(['one', 'two']);
  file.threads[0]!.status = 'open';
  file.items.length = 0;
  await expect(resolve('one')).rejects.toThrow();
});

it('validates a complete two-collection route and binds each transfer to an open indexed destination', async () => {
  const files = ['demo', 'other'].map((id, i) => {
    const f = createCollectionFile({ id, name: id });
    f.items.push({ id: 'same-item-id', storyId });
    f.threads.push({
      id: i ? 'two' : 'one',
      author: 'agent',
      status: 'open',
      body: 'do not forward',
      createdAt: f.createdAt,
      replies: [],
      anchor: {
        type: 'element',
        itemId: 'same-item-id',
        target: { storyId, title: 'Example', text: 'exact', selector: 'h1', html: '<h1>', importPath: './demo' },
      },
    });
    return f;
  });
  const session = '01931426-f674-7508-bd11-067f960cddaf';
  const call = (action = 'next', from = 'one', ids = 'two') =>
    resolveGuide(
      ['route', 'demo', action, 'one', '', session, from, 'other', ids],
      { ...index, 'colab-collection-other--collection': index[collection]! },
      { get: async ({ id }) => files.find((f) => f.id === id)! },
    );
  const dest = await call();
  expect(dest.collectionId).toBe('other');
  expect(dest.tour?.transfer).toEqual({ source: 'demo', destination: 'two' });
  expect(JSON.stringify(dest)).not.toContain('do not forward');
  expect((await call('previous', 'two')).tour?.transfer).toEqual({ source: 'other', destination: 'one' });
  await expect(call('next', 'bad')).rejects.toThrow();
  await expect(call('next', 'one', 'two,two')).rejects.toThrow();
  files[1]!.threads[0]!.status = 'resolved';
  await expect(call()).rejects.toThrow();
});
