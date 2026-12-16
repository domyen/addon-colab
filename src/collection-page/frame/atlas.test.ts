// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { currentPhoto, invalidate, overviewFrame, useOverview } from './atlas';

it('readmits only the last compatible media profile without reviving an invalidated provider', async () => {
  const origin = 'http://127.0.0.1:6006';
  const path = '/iframe.html?id=foo--base&viewMode=story&embed=true&freeze=finished';
  const scheme = Object.assign(new EventTarget(), { matches: false });
  const motion = Object.assign(new EventTarget(), { matches: false });
  const requests: { scheme: string; finish: (scheme: string, key: string) => void }[] = [];
  const fetch = (_url: string, init: { headers: Record<string, string> }) =>
    new Promise<Response>((resolve) => {
      requests.push({
        scheme: init.headers['x-colab-scheme']!,
        finish: (scheme, key) =>
          resolve(
            Response.json({
              scheme,
              motion: false,
              dpr: 2,
              agent: navigator.userAgent,
              sig: key,
              rows: [{ path, width: 400, height: 800, levels: [{ key }] }],
            }),
          ),
      });
    });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('location', new URL(origin));
  vi.stubGlobal('matchMedia', (q: string) => (q.includes('scheme') ? scheme : motion));
  const meta = document.createElement('meta');
  meta.name = 'colab-fit';
  document.head.appendChild(meta);
  const host = document.createElement('div');
  const root = createRoot(host);
  const read = () => overviewFrame(path, 400)?.levels[0]?.key;
  function Viewer() {
    useOverview();
    return React.createElement('p', {}, read());
  }
  const change = async (matches: boolean) => {
    scheme.matches = matches;
    await act(async () => {
      scheme.dispatchEvent(new Event('change'));
    });
  };
  const answer = async (i: number, color: string, key: string) => act(async () => requests[i]!.finish(color, key));
  try {
    await act(async () =>
      root.render(React.createElement(React.Fragment, {}, React.createElement(Viewer), React.createElement(Viewer))),
    );
    await answer(0, 'light', 'first');
    expect(host.textContent).toBe('firstfirst');
    const frame = document.createElement('div');
    frame.dataset.colabPaint = 'ready';
    frame.innerHTML = '<div data-status><img data-colab-photo></div>';
    const image = frame.querySelector('img')!;
    expect(currentPhoto(image)).toBe(true);
    scheme.matches = true;
    expect(currentPhoto(image)).toBe(false);
    await change(true);
    expect(read()).toBeUndefined();
    await change(false);
    await answer(2, 'light', 'return');
    await answer(1, 'dark', 'stale');
    expect(host.textContent).toBe('returnreturn');
    frame.dataset.colabPaint = 'updating';
    expect(currentPhoto(image)).toBe(false);
    await change(true);
    await answer(3, 'light', 'mismatch');
    expect(read()).toBeUndefined();
    await change(false);
    await answer(4, 'light', 'restored');
    expect(read()).toBe('restored');
    await change(true);
    await answer(5, 'dark', 'dark');
    expect(read()).toBe('dark');
    await change(false);
    await act(async () => invalidate());
    await answer(6, 'light', 'revoked');
    expect(read()).toBeUndefined();
    expect(requests.map((r) => r.scheme)).toEqual(['light', 'dark', 'light', 'dark', 'light', 'dark', 'light']);
  } finally {
    await act(async () => root.unmount());
    meta.remove();
    vi.unstubAllGlobals();
  }
});
