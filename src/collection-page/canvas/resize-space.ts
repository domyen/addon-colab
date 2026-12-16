import { MIN_ZOOM, type Rect } from './canvas-geometry';

// World units. The largest target is the 16 screen px corner. CSS scales grips
// inside the available space so camera changes never need new measurements.
const MAX_REACH = 16 / MIN_ZOOM;

export function resizeSpace(own: Rect, boxes: readonly Rect[]) {
  let right = MAX_REACH;
  let below = MAX_REACH;
  let corner = MAX_REACH;
  const x = own.x + own.width;
  const y = own.y + own.height;
  for (const box of boxes) {
    const dx = box.x - x;
    const dy = box.y - y;
    if (dx >= MAX_REACH || dy >= MAX_REACH) continue;
    const endX = box.x + box.width;
    const endY = box.y + box.height;
    // Include the neighbour's potential outward grips. Two staggered stories
    // can share a gutter even when their bodies do not overlap on either axis.
    if (endX + MAX_REACH <= own.x || endY + MAX_REACH <= own.y) continue;
    if (dx >= 0 && dy >= 0) {
      // The square reaches a diagonal neighbour only after crossing both gaps.
      corner = Math.min(corner, Math.max(dx, dy));
    } else if (dx >= 0) right = Math.min(right, dx);
    else if (dy >= 0) below = Math.min(below, dy);
    else {
      // Manually overlapping stories can leave just one edge blocked.
      if (endX > x && endY > own.y) right = 0;
      if (endY > y && endX > own.x) below = 0;
    }
  }
  return { right, below, corner: Math.min(right, below, corner) };
}
