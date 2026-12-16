import { expect, it } from 'vitest';
import { AssetCache } from './asset-cache';
it('uses a byte limit and touches hits, preserves the most recent across two collections', async () => {
  const cache = new AssetCache(6);
  let n = 0;
  const get = (key: string) =>
    cache.read(key, async () => {
      n++;
      return new Blob(['abc']);
    });
  await get('one');
  await get('two');
  await get('one');
  await get('three');
  await get('one');
  expect(n).toBe(3);
  expect(cache.bytes).toBe(6);
  await get('two');
  expect(n).toBe(4);
  cache.remove('two');
  expect(cache.bytes).toBe(3);
  await cache.read('x', async () => new Blob(['oversize']));
  expect(cache.bytes).toBe(3);
});
it('shares a pending asset and drops invalidated responses before insertion', async () => {
  const cache = new AssetCache(20);
  const a = cache.read('x', async () => new Blob(['image']));
  expect(cache.read('x', async () => new Blob(['incorrect']))).toBe(a);
  cache.clear();
  await expect(a).rejects.toThrow('superseded');
  expect(cache.bytes).toBe(0);
});
