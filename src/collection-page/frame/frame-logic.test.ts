import { describe, expect, it } from 'vitest';

import { readPreviewStatus } from './frame-status';
import { measureNaturalStoryHeight, measureStoryHeight, storyFrameUrl, storyManagerUrl } from './frame-url';
import { createLoadQueue } from './load-queue';

function fakeTimers() {
  const timers = new Map<number, () => void>();
  let next = 1;
  return {
    setTimer: (callback: () => void) => {
      timers.set(next, callback);
      return next++;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    fireAll: () => {
      const pending = [...timers.values()];
      timers.clear();
      pending.forEach((callback) => callback());
    },
    count: () => timers.size,
  };
}

describe('createLoadQueue', () => {
  it('settles all moving canvases once before the coalesced boot queue resumes', () => {
    const timers = fakeTimers();
    const queue = createLoadQueue({ ...timers });
    const order: string[] = [];
    const first = () => order.push('visible canvas');
    const second = () => order.push('retired canvas');
    queue.hold(150, first);
    queue.hold(150, first);
    queue.hold(150, second);
    queue.cancelSettled(second);
    queue.enqueue(() => order.push('mount'));
    expect(timers.count()).toBe(1);
    expect(order).toEqual([]);
    timers.fireAll();
    expect(order).toEqual(['visible canvas', 'mount']);
  });

  it('lets the next tour stop use the next free slot without skipping a pan hold', () => {
    const timers = fakeTimers();
    const queue = createLoadQueue({ concurrency: 1, ...timers });
    const started: number[] = [];
    const first = queue.enqueue(() => started.push(1));
    const last = queue.enqueue(() => started.push(2));
    const next = queue.enqueue(() => started.push(3));
    next.prioritize('adjacent');
    expect(started).toEqual([1]);
    queue.hold(100);
    first.release();
    expect(started).toEqual([1]);
    timers.fireAll();
    expect(started).toEqual([1, 3]);
    next.release();
    expect(started).toEqual([1, 3, 2]);
    last.release();
    expect(queue.stats()).toEqual({ active: 0, queued: 0 });
  });
  it('starts nothing while held, then catches up', () => {
    const timers = fakeTimers();
    const queue = createLoadQueue({ concurrency: 2, ...timers });
    const started: number[] = [];
    queue.hold(150);
    queue.hold(150);
    [0, 1, 2].forEach((i) => queue.enqueue(() => started.push(i)));
    expect(started).toEqual([]);
    expect(queue.stats()).toEqual({ active: 0, queued: 3 });
    // Only the latest hold's timer is pending.
    expect(timers.count()).toBe(1);
    timers.fireAll();
    expect(started).toEqual([0, 1]);
  });

  it('starts at most `concurrency` tasks and starts the next when one is released', () => {
    const timers = fakeTimers();
    const queue = createLoadQueue({ concurrency: 2, ...timers });
    const started: number[] = [];
    const handles = [0, 1, 2, 3].map((i) => queue.enqueue(() => started.push(i)));
    expect(started).toEqual([0, 1]);
    expect(queue.stats()).toEqual({ active: 2, queued: 2 });
    handles[0]!.release();
    expect(started).toEqual([0, 1, 2]);
    handles[0]!.release();
    expect(queue.stats()).toEqual({ active: 2, queued: 1 });
  });

  it('leaves the queue when a queued task is released, without starting it', () => {
    const queue = createLoadQueue({ concurrency: 1, ...fakeTimers() });
    const started: string[] = [];
    queue.enqueue(() => started.push('a'));
    const b = queue.enqueue(() => started.push('b'));
    queue.enqueue(() => started.push('c'));
    b.release();
    expect(queue.stats()).toEqual({ active: 1, queued: 1 });
    expect(started).toEqual(['a']);
  });

  it('uses one boot slot even for focus, and releases passive work only after movement', () => {
    const timers = fakeTimers();
    const queue = createLoadQueue({ batch: true, ...timers });
    const started: string[] = [];
    queue.enqueue(() => started.push('background'));
    const a = queue.enqueue(() => started.push('focus'));
    a.prioritize('focus');
    timers.fireAll();
    const b = queue.enqueue(() => started.push('tour'));
    b.prioritize('focus');
    queue.hold(120);
    timers.fireAll();
    expect(started).toEqual(['focus']);
    queue.hold(120);
    a.release();
    expect(queue.stats().active).toBe(0);
    timers.fireAll();
    expect(started).toEqual(['focus', 'tour']);
    b.release();
    timers.fireAll();
    expect(started).toEqual(['focus', 'tour', 'background']);
  });
});

describe('storyFrameUrl', () => {
  it("adds Storybook's viewport global when a viewport applies", () => {
    expect(storyFrameUrl('a--b', { viewport: 'mobile1' })).toBe(
      'iframe.html?id=a--b&viewMode=story&embed=true&freeze=finished&globals=viewport.value%3Amobile1',
    );
    expect(storyFrameUrl('a--b', { live: true, viewport: '390-100pct' })).toBe(
      'iframe.html?id=a--b&viewMode=story&globals=viewport.value%3A390-100pct',
    );
  });
  it("adds the page's other globals before the viewport", () => {
    expect(storyFrameUrl('a--b', { live: true, viewport: 'mobile1', globals: 'theme:dark;locale:fr' })).toBe(
      'iframe.html?id=a--b&viewMode=story&globals=theme%3Adark%3Blocale%3Afr%3Bviewport.value%3Amobile1',
    );
    expect(storyFrameUrl('a--b', { live: true, globals: 'theme:dark' })).toBe(
      'iframe.html?id=a--b&viewMode=story&globals=theme%3Adark',
    );
  });
  it('freezes by default and embeds so the preview reports its size', () => {
    expect(storyFrameUrl('example-button--primary')).toBe(
      'iframe.html?id=example-button--primary&viewMode=story&embed=true&freeze=finished',
    );
  });
  it('drops freeze and embed when live, so the story is interactive and its play function runs', () => {
    expect(storyFrameUrl('a--b', { live: true })).toBe('iframe.html?id=a--b&viewMode=story');
  });
  it('keeps automatic Live unfrozen without executing the scripted play function', () => {
    expect(storyFrameUrl('a--b', { live: true, suppressPlay: true })).toBe(
      'iframe.html?id=a--b&viewMode=story&embed=true',
    );
  });
  it('resolves against a base', () => {
    expect(storyFrameUrl('a--b', { base: 'http://localhost:6006/sb/iframe.html?id=x' })).toBe(
      'http://localhost:6006/sb/iframe.html?id=a--b&viewMode=story&embed=true&freeze=finished',
    );
  });
});

describe('storyManagerUrl', () => {
  it('points at the manager next to the preview', () => {
    expect(storyManagerUrl('example-button--primary', 'http://localhost:6006/iframe.html?id=x')).toBe(
      'http://localhost:6006/?path=/story/example-button--primary',
    );
  });
});

describe('measureStoryHeight', () => {
  const rect = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
  const element = (top: number, bottom: number, children: Element[] = [], marginBottom = '0px') =>
    ({ getBoundingClientRect: () => rect(top, bottom), children, marginBottom }) as unknown as Element;
  const doc = (root: Element | null, padding = '16px') => {
    const body = { padding } as unknown as Element;
    return {
      body,
      getElementById: (id: string) => (id === 'storybook-root' ? root : null),
      defaultView: {
        getComputedStyle: (el: Element) => {
          if (el === body) return { paddingTop: padding, paddingBottom: padding } as CSSStyleDeclaration;
          return { marginBottom: (el as unknown as { marginBottom: string }).marginBottom } as CSSStyleDeclaration;
        },
      },
    };
  };

  it('is the root plus the body padding', () => {
    expect(measureStoryHeight(doc(element(16, 52, [element(16, 52)])))).toBe(68);
  });
  it('includes children that stick out below the root, with their margins', () => {
    expect(measureStoryHeight(doc(element(0, 40, [element(0, 60, [], '8px')]), '0px'))).toBe(68);
  });
  it('is null without a story root or with nothing rendered', () => {
    expect(measureStoryHeight(doc(null))).toBeNull();
    expect(measureStoryHeight(doc(element(0, 0), '0px'))).toBeNull();
  });
});

describe('measureNaturalStoryHeight', () => {
  /** A story as tall as its iframe (`min-height: 100vh`) but with `content` pixels of its own. */
  const fillsViewport = (content: number) => {
    const iframe = { style: { height: '' } };
    const viewport = () => (iframe.style.height === '0px' ? 0 : 500);
    const root = {
      getBoundingClientRect: () => ({ top: 16, bottom: 16 + Math.max(content, viewport() - 32) }) as DOMRect,
      children: [],
    } as unknown as Element;
    const body = {} as Element;
    const scrollingElement = { scrollTop: 40, scrollLeft: 0 };
    const doc = {
      body,
      scrollingElement,
      getElementById: (id: string) => (id === 'storybook-root' ? root : null),
      defaultView: {
        getComputedStyle: (el: Element) =>
          (el === body
            ? { paddingTop: '16px', paddingBottom: '16px' }
            : { marginBottom: '0px' }) as unknown as CSSStyleDeclaration,
      },
    };
    return { iframe, doc, scrollingElement };
  };

  it('measures with the iframe collapsed, so a story that fills the viewport is its content height', () => {
    const { iframe, doc } = fillsViewport(120);
    expect(measureStoryHeight(doc)).toBe(500);
    expect(measureNaturalStoryHeight(doc, iframe)).toBe(152);
  });
  it('puts back the iframe height and the scroll position', () => {
    const { iframe, doc, scrollingElement } = fillsViewport(120);
    iframe.style.height = '100%';
    measureNaturalStoryHeight(doc, iframe);
    expect(iframe.style.height).toBe('100%');
    expect(scrollingElement.scrollTop).toBe(40);
  });
});

describe('readPreviewStatus', () => {
  const doc = (classes: string[], message = '', stack = '') => ({
    body: { classList: { contains: (name: string) => classes.includes(name) } },
    getElementById: (id: string) =>
      id === 'error-message' ? { textContent: message } : id === 'error-stack' ? { textContent: stack } : null,
  });

  it('is loading with no document or no mode yet', () => {
    expect(readPreviewStatus(null)).toEqual({ kind: 'loading' });
    expect(readPreviewStatus(doc([]))).toEqual({ kind: 'loading' });
    expect(readPreviewStatus(doc(['sb-show-preparing-story']))).toEqual({ kind: 'loading' });
  });
  it('is ready when the story shows', () => {
    expect(readPreviewStatus(doc(['sb-show-main', 'sb-main-padded']))).toEqual({ kind: 'ready' });
  });
  it('is missing for no preview, or an error about an unknown story', () => {
    expect(readPreviewStatus(doc(['sb-show-nopreview']))).toEqual({ kind: 'missing' });
    expect(readPreviewStatus(doc(['sb-show-errordisplay'], "Couldn't find story matching 'x--y'.", 'stack'))).toEqual({
      kind: 'missing',
    });
  });
  it('is an error with the message and detail otherwise', () => {
    expect(readPreviewStatus(doc(['sb-show-errordisplay'], 'Boom', '  at Story  '))).toEqual({
      kind: 'error',
      message: 'Boom',
      detail: 'at Story',
    });
    expect(readPreviewStatus(doc(['sb-show-errordisplay']))).toMatchObject({ message: 'The story failed to render' });
  });
});

it('asks only passive boots to yield for Live and still waits for committed unmount', () => {
  const timers = fakeTimers();
  const queue = createLoadQueue({ batch: true, ...timers });
  const log: string[] = [];
  const waiting = queue.enqueue(
    () => log.push('passive'),
    () => log.push('yield'),
  );
  timers.fireAll();
  const foreground = queue.enqueue(() => log.push('live'));
  foreground.prioritize('focus');
  for (const priority of ['adjacent', 'zoom', 'focus'] as const) {
    waiting.prioritize(priority);
    foreground.prioritize('focus', true);
  }
  expect(log).toEqual(['passive']);
  waiting.prioritize('visible');
  foreground.prioritize('focus', true);
  timers.fireAll();
  expect(log).toEqual(['passive', 'yield']);
  expect(queue.stats()).toEqual({ active: 1, queued: 1 });
  waiting.release();
  queue.enqueue(() => log.push('retry'));
  timers.fireAll();
  expect(log).toEqual(['passive', 'yield', 'live']);
  foreground.release();
  timers.fireAll();
  expect(log).toEqual(['passive', 'yield', 'live', 'retry']);
});
