import { afterEach, it, expect, vi } from 'vitest';
import { PassiveWork } from './activity';
afterEach(() => {
  vi.useRealTimers();
});
it('retires queued work at final camera before resuming and enforces the queue limit', async () => {
  vi.useFakeTimers();
  const q = new PassiveWork(1, 1),
    a = new AbortController(),
    b = new AbortController(),
    start = vi.fn(async () => 1);
  q.hold(() => {});
  const job = q.run(a.signal, start).catch(() => 0);
  await expect(q.run(b.signal, start)).rejects.toThrow('full');
  await vi.advanceTimersByTimeAsync(110);
  q.hold(() => {
    a.abort();
    void q.run(b.signal, start);
  });
  await vi.advanceTimersByTimeAsync(124);
  expect(start).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(await job).toBe(0);
  expect(start).toHaveBeenCalledOnce();
});
it('keeps an issued operation counted, even when its caller is gone', async () => {
  const q = new PassiveWork(1),
    a = new AbortController(),
    b = new AbortController();
  let finish!: () => void;
  const first = q.run(
    a.signal,
    () =>
      new Promise<void>((done) => {
        finish = done;
      }),
  );
  a.abort();
  const decode = vi.fn(async () => 2);
  const second = q.run(b.signal, decode);
  expect(decode).not.toHaveBeenCalled();
  finish();
  await first;
  expect(await second).toBe(2);
});
it('checks activity between fetch and decode', async () => {
  vi.useFakeTimers();
  const q = new PassiveWork(),
    s = new AbortController().signal,
    decode = vi.fn(async () => 1);
  const pending = q.run(s, async () => true).then(() => q.run(s, decode));
  q.hold(() => {});
  await vi.advanceTimersByTimeAsync(100);
  expect(decode).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30);
  expect(await pending).toBe(1);
});
