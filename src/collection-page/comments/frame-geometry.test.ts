import { describe, expect, it } from 'vitest';

import {
  PIN_SIZE,
  canScrollBy,
  clipPinPoint,
  intersectRects,
  elementOffset,
  elementPinPoint,
  frameScale,
  nearestScroll,
  pageToStory,
  pinBox,
  storyOffset,
  storyPinPoint,
  storyRectToLayer,
} from './frame-geometry';

describe('pointer anchors', () => {
  it('keeps the fraction through resize and the precise document point through detachment', () => {
    const picked = elementOffset(
      { x: 31.125, y: 74.5 },
      { x: 0, y: 140.25 },
      { left: 6.125, top: 14.5, width: 100, height: 80 },
    );
    expect(picked).toEqual({ u: 0.25, v: 0.75, x: 31.125, y: 214.75 });
    expect(elementPinPoint({ left: 2, top: 6, width: 360, height: 240 }, picked)).toEqual({ x: 92, y: 186 });
    expect(storyPinPoint(picked!, { x: 0, y: 140.25 }, { left: 0, top: 0 }, { left: 0, top: 0 }, 1)).toEqual({
      x: 31.125,
      y: 74.5,
    });
  });
  it('does not invent coordinates on empty or unrelated boxes', () => {
    const point = { x: 0, y: 0 };
    for (const width of [0, 100])
      expect(elementOffset(point, point, { left: 8, top: 0, width, height: 60 })).toBeUndefined();
  });
});

describe('frameScale', () => {
  it('is the drawn width over the layout width', () => {
    expect(frameScale({ width: 320 }, 1280)).toBe(0.25);
    expect(frameScale({ width: 700 }, 700)).toBe(1);
  });

  it('is 1 when either width is unknown', () => {
    expect(frameScale({ width: 0 }, 1280)).toBe(1);
    expect(frameScale({ width: 320 }, 0)).toBe(1);
  });
});

describe('page and story pixels', () => {
  // A grid card: the iframe (1280 wide) is drawn at 0.25, its top-left at (110, 220) on the page.
  const iframe = { left: 110, top: 220, width: 320, height: 200 };
  const layer = { left: 100, top: 220, width: 340, height: 200 };

  it('maps a page point into the story', () => {
    expect(pageToStory({ x: 110, y: 220 }, iframe, 0.25)).toEqual({ x: 0, y: 0 });
    expect(pageToStory({ x: 140, y: 245 }, iframe, 0.25)).toEqual({ x: 120, y: 100 });
  });

  it('maps a story rect onto the layer, with the iframe centred in the card', () => {
    expect(storyRectToLayer({ left: 120, top: 100, width: 80, height: 40 }, iframe, layer, 0.25)).toEqual({
      left: 40,
      top: 25,
      width: 20,
      height: 10,
    });
  });

  it('round-trips a press into a story offset and back to the same layer point at another scale and scroll', () => {
    const press = { x: 140, y: 245 };
    const offset = storyOffset(pageToStory(press, iframe, 0.25), { x: 0, y: 300 });
    expect(offset).toEqual({ x: 120, y: 400 });
    // Same story, now in Rows at 1, scrolled to 0, its iframe at (20, 500) on a layer at (20, 500).
    const rows = { left: 20, top: 500 };
    expect(storyPinPoint(offset, { x: 0, y: 0 }, rows, rows, 1)).toEqual({ x: 120, y: 400 });
    // Back in the grid card, scrolled as when it was pressed: the press point on the layer.
    expect(storyPinPoint(offset, { x: 0, y: 300 }, iframe, layer, 0.25)).toEqual({ x: 40, y: 25 });
  });

  it("divides by the layer's own scale when the whole card is drawn zoomed (the Canvas view)", () => {
    // A card on a canvas at 50%: iframe and layer both drawn at half size, the iframe 20 page px in.
    const zoomedIframe = { left: 120, top: 240, width: 240, height: 150 };
    const zoomedLayer = { left: 100, top: 240 };
    expect(
      storyRectToLayer({ left: 100, top: 50, width: 80, height: 40 }, zoomedIframe, zoomedLayer, 0.5, 0.5),
    ).toEqual({
      left: 140,
      top: 50,
      width: 80,
      height: 40,
    });
    expect(storyPinPoint({ x: 100, y: 50 }, { x: 0, y: 0 }, zoomedIframe, zoomedLayer, 0.5, 0.5)).toEqual({
      x: 140,
      y: 50,
    });
  });

  it('puts a whole-story pin without an offset in the corner', () => {
    expect(storyPinPoint({}, { x: 0, y: 0 }, iframe, layer, 0.25)).toEqual({ x: 0, y: PIN_SIZE });
  });

  it('pins an element at its top-right corner', () => {
    expect(elementPinPoint({ left: 40, top: 25, width: 20, height: 10 })).toEqual({ x: 60, y: 25 });
  });
});

