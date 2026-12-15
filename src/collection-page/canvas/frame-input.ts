export interface CanvasInput {
  key: (event: KeyboardEvent) => void;
  blur: () => void;
  middle: (event: PointerEvent, win: Window) => void;
}

// A frame belongs to one canvas. Look up its current handler at event time
// so an iframe that finishes loading during a React commit works too.
export const canvasInputs = new WeakMap<Element, CanvasInput>();

export function listenToStory(iframe: HTMLIFrameElement, doc: Document, paused: boolean) {
  const root = iframe.closest('[data-colab-canvas]');
  const win = doc.defaultView;
  if (!root || !win) return;
  const current = () =>
    iframe.isConnected &&
    iframe.contentDocument === doc &&
    iframe.hasAttribute('data-story-frame-iframe') &&
    !root.closest('[data-colab-parked]')
      ? canvasInputs.get(root)
      : undefined;
  const key = (event: KeyboardEvent) => current()?.key(event);
  const blur = () => current()?.blur();
  const press = (event: PointerEvent) => {
    const handler = current();
    if (!handler || event.defaultPrevented) return;
    // Child pointer events do not bubble to the canvas document. Let its
    // non-modal popovers dismiss without forwarding the actual pointer event.
    if (event.button === 0) iframe.dispatchEvent(new Event('colab-frame-press', { bubbles: true }));
    if (event.button === 1) handler.middle(event, win);
  };
  // Storybook freezes input at document capture. Only canvas gestures
  // need to reach the parent before that boundary.
  const life = new AbortController();
  const options = { capture: true, signal: life.signal };
  // Let Live controls and story shortcuts consume keys first. Only the
  // paused document needs capture to get ahead of Storybook's freezer.
  win.addEventListener('keydown', key, { ...options, capture: paused });
  win.addEventListener('keyup', key, options);
  win.addEventListener('blur', blur, { signal: life.signal });
  win.addEventListener('pointerdown', press, options);
  return () => life.abort();
}
