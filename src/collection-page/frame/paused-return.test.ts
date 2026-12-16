import { expect, it, vi } from 'vitest';
import { needsDetailPool, rememberPaused } from './paused-return';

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

it('keeps image-less pauses when zoom requires a measured document for every signed sibling', () => {
  const canvas = { ownerDocument: {} } as Element;
  const ordinary = Array.from({ length: 6 }, () => vi.fn());
  for (const lease of ordinary) rememberPaused(canvas, lease, 2_000_000);
  const sizes = [4, 9, 12, 4, 9, 11, 4, 8, 7, 10, 4, 7, 10];
  const details = sizes.map(() => vi.fn());
  const dispose = details.map((lease, i) => rememberPaused(canvas, lease, sizes[i]! * 1_000_000, true));
  for (const lease of [...ordinary, ...details]) expect(lease.mock.calls).toEqual([[true]]);
  // An older canvas and an active canvas share the same detail allowance.
  rememberPaused({ ownerDocument: canvas.ownerDocument } as Element, vi.fn(), 4_000_000, true);
  expect(details[0]!.mock.calls).toEqual([[true], [false]]);
  for (const stop of dispose) stop?.();
  for (const lease of details) expect(lease.mock.calls).toEqual([[true], [false]]);
  for (const lease of ordinary) expect(lease.mock.calls).toEqual([[true]]);
});

it('bounds regional leases even for tiny frames and rejects oversized documents', () => {
  const canvas = { ownerDocument: {} } as Element;
  const oldest = vi.fn(),
    refused = vi.fn();
  rememberPaused(canvas, oldest, 1, true);
  rememberPaused(canvas, refused, 97 * 1024 * 1024, true);
  expect(refused).not.toHaveBeenCalled();
  for (let i = 0; i < 14; i++) rememberPaused(canvas, vi.fn(), 1, true);
  expect(oldest.mock.calls).toEqual([[true], [false]]);
});

it('bounds oversized returns independently per canvas and shares the regional limit across canvases', () => {
  const unit = 1024 * 1024;
  const ownerDocument = {};
  let ordinary = 0,
    detail = 0;
  const denied = vi.fn();
  const retire = Array.from({ length: 8 }, () => {
    const canvas = { ownerDocument } as Element;
    rememberPaused(canvas, denied, 24 * unit + 1);
    rememberPaused(canvas, denied, 96 * unit + 1, true);
    const release = rememberPaused(canvas, (held) => (ordinary += held ? 1 : -1), 24 * unit);
    const drop = rememberPaused(canvas, (held) => (detail += held ? 1 : -1), 48 * unit, true);
    return () => {
      release?.();
      drop?.();
    };
  });
  expect(denied).not.toHaveBeenCalled();
  // These are retention leases. Ordinary leases alone do not bound a document.
  expect(ordinary).toBe(8);
  expect(detail).toBe(2);
  for (const dispose of retire) dispose();
  expect([ordinary, detail]).toEqual([0, 0]);
});

it('keeps small return canvases from evicting a full measured row', () => {
  const ownerDocument = {};
  const canvas = (length: number) => ({ ownerDocument, querySelectorAll: () => ({ length }) }) as unknown as Element;
  const row = canvas(19);
  const leases = Array.from({ length: 13 }, () => vi.fn());
  const area = 2 * 1024 * 1024;
  for (const lease of leases) rememberPaused(row, lease, area, needsDetailPool(row, area));
  for (const count of [2, 2, 6]) {
    const other = canvas(count);
    for (let i = 0; i < count; i++) rememberPaused(other, vi.fn(), area, needsDetailPool(other, area));
  }
  for (const lease of leases) expect(lease.mock.calls).toEqual([[true]]);
  expect(needsDetailPool(canvas(2), 5 * 1024 * 1024)).toBe(true);
  expect(needsDetailPool(canvas(7), area)).toBe(true);
});
