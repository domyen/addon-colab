import { expect, it, vi } from 'vitest';
import { sharperDecodedTier } from './photo-density';

it.each([1, 2])('keeps the sharpest decoded cover at DPR %i without obtaining missing tiers', (dpr) => {
  const frameWidth = 480;
  const high = { key: 'high', zoom: 0.75, cols: 0.75 * frameWidth * dpr };
  const medium = { key: 'medium', zoom: 0.5, cols: 0.5 * frameWidth * dpr };
  const low = { key: 'low', zoom: 0.125, cols: 0.125 * frameWidth * dpr };
  const levels = [high, medium, low];
  const decoded = vi.fn((key: string) => key === 'medium' || key === 'low');
  expect(sharperDecodedTier(levels, decoded, { level: medium, naturalWidth: 144 })).toBe(medium);
  expect(decoded.mock.calls).toEqual([['high'], ['medium']]);
  expect(sharperDecodedTier(levels, decoded, { level: medium, naturalWidth: medium.cols })).toBeUndefined();
  expect(sharperDecodedTier(levels, () => false, { level: medium, naturalWidth: 144 })).toBeUndefined();
  expect(sharperDecodedTier(levels, (key) => key === 'low', { level: medium, naturalWidth: 144 })).toBeUndefined();
});
