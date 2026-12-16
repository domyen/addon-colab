/**
 * A paused frame that element pickers can see into.
 *
 * Storybook freezes a story loaded with `freeze=finished`: it blocks presses, keys and form input in
 * the story, and sets `inert` on its `<body>`. The canvas also turned off pointer events on paused
 * iframes. Together those hid the story's elements from anything that hit tests the page: tools that
 * pick an element to comment on (the ChatGPT app's commenting tool, browser devtools' inspector)
 * found only the frame, never the button in it (#28). CoLab's own comment mode was not affected: it
 * hit tests inside the frame itself (`story-dom.ts`).
 *
 * Once the story is frozen (Storybook has added `#storybook-freeze-after-finished`), `openPausedFrame`:
 * - removes `inert` from the story's `<body>` (and again if Storybook puts it back), so the story's
 *   elements are hit tested like a live story's;
 * - keeps the story still under the pointer: hover, pointer-move and focus events stop at its
 *   `<body>`, so the story's own handlers never see them (listeners on its window and document, where
 *   page tools listen, still do), and the cursor stays the arrow;
 * - sends the wheel on to the frame's `<iframe>` element, so the page around it pans, zooms or
 *   scrolls as it did when the iframe took no pointer events (a zoom wheel already went there, from
 *   `forwardZoomWheel` in `zoom-wheel.ts`; it is not sent twice);
 * - marks the iframe `data-story-frame-open`, so the page lets it take the pointer (the canvas
 *   turns pointer events off for paused iframes without it). While a story is dragged from the
 *   sidebar the canvas turns them off for every iframe (`STORY_DRAG_EVENT`), so drops land on it.
 * Storybook's freezer still blocks story input. The canvas listens for hand gestures
 * on the frame window before the freezer (see canvas/frame-input.ts).
 */

import { framePointInPage } from './zoom-wheel';

const FREEZE_STYLE_ID = 'storybook-freeze-after-finished';
const STYLE_ID = 'colab-paused-frame';
/** On a paused frame's iframe while it takes the pointer. */
export const OPEN_ATTRIBUTE = 'data-story-frame-open';

/** Events a paused story must not react to, stopped at its `<body>` on the way in. */
const STILL_EVENTS = [
  'pointerover',
  'pointerout',
  'pointerenter',
  'pointerleave',
  'pointermove',
  'mouseover',
  'mouseout',
  'mouseenter',
  'mouseleave',
  'mousemove',
  'focusin',
  'focusout',
  'dragstart',
] as const;

/**
 * Opens a paused frame to element pickers once its story is frozen (see above). Returns a function
 * that undoes the listeners (the frame's document goes away with its iframe anyway).
 */
export function openPausedFrame(iframe: HTMLIFrameElement, doc: Document): () => void {
  const win = doc.defaultView;
  const page = iframe.ownerDocument.defaultView;
  if (!win || !page) return () => {};
  const cleanups: (() => void)[] = [];

  const stop = (event: Event) => event.stopPropagation();

  const onWheel = (event: WheelEvent) => {
    // A zoom wheel the page already took (`forwardZoomWheel`, which every frame has) is not sent twice.
    if (event.defaultPrevented) return;
    event.preventDefault();
    const at = framePointInPage(iframe, event.clientX, event.clientY);
    const forwarded = new page.WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      composed: true,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaZ: event.deltaZ,
      deltaMode: event.deltaMode,
      clientX: at.x,
      clientY: at.y,
      screenX: event.screenX,
      screenY: event.screenY,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
    });
    // A page that does nothing with it (no canvas around the frame) scrolls, as it would have.
    if (iframe.dispatchEvent(forwarded)) page.scrollBy(event.deltaX, event.deltaY);
  };

  const open = () => {
    const body = doc.body;
    if (!body) return;
    body.removeAttribute('inert');
    // Storybook syncs `inert` from the manager; a paused story stays open to hit testing.
    const inert = new win.MutationObserver(() => {
      if (body.hasAttribute('inert')) body.removeAttribute('inert');
    });
    inert.observe(body, { attributes: true, attributeFilter: ['inert'] });
    cleanups.push(() => inert.disconnect());

    for (const name of STILL_EVENTS) body.addEventListener(name, stop, { capture: true });
    cleanups.push(() => STILL_EVENTS.forEach((name) => body.removeEventListener(name, stop, { capture: true })));

    win.addEventListener('wheel', onWheel, { capture: true, passive: false });
    cleanups.push(() => win.removeEventListener('wheel', onWheel, { capture: true }));

    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = 'html, html * { cursor: default !important; }';
      doc.head.appendChild(style);
    }
    iframe.setAttribute(OPEN_ATTRIBUTE, '');
  };

  if (doc.getElementById(FREEZE_STYLE_ID)) open();
  else {
    const frozen = new win.MutationObserver(() => {
      if (!doc.getElementById(FREEZE_STYLE_ID)) return;
      frozen.disconnect();
      open();
    });
    frozen.observe(doc.documentElement, { childList: true, subtree: true });
    cleanups.push(() => frozen.disconnect());
  }

  return () => cleanups.splice(0).forEach((cleanup) => cleanup());
}
