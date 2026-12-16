import type { ToolsetCtx } from 'storybook/open-service';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createGuideToolset } from './toolset';

const cli = {
  transport: 'cli',
  origin: 'http://127.0.0.1:7192/',
  getService: () => {
    throw new Error('Guidance should use only the private socket');
  },
} satisfies ToolsetCtx;

beforeEach(() => vi.stubEnv('COLAB_GUIDANCE', '1'));
afterEach(() => vi.unstubAllEnvs());

it('uses only opted-in CLI attachment to the exact IPv4 loopback origin', async () => {
  const send = vi.fn();
  const { showStory } = createGuideToolset(send).methods;
  const call = (ctx: ToolsetCtx) => showStory.handler({ storyId: 'demo--story' }, ctx);
  for (const bad of [
    { ...cli, origin: undefined },
    { ...cli, origin: 'http://localhost:7192' },
    { ...cli, origin: 'http://127.0.0.1:7192/?spoof' },
    { ...cli, origin: 'http://test@127.0.0.1:7192/' },
    { ...cli, origin: 'https://127.0.0.1:7192/' },
    { ...cli, origin: 'http://127.0.0.1:65536/' },
    { ...cli, transport: 'mcp' as const },
    { ...cli, transport: 'sdk' as const },
  ]) {
    expect(await call(bad)).toMatchObject({ ok: false, data: { confirmed: false } });
  }
  vi.stubEnv('COLAB_GUIDANCE', '');
  expect(await call(cli)).toMatchObject({ ok: false, data: { confirmed: false } });
  expect(send).not.toHaveBeenCalled();
});

it('requires exact story and anchor echoes and reports a safe error when unconfirmed', async () => {
  const send = vi.fn().mockResolvedValue('{}');
  const { showStory } = createGuideToolset(send).methods;
  const target = { storyId: 'demo--story', anchorKind: 'id', anchor: 'exact' } as const;
  const success = { ok: true, visible: true, storyId: target.storyId, anchor: ['id', 'exact'] };
  send.mockResolvedValueOnce(JSON.stringify({ ...success, anchor: ['id', 'other'] }));
  expect(await showStory.handler(target, cli)).toMatchObject({ ok: false, data: { reason: 'not confirmed' } });
  send.mockResolvedValueOnce(JSON.stringify(success));
  expect(await showStory.handler(target, cli)).toMatchObject({
    ok: true,
    data: { confirmed: true, storyId: target.storyId },
  });
  expect(send).toHaveBeenLastCalledWith('7192', ['story', 'demo--story', 'id', 'exact']);
  send.mockResolvedValueOnce(JSON.stringify({ ok: false, error: 'stale tab' }));
  expect(await showStory.handler(target, cli)).toMatchObject({ ok: false, data: { reason: 'stale tab' } });
  send.mockResolvedValueOnce(JSON.stringify({ ok: false, error: 'internal secret' }));
  expect(await showStory.handler(target, cli)).toMatchObject({ ok: false, data: { reason: 'not confirmed' } });
});

it('passes through only an exact item-width and anchor tuple, refusing incomplete frame targeting', async () => {
  const send = vi.fn();
  const { showCollection } = createGuideToolset(send).methods;
  const target = {
    collectionId: 'demo',
    itemId: 'small',
    viewport: 390,
    anchorKind: 'heading',
    anchor: 'Exact heading',
  } as const;
  expect(await showCollection.handler({ collectionId: 'demo', itemId: 'small' }, cli)).toMatchObject({
    ok: false,
    data: { confirmed: false },
  });
  expect(send).not.toHaveBeenCalled();
  const success = {
    ok: true,
    visible: true,
    storyId: 'colab-collection-demo--collection',
    collectionId: 'demo',
    frame: { itemId: 'small', width: 390 },
    anchor: ['heading', 'Exact heading'],
  };
  send.mockResolvedValueOnce(JSON.stringify({ ...success, frame: { itemId: 'other', width: 390 } }));
  expect(await showCollection.handler(target, cli)).toMatchObject({ ok: false });
  send.mockResolvedValueOnce(JSON.stringify(success));
  expect(await showCollection.handler(target, cli)).toMatchObject({
    ok: true,
    data: { confirmed: true, collectionId: 'demo', itemId: 'small', viewport: 390 },
  });
  expect(send).toHaveBeenLastCalledWith('7192', ['collection', 'demo', 'small', '390', 'heading', 'Exact heading']);
});

it('confirms only the requested tour pin and never treats a navigation acknowledgement as a draft', async () => {
  const send = vi.fn();
  const { tour, draftPin } = createGuideToolset(send).methods;
  const base = { ok: true, visible: true, collectionId: 'demo', storyId: 'colab-collection-demo--collection' };
  const args = { collectionId: 'demo', pinIds: 'one,two', action: 'show', pinId: 'one' } as const;
  expect(await tour.handler({ ...args, pinIds: 'one,one' }, cli)).toMatchObject({ ok: false });
  expect(send).not.toHaveBeenCalled();
  for (const pinId of ['two', 'one']) {
    send.mockResolvedValueOnce(JSON.stringify({ ...base, stop: { pinId, itemId: 'tablet' } }));
    expect(await tour.handler(args, cli)).toMatchObject({ ok: pinId === 'one' });
  }
  send.mockResolvedValueOnce(
    JSON.stringify({ ...base, frame: { itemId: 'tablet', width: 768 }, anchor: ['heading', 'Title'] }),
  );
  expect(
    await draftPin.handler(
      {
        collectionId: 'demo',
        itemId: 'tablet',
        viewport: 768,
        anchorKind: 'heading',
        anchor: 'Title',
        caption: 'Check the new title',
      },
      cli,
    ),
  ).toMatchObject({ ok: false });
});
