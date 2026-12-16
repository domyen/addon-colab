import { expect, it, vi } from 'vitest';
import { tourSession } from './session';

function fixture() {
  const events: object[] = [];
  const ack = (pinId: string) => ({ ok: true, visible: true, collectionId: 'demo', stop: { pinId, itemId: 'frame' } });
  const send = vi.fn<Parameters<typeof tourSession>[2]>(async (args) => ack(args[4] || 'c'));
  const write = vi.fn(async (id: string) => id === 'a');
  const session = tourSession('demo', 'a,b,c', send, write, (e) => events.push(e));
  return { events, session, send, write, ack };
}
const show = { seq: 1, action: 'show', pin: 'a' };
const next = { seq: 2, action: 'next', from: 'a', resolve: 'a' };
it('waits for focus, never blocks the next acknowledgement on resolution, and deduplicates', async () => {
  const { events, session, send, write, ack } = fixture();
  await session.step(show);
  let confirm!: () => void, finish!: () => void;
  send.mockImplementationOnce(
    () =>
      new Promise((done) => {
        confirm = () => done(ack('c'));
      }),
  );
  write.mockImplementationOnce(
    () =>
      new Promise((done) => {
        finish = () => done(true);
      }),
  );
  const pending = session.step(next);
  expect(write).not.toHaveBeenCalled();
  confirm();
  await pending;
  expect(events.at(-1)).toMatchObject({ confirmed: true, pin: 'c', queued: 'a' });
  expect(write).toHaveBeenCalledExactlyOnceWith('a');
  await session.step(next);
  expect(events.at(-1)).toEqual({ seq: 2, duplicate: true });
  await session.step({ ...next, resolve: 'b' });
  expect(events.at(-1)).toMatchObject({ error: 'sequence conflict' });
  expect(send).toHaveBeenCalledTimes(2);
  finish();
  await session.close();
  expect(events.slice(-2)).toEqual([
    { seq: 2, pin: 'a', resolution: 'confirmed' },
    { ended: true, cleared: true },
  ]);
  expect(send.mock.calls.at(-1)?.[0]?.[2]).toBe('end');
});
it.each(['no visible tab', 'ambiguous tabs', 'tabs changed', 'not confirmed', 'stale tab'])(
  'never resolves on %s',
  async (error) => {
    const { session, send, write } = fixture();
    await session.step(show);
    send.mockResolvedValueOnce({
      ok: false,
      visible: false,
      collectionId: 'demo',
      stop: { pinId: 'c', itemId: 'frame' },
      error,
    });
    await session.step(next);
    expect(write).not.toHaveBeenCalled();
  },
);
it('rejects unrelated approvals, stale cursors, extra input and moves without approval', async () => {
  const { session, send, write } = fixture();
  await session.step(show);
  await session.step({ ...next, url: 'https://invalid.example' });
  await session.step({ ...next, resolve: 'b' });
  await session.step({ ...next, seq: 3, from: 'b' });
  expect(send).toHaveBeenCalledTimes(1);
  await session.step({ seq: 4, action: 'next', from: 'a' });
  expect(send).toHaveBeenCalledTimes(2);
  expect(write).not.toHaveBeenCalled();
});
it('times the operator handoff separately and treats a retried timestamp as the same turn', async () => {
  const { send, write } = fixture();
  const replies: object[] = [];
  const session = tourSession('demo', 'a,b,c', send, write, (e) => replies.push(e), true);
  await session.step({ ...show, handoffAt: 100 });
  await session.step({ ...show, handoffAt: 200 });
  expect(send).toHaveBeenCalledTimes(1);
  expect(replies[0]).toMatchObject({
    confirmed: true,
    timing: { handoffAt: 100, inputAt: expect.any(Number), ackAt: expect.any(Number) },
  });
  expect(replies[1]).toEqual({ seq: 1, duplicate: true });
  await session.step({ ...next, handoffAt: 250 });
  await session.close();
  expect(replies[3]).toMatchObject({
    resolution: 'confirmed',
    resolutionStart: expect.any(Number),
    resolutionEnd: expect.any(Number),
  });
});
it('requires an acknowledgement from the collection that owns each destination', async () => {
  const output = vi.fn();
  const write = vi.fn(async () => true);
  const ack = (pinId: string, collectionId: string) => ({
    ok: true,
    visible: true,
    collectionId,
    stop: { pinId, itemId: 'item' },
  });
  const send = vi.fn<Parameters<typeof tourSession>[2]>(async () => ack('a', 'demo'));
  const route = tourSession('demo', 'a', send, write, output, false, { id: 'other', list: 'b,c' });
  await route.step(show);
  expect(send.mock.calls[0]![0].slice(7)).toEqual(['other', 'b,c']);
  send.mockResolvedValueOnce(ack('b', 'demo'));
  await route.step(next);
  expect(write).not.toHaveBeenCalled();
  expect(output.mock.calls.at(-1)?.[0]).toMatchObject({ error: 'not confirmed' });
  send.mockResolvedValueOnce(ack('b', 'other'));
  await route.step({ ...next, seq: 3 });
  expect(output.mock.calls.at(-1)?.[0]).toMatchObject({ pin: 'b', collectionId: 'other', confirmed: true });
  await Promise.resolve();
  expect(write).toHaveBeenCalledExactlyOnceWith('a');
  expect(() => tourSession('demo', 'a', send, write, output, false, { id: 'other', list: 'a,c' })).toThrow();
});
