import { expect, it } from 'vitest';
import { coversTop, nearNativeScale, stripWindow } from './strip-window';

const strips = Array.from({ length: 8 }, (_, i) => ({
  key: String(i),
  y: 512 * i,
  height: 512,
  cropY: 512 * i,
  rows: 512,
  cols: 624,
}));
it('leases only visible core rects and one directional lead and trailing strip', () => {
  const fwd = stripWindow(strips, 512.1, 2048, 1);
  expect(fwd.visible.map((s) => s.key)).toEqual(['1', '2', '3']);
  expect(fwd.lead?.key).toBe('4');
  expect(fwd.trail?.key).toBe('0');
  const rev = stripWindow(strips, 512.1, 2048, -1);
  expect(rev.visible).toEqual(fwd.visible);
  expect(rev.lead?.key).toBe('0');
  expect(rev.trail?.key).toBe('4');
  expect(stripWindow(strips, 0, 3000, 1).nearby).toEqual([]);
});

it('requires physical coverage of the entire visible stage at the restored zoom and phase', () => {
  const crop = { zoom: 0.525, rows: 2560, dy: 0 };
  const viewport = { top: 0, bottom: 1000 };
  const stage = { top: -280, bottom: 5000 };
  expect(coversTop(crop, 0.525, 2, stage, viewport)).toBe(true);
  expect(coversTop({ ...crop, dy: 0.2 }, 0.525, 2, stage, viewport)).toBe(false);
  expect(coversTop(crop, 0.523, 2, { ...stage, top: -200 }, viewport)).toBe(true);
  expect(coversTop(crop, 0.523, 2, stage, viewport)).toBe(false);
  expect(coversTop(crop, 0.53, 2, stage, viewport)).toBe(false);
  expect(coversTop(crop, 0.523, 2, { ...stage, top: 1100 }, viewport)).toBe(false);
  expect(coversTop(crop, 0.523, 2, { ...stage, top: -1200 }, viewport)).toBe(false);
});

it('preserves native type edges only for near one-to-one downsampling', () => {
  expect(nearNativeScale(0.523, 0.525)).toBe(true);
  expect(nearNativeScale(0.25999999, 0.26)).toBe(true);
  expect(nearNativeScale(0.52, 0.525)).toBe(false);
  expect(nearNativeScale(0.526, 0.525)).toBe(false);
  expect(nearNativeScale(0.523, 0.26)).toBe(false);
  expect(nearNativeScale(0, 0)).toBe(false);
});
