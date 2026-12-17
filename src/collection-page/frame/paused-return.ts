// Retain only already rendered pauses with verified geometry and no
// compatible image. Several small controls may share the space of a page.
// This never starts a story. ReturnFrames still trims inactive canvases.
type Lease = (held: boolean) => void;
const windows = new WeakMap<Element, Map<Lease, number>>();
// Zoom can make a signed still unusable (including a natural height
// change). Do not charge the replacement against image-less siblings.
// Share this extra allowance across the entire preview, including parked
// collections. Only opt-in regional providers can use it.
const detail = new WeakMap<Document, Map<Lease, number>>();
const MAX_FRAMES = 6;
const MAX_AREA = 24 * 1024 * 1024;

// Only charge the shared detail pool when the row could displace an
// ordinary return. A small collection already has a bounded local window
// and olderPauses charges those documents to the aggregate ordinary cap.
export function needsDetailPool(canvas: Element, area: number) {
  return area > MAX_AREA / MAX_FRAMES || canvas.querySelectorAll('[data-colab-item]').length > MAX_FRAMES;
}

export function rememberPaused(canvas: Element, lease: Lease, area: number, regional = false) {
  const limit = regional ? 96 * 1024 * 1024 : MAX_AREA;
  if (!(area > 0 && area <= limit)) return;
  const entries = (regional ? detail.get(canvas.ownerDocument) : windows.get(canvas)) ?? new Map<Lease, number>();
  if (regional) detail.set(canvas.ownerDocument, entries);
  else windows.set(canvas, entries);
  entries.set(lease, area);
  lease(true);
  let used = [...entries.values()].reduce((sum, size) => sum + size, 0);
  while (entries.size > (regional ? 14 : MAX_FRAMES) || used > limit) {
    const [oldest, size] = entries.entries().next().value!;
    entries.delete(oldest);
    used -= size;
    oldest(false);
  }
  return () => {
    if (entries.delete(lease)) lease(false);
  };
}
