/**
 * Geometry between the collection page and the story inside a story frame. Pure, so it runs in Node
 * tests; `story-dom.ts` feeds it rects measured in the browser.
 *
 * A story renders in a same-origin iframe laid out at the story's width (its viewport, or the
 * view's size). Grid scales the iframe down with a CSS transform and centres it in its card; Rows and
 * Columns draw it at 1. The story can also scroll inside its iframe (a fixed-height grid card, or a
 * story taller than its frame). Three coordinate spaces meet here:
 * - **page**: client pixels of the collection page (pointer events, `getBoundingClientRect` there);
 * - **story**: client pixels inside the iframe (`elementFromPoint`, `getBoundingClientRect` there),
 *   which already allow for the story's own scroll position;
 * - **layer**: pixels from the top-left of the frame body, where pins and the hover box are drawn.
 *
 * The iframe's page rect is its transformed box, so `scale` is its drawn width over its layout width,
 * and the iframe's top-left in the page is the story's (0, 0). This holds at any grid scale, any
 * viewport or width, and under browser zoom, because every value is measured, none assumed.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Storybook's minimum touch target (`code/core/src/highlight/constants.ts`), the size of a pin. */
export const PIN_SIZE = 28;

/** The drawn scale of a story iframe: its page width over its layout width (1 when unknown). */
export function frameScale(iframeRect: Pick<Rect, 'width'>, layoutWidth: number): number {
  return layoutWidth > 0 && iframeRect.width > 0 ? iframeRect.width / layoutWidth : 1;
}

/** A page point in the story's client pixels. */
export function pageToStory(point: Point, iframeRect: Pick<Rect, 'left' | 'top'>, scale: number): Point {
  return { x: (point.x - iframeRect.left) / scale, y: (point.y - iframeRect.top) / scale };
}

/**
 * A rect measured inside the story (its client pixels), in layer pixels. `layerScale` is the layer's
 * own drawn scale (its page width over its layout width): 1 except on the Canvas view, where the
 * whole card, layer included, is drawn at the canvas zoom, so page pixels are divided by it.
 */
export function storyRectToLayer(
  rect: Rect,
  iframeRect: Pick<Rect, 'left' | 'top'>,
  layerRect: Pick<Rect, 'left' | 'top'>,
  scale: number,
  layerScale = 1,
): Rect {
  return {
    left: (iframeRect.left - layerRect.left + rect.left * scale) / layerScale,
    top: (iframeRect.top - layerRect.top + rect.top * scale) / layerScale,
    width: (rect.width * scale) / layerScale,
    height: (rect.height * scale) / layerScale,
  };
}

/**
 * Where a pin goes on the layer and how it is drawn. The pin is a speech bubble whose bottom-left
 * corner is the anchored point; it is kept inside the layer (so it never covers the frame's header or
 * spills into the next card), and `clamped` says it had to move. `hidden` is true when the point is
 * outside the visible story (scrolled away inside the frame), so the pin is drawn at the nearest
 * edge, dimmed.
 */
interface PinBox {
  left: number;
  top: number;
  clamped: boolean;
  hidden: boolean;
}

export function pinBox(
  point: Point,
  layer: { width: number; height: number },
  size = PIN_SIZE,
  /**
   * The pinned element's rect on the layer. When keeping the pin inside the layer would put it over
   * its element (an element at the frame's top edge), the pin goes below the element's bottom-right
   * corner instead, if it fits there. Never beside it: that would point at a neighbour.
   */
  avoid?: Rect,
): PinBox {
  const hidden = point.x < 0 || point.y < 0 || point.x > layer.width || point.y > layer.height;
  const wantedLeft = point.x;
  const wantedTop = point.y - size;
  const inside = (left: number, top: number) => ({
    left: Math.min(Math.max(0, left), Math.max(0, layer.width - size)),
    top: Math.min(Math.max(0, top), Math.max(0, layer.height - size)),
  });
  let { left, top } = inside(wantedLeft, wantedTop);
  const clamped = left !== wantedLeft || top !== wantedTop;
  const covers = (box: { left: number; top: number }) =>
    !!avoid &&
    box.left < avoid.left + avoid.width &&
    box.left + size > avoid.left &&
    box.top < avoid.top + avoid.height &&
    box.top + size > avoid.top;
  if (clamped && !hidden && avoid && covers({ left, top })) {
    const below = inside(avoid.left + avoid.width - size, avoid.top + avoid.height);
    if (!covers(below)) ({ left, top } = below);
  }
  return { left, top, clamped, hidden };
}

