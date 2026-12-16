import { describe, expect, it } from 'vitest';

import { DEFAULT_VIEWPORT_OPTIONS } from '../../viewports';
import {
  LAYOUT_GAP,
  MAX_ZOOM,
  MIN_ZOOM,
  UNMEASURED_SIZE,
  arrangePositions,
  arrangementOf,
  autoPositions,
  boundsOf,
  GRID_MIN_SPACING,
  GRID_STEP,
  clampWidth,
  dotGrid,
  fitViewport,
  focusPinViewport,
  focusViewport,
  nextViewportWidth,
  nudgeFor,
  parseStoredViewport,
  readingOrder,
  screenToWorld,
  snapWidth,
  stepZoom,
  tweenViewport,
  wheelZoomFactor,
  widthStepFor,
  worldToScreen,
  zoomAt,
} from './canvas-geometry';

const size = (width: number, height: number) => ({ width, height });

describe('viewport maths', () => {
  it('centres a far-down comment with its heading, preserving a closer zoom on a huge target', () => {
    const pin = { x: 700, y: 8000, width: 24, height: 24 };
    const area = size(900, 600);
    const heading = { x: 300, y: 8024, width: 400, height: 80 };
    const view = focusPinViewport(pin, heading, area, 0.1);
    expect(view.zoom).toBe(1);
    expect(screenToWorld(view, { x: 450, y: 300 })).toEqual({ x: 512, y: 8052 });
    const close = focusPinViewport(pin, { x: 0, y: 8024, width: 700, height: 10000 }, area, 2);
    expect(close.zoom).toBe(2);
    expect(screenToWorld(close, { x: 450, y: 300 })).toEqual({ x: 712, y: 8012 });
  });

  it('converts between screen and world', () => {
    const view = { x: 100, y: 50, zoom: 2 };
    expect(worldToScreen(view, { x: 10, y: 20 })).toEqual({ x: 120, y: 90 });
    expect(screenToWorld(view, { x: 120, y: 90 })).toEqual({ x: 10, y: 20 });
  });

  it('zooms around a point, keeping it in place, within the limits', () => {
    const view = { x: 0, y: 0, zoom: 1 };
    const next = zoomAt(view, { x: 200, y: 100 }, 2);
    expect(screenToWorld(next, { x: 200, y: 100 })).toEqual({ x: 200, y: 100 });
    expect(zoomAt(view, { x: 0, y: 0 }, 100).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(view, { x: 0, y: 0 }, 0.001).zoom).toBe(MIN_ZOOM);
  });

  it('steps through the zoom levels from any zoom', () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.8, -1)).toBe(0.75);
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });

  it('zooms in for a pinch out (negative delta) and caps a coarse wheel notch', () => {
    expect(wheelZoomFactor(-10)).toBeGreaterThan(1);
    expect(wheelZoomFactor(1000)).toBeCloseTo(wheelZoomFactor(50));
  });

  it('fits bounds, centred sideways and from the top, never past 100%', () => {
    const fitted = fitViewport({ x: 0, y: 0, width: 2000, height: 1000 }, size(1080, 580));
    expect(fitted.zoom).toBe(0.5);
    expect(worldToScreen(fitted, { x: 1000, y: 0 })).toEqual({ x: 540, y: LAYOUT_GAP });
    expect(fitViewport({ x: 0, y: 0, width: 100, height: 100 }, size(1000, 1000)).zoom).toBe(1);
  });

  it('focuses a rect: centred both ways, never past 100%, zoomed out to fit one larger than the view', () => {
    const small = focusViewport({ x: 500, y: 300, width: 200, height: 100 }, size(1000, 600));
    expect(small.zoom).toBe(1);
    expect(worldToScreen(small, { x: 600, y: 350 })).toEqual({ x: 500, y: 300 });
    const large = focusViewport({ x: 0, y: 0, width: 1840, height: 400 }, size(1000, 600));
    expect(large.zoom).toBe(0.5);
    expect(worldToScreen(large, { x: 0, y: 200 })).toEqual({ x: LAYOUT_GAP, y: 300 });
  });

  it('focuses a rect too tall even at the smallest zoom from its top', () => {
    const tall = focusViewport({ x: 0, y: 100, width: 100, height: 100_000 }, size(1000, 600));
    expect(tall.zoom).toBe(0.1);
    expect(worldToScreen(tall, { x: 0, y: 100 }).y).toBe(LAYOUT_GAP);
  });

  it('tweens between views from the first to the last, keeping zoom between them', () => {
    const from = { x: 0, y: 0, zoom: 0.25 };
    const to = { x: -400, y: -200, zoom: 1 };
    const area = size(800, 600);
    expect(tweenViewport(from, to, area, 0)).toEqual(from);
    expect(tweenViewport(from, to, area, 1)).toEqual(to);
    const middle = tweenViewport(from, to, area, 0.5);
    expect(middle.zoom).toBeCloseTo(0.5);
    // The world point at the middle of the area moves straight from one centre to the other.
    const centre = (view: typeof from) => screenToWorld(view, { x: 400, y: 300 });
    expect(centre(middle).x).toBeCloseTo((centre(from).x + centre(to).x) / 2);
    expect(centre(middle).y).toBeCloseTo((centre(from).y + centre(to).y) / 2);
  });

  it('reads back only a valid stored viewport', () => {
    expect(parseStoredViewport('{"x":1,"y":2,"zoom":0.5}')).toEqual({ x: 1, y: 2, zoom: 0.5 });
    expect(parseStoredViewport('{"x":1,"y":2,"zoom":99}')).toBeUndefined();
    expect(parseStoredViewport('nope')).toBeUndefined();
    expect(parseStoredViewport(null)).toBeUndefined();
  });
});