describe('pinBox', () => {
  const layer = { width: 300, height: 200 };

  it('puts the pin above-right of its point', () => {
    expect(pinBox({ x: 100, y: 80 }, layer)).toEqual({ left: 100, top: 80 - PIN_SIZE, clamped: false, hidden: false });
  });

  it('keeps the pin inside the layer near the top and the right', () => {
    expect(pinBox({ x: 290, y: 10 }, layer)).toEqual({ left: 300 - PIN_SIZE, top: 0, clamped: true, hidden: false });
  });

  it('marks a point outside the layer (scrolled away) as hidden and keeps the pin at the edge', () => {
    expect(pinBox({ x: 100, y: 500 }, layer)).toEqual({ left: 100, top: 200 - PIN_SIZE, clamped: true, hidden: true });
    expect(pinBox({ x: 100, y: -40 }, layer)).toMatchObject({ top: 0, hidden: true });
  });

  it('moves a pin that the top edge pushes onto its element below the element', () => {
    // A full-width header at the top: there is no room above it or to its right.
    const header = { left: 0, top: 0, width: 300, height: 60 };
    expect(pinBox({ x: 300, y: 0 }, layer, PIN_SIZE, header)).toEqual({
      left: 300 - PIN_SIZE,
      top: 60,
      clamped: true,
      hidden: false,
    });
    // A button in the top-right corner.
    const button = { left: 250, top: 0, width: 50, height: 20 };
    expect(pinBox({ x: 300, y: 0 }, layer, PIN_SIZE, button)).toMatchObject({ left: 300 - PIN_SIZE, top: 20 });
  });

  it('leaves it over its element when there is no room below (never beside it, over a neighbour)', () => {
    const tall = { left: 200, top: 0, width: 100, height: 200 };
    expect(pinBox({ x: 300, y: 0 }, layer, PIN_SIZE, tall)).toMatchObject({ left: 300 - PIN_SIZE, top: 0 });
  });

  it('leaves a clamped pin that does not cover its element, and one with nowhere better, where it is', () => {
    const topLeft = { left: 0, top: 0, width: 80, height: 20 };
    expect(pinBox({ x: 80, y: 0 }, layer, PIN_SIZE, topLeft)).toMatchObject({ left: 80, top: 0 });
    const everything = { left: 0, top: 0, width: 300, height: 200 };
    expect(pinBox({ x: 300, y: 0 }, layer, PIN_SIZE, everything)).toMatchObject({ left: 300 - PIN_SIZE, top: 0 });
  });

  it('copes with a layer smaller than a pin', () => {
    expect(pinBox({ x: 5, y: 5 }, { width: 10, height: 10 })).toMatchObject({ left: 0, top: 0 });
  });
});

