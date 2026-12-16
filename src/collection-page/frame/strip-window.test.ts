import { expect, it } from 'vitest';
import { stripWindow } from './strip-window';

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
