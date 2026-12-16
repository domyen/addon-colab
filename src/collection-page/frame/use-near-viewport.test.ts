import { expect, it } from 'vitest';
import { shouldEvict } from './use-near-viewport';

it('keeps the rendered canvas through a zero-sized Storybook transition, then resumes spatial eviction', () => {
  const obs = (width: number, height: number, isIntersecting = false) => ({
    isIntersecting,
    rootBounds: { width, height } as DOMRectReadOnly,
  });
  expect(shouldEvict(obs(0, 0), true)).toBe(false);
  expect(shouldEvict(obs(0, 0), false)).toBe(true);
  expect(shouldEvict(obs(1024, 768, true), true)).toBe(false);
  expect(shouldEvict(obs(1024, 768), true)).toBe(true);
  expect(shouldEvict({ isIntersecting: false, rootBounds: null }, true)).toBe(true);
  expect(shouldEvict(undefined, true)).toBe(false);
});