describe('autoPositions', () => {
  it('lays out unplaced stories in rows of four from the origin, each row as tall as its tallest', () => {
    const items = Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, size: size(480, i === 1 ? 300 : 200) }));
    const positions = autoPositions(items);
    expect(positions.get('i0')).toEqual({ x: 0, y: 0 });
    expect(positions.get('i1')).toEqual({ x: 480 + LAYOUT_GAP, y: 0 });
    expect(positions.get('i3')).toEqual({ x: 3 * (480 + LAYOUT_GAP), y: 0 });
    expect(positions.get('i4')).toEqual({ x: 0, y: 300 + LAYOUT_GAP });
  });

  it('puts them below the placed stories, never on them, and leaves placed ones alone', () => {
    const positions = autoPositions([
      { id: 'a', position: { x: -100, y: 50 }, size: size(400, 300) },
      { id: 'b', size: size(480, 200) },
      { id: 'c', position: { x: 600, y: 0 }, size: size(400, 500) },
      { id: 'd', size: size(480, 200) },
    ]);
    expect(positions.has('a')).toBe(false);
    expect(positions.get('b')).toEqual({ x: -100, y: 500 + 2 * LAYOUT_GAP });
    expect(positions.get('d')).toEqual({ x: -100 + 480 + LAYOUT_GAP, y: 500 + 2 * LAYOUT_GAP });
  });

  it('starts a new row when a row would get too wide', () => {
    const positions = autoPositions([
      { id: 'a', size: size(1280, 200) },
      { id: 'b', size: size(1280, 200) },
    ]);
    expect(positions.get('b')).toEqual({ x: 0, y: 200 + LAYOUT_GAP });
  });

  it('keeps earlier stories where they were when one is added at the end', () => {
    const items = [
      { id: 'a', size: size(480, 200) },
      { id: 'b', size: size(480, 200) },
    ];
    const before = autoPositions(items);
    const after = autoPositions([...items, { id: 'c', size: size(320, 600) }]);
    expect(after.get('a')).toEqual(before.get('a'));
    expect(after.get('b')).toEqual(before.get('b'));
  });

  it("lays them out in the collection's arrangement, below the placed stories", () => {
    const items = [
      { id: 'a', position: { x: 10, y: 0 }, size: size(400, 300) },
      { id: 'b', size: size(480, 200) },
      { id: 'c', size: size(480, 100) },
    ];
    const below = 300 + 2 * LAYOUT_GAP;
    expect(autoPositions(items, 'rows').get('c')).toEqual({ x: 10, y: below + 200 + LAYOUT_GAP });
    expect(autoPositions(items, 'columns').get('c')).toEqual({ x: 10 + 480 + LAYOUT_GAP, y: below });
  });
});

describe('arrangementOf', () => {
  it('is the view, and a grid for a file saved with the canvas view', () => {
    expect(arrangementOf('rows')).toBe('rows');
    expect(arrangementOf('columns')).toBe('columns');
    expect(arrangementOf('grid')).toBe('grid');
    expect(arrangementOf('canvas')).toBe('grid');
  });
});

