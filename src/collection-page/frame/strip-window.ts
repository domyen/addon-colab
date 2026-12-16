export type NativeStrip = {
  key: string;
  /** Unguarded row rect in the device pixel coordinates of the parent projection. */
  y: number;
  height: number;
  /** Guarded crop rect in the same physical coordinate system. */
  cropY: number;
  cols: number;
  rows: number;
};

export function stripWindow<T extends NativeStrip>(
  strips: readonly T[],
  top: number,
  bottom: number,
  direction: number,
) {
  const visible = strips.filter((s) => s.y < bottom && s.y + s.height > top);
  if (!visible.length || visible.length > 5) return { visible, nearby: [] as T[] };
  const first = strips.indexOf(visible[0]!);
  const last = first + visible.length - 1;
  const lead = strips[direction < 0 ? first - 1 : last + 1];
  const trail = strips[direction < 0 ? last + 1 : first - 1];
  // A one-strip trailing lease supports a reversal; its decode is never a
  // reason to issue work. The visible band always outranks preloading.
  return { visible, nearby: [lead, trail].filter((s): s is T => !!s), lead, trail };
}

/** Accept native top coverage only when it spans the entire visible stage.
 * The parent image's dimensions cannot prove that the crop has enough rows. */
export function coversTop(
  crop: { zoom: number; rows: number; dy: number },
  zoom: number,
  dpr: number,
  stage: Pick<DOMRect, 'top' | 'bottom'>,
  viewport: Pick<DOMRect, 'top' | 'bottom'>,
) {
  if (!(zoom > 0 && dpr > 0 && zoom <= crop.zoom + 0.000001)) return false;
  const bottom = Math.min(stage.bottom, viewport.bottom);
  if (bottom <= Math.max(stage.top, viewport.top)) return false;
  return (bottom - stage.top) * ((crop.zoom * dpr) / zoom) + crop.dy <= crop.rows;
}

// Text in the approved raster is already anti-aliased. Avoid a second
// blur at almost 1:1 (at most one extra source pixel per 250). Scaling
// farther down needs filtering, and magnification still needs a story.
export function nearNativeScale(zoom: number, sourceZoom: number) {
  const ratio = zoom / sourceZoom;
  return sourceZoom > 0 && ratio >= 0.996 && ratio <= 1.000001;
}
