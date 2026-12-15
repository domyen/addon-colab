import { afterEach, expect, it, vi } from 'vitest';
import { frameSizeKey, readFrameSize, rememberFrameSize, stableMeasurement } from './frame-size';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps only valid dimensions, isolated by collection, item and story', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const key = frameSizeKey('one', 'desktop', 'home');
  rememberFrameSize(key, 1200, 8813);
  for (const value of [NaN, Infinity, 0, -1, 1.5]) rememberFrameSize(key, 375, value);
  expect(readFrameSize(key)).toEqual({ width: 1200, height: 8813 });
  expect(readFrameSize(frameSizeKey('two', 'desktop', 'home'))).toBeUndefined();
  expect(readFrameSize(frameSizeKey('one', 'mobile', 'home'))).toBeUndefined();
  expect(readFrameSize(frameSizeKey('one', 'desktop', 'tests'))).toBeUndefined();
  for (const value of ['{', 'null', '{"width":100,"height":-1}']) {
    values.set(key, value);
    expect(readFrameSize(key)).toBeUndefined();
  }
  vi.stubGlobal('sessionStorage', undefined);
  expect(readFrameSize(key)).toBeUndefined();
  expect(() => rememberFrameSize(key, 1200, 8813)).not.toThrow();
});

it('rechecks a delayed first measurement and allows a real shrink after a stable interval', () => {
  vi.useFakeTimers();
  let height: number | null = null;
  const commit = vi.fn();
  const candidate = stableMeasurement(() => height, commit);
  candidate.sample();
  vi.advanceTimersByTime(1000);
  height = 160;
  candidate.sample();
  height = 9200;
  vi.advanceTimersByTime(150);
  expect(commit).not.toHaveBeenCalled();
  vi.advanceTimersByTime(150);
  expect(commit).toHaveBeenCalledWith(9200);
  height = 200;
  candidate.sample();
  vi.advanceTimersByTime(160);
  expect(commit.mock.calls).toEqual([[9200], [200]]);
});

it('rejects callbacks after replacement and lets concurrent frames settle independently', () => {
  vi.useFakeTimers();
  const commit = vi.fn();
  const stale = stableMeasurement(() => 200, commit);
  const live = stableMeasurement(() => 4301, commit);
  const frozen = stableMeasurement(() => 11166, commit);
  stale.sample();
  live.sample();
  vi.advanceTimersByTime(40);
  stale.dispose();
  stale.sample();
  frozen.sample();
  vi.advanceTimersByTime(250);
  expect(commit.mock.calls).toEqual([[4301], [11166]]);
});
