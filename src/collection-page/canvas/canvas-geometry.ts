/**
 * Geometry of the canvas view. Pure, so the view, its keyboard handling and the tests share one
 * definition.
 *
 * World coordinates are the collection file's positions: CSS px at 100% zoom. Screen coordinates are
 * CSS px from the canvas area's top-left corner.
 *
 *   screen = world * zoom + (x, y)
 */
import type { CollectionView, Position } from '../../collection-file';
import { MAX_VIEWPORT_WIDTH, MIN_VIEWPORT_WIDTH } from '../../collection-file';
import type { ViewportOption } from '../../viewports';

export interface Viewport {
  /** Screen position of the world origin. */
  x: number;
  y: number;
  zoom: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
/** The zoom buttons' levels: Storybook's own zoom levels, within the canvas's range. */
export const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4] as const;

/** Space between stories laid out automatically, and around them when zoomed to fit (world px). */
export const LAYOUT_GAP = 40;
/** Stories per row when laid out automatically. */
export const LAYOUT_COLUMNS = 4;
/** An automatic row also ends once it is this wide (world px), so wide stories do not make it huge. */
export const LAYOUT_MAX_ROW_WIDTH = 2400;

/** How far the arrow keys move a story (world px), and with Shift. */
export const NUDGE = 10;
export const NUDGE_LARGE = 50;
/** How far the arrow keys change a story's width (px), and with Shift. */
export const WIDTH_STEP = 10;
export const WIDTH_STEP_LARGE = 50;
/** A dragged width snaps to a viewport's width within this distance, in screen px at any zoom. */
export const SNAP_DISTANCE = 8;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function screenToWorld(view: Viewport, point: Point): Point {
  return { x: (point.x - view.x) / view.zoom, y: (point.y - view.y) / view.zoom };
}

export function worldToScreen(view: Viewport, point: Point): Point {
  return { x: point.x * view.zoom + view.x, y: point.y * view.zoom + view.y };
}

export function panBy(view: Viewport, dx: number, dy: number): Viewport {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

/** Zooms to `zoom` (clamped) keeping the world point under the screen point `anchor` in place. */
export function zoomAt(view: Viewport, anchor: Point, zoom: number): Viewport {
  const next = clampZoom(zoom);
  const world = screenToWorld(view, anchor);
  return { zoom: next, x: anchor.x - world.x * next, y: anchor.y - world.y * next };
}

/** How much one wheel event zooms. `deltaY` is in px; a trackpad pinch arrives as ctrl+wheel. */
export function wheelZoomFactor(deltaY: number): number {
  // Clamped, so one notch of a coarse mouse wheel does not jump several steps.
  const delta = Math.max(-50, Math.min(50, deltaY));
  return Math.exp(-delta / 100);
}

/** A WheelEvent delta in px (`deltaMode` 1 = lines, 2 = pages). */
export function wheelDeltaToPixels(delta: number, deltaMode: number, pageSize = 800): number {
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * pageSize;
  return delta;
}

/** The next zoom level in a direction from the current (possibly in-between) zoom. */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const epsilon = 1e-6;
  if (direction > 0) return ZOOM_STEPS.find((step) => step > zoom + epsilon) ?? MAX_ZOOM;
  return [...ZOOM_STEPS].reverse().find((step) => step < zoom - epsilon) ?? MIN_ZOOM;
}

