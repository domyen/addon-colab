import { describe, expect, it } from 'vitest';
import { resizeSpace } from './resize-space';
import { MIN_ZOOM } from './canvas-geometry';

const tall = { x: 0, y: 0, width: 1202, height: 8338 };
const short = { x: 1242, y: 0, width: 1202, height: 103 };

describe('canvas resize gutters', () => {
  it('keeps the width rail out of the adjacent Retry at Fit without reducing it at 1x', () => {
    const { right } = resizeSpace(tall, [tall, short]);
    expect(Math.min(12, right * MIN_ZOOM)).toBe(4);
    expect(Math.min(12, right)).toBe(12);
  });
  it('allows the nearer staggered neighbour on either axis to win independent of DOM order', () => {
    const below = { ...short, y: 143 };
    const offset = { ...short, x: 2451, y: 100 };
    const far = { ...offset, x: 2484 };
    for (const boxes of [
      [below, offset, short, far],
      [far, short, offset, below],
    ]) {
      expect(resizeSpace(short, boxes)).toEqual({ right: 7, below: 40, corner: 7 });
    }
  });
  it('limits a diagonal square by the larger gap without blocking either clear strip', () => {
    const diagonal = { ...short, x: 2460, y: 110 };
    const { right, below, corner } = resizeSpace(short, [diagonal]);
    expect(corner).toBe(16);
    expect(right * MIN_ZOOM).toBeGreaterThanOrEqual(12);
    expect(below * MIN_ZOOM).toBeGreaterThanOrEqual(12);
  });
  it('keeps neighbouring grips from taking the same gutter in a staggered row', () => {
    const next = { ...short, x: 2484 };
    const lower = { ...short, y: 143 };
    const boxes = [short, next, lower];
    expect(resizeSpace(short, boxes)).toEqual({ right: 40, below: 40, corner: 40 });
    expect(resizeSpace(lower, boxes).right).toBe(40);
    expect(resizeSpace(next, boxes).below).toBe(40);
  });

  it('uses header tabs for a flush neighbour and ignores boxes behind the edge', () => {
    const flush = { ...short, x: 1202 };
    expect(resizeSpace(tall, [flush]).right).toBe(0);
    expect(resizeSpace(short, [tall])).toEqual(resizeSpace(short, []));
    expect(resizeSpace(short, [{ ...short, y: 103 }]).below).toBe(0);
    expect(resizeSpace(short, [{ ...short, x: 2444, y: 103 }]).corner).toBe(0);
  });
});