/** Preserve the delivered press, including subpixel coordinates at fractional canvas zoom. */
export function elementOffset(point: Point, scroll: Point, rect: Rect) {
  const u = (point.x - rect.left) / rect.width;
  const v = (point.y - rect.top) / rect.height;
  if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) return undefined;
  return { u, v, ...storyOffset(point, scroll) };
}

/** Older and selector-only anchors have no pointer sample and keep their corner. */
export function elementPinPoint(layerRect: Rect, point?: { u: number; v: number }): Point {
  if (point) return { x: layerRect.left + point.u * layerRect.width, y: layerRect.top + point.v * layerRect.height };
  return { x: layerRect.left + layerRect.width, y: layerRect.top };
}

/**
 * A whole-story pin's point on the layer. Its anchor stores where the story was pressed in the
 * story's document pixels (client pixels plus the story's scroll), so it stays on the same spot of
 * the story at any scale and scroll position; without an offset the pin sits at the top-left corner.
 */
export function storyPinPoint(
  offset: { x?: number; y?: number },
  scroll: Point,
  iframeRect: Pick<Rect, 'left' | 'top'>,
  layerRect: Pick<Rect, 'left' | 'top'>,
  scale: number,
  layerScale = 1,
): Point {
  if (offset.x === undefined || offset.y === undefined) return { x: 0, y: PIN_SIZE };
  return {
    x: (iframeRect.left - layerRect.left + (offset.x - scroll.x) * scale) / layerScale,
    y: (iframeRect.top - layerRect.top + (offset.y - scroll.y) * scale) / layerScale,
  };
}

/** The story-document offset of a press at a story client point (what a story anchor stores). */
export function storyOffset(storyPoint: Point, scroll: Point): Point {
  return { x: Math.max(0, storyPoint.x + scroll.x), y: Math.max(0, storyPoint.y + scroll.y) };
}

/**
 * Pins that land on the same spot (several threads on one element, detached pins on the corner)
 * fan out to the right by this much each, still showing most of themselves.
 */
export const STACK_STEP = 22;

/**
 * How far to scroll along one axis so that a target (`start`, `size`, in the scroller's client
 * pixels, like `view`) is in view with `margin` around it, moving as little as possible: 0 when it
 * already is; its start when it is larger than the view.
 */
export function nearestScroll(
  view: { start: number; size: number },
  target: { start: number; size: number },
  margin = 0,
): number {
  const viewStart = view.start + margin;
  const viewEnd = view.start + view.size - margin;
  const end = target.start + target.size;
  if (target.start >= viewStart && end <= viewEnd) return 0;
  if (target.size > viewEnd - viewStart || target.start < viewStart) return target.start - viewStart;
  return end - viewEnd;
}

/**
 * The event `scrollIntoScroller` sends instead of scrolling to a scroller marked `data-colab-pan` (the
 * canvas view, which pans rather than scrolls). `dx`/`dy` are how far it would have scrolled.
 */
export const PAN_EVENT = 'colab-pan-by';
/**
 * Sent (bubbling) by the canvas whenever it pans or zooms. A pan is a CSS transform, not a scroll, so
 * whatever follows an element on the canvas (a popover next to its pin) listens for this too.
 */