/** The bounding box of some rects, or `undefined` for none. */
export function boundsOf(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.width);
    bottom = Math.max(bottom, rect.y + rect.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * A viewport that shows `bounds` in a screen of `size` with `padding` around it, never zoomed in past
 * `maxZoom` (so one small story is not blown up): centred sideways, from the top. From the top
 * because stories grow downwards as they load (a frame is measured once its story renders), so the
 * top edge is the one that stays put.
 */
export function fitViewport(
  bounds: Rect,
  size: Size,
  { padding = LAYOUT_GAP, maxZoom = 1 }: { padding?: number; maxZoom?: number } = {},
): Viewport {
  const availableWidth = Math.max(1, size.width - padding * 2);
  const availableHeight = Math.max(1, size.height - padding * 2);
  const zoom = clampZoom(
    Math.min(maxZoom, availableWidth / Math.max(1, bounds.width), availableHeight / Math.max(1, bounds.height)),
  );
  return {
    zoom,
    x: (size.width - bounds.width * zoom) / 2 - bounds.x * zoom,
    y: padding - bounds.y * zoom,
  };
}

/**
 * A viewport that brings one world rect (a story) into view with `padding` around it: centred both
 * ways, never zoomed in past `maxZoom`, zoomed out to fit one larger than the screen. One still too
 * tall at the smallest zoom shows from its top.
 */
export function focusViewport(
  rect: Rect,
  size: Size,
  { padding = LAYOUT_GAP, maxZoom = 1 }: { padding?: number; maxZoom?: number } = {},
): Viewport {
  const availableWidth = Math.max(1, size.width - padding * 2);
  const availableHeight = Math.max(1, size.height - padding * 2);
  const zoom = clampZoom(
    Math.min(maxZoom, availableWidth / Math.max(1, rect.width), availableHeight / Math.max(1, rect.height)),
  );
  const height = rect.height * zoom;
  return {
    zoom,
    x: (size.width - rect.width * zoom) / 2 - rect.x * zoom,
    y: (height > availableHeight ? padding : (size.height - height) / 2) - rect.y * zoom,
  };
}

/** Centre the pin with its element when they fit. A page-sized target must not shrink the pin. */
export function focusPinViewport(pin: Rect, element: Rect, area: Size, currentZoom: number): Viewport {
  const zoom = Math.max(1, currentZoom);
  const center = (start: number, length: number, target: number, span: number, available: number) => {
    const low = Math.min(start, target);
    const high = Math.max(start + length, target + span);
    return (high - low) * zoom <= available - 2 * LAYOUT_GAP ? (low + high) / 2 : start + length / 2;
  };
  const x = center(pin.x, pin.width, element.x, element.width, area.width);
  const y = center(pin.y, pin.height, element.y, element.height, area.height);
  return focusViewport({ x, y, width: 0, height: 0 }, area, { maxZoom: zoom, padding: 0 });
}

/**
 * The view part `t` (0 to 1) of the way from one view to another in a screen of `size`: the world
 * point at the screen's middle moves in a straight line and the zoom changes evenly in scale (so
 * zooming in from 25% to 100% looks as fast at the start as at the end).
 */
export function tweenViewport(from: Viewport, to: Viewport, size: Size, t: number): Viewport {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const middle = { x: size.width / 2, y: size.height / 2 };
  const a = screenToWorld(from, middle);
  const b = screenToWorld(to, middle);
  const zoom = Math.exp(Math.log(from.zoom) + (Math.log(to.zoom) - Math.log(from.zoom)) * t);
  const centre = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  return { zoom, x: middle.x - centre.x * zoom, y: middle.y - centre.y * zoom };
}

/** World distance between the background's dots at 100% zoom. */
export const GRID_STEP = 24;
/** Zoomed out, the dots thin out (every 2nd, 4th, … world dot) so they stay at least this far apart (screen px). */
export const GRID_MIN_SPACING = 12;

/** The background dot grid for a view: tile size and offset (screen px), so it pans and zooms with the stories. */
export interface DotGrid {
  size: number;
  x: number;
  y: number;
}

export function dotGrid(view: Viewport): DotGrid {
  let size = GRID_STEP * view.zoom;
  while (size < GRID_MIN_SPACING) size *= 2;
  // Each tile has its dot in the middle; shift by half a tile so a dot sits on every world grid point.
  const offset = (origin: number) => (((origin % size) + size) % size) - size / 2;
  return { size, x: offset(view.x), y: offset(view.y) };
}

/** The view with nothing on it yet: 100%, the origin a gap in from the top-left corner. */
export const START_VIEWPORT: Viewport = { x: LAYOUT_GAP, y: LAYOUT_GAP, zoom: 1 };

export function isViewport(value: unknown): value is Viewport {
  if (!value || typeof value !== 'object') return false;
  const { x, y, zoom } = value as Record<string, unknown>;
  return (
    typeof x === 'number' &&
    typeof y === 'number' &&
    typeof zoom === 'number' &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    zoom >= MIN_ZOOM &&
    zoom <= MAX_ZOOM
  );
}

/** Where a collection's pan and zoom are kept for the browser tab (never in the file). */
export function viewportStorageKey(collectionId: string): string {
  return `addon-colab/canvas-viewport/${collectionId}`;
}

export function parseStoredViewport(text: string | null | undefined): Viewport | undefined {
  if (!text) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return isViewport(value) ? { x: value.x, y: value.y, zoom: value.zoom } : undefined;
  } catch {
    return undefined;
  }
}

