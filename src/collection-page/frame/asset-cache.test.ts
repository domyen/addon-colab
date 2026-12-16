import { expect, it } from 'vitest';
import { AssetCache, DecodedImages } from './asset-cache';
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

it('keeps the active image while retiring an idle level, then forgets the invalidated revision', () => {
  const cache = new DecodedImages(8);
  const put = (key: string) => {
    expect(cache.reserve(4)).toBe(true);
    cache.store(key, { src: 'blob:' + key } as HTMLImageElement, 4);
  };
  put('shared');
  expect(cache.acquire('shared')).toBe('blob:shared');
  cache.release('shared');
  put('idle');
  expect(cache.reserve(4)).toBe(false);
  cache.release('idle');
  put('next');
  expect(cache.acquire('idle')).toBeUndefined();
  expect(cache.acquire('shared')).toBe('blob:shared');
  cache.remove('shared', true);
  expect(cache.acquire('shared')).toBeUndefined();
  expect(cache.peek('shared')).toBeUndefined();
  cache.release('shared');
  expect(cache.reserve(4)).toBe(false);
  cache.release('shared');
  expect(cache.reserve(4)).toBe(true);
  cache.discard(4, 'blob:unused');
  cache.clear();
  expect(cache.reserve(8)).toBe(true);
});

it('keeps the smallest idle tier through detail churn and a refused reservation', () => {
  const cache = new DecodedImages(12);
  for (const key of ['small', 'large', 'busy']) {
    expect(cache.reserve(4)).toBe(true);
    cache.store(key, { src: 'blob:' + key } as HTMLImageElement, 4, key === 'small');
    if (key !== 'busy') cache.release(key);
  }
  expect(cache.reserve(4, true)).toBe(false);
  expect(cache.peek('large')?.src).toBe('blob:large');
  expect(cache.reserve(10)).toBe(false);
  expect(cache.reserve(4)).toBe(true);
  expect(cache.acquire('small')).toBe('blob:small');
  expect(cache.acquire('large')).toBeUndefined();
  cache.clear();
});

it('cancels an obsolete fetch only when the last canvas leaves and allows immediate replacement', async () => {
  const cache = new AssetCache(12);
  const first = new AbortController(),
    second = new AbortController();
  let shared: AbortSignal | undefined;
  const fetcher = (signal: AbortSignal) =>
    new Promise<Blob>((_, reject) => {
      shared = signal;
      signal.addEventListener('abort', () => reject(Error('obsolete')));
    });
  const a = cache.read('one', fetcher, first.signal);
  const b = cache.read('one', fetcher, second.signal);
  first.abort();
  expect(shared?.aborted).toBe(false);
  second.abort();
  expect(shared?.aborted).toBe(true);
  const c = cache.read('one', async () => new Blob(['new']));
  await Promise.all([expect(a).rejects.toThrow('obsolete'), expect(b).rejects.toThrow('obsolete'), c]);
  expect(cache.bytes).toBe(3);
});

it('keeps the only compact fallback while its full image is mounted, inside the same byte limit', () => {
  const cache = new DecodedImages(10);
  expect(cache.reserve(9)).toBe(true);
  cache.store('large', { src: 'blob:large' } as HTMLImageElement, 9);
  expect(cache.reserve(1)).toBe(true);
  cache.store('small', { src: 'blob:small' } as HTMLImageElement, 1, true, 'large');
  cache.release('small');
  expect(cache.reserve(1)).toBe(false);
  expect(cache.acquire('small')).toBe('blob:small');
  cache.release('large');
  expect(cache.reserve(9)).toBe(true);
  expect(cache.peek('large')).toBeUndefined();
  expect(cache.peek('small')?.src).toBe('blob:small');
});
