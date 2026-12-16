import { expect, it, vi } from 'vitest';
import { rememberPaused } from './paused-return';

it('keeps a mixed row of recent paused stories without evicting another canvas', () => {
  const canvas = {} as Element;
  const other = vi.fn();
  rememberPaused({} as Element, other, 1);
  const leases = Array.from({ length: 6 }, () => vi.fn());
  const areas = [9_000_000, 11_000_000, 90_000, 625_000, 450_000, 450_000];
  const releases = leases.map((fn, i) => rememberPaused(canvas, fn, areas[i]!));
  for (const fn of leases) expect(fn.mock.calls).toEqual([[true]]);
  rememberPaused(canvas, vi.fn(), 1);
  expect(leases[0]!.mock.calls).toEqual([[true], [false]]);
  for (const release of releases) release?.();
  for (const fn of leases) expect(fn.mock.calls).toEqual([[true], [false]]);
  expect(other.mock.calls).toEqual([[true]]);
});

it('bounds retained area even with free slots and ignores unavailable dimensions', () => {
  const canvas = {} as Element;
  const oldest = vi.fn();
  const refused = vi.fn();
  for (const area of [0, NaN, Infinity, 26_000_000]) rememberPaused(canvas, refused, area);
  expect(refused).not.toHaveBeenCalled();
  rememberPaused(canvas, oldest, 13_000_000);
  rememberPaused(canvas, vi.fn(), 13_000_000);
  expect(oldest.mock.calls).toEqual([[true], [false]]);
});