/** A story as the layout sees it: its stored position (if any) and its frame's size. */
export interface LayoutItem {
  id: string;
  position?: Position;
  size: Size;
}

/**
 * Positions for the stories without one: laid out in `arrangement` (`arrangePositions`; the grid's
 * wrapping rows by default), in list order, below every placed story (from the origin when none is
 * placed), so they never overlap a placed story or each other. Stories added later go at the end, so
 * earlier ones keep their spots.
 */
export function autoPositions(items: readonly LayoutItem[], arrangement: Arrangement = 'grid'): Map<string, Position> {
  const placed = boundsOf(items.flatMap((item) => (item.position ? [{ ...item.position, ...item.size }] : [])));
  const origin = placed ? { x: placed.x, y: placed.y + placed.height + LAYOUT_GAP * 2 } : { x: 0, y: 0 };
  return arrangePositions(
    items.filter((item) => !item.position),
    arrangement,
    { origin },
  );
}

/**
 * How Arrange lays the stories out on the canvas: the file's other views, at full size. A file saved
 * with the `canvas` view lays its unplaced stories out as a grid (`arrangementOf`).
 */
export type Arrangement = Exclude<CollectionView, 'canvas'>;

export function arrangementOf(view: CollectionView): Arrangement {
  return view === 'canvas' ? 'grid' : view;
}

/** A story as an arrangement sees it. `size` is absent until its frame has been measured. */
export interface ArrangeItem {
  id: string;
  size?: Size;
}

/** The size assumed for a story that has not been measured yet: a default-width frame, header and empty body. */
export const UNMEASURED_SIZE: Size = { width: 400, height: 200 };

/**
 * Positions for every story in an arrangement, in list order, `LAYOUT_GAP` apart, from `origin`:
 * - `grid`: wrapping rows, as the automatic layout (`autoPositions`) lays them out;
 * - `rows`: one story per row, left edges aligned;
 * - `columns`: side by side, tops aligned.
 * A story without a (usable) size takes `fallback`'s, so stories never overlap whatever their sizes.
 */
export function arrangePositions(
  items: readonly ArrangeItem[],
  arrangement: Arrangement,
  { origin = { x: 0, y: 0 }, fallback = UNMEASURED_SIZE }: { origin?: Point; fallback?: Size } = {},
): Map<string, Position> {
  const sized = items.map((item) => ({ id: item.id, size: usableSize(item.size, fallback) }));
  if (arrangement === 'grid') return gridPositions(sized, origin);
  const result = new Map<string, Position>();
  let offset = 0;
  for (const item of sized) {
    const point =
      arrangement === 'rows' ? { x: origin.x, y: origin.y + offset } : { x: origin.x + offset, y: origin.y };
    result.set(item.id, roundPosition(point));
    offset += (arrangement === 'rows' ? item.size.height : item.size.width) + LAYOUT_GAP;
  }
  return result;
}

function usableSize(size: Size | undefined, fallback: Size): Size {
  const pick = (value: number | undefined, otherwise: number) =>
    value !== undefined && Number.isFinite(value) && value > 0 ? value : otherwise;
  return { width: pick(size?.width, fallback.width), height: pick(size?.height, fallback.height) };
}

