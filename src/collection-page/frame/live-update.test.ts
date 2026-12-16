// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { confirmLiveUpdate, expectLiveUpdate, watchLiveUpdates } from './live-update';

const cleanups: (() => void)[] = [];

function liveFrame() {
  const canvas = document.createElement('div');
  canvas.setAttribute('data-colab-canvas', '');
  canvas.innerHTML = '<div data-story-frame-live><iframe data-story-frame-iframe></iframe></div>';
  document.body.append(canvas);
  const frame = canvas.querySelector('iframe')!;
  const doc = { URL: new URL('/iframe.html?viewMode=story&id=button', document.baseURI).href } as Document;
  Object.defineProperties(frame, { src: { value: doc.URL }, contentDocument: { value: doc, configurable: true } });
  const changed = vi.fn();
  const stop = watchLiveUpdates(frame, changed)!;
  cleanups.push(stop);
  return { frame, doc, changed, stop };
}

afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
  document.body.replaceChildren();
  vi.useRealTimers();
});

it('alerts only the Live document that missed the edit, then accepts its late receipt', () => {
  vi.useFakeTimers();
  const early = liveFrame(),
    late = liveFrame();
  confirmLiveUpdate(early.frame, early.doc, 101);
  expectLiveUpdate(101);
  expectLiveUpdate(102);
  confirmLiveUpdate(early.frame, early.doc, 102);
  confirmLiveUpdate(late.frame, early.doc, 102);
  confirmLiveUpdate(late.frame, late.doc, 101);
  vi.advanceTimersByTime(2100);
  expect(early.changed).not.toHaveBeenCalledWith(true);
  expect(late.changed).toHaveBeenCalledExactlyOnceWith(true);
  expect(late.frame.contentDocument).toBe(late.doc);
  confirmLiveUpdate(late.frame, late.doc, 102);
  expect(late.changed).toHaveBeenLastCalledWith(false);
});

it('cannot delay the warning by repeating edits, or refresh another document on cleanup', () => {
  vi.useFakeTimers();
  const active = liveFrame(),
    paused = liveFrame(),
    navigating = liveFrame();
  expectLiveUpdate(10);
  vi.advanceTimersByTime(1600);
  expectLiveUpdate(11);
  paused.stop();
  Object.defineProperty(navigating.frame, 'contentDocument', { value: null });
  vi.advanceTimersByTime(600);
  expect(active.changed).toHaveBeenCalledExactlyOnceWith(true);
  expect(paused.changed).not.toHaveBeenCalled();
  expect(navigating.changed).not.toHaveBeenCalled();
  confirmLiveUpdate(active.frame, active.doc, 10);
  expect(active.changed).toHaveBeenCalledTimes(1);
});

it('ignores malformed generations and standalone, detached or navigated frames', () => {
  vi.useFakeTimers();
  const { frame, doc, changed } = liveFrame();
  expectLiveUpdate(0);
  expectLiveUpdate(NaN);
  confirmLiveUpdate(frame, doc, Infinity);
  vi.runAllTimers();
  expect(changed).not.toHaveBeenCalled();
  frame.remove();
  expect(watchLiveUpdates(frame, changed)).toBeUndefined();
  expectLiveUpdate(4);
  vi.runAllTimers();
  expect(changed).not.toHaveBeenCalled();
});
