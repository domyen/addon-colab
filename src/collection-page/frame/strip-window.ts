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
