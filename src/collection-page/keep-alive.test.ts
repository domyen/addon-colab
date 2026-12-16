// @vitest-environment happy-dom
import React from 'react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Channel } from 'storybook/internal/channels';
import { SET_CURRENT_STORY, STORY_RENDER_PHASE_CHANGED } from 'storybook/internal/core-events';

import { COLLECTION_RETARGET } from '../constants';
import {
  installCollectionHandoff,
  PARKED_ATTRIBUTE,
  parkKeptPage,
  showKeptPage,
  trackCollectionRender,
} from './keep-alive';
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

const show = (key: string, label = key, limit = 2) =>
  act(async () => {
    showKeptPage(key, React.createElement(Page, { label }), limit);
    await Promise.resolve(); // Flush deferred disposal of evicted roots inside act.
  });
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

  it.each([
    { frames: 4, height: 150, kept: ['a', 'b', 'c'] },
    { frames: 5, height: 150, kept: ['b', 'c'] },
    { frames: 1, height: 13000, kept: ['c'] },
    { frames: 1, height: 0, kept: [] },
  ])(
    'shares older measured pauses across five destinations ($frames × $height)',
    async ({ frames, height, kept: keys }) => {
      const meta = document.createElement('meta');
      meta.name = 'colab-fit';
      document.head.appendChild(meta);
      try {
        const originals = new Map<string, HTMLElement>();
        for (const key of ['a', 'b', 'c', 'd', 'e']) {
          await show(key);
          const root = kept()!;
          originals.set(key, root);
          for (let i = 0; i < frames; i++) {
            const item = document.createElement('div');
            item.dataset.colabItem = key + i;
            item.dataset.colabPausedReturn = '';
            const story = document.createElement('div');
            story.dataset.storyFrameStatus = 'ready';
            const frame = document.createElement('iframe');
            frame.dataset.storyFrameIframe = '';
            Object.defineProperties(frame, { clientWidth: { value: 1000 }, clientHeight: { value: height } });
            story.append(frame);
            item.append(story);
            root.append(item);
          }
        }
        const older = [...originals].filter(([id, el]) => id < 'd' && el.isConnected);
        expect(older.map(([key]) => key)).toEqual(keys);
        for (const [key, el] of older) {
          expect(el.hasAttribute('inert')).toBe(true);
          expect(isCollectionParked(key)).toBe(true);
        }
        const first = originals.get('a')!;
        const iframe = first.querySelector('iframe');
        await show('a');
        expect(kept() === first).toBe(keys.includes('a'));
        if (keys.includes('a')) expect(kept()!.querySelector('iframe')).toBe(iframe);
      } finally {
        meta.remove();
        await show('clean', 'clean', 1);
      }
    },
  );

  it.each(['queued', 'ready'])('keeps a %s selection without retaining every photo canvas', async (status) => {
    const meta = document.createElement('meta');
    meta.name = 'colab-fit';
    document.head.appendChild(meta);
    try {
      await show('selected');
      const root = kept()!;
      const item = document.createElement('div');
      item.dataset.colabItem = 'chosen';
      item.dataset.selected = '';
      item.innerHTML = '<div data-story-frame-status="' + status + '"><img data-colab-photo></div>';
      const frame = document.createElement('iframe');
      if (status === 'ready') {
        frame.dataset.storyFrameIframe = '';
        Object.defineProperties(frame, { clientWidth: { value: 768 }, clientHeight: { value: 11521 } });
        item.firstElementChild!.append(frame);
      }
      root.append(item);
      await show('photo');
      const photo = kept()!;
      photo.appendChild(document.createElement('img')).dataset.colabPhoto = '';
      await show('c');
      await show('d');
      await show('e');
      expect(photo.isConnected).toBe(false);
      expect(root.hasAttribute('inert')).toBe(true);
      await show('selected');
      expect(kept()).toBe(root);
      expect(kept()!.querySelector('[data-selected]')).toBe(item);
      expect(kept()!.querySelector('iframe')).toBe(status === 'ready' ? frame : null);
    } finally {
      meta.remove();
      await show('clean', 'clean', 1);
    }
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

  it('leases a retiring frame across an in-place edit but releases it on a non-collection selection', async () => {
    await withHandoff(async (source) => {
      select('a');
      await show('a');
      const shell = shown()!;
      shell.dataset.colabCollectionState = 'ready';
      const outgoing = document.createElement('iframe');
      outgoing.dataset.colabRetiring = '';
      shell.append(outgoing);
      await park('a');
      expect(source.style.visibility).not.toBe('hidden');
      expect(source.hasAttribute('inert')).toBe(true);
      expect(source.hasAttribute('data-colab-handoff')).toBe(true);
      await show('a');
      expect(kept()).toBe(source);
      expect(source.hasAttribute('inert')).toBe(false);
      expect(source.hasAttribute('data-colab-handoff')).toBe(false);
      await park('a');
      channel.emit(SET_CURRENT_STORY, { storyId: 'outside', viewMode: 'story' });
      expect(source.style.visibility).toBe('hidden');
      expect(source.hasAttribute('data-colab-handoff')).toBe(false);
      outgoing.remove();
    });
  });

  it('waits for the interrupted mount only, without admitting a late destination', async () => {
    await withHandoff(async (source) => {
      const storyId = 'colab-collection-b--collection';
      const controller = new AbortController();
      const cleanup = trackCollectionRender(channel, storyId, controller.signal);
      const phase = (renderId: number, newPhase: string) =>
        channel.emit(STORY_RENDER_PHASE_CHANGED, { storyId, renderId, newPhase });
      phase(1, 'rendering');
      // The manager can retarget before its channel message reaches the preview.
      source.dispatchEvent(new CustomEvent(COLLECTION_RETARGET, { detail: 'colab-collection-a--collection' }));
      await show('b');
      expect(document.querySelector('[data-colab-kept="b"][data-colab-incoming]')).toBeNull();
      expect(source.hasAttribute('data-colab-handoff')).toBe(true);
      expect(isCollectionParked('b')).toBe(true);
      select('a');
      controller.abort();
      const done = vi.fn();
      const wait = Promise.resolve(cleanup()).then(done);
      phase(2, 'aborted');
      await Promise.resolve();
      expect(done).not.toHaveBeenCalled();
      phase(1, 'aborted');
      await wait;
      expect(done).toHaveBeenCalledTimes(1);
      await show('a');
      expect(kept()).toBe(source);
      expect(isCollectionParked('a')).toBe(false);
    });
  });

  it('does not postpone normal teardown or wait indefinitely for a stalled render', async () => {
    await withHandoff(async () => {
      const storyId = 'colab-collection-a--collection';
      const phase = (newPhase: string) => channel.emit(STORY_RENDER_PHASE_CHANGED, { storyId, renderId: 1, newPhase });
      const controller = new AbortController();
      const normal = trackCollectionRender(channel, storyId, controller.signal);
      phase('rendering');
      phase('completing');
      const stalled = trackCollectionRender(channel, storyId, controller.signal);
      phase('rendering');
      controller.abort();
      expect(normal()).toBeUndefined();
      vi.useFakeTimers();
      try {
        const pending = stalled();
        expect(pending).toBeInstanceOf(Promise);
        await vi.advanceTimersByTimeAsync(200);
        await pending;
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('lets a fresh destination request its frame selection only after it owns input', async () => {
    await withHandoff(async () => {
      const shown = vi.fn(() => isCollectionParked('fresh'));
      const off = onCollectionShown(shown);
      try {
        select('fresh');
        await show('fresh');
        expect(shown).not.toHaveBeenCalled();
        document.querySelector<HTMLElement>('[data-colab-kept="fresh"] p')!.dataset.colabCollectionState = 'error';
        await Promise.resolve();
        expect(shown).toHaveBeenCalledTimes(1);
        expect(shown).toHaveReturnedWith(false);
      } finally {
        off();
      }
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