describe('nearestScroll', () => {
  const view = { start: 100, size: 200 };

  it('does nothing when the target is in view', () => {
    expect(nearestScroll(view, { start: 120, size: 50 })).toBe(0);
    expect(nearestScroll(view, { start: 100, size: 200 })).toBe(0);
  });

  it('moves as little as possible', () => {
    expect(nearestScroll(view, { start: 280, size: 50 })).toBe(30);
    expect(nearestScroll(view, { start: 60, size: 50 })).toBe(-40);
    expect(nearestScroll(view, { start: 280, size: 50 }, 10)).toBe(40);
  });

  it('shows the start of a target larger than the view', () => {
    expect(nearestScroll(view, { start: 500, size: 400 })).toBe(400);
    expect(nearestScroll(view, { start: 0, size: 400 })).toBe(-100);
  });
});

describe('canScrollBy (the wheel in comment mode)', () => {
  const list = {
    scrollTop: 0,
    scrollLeft: 0,
    scrollHeight: 800,
    scrollWidth: 300,
    clientHeight: 160,
    clientWidth: 300,
    overflowX: 'hidden',
    overflowY: 'auto',
  };

  it('scrolls a box down while it has room, and up once it has scrolled', () => {
    expect(canScrollBy(list, 0, 40)).toBe(true);
    expect(canScrollBy(list, 0, -40)).toBe(false);
    expect(canScrollBy({ ...list, scrollTop: 300 }, 0, -40)).toBe(true);
    expect(canScrollBy({ ...list, scrollTop: 640 }, 0, 40)).toBe(false);
    expect(canScrollBy({ ...list, scrollTop: 639.5 }, 0, 40)).toBe(false);
  });

  it('not along an axis its overflow does not scroll, nor a box that does not scroll at all', () => {
    expect(canScrollBy({ ...list, scrollWidth: 900 }, 40, 0)).toBe(false);
    expect(canScrollBy({ ...list, overflowX: 'scroll', scrollWidth: 900 }, 40, 0)).toBe(true);
    expect(canScrollBy({ ...list, overflowY: 'visible' }, 0, 40)).toBe(false);
    expect(canScrollBy({ ...list, overflowY: 'hidden' }, 0, 40)).toBe(false);
  });

  it('the document scroller scrolls with overflow visible, not hidden', () => {
    const doc = { ...list, overflowX: 'visible', overflowY: 'visible' };
    expect(canScrollBy(doc, 0, 40, true)).toBe(true);
    expect(canScrollBy({ ...doc, overflowY: 'hidden' }, 0, 40, true)).toBe(false);
  });
});

describe('clipPinPoint (an element scrolled out of a box inside the story)', () => {
  const list = { left: 10, top: 50, width: 300, height: 160 };

  it('leaves a point inside the box as it is', () => {
    expect(clipPinPoint({ x: 200, y: 100 }, list)).toEqual({ point: { x: 200, y: 100 }, hidden: false });
    expect(clipPinPoint({ x: 310, y: 50 }, list)).toEqual({ point: { x: 310, y: 50 }, hidden: false });
    expect(clipPinPoint({ x: 999, y: 999 }, null)).toEqual({ point: { x: 999, y: 999 }, hidden: false });
  });

  it('puts a point below or above the box on its edge, hidden', () => {
    expect(clipPinPoint({ x: 200, y: 400 }, list)).toEqual({ point: { x: 200, y: 210 }, hidden: true });
    expect(clipPinPoint({ x: 200, y: -30 }, list)).toEqual({ point: { x: 200, y: 50 }, hidden: true });
    expect(clipPinPoint({ x: 400, y: 100 }, list)).toEqual({ point: { x: 310, y: 100 }, hidden: true });
  });

  it('nested boxes clip to their overlap', () => {
    expect(intersectRects(list, { left: 0, top: 100, width: 200, height: 500 })).toEqual({
      left: 10,
      top: 100,
      width: 190,
      height: 110,
    });
    expect(intersectRects(list, { left: 500, top: 0, width: 10, height: 10 })).toMatchObject({ width: 0, height: 0 });
  });
});
