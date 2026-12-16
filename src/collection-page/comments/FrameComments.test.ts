// @vitest-environment happy-dom
// The comment layer over one story frame, rendered with React in happy-dom: what it does without a
// story document to hit test (keyboard, and what reaches the story outside comment mode).
import { type ComponentType, type ReactNode, createElement } from 'react';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { StorybookThemeProvider } from '../../ui-theme';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type FrameCommentActions, FrameComments, type FrameCommentsProps } from './FrameComments';

const LightTheme = ({ children }: { children?: ReactNode }) =>
  createElement(StorybookThemeProvider as ComponentType<{ theme: 'light' }>, { theme: 'light' }, children);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function actionsMock() {
  return {
    current: {
      draft: null,
      startDraft: vi.fn(() => true),
      nudgeDraft: vi.fn(),
      setDraftText: vi.fn(),
      updateDraftAnchor: vi.fn(),
      cancelDraft: vi.fn(),
      submitDraft: vi.fn(async () => true),
      setMode: vi.fn(),
      revealed: vi.fn(),
      fillTarget: vi.fn(),
      reportMatch: vi.fn(),
      openThread: vi.fn(),
    } satisfies FrameCommentActions,
  };
}

function renderLayer(props: Partial<FrameCommentsProps> = {}) {
  const iframe = document.createElement('iframe');
  host.append(iframe);
  const actions = actionsMock();
  const all: FrameCommentsProps = {
    itemId: 'item-1',
    storyId: 'example-button--primary',
    storyName: 'Button › Primary',
    iframe,
    status: { kind: 'ready' },
    threads: [],
    mode: true,
    draft: null,
    openId: null,
    actions,
    ...props,
  };
  act(() => root.render(createElement(LightTheme, null, createElement(FrameComments, all))));
  return { actions, surface: host.querySelector<HTMLButtonElement>('[data-colab-comment-surface]') };
}

const press = (element: Element, key: string) =>
  act(() => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

describe('FrameComments: starting a thread from the keyboard', () => {
  it('makes the story body a labelled tab stop in comment mode', () => {
    const { surface } = renderLayer();
    expect(surface).not.toBeNull();
    expect(surface!.tagName).toBe('BUTTON');
    expect(surface!.getAttribute('aria-label')).toBe('Comment on Button › Primary');
    expect(surface!.tabIndex).toBe(0);
  });

  it('starts a whole-story thread on Enter and on Space', () => {
    for (const key of ['Enter', ' ']) {
      const { actions, surface } = renderLayer();
      press(surface!, key);
      expect(actions.current.startDraft).toHaveBeenCalledWith(
        { type: 'story', itemId: 'item-1', storyId: 'example-button--primary' },
        'Button › Primary',
      );
      act(() => root.render(null));
    }
  });

  it('ignores other keys, and the click a key press makes', () => {
    const { actions, surface } = renderLayer();
    press(surface!, 'a');
    act(() => surface!.click());
    expect(actions.current.startDraft).not.toHaveBeenCalled();
  });

  it('is not there outside comment mode, nor before the story is ready', () => {
    expect(renderLayer({ mode: false }).surface).toBeNull();
    act(() => root.render(null));
    expect(renderLayer({ status: { kind: 'loading' } }).surface).toBeNull();
  });
});

describe('FrameComments: a live story outside comment mode', () => {
  const passThrough = () => host.querySelector('[data-colab-comment-layer]')!.hasAttribute('data-pass-through');

  it('lets presses through its pins to the story', () => {
    renderLayer({ live: true, mode: false });
    expect(passThrough()).toBe(true);
  });

  it('not in comment mode, nor on a frozen story (which takes no presses anyway)', () => {
    renderLayer({ live: true, mode: true });
    expect(passThrough()).toBe(false);
    act(() => root.render(null));
    renderLayer({ live: false, mode: false });
    expect(passThrough()).toBe(false);
  });
});
