// @vitest-environment happy-dom
import React, { act } from 'react';
import { expect, it } from 'vitest';
import { LiveOnly, showKeptPage } from '../keep-alive';
import { installParking } from './park-live';

it('never instruments a standalone story or frozen frame', () => {
  const host = document.createElement('div');
  host.innerHTML =
    '<div data-colab-kept><div data-story-frame-live data-story-frame="foo"><iframe data-story-frame-iframe></iframe></div></div>';
  for (const frameElement of [null, host.querySelector('iframe')]) {
    const win = {
      frameElement,
      location: {
        search: frameElement ? '?viewMode=story&id=foo&freeze=finished' : '?id=foo&viewMode=story',
        pathname: '/iframe.html',
      },
    };
    installParking(win as unknown as Window & typeof globalThis);
    expect(win).not.toHaveProperty('setTimeout');
  }
});
it('keeps edited roots while disposing only their frozen companions, then resumes the same input', async () => {
  const meta = document.createElement('meta');
  meta.name = 'colab-park-live';
  document.head.append(meta);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  function Page({ label }: { label: string }) {
    const only = React.useContext(LiveOnly);
    return React.createElement(
      'section',
      {},
      React.createElement('input', { 'data-story-frame-live': '', id: label }),
      only ? null : React.createElement('i'),
    );
  }
  const go = (key: string) => act(() => showKeptPage(key, React.createElement(Page, { label: key })));
  try {
    await go('one');
    const edit = document.querySelector<HTMLInputElement>('#one')!;
    edit.value = 'untouched';
    await go('two');
    await go('three');
    for (let i = 4; i <= 8; i++) await go('protected-' + i);
    expect(document.querySelectorAll('input')).toHaveLength(8);
    expect(document.querySelectorAll('i')).toHaveLength(1);
    await go('one');
    expect(document.querySelector('#one')).toBe(edit);
    expect(edit.value).toBe('untouched');
    expect(edit.closest('[inert]')).toBeNull();
  } finally {
    meta.remove();
    await act(() => showKeptPage('final', React.createElement('p')));
  }
});