describe('arrangePositions', () => {
  const mixed = [
    { id: 'a', size: size(400, 300) },
    { id: 'b', size: size(1280, 120) },
    { id: 'c', size: size(320, 640) },
    { id: 'd' },
    { id: 'e', size: size(800, 200) },
    { id: 'f', size: size(375, 500) },
  ];
  const sizeOf = (item: { size?: { width: number; height: number } }) => item.size ?? UNMEASURED_SIZE;
  const overlaps = (items: typeof mixed, positions: Map<string, { x: number; y: number }>) =>
    items.some((one, i) =>
      items.slice(i + 1).some((other) => {
        const p = positions.get(one.id)!;
        const q = positions.get(other.id)!;
        const s = sizeOf(one);
        const t = sizeOf(other);
        return p.x < q.x + t.width && q.x < p.x + s.width && p.y < q.y + t.height && q.y < p.y + s.height;
      }),
    );

  it.each(['grid', 'rows', 'columns'] as const)('%s: one story sits at the origin', (arrangement) => {
    expect([...arrangePositions([{ id: 'a', size: size(400, 300) }], arrangement)]).toEqual([['a', { x: 0, y: 0 }]]);
    expect(arrangePositions([], arrangement).size).toBe(0);
  });

  it.each(['grid', 'rows', 'columns'] as const)('%s: mixed sizes never overlap, in list order', (arrangement) => {
    const positions = arrangePositions(mixed, arrangement);
    expect([...positions.keys()]).toEqual(mixed.map((item) => item.id));
    expect(overlaps(mixed, positions)).toBe(false);
  });

  it('grid: wraps like the automatic layout', () => {
    const positions = arrangePositions(mixed, 'grid');
    expect(positions).toEqual(autoPositions(mixed.map((item) => ({ id: item.id, size: sizeOf(item) }))));
    expect(positions.get('b')).toEqual({ x: 400 + LAYOUT_GAP, y: 0 });
    expect(positions.get('c')).toEqual({ x: 400 + 1280 + 2 * LAYOUT_GAP, y: 0 });
    // The unmeasured d would make the row too wide, so it starts the next row, below the tallest (c).
    expect(positions.get('d')).toEqual({ x: 0, y: 640 + LAYOUT_GAP });
  });

  it('rows: one per row, left edges aligned, a gap below each', () => {
    const positions = arrangePositions(mixed, 'rows');
    expect(new Set(mixed.map((item) => positions.get(item.id)!.x))).toEqual(new Set([0]));
    expect(positions.get('b')!.y).toBe(300 + LAYOUT_GAP);
    expect(positions.get('c')!.y).toBe(300 + 120 + 2 * LAYOUT_GAP);
    expect(positions.get('e')!.y).toBe(300 + 120 + 640 + UNMEASURED_SIZE.height + 4 * LAYOUT_GAP);
  });

  it('columns: side by side, tops aligned, a gap after each', () => {
    const positions = arrangePositions(mixed, 'columns');
    expect(new Set(mixed.map((item) => positions.get(item.id)!.y))).toEqual(new Set([0]));
    expect(positions.get('c')!.x).toBe(400 + 1280 + 2 * LAYOUT_GAP);
    expect(positions.get('e')!.x).toBe(400 + 1280 + 320 + UNMEASURED_SIZE.width + 4 * LAYOUT_GAP);
  });

  it('gives unmeasured stories the fallback size, also for unusable sizes, and starts from the origin', () => {
    const items = [{ id: 'a' }, { id: 'b', size: size(Number.NaN, 0) }, { id: 'c', size: size(300, 100) }];
    const positions = arrangePositions(items, 'rows', { origin: { x: 10.4, y: -20 }, fallback: size(500, 250) });
    expect(positions.get('a')).toEqual({ x: 10, y: -20 });
    expect(positions.get('b')).toEqual({ x: 10, y: -20 + 250 + LAYOUT_GAP });
    expect(positions.get('c')).toEqual({ x: 10, y: -20 + 2 * (250 + LAYOUT_GAP) });
    const columns = arrangePositions(items, 'columns', { fallback: size(500, 250) });
    expect(boundsOf(items.map((item) => ({ ...columns.get(item.id)!, width: 1, height: 1 })))!.x).toBe(0);
    expect(columns.get('c')).toEqual({ x: 2 * (500 + LAYOUT_GAP), y: 0 });
  });
});

