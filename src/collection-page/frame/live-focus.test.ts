// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import type { ChannelLike } from '../../channel';
import { rememberLiveFocus } from './live-focus';

afterEach(() => document.body.replaceChildren());

function replaceButton() {
  document.body.innerHTML =
    '<div data-story-frame-live data-story-frame="pill"><iframe data-story-frame-iframe></iframe></div>';
  const frame = document.querySelector('iframe')!;
  frame.focus();
  const child = frame.contentDocument!;
  // happy-dom does not link the nested window to its embedding element.
  Object.defineProperty(child.defaultView!, 'frameElement', { value: frame });
  child.body.innerHTML = '<div id="storybook-root"><button>764</button></div>';
  const root = child.getElementById('storybook-root')!;
  root.querySelector('button')!.focus();
  const on = vi.fn(),
    off = vi.fn();
  const stop = rememberLiveFocus(child, { on, off } as unknown as ChannelLike);
  expect(stop).toBeDefined();
  root.innerHTML = '<button>764</button><button>1024</button>';
  return {
    frame,
    child,
    root,
    off,
    render: () => {
      if (!off.mock.calls.length) on.mock.calls[0]![1]('pill');
    },
  };
}

it('restores a uniquely identified Live button replaced by Storybook', () => {
  const { child, root, render } = replaceButton();
  render();
  expect(child.activeElement).toBe(root.querySelector('button'));
});

it('never takes focus back after input, a park or a change of identity', () => {
  for (const kind of ['move', 'park', 'change']) {
    const { frame, child, root, render } = replaceButton();
    if (kind === 'park') frame.setAttribute('inert', '');
    if (kind === 'move') root.querySelectorAll('button')[1]!.focus();
    if (kind === 'change') root.querySelector('button')!.textContent = 'new';
    render();
    expect(child.activeElement).not.toBe(root.querySelector('button'));
  }
});
