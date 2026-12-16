// Retain only already rendered pauses with verified geometry and no
// compatible image. Several small controls may share the space of a page.
// This never starts a story. ReturnFrames still trims inactive canvases.
type Lease = (held: boolean) => void;
const windows = new WeakMap<Element, Map<Lease, number>>();
const MAX_FRAMES = 6;
const MAX_AREA = 24 * 1024 * 1024;

export function rememberPaused(canvas: Element, lease: Lease, area: number) {
  if (!(area > 0 && area <= MAX_AREA)) return;
  const entries = windows.get(canvas) ?? new Map<Lease, number>();
  windows.set(canvas, entries);
  entries.set(lease, area);
  lease(true);
  let used = [...entries.values()].reduce((sum, size) => sum + size, 0);
  while (entries.size > MAX_FRAMES || used > MAX_AREA) {
    const [oldest, size] = entries.entries().next().value!;
    entries.delete(oldest);
    used -= size;
    oldest(false);
  }
  return () => {
    if (entries.delete(lease)) lease(false);
  };
}