/** Wrapping rows of at most `LAYOUT_COLUMNS` stories, about `LAYOUT_MAX_ROW_WIDTH` wide, each as tall as its tallest. */
function gridPositions(items: readonly { id: string; size: Size }[], origin: Point): Map<string, Position> {
  let x = origin.x;
  let y = origin.y;
  let count = 0;
  let rowHeight = 0;
  const result = new Map<string, Position>();
  for (const item of items) {
    const width = item.size.width;
    if (count > 0 && (count >= LAYOUT_COLUMNS || x - origin.x + width > LAYOUT_MAX_ROW_WIDTH)) {
      y += rowHeight + LAYOUT_GAP;
      x = origin.x;
      count = 0;
      rowHeight = 0;
    }
    result.set(item.id, { x: Math.round(x), y: Math.round(y) });
    x += width + LAYOUT_GAP;
    rowHeight = Math.max(rowHeight, item.size.height);
    count += 1;
  }
  return result;
}

/**
 * Ids in reading order: top to bottom, then left to right. Stories whose tops are within `band` px of
 * the first story of a row count as one row, so a slightly lower neighbour still reads after the one
 * on its left.
 */
export function readingOrder(boxes: readonly { id: string; x: number; y: number }[], band = LAYOUT_GAP): string[] {
  const sorted = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: { top: number; boxes: typeof sorted }[] = [];
  for (const box of sorted) {
    const row = rows.at(-1);
    if (row && box.y - row.top <= band) row.boxes.push(box);
    else rows.push({ top: box.y, boxes: [box] });
  }
  return rows.flatMap((row) => row.boxes.sort((a, b) => a.x - b.x).map((box) => box.id));
}

/** How far an arrow key moves a story, or undefined for other keys. */
export function nudgeFor(key: string, large: boolean): Point | undefined {
  const step = large ? NUDGE_LARGE : NUDGE;
  switch (key) {
    case 'ArrowLeft':
      return { x: -step, y: 0 };
    case 'ArrowRight':
      return { x: step, y: 0 };
    case 'ArrowUp':
      return { x: 0, y: -step };
    case 'ArrowDown':
      return { x: 0, y: step };
    default:
      return undefined;
  }
}

/** A position in whole px, as the file stores it. */
export function roundPosition(point: Point): Position {
  return { x: Math.round(point.x), y: Math.round(point.y) };
}

export function clampWidth(width: number): number {
  return Math.min(MAX_VIEWPORT_WIDTH, Math.max(MIN_VIEWPORT_WIDTH, Math.round(width)));
}

/** A dragged width: snapped to a viewport's width when it is close (in screen px), with that viewport. */
export interface SnappedWidth {
  width: number;
  /** The viewport it snapped to. */
  option?: ViewportOption;
}

/**
 * The width a drag of the width handle gives: `raw` clamped to the allowed range and, unless `free`
 * (Alt held), snapped to the nearest viewport whose width is within `SNAP_DISTANCE` screen px of it
 * at `zoom`.
 */
export function snapWidth(
  raw: number,
  { zoom, options, free = false }: { zoom: number; options: readonly ViewportOption[]; free?: boolean },
): SnappedWidth {
  const width = clampWidth(raw);
  if (free) return { width };
  let best: ViewportOption | undefined;
  for (const option of options) {
    const distance = Math.abs(option.width - raw) * zoom;
    if (distance > SNAP_DISTANCE) continue;
    if (!best || distance < Math.abs(best.width - raw) * zoom) best = option;
  }
  return best ? { width: best.width, option: best } : { width };
}

/**
 * The viewport with the next larger (`1`) or smaller (`-1`) width than `width`, for the width handle's
 * Page Up and Page Down. Undefined past the last one.
 */
export function nextViewportWidth(
  width: number,
  direction: 1 | -1,
  options: readonly ViewportOption[],
): ViewportOption | undefined {
  const sorted = [...options].sort((a, b) => a.width - b.width);
  return direction > 0
    ? sorted.find((option) => option.width > width)
    : sorted.reverse().find((option) => option.width < width);
}

/** How far an arrow key changes the width, or undefined for other keys. */
export function widthStepFor(key: string, large: boolean): number | undefined {
  const step = large ? WIDTH_STEP_LARGE : WIDTH_STEP;
  if (key === 'ArrowRight' || key === 'ArrowUp') return step;
  if (key === 'ArrowLeft' || key === 'ArrowDown') return -step;
  return undefined;
}
