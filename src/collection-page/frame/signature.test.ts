import { expect, it } from 'vitest';
import { matchingRender } from './signature';
const origin = 'http://127.0.0.1:6006';
const path =
  '/iframe.html?id=foo--base&viewMode=story&embed=true&freeze=finished&globals=theme%3Alight%3Bviewport.value%3A768-100pct';
const row = { path, width: 768, height: 500, levels: [1, 2] };
it('accepts only the same local frozen state and exact viewport', () => {
  expect(matchingRender([row], origin, path, 768)).toBe(row);
  expect(matchingRender([row], origin, origin + path, 768, 500)).toBe(row);
  for (const url of [
    path + '&args=color:red',
    path.replace('light', 'dark'),
    path.replace('768', '770'),
    path.replace('finished', 'live'),
    path.replace('foo', 'bar'),
    'https://example.org' + path,
    path + '#scroll',
  ])
    expect(matchingRender([row], origin, url, 768)).toBeUndefined();
  expect(matchingRender([row], origin, path, 375)).toBeUndefined();
  expect(matchingRender([row], origin, path, 768, 499)).toBeUndefined();
  expect(matchingRender([row, row], origin, path, 768)).toBeUndefined();
  expect(matchingRender([{ ...row, levels: [] }], origin, path, 768)).toBeUndefined();
});