describe('readingOrder', () => {
  it('reads rows top to bottom and each row left to right, with a little slack for a row', () => {
    expect(
      readingOrder([
        { id: 'below', x: 0, y: 500 },
        { id: 'right', x: 600, y: 20 },
        { id: 'left', x: 0, y: 0 },
        { id: 'far-left', x: -500, y: 30 },
      ]),
    ).toEqual(['far-left', 'left', 'right', 'below']);
  });
});

describe('keyboard steps', () => {
  it('moves by 10px, 50px with Shift', () => {
    expect(nudgeFor('ArrowLeft', false)).toEqual({ x: -10, y: 0 });
    expect(nudgeFor('ArrowDown', true)).toEqual({ x: 0, y: 50 });
    expect(nudgeFor('Enter', false)).toBeUndefined();
  });

  it('changes the width by 10px, 50px with Shift', () => {
    expect(widthStepFor('ArrowRight', false)).toBe(10);
    expect(widthStepFor('ArrowLeft', true)).toBe(-50);
    expect(widthStepFor('PageUp', false)).toBeUndefined();
  });
});

describe('width handle', () => {
  const options = DEFAULT_VIEWPORT_OPTIONS; // 320, 414, 834, 1280

  it('clamps to the viewport width limits', () => {
    expect(clampWidth(10)).toBe(40);
    expect(clampWidth(9999)).toBe(4000);
    expect(clampWidth(500.4)).toBe(500);
  });

  it('snaps within 8 screen px of a viewport, measured at the zoom, and names it', () => {
    expect(snapWidth(325, { zoom: 1, options })).toEqual({ width: 320, option: options[0] });
    expect(snapWidth(330, { zoom: 1, options })).toEqual({ width: 330 });
    // At 50% zoom 14 world px are 7 screen px: snaps. At 200%, 5 world px are 10 screen px: does not.
    expect(snapWidth(334, { zoom: 0.5, options }).option?.key).toBe('mobile1');
    expect(snapWidth(325, { zoom: 2, options })).toEqual({ width: 325 });
  });

  it('does not snap with Alt held', () => {
    expect(snapWidth(321, { zoom: 1, options, free: true })).toEqual({ width: 321 });
  });

  it('finds the next larger or smaller viewport for Page Up and Page Down', () => {
    expect(nextViewportWidth(480, 1, options)?.key).toBe('tablet');
    expect(nextViewportWidth(480, -1, options)?.key).toBe('mobile2');
    expect(nextViewportWidth(320, -1, options)).toBeUndefined();
    expect(nextViewportWidth(1280, 1, options)).toBeUndefined();
  });
});

describe('dotGrid', () => {
  it('spaces the dots one grid step apart, scaled by the zoom', () => {
    expect(dotGrid({ x: 0, y: 0, zoom: 1 }).size).toBe(GRID_STEP);
    expect(dotGrid({ x: 0, y: 0, zoom: 2 }).size).toBe(GRID_STEP * 2);
    expect(dotGrid({ x: 0, y: 0, zoom: 4 }).size).toBe(GRID_STEP * 4);
    expect(dotGrid({ x: 0, y: 0, zoom: 0.5 }).size).toBe(GRID_STEP / 2);
  });

  it('thins the dots out when zoomed far out, keeping them on world grid points', () => {
    for (const zoom of [MIN_ZOOM, 0.25, 0.3, 0.45]) {
      const { size } = dotGrid({ x: 0, y: 0, zoom });
      expect(size).toBeGreaterThanOrEqual(GRID_MIN_SPACING);
      expect(size).toBeLessThan(GRID_MIN_SPACING * 2);
      const worldStep = size / zoom / GRID_STEP;
      expect(Math.log2(worldStep) % 1).toBeCloseTo(0);
    }
  });

  it('puts a dot (the middle of a tile) on the world origin as the view pans', () => {
    for (const view of [
      { x: 0, y: 0, zoom: 1 },
      { x: 37, y: -413.5, zoom: 1 },
      { x: -1000, y: 250, zoom: 0.5 },
      { x: 13.25, y: 7, zoom: 2 },
    ]) {
      const grid = dotGrid(view);
      const dotX = grid.x + grid.size / 2;
      const dotY = grid.y + grid.size / 2;
      expect(((((view.x - dotX) % grid.size) + grid.size) % grid.size) % grid.size).toBeCloseTo(0);
      expect(((((view.y - dotY) % grid.size) + grid.size) % grid.size) % grid.size).toBeCloseTo(0);
      expect(Math.abs(grid.x)).toBeLessThanOrEqual(grid.size / 2);
    }
  });
});