export const CANVAS_MOVED_EVENT = 'colab-canvas-moved';
export interface PanEventDetail {
  dx: number;
  dy: number;
}

/**
 * Scrolls `scroller` (only it, not its ancestors) so that `target`'s client rect is in view. A
 * scroller marked `data-colab-pan` is told how far instead (`PAN_EVENT`), and pans.
 */
export function scrollIntoScroller(scroller: Element, target: Rect, margin = 0): void {
  const box = scroller.getBoundingClientRect();
  const isRoot = scroller === scroller.ownerDocument.scrollingElement;
  const view = isRoot
    ? { left: 0, top: 0, width: scroller.clientWidth, height: scroller.clientHeight }
    : {
        left: box.left + scroller.clientLeft,
        top: box.top + scroller.clientTop,
        width: scroller.clientWidth,
        height: scroller.clientHeight,
      };
  const dx = nearestScroll({ start: view.left, size: view.width }, { start: target.left, size: target.width }, margin);
  const dy = nearestScroll({ start: view.top, size: view.height }, { start: target.top, size: target.height }, margin);
  if (!dx && !dy) return;
  if (scroller.hasAttribute('data-colab-pan')) {
    scroller.dispatchEvent(new CustomEvent<PanEventDetail>(PAN_EVENT, { detail: { dx, dy } }));
    return;
  }
  scroller.scrollBy({ left: dx, top: dy, behavior: 'instant' });
}

/** What decides whether a box can scroll: its scroll metrics and its computed overflow. */
export interface ScrollBox {
  scrollTop: number;
  scrollLeft: number;
  scrollHeight: number;
  scrollWidth: number;
  clientHeight: number;
  clientWidth: number;
  overflowX: string;
  overflowY: string;
}

const SCROLLS = new Set(['auto', 'scroll', 'overlay']);

/**
 * Whether a wheel of (`dx`, `dy`) can move `box`: along an axis it scrolls on (overflow auto/scroll;
 * any but hidden/clip for the document's scroller, `root`), it has room left in that direction.
 */
export function canScrollBy(box: ScrollBox, dx: number, dy: number, root = false): boolean {
  const scrolls = (overflow: string) => (root ? overflow !== 'hidden' && overflow !== 'clip' : SCROLLS.has(overflow));
  const vertical =
    scrolls(box.overflowY) &&
    ((dy > 0 && box.scrollTop + box.clientHeight < box.scrollHeight - 1) || (dy < 0 && box.scrollTop > 0));
  const horizontal =
    scrolls(box.overflowX) &&
    ((dx > 0 && box.scrollLeft + box.clientWidth < box.scrollWidth - 1) || (dx < 0 && box.scrollLeft > 0));
  return vertical || horizontal;
}

/** Whether a box with this computed overflow clips what is inside it (so can hide an element). */
export function clipsContent(overflowX: string, overflowY: string): boolean {
  const clips = (overflow: string) => overflow !== '' && overflow !== 'visible';
  return clips(overflowX) || clips(overflowY);
}

/** The overlap of two rects (zero-sized when they do not overlap). */
export function intersectRects(a: Rect, b: Rect): Rect {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  return { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * A pin point and the visible area of its element's scroll boxes: inside it, the point as it is;
 * outside it (the element is scrolled away inside a box in the story), the nearest point on its
 * edge, `hidden`.
 */
export function clipPinPoint(point: Point, clip: Rect | null): { point: Point; hidden: boolean } {
  if (!clip) return { point, hidden: false };
  const right = clip.left + clip.width;
  const bottom = clip.top + clip.height;
  const inside = point.x >= clip.left && point.x <= right && point.y >= clip.top && point.y <= bottom;
  if (inside) return { point, hidden: false };
  return {
    point: { x: Math.min(Math.max(point.x, clip.left), right), y: Math.min(Math.max(point.y, clip.top), bottom) },
    hidden: true,
  };
}
