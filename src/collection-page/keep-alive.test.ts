// @vitest-environment happy-dom
import React from 'react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Channel } from 'storybook/internal/channels';
import { SET_CURRENT_STORY } from 'storybook/internal/core-events';

import { installCollectionHandoff, PARKED_ATTRIBUTE, parkKeptPage, showKeptPage } from './keep-alive';
import { isCollectionParked, onCollectionShown } from './parked';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mounts = 0;
function Page({ label }: { label: string }) {
  const [id] = React.useState(() => ++mounts);
  return React.createElement('p', { 'data-page': label, 'data-mount': id }, label);
}

const kept = () =>
  document.querySelector<HTMLElement>('[data-colab-kept]:not([inert])') ??
  document.querySelector<HTMLElement>('[data-colab-kept="a"]');
const shown = () => kept()?.querySelector('p');

const show = (key: string, label = key) => act(() => showKeptPage(key, React.createElement(Page, { label }), 2));
const park = (key: string) => act(() => parkKeptPage(key));

afterEach(() => {
  park('a');
  park('b');
});

describe('keep-alive', () => {
  it('shows the page in a container of its own on the body', async () => {
    await show('a');
    expect(kept()?.parentElement).toBe(document.body);
    expect(shown()?.textContent).toBe('a');
    expect(kept()?.hasAttribute(PARKED_ATTRIBUTE)).toBe(false);
    expect(isCollectionParked()).toBe(false);
  });

  it('parks the page hidden and inert, without unmounting it', async () => {
    await show('a');
    const mount = shown()?.getAttribute('data-mount');
    await park('a');
    const container = kept()!;
    expect(container.hasAttribute(PARKED_ATTRIBUTE)).toBe(true);
    expect(container.hasAttribute('inert')).toBe(true);
    expect(container.getAttribute('aria-hidden')).toBe('true');
    expect(container.style.visibility).toBe('hidden');
    expect(isCollectionParked()).toBe(true);
    expect(shown()?.getAttribute('data-mount')).toBe(mount);

    // Coming back: the same page, visible again, with its new props.
    await show('a', 'a again');
    expect(shown()?.getAttribute('data-mount')).toBe(mount);
    expect(shown()?.textContent).toBe('a again');
    expect(container.hasAttribute(PARKED_ATTRIBUTE)).toBe(false);
    expect(container.hasAttribute('inert')).toBe(false);
    expect(container.style.visibility).toBe('');
    expect(isCollectionParked()).toBe(false);
  });

  it('keeps the previous collection inert and ignores its late cleanup', async () => {
    await show('a');
    const mount = shown()?.getAttribute('data-mount');
    await show('b');
    expect(document.querySelectorAll('[data-colab-kept] p')).toHaveLength(2);
    expect(document.querySelector('[data-colab-kept="a"]')?.hasAttribute('inert')).toBe(true);
    expect(isCollectionParked('a')).toBe(true);
    expect(isCollectionParked('b')).toBe(false);
    expect(shown()?.textContent).toBe('b');
    expect(shown()?.getAttribute('data-mount')).not.toBe(mount);

    // Storybook may unmount the old entry after mounting the new one.
    await park('a');
    expect(kept()?.hasAttribute(PARKED_ATTRIBUTE)).toBe(false);
    expect(isCollectionParked()).toBe(false);
  });

  it('restores the same tree, evicts the least recent page and never keeps a third', async () => {
    await show('a');
    const first = shown();
    await show('b');
    await show('a');
    expect(shown()).toBe(first);
    await show('c');
    expect(document.querySelector('[data-colab-kept="b"]')).toBeNull();
    expect(document.querySelectorAll('[data-colab-kept]')).toHaveLength(2);
    await show('a');
    expect(shown()).toBe(first);
  });

  it('tells the page when it is shown again, but not when another page replaces it', async () => {
    // Opening a new page must not deliver a resume event.
    await show('b');
    await show('a');
    const shown = vi.fn();
    const off = onCollectionShown(shown);
    await park('a');
    await show('a');
    expect(shown).toHaveBeenCalledTimes(1);
    await park('a');
    await show('new');
    expect(shown).toHaveBeenCalledTimes(1);
    off();
  });

  const channel = new Channel({});
  const select = (id: string) =>
    channel.emit(SET_CURRENT_STORY, { storyId: `colab-collection-${id}--collection`, viewMode: 'story' });

  async function withHandoff(run: (source: HTMLElement) => Promise<void>) {
    const meta = document.createElement('meta');
    meta.name = 'colab-fit';
    document.head.appendChild(meta);
    vi.stubGlobal('frameElement', { id: 'storybook-preview-iframe' });
    try {
      installCollectionHandoff(channel);
      await show('a');
      const source = kept()!;
      shown()!.dataset.colabCollectionState = 'ready';
      select('b');
      expect(isCollectionParked('a')).toBe(true); // Before decorator cleanup, even between paints.
      await park('a');
      await run(source);
    } finally {
      channel.emit(SET_CURRENT_STORY, { storyId: 'outside', viewMode: 'story' });
      meta.remove();
      vi.unstubAllGlobals();
    }
  }

  it('keeps the incumbent visible and inert until its own decorator reclaims it', async () => {
    await withHandoff(async (source) => {
      await show('b');
      expect(source.hasAttribute('data-colab-handoff')).toBe(true);
      select('a');
      expect(source.style.visibility).not.toBe('hidden');
      expect(source.hasAttribute('inert')).toBe(true);
      await show('a');
      expect(kept()).toBe(source);
      expect(isCollectionParked('a')).toBe(false);
      expect(isCollectionParked('b')).toBe(true);
      expect(source.hasAttribute('inert')).toBe(false);
      expect(source.hasAttribute('data-colab-handoff')).toBe(false);
    });
  });

  it('holds the cover over exact placeholders until a visible story is ready', async () => {
    await withHandoff(async (source) => {
      await show('b');
      const shell = document.querySelector<HTMLElement>('[data-colab-kept="b"] p')!;
      shell.dataset.colabCollectionState = 'ready';
      shell.innerHTML = `<span data-colab-canvas>
        <span data-colab-paint="pending" data-colab-placeholder><span data-status="idle"></span></span>
      </span>`;
      const canvas = shell.firstElementChild!;
      const frame = canvas.firstElementChild!;
      const body = frame.firstElementChild!;
      canvas.getBoundingClientRect = body.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
      const paint = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await paint();
      await paint();
      await paint();
      expect(source.hasAttribute('data-colab-handoff')).toBe(true);
      expect(isCollectionParked('b')).toBe(true);

      // A rendered Live story has no paused-frame input marker.
      frame.removeAttribute('data-colab-placeholder');
      frame.setAttribute('data-colab-paint', 'ready');
      body.setAttribute('data-status', 'ready');
      body.innerHTML = '<iframe data-story-frame-iframe></iframe>';
      await paint();
      await paint();
      await paint();
      expect(source.hasAttribute('data-colab-handoff')).toBe(false);
      expect(isCollectionParked('b')).toBe(false);
    });
  });

  it.each(['empty', 'error'])('releases the cover for an %s destination without frames', async (state) => {
    await withHandoff(async (source) => {
      await show('b');
      const shell = document.querySelector<HTMLElement>('[data-colab-kept="b"] p')!;
      shell.dataset.colabCollectionState = state === 'empty' ? 'ready' : 'error';
      if (state === 'empty') shell.innerHTML = '<span data-colab-collection-message="empty"></span>';
      await Promise.resolve();
      expect(source.hasAttribute('data-colab-handoff')).toBe(false);
      expect(isCollectionParked('b')).toBe(false);
    });
  });
});
