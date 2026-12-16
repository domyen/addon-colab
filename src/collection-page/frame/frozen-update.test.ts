// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { storyFrameUrl } from './frame-url';
import {
  createFrozenUpdateGate,
  FROZEN_UPDATE,
  refreshFrozenFrames,
  requestFrozenUpdate,
  updateGeneration,
} from './frozen-update';

afterEach(() => document.body.replaceChildren());

const src = storyFrameUrl('target', { base: document.location.href });

function mount(url = src, loaded = url) {
  const canvas = document.createElement('div');
  canvas.setAttribute('data-colab-canvas', '');
  canvas.innerHTML =
    '<div data-colab-item="review"><div data-story-frame="target" data-story-frame-status="ready"><iframe data-story-frame-iframe></iframe></div></div>';
  document.body.append(canvas);
  const frame = canvas.querySelector('iframe')!;
  Object.defineProperties(frame, { src: { value: url }, contentDocument: { value: { URL: loaded } } });
  return frame;
}

it('forwards both edits even when the ready replacement never connects to Vite', () => {
  const accept = createFrozenUpdateGate();
  const starts: number[] = [];
  const listen = (frame: HTMLIFrameElement) =>
    frame.addEventListener(FROZEN_UPDATE, (event) => {
      if (accept(event, 'review', frame.src)) starts.push((event as CustomEvent).detail);
    });
  const first = mount();
  listen(first);
  const stamp = updateGeneration({ updates: [{ timestamp: 101 }, { timestamp: 100 }] });
  expect(requestFrozenUpdate(first, stamp)).toBe(true);
  refreshFrozenFrames(document, stamp);
  first.remove();
  const replacement = mount();
  listen(replacement);
  refreshFrozenFrames(document, stamp);
  refreshFrozenFrames(document, 102);
  expect(starts).toEqual([101, 102]);
  expect(requestFrozenUpdate(replacement, 102)).toBe(true);
  expect(requestFrozenUpdate(replacement, 101)).toBe(true);
  expect(starts).toEqual([101, 102]);
});

it('scopes deduplication to the item and preview URL and rejects invalid generations', () => {
  const accept = createFrozenUpdateGate();
  const edit = () => new CustomEvent(FROZEN_UPDATE, { detail: 100, cancelable: true });
  expect(accept(edit(), 'a', src)).toBe(true);
  expect(accept(edit(), 'b', src)).toBe(true);
  expect(accept(edit(), 'b', src + '&globals=theme:dark')).toBe(true);
  expect(accept(new Event(FROZEN_UPDATE), 'b', src)).toBe(false);
  expect(updateGeneration({ updates: [{ timestamp: NaN }, { timestamp: -2 }, { timestamp: 0 }] })).toBe(0);
});

it('revokes a provisional boot only while loading and keeps its retiring cover inert', () => {
  const boot = mount(src, 'about:blank');
  let starts = 0;
  boot.addEventListener(FROZEN_UPDATE, (event) => {
    event.preventDefault();
    starts++;
  });
  refreshFrozenFrames(document, 21);
  expect(starts).toBe(0);
  boot.parentElement!.dataset.storyFrameStatus = 'loading';
  refreshFrozenFrames(document, 22);
  expect(starts).toBe(1);
  const old = mount();
  old.removeAttribute('data-story-frame-iframe');
  old.setAttribute('data-colab-retiring', '');
  old.addEventListener(FROZEN_UPDATE, () => starts++);
  expect(requestFrozenUpdate(old, 23)).toBe(true);
  expect(starts).toBe(1);
});

it('leaves Live, standalone, detached, navigated, and foreign frames on their native path', () => {
  const live = mount(),
    standalone = mount(),
    detached = mount();
  live.parentElement!.setAttribute('data-story-frame-live', '');
  standalone.closest('[data-colab-canvas]')!.removeAttribute('data-colab-canvas');
  detached.remove();
  const frames = [
    live,
    standalone,
    detached,
    mount(src, src + '#different'),
    mount(src.replace('target', 'other')),
    mount(src.replace('iframe.html', 'other.html')),
    mount(src.replace('finished', 'running')),
    mount(src.replace('embed=true', 'embed=false')),
    mount(src.replace(document.location.origin, 'https://other.invalid')),
  ];
  let starts = 0;
  for (const frame of frames) {
    frame.addEventListener(FROZEN_UPDATE, (event) => {
      event.preventDefault();
      starts++;
    });
    expect(requestFrozenUpdate(frame, 42)).toBe(false);
  }
  refreshFrozenFrames(document, 42);
  expect(starts).toBe(0);
});
