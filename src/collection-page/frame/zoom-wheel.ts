/**
 * Cmd/Ctrl+wheel inside a story's iframe, handed to the page around it.
 *
 * A live story takes the pointer, so its iframe gets the wheel, and the page around it (e.g. the
 * canvas, which zooms on Cmd/Ctrl+wheel and on a trackpad pinch, which arrives as Ctrl+wheel) never
 * sees it. The story's document is same-origin, so a listener there re-dispatches a zoom wheel on the
 * iframe element, at the same point in the page's coordinates. Only when the page used it (prevented
 * its default) is the story's own wheel prevented, so elsewhere the browser's zoom works as before.
 * Plain wheels in a live canvas stay with real scroll regions and custom wheel handlers.
 */

/** The parts of an iframe element the mapping reads. */
interface FrameBox {
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  clientLeft: number;
  clientTop: number;
  clientWidth: number;
  clientHeight: number;
}

/**
 * Where a point in the iframe's viewport (`x`, `y`, its document's client px) is in the page around
 * it, through the iframe's border and any scale (a zoomed canvas, a fitted thumbnail).
 */
export function framePointInPage(frame: FrameBox, x: number, y: number): { x: number; y: number } {
  const box = frame.getBoundingClientRect();
  const outerWidth = frame.clientWidth + 2 * frame.clientLeft;
  const outerHeight = frame.clientHeight + 2 * frame.clientTop;
  const scaleX = outerWidth > 0 ? box.width / outerWidth : 1;
  const scaleY = outerHeight > 0 ? box.height / outerHeight : 1;
  return {
    x: box.left + (frame.clientLeft + x) * scaleX,
    y: box.top + (frame.clientTop + y) * scaleY,
  };
}

/** Whether a wheel asks to zoom: Ctrl (and a trackpad pinch) or Cmd held. */
export const isZoomWheel = (event: Pick<WheelEvent, 'ctrlKey' | 'metaKey'>) => event.ctrlKey || event.metaKey;

// Leave scrolling inside the Live story when it has a scroll surface
// on the intended axis. This includes fixed-height frames and nested lists.
function storyScrolls(event: WheelEvent, doc: Document) {
  const win = doc.defaultView;
  if (!win) return true;
  const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey;
  for (const node of event.composedPath()) {
    if (!(node instanceof win.Element)) continue;
    if (node.matches('input, textarea, select, [contenteditable], [role="slider"]')) return true;
    const overflows = horizontal ? node.scrollWidth > node.clientWidth + 1 : node.scrollHeight > node.clientHeight + 1;
    if (!overflows) continue;
    const style = win.getComputedStyle(node);
    const overflow = horizontal ? style.overflowX : style.overflowY;
    if (/^(auto|scroll|overlay)$/.test(overflow) || (node === doc.scrollingElement && overflow === 'visible'))
      return true;
  }
  return false;
}

/**
 * Listens for zoom wheels in `iframe`'s current document and forwards them to the iframe element.
 * Returns the cleanup. Does nothing when the document cannot be reached (cross-origin).
 */
export function forwardZoomWheel(iframe: HTMLIFrameElement, pan = false): () => void {
  let view: Window | null = null;
  try {
    view = iframe.contentWindow;
    // Reading the document throws when it is cross-origin.
    void view?.document;
  } catch {
    return () => {};
  }
  const outer = iframe.ownerDocument.defaultView;
  if (!view || !outer) return () => {};

  const target = view;
  const onWheel = (event: WheelEvent) => {
    if (event.defaultPrevented) return;
    const at = framePointInPage(iframe, event.clientX, event.clientY);
    const forwarded = new outer.WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: at.x,
      clientY: at.y,
      screenX: event.screenX,
      screenY: event.screenY,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaZ: event.deltaZ,
      deltaMode: event.deltaMode,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
    });
    if (!iframe.dispatchEvent(forwarded)) event.preventDefault();
  };
  // Capturing on the window, so a story that stops the wheel's propagation still zooms the page.
  const zoom = (event: WheelEvent) => {
    if (isZoomWheel(event)) onWheel(event);
  };
  const scroll = (event: WheelEvent) => {
    if (!event.defaultPrevented && !isZoomWheel(event) && !storyScrolls(event, target.document)) onWheel(event);
  };
  view.addEventListener('wheel', zoom, { capture: true, passive: false });
  if (pan) view.addEventListener('wheel', scroll, { passive: false });
  return () => {
    target.removeEventListener('wheel', zoom, { capture: true });
    if (pan) target.removeEventListener('wheel', scroll);
  };
}
