import { PassiveWork } from './activity';
import { matchingFootprint, matchingRender } from './signature';
import { coversTop, nearNativeScale, stripWindow, type NativeStrip } from './strip-window';
import { sharperDecodedTier } from './photo-density';
import { AssetCache, DecodedImages } from './asset-cache';
import React, { useState, useLayoutEffect, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { CANVAS_MOVED_EVENT } from '../comments/frame-geometry';
type Level = { key: string; bucket: number; cols: number; rows: number; zoom: number; dx: number; dy: number };
type NativeBand = Omit<Level, 'key'> & { strips: NativeStrip[] };
type Row = {
  footprint?: string;
  path: string;
  width: number;
  height: number;
  levels: Level[];
  band?: NativeBand;
  topDetail?: NativeBand;
};
type Atlas = {
  sig: string;
  scheme: string;
  agent: string;
  motion: boolean;
  dpr: number;
  largeDecodedCache?: true;
  regionalDetail?: true;
  rows: Row[];
};
const path = '/__colab_fit';
export const OverviewScope = React.createContext(false);
const cache = new AssetCache(4 * 1024 * 1024);
let index: Atlas | undefined;
let pending: Promise<void> | undefined;
let requested: string | undefined;
const viewers = new Set<() => void>();
const beforeChange = new Set<() => void>();
const subscribe = (notify: () => void) => {
  viewers.add(notify);
  return () => {
    viewers.delete(notify);
  };
};
let switching = false;
const snapshot = () => (switching ? null : index);
const notify = () => {
  for (const fn of viewers) fn();
};
let disabled = false;
const revisions = new Set<(style?: boolean) => void>();
const colorScheme = () => (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
const mediaKey = () =>
  JSON.stringify([
    colorScheme(),
    devicePixelRatio,
    matchMedia('(prefers-reduced-motion: reduce)').matches,
    navigator.userAgent,
  ]);
const headers = (key: string) => ({
  'x-colab-fit': key,
  'x-colab-revision': index?.sig ?? '',
  'x-colab-scheme': colorScheme(),
});
function enabled() {
  return (
    typeof document !== 'undefined' &&
    location.protocol === 'http:' &&
    location.hostname === '127.0.0.1' &&
    !!document.querySelector('meta[name="colab-fit"]') &&
    !disabled
  );
}
function unchanged() {
  return (
    index &&
    index.dpr === devicePixelRatio &&
    index.agent === navigator.userAgent &&
    index.scheme === colorScheme() &&
    index.motion === matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
// A media query can change before its change event is delivered.
export function currentPhoto(element: Element) {
  return (
    !!unchanged() &&
    !!element.closest('[data-colab-paint="ready"]') &&
    !!element.closest('[data-status]')?.querySelector('[data-colab-photo]')
  );
}
export function invalidate() {
  if (disabled) return;
  cache.clear();
  decoded.clear();
  disabled = true;
  switching = false;
  pending = undefined;
  index = undefined;
  for (const fn of revisions) fn();
  notify();
}
export function expire(keys: unknown, reason?: unknown) {
  if (!index && !pending) return;
  if (!index || !keys || typeof keys !== 'object') return invalidate();
  index.rows = index.rows.filter((row) => !row.footprint || !Object.hasOwn(keys, row.footprint));
  for (const row of index.rows) {
    for (const name of ['band', 'topDetail'] as const) {
      const band = row[name];
      if (!band?.strips.some((strip) => Object.hasOwn(keys, strip.key))) continue;
      const strips = band.strips.map((strip) => {
        const next = (keys as Record<string, unknown>)[strip.key];
        if (typeof next !== 'string' || !/^[a-f0-9]{64}\.png$/.test(next)) return strip;
        cache.remove(strip.key);
        decoded.remove(strip.key);
        return { ...strip, key: next };
      });
      row[name] = { ...band, strips };
    }
    row.levels = row.levels.map((l) => {
      const next = (keys as Record<string, unknown>)[l.key];
      if (typeof next !== 'string' || !/^[a-f0-9]{64}\.png$/.test(next)) return l;
      cache.remove(l.key);
      decoded.remove(l.key, reason === 'style');
      decoded.remove(coverKey(l), reason === 'style');
      return { ...l, key: next };
    });
  }
  for (const fn of revisions) fn(reason === 'style');
}
// Start alongside the collection module, before its first React layout.
// No image is requested here and ordinary stories have no manifest cost.
function loadIndex() {
  const profile = mediaKey();
  if (pending && requested === profile) return pending;
  // A media change is reversible. Retain only painted layers as inert
  // covers. Never let the old manifest admit another request or render.
  if (index) {
    switching = true;
    for (const hold of beforeChange) hold();
    leadJob?.abort.abort();
    index = undefined;
    notify();
  }
  requested = profile;
  const job = fetch(path, {
    method: 'POST',
    headers: headers('manifest'),
    cache: 'no-store',
    credentials: 'omit',
    mode: 'same-origin',
    redirect: 'error',
    // A slow optional manifest must not block ordinary content.
    signal: AbortSignal.timeout(180),
  })
    .then(async (r) => {
      if (!r.ok || r.headers.get('Content-Type') !== 'application/json') throw Error();
      const data: Atlas = await r.json();
      if (pending !== job || disabled || profile !== mediaKey()) return;
      if (data.rows.length > 0 && data.rows.length <= 128) index = data;
      if (!unchanged()) index = undefined;
      if (index?.largeDecodedCache === true) decoded.setLimit((index.regionalDetail === true ? 160 : 96) * 1024 * 1024);
    })
    .catch(() => {
      // A missing profile uses ordinary frozen stories. A later change
      // can still request a compatible manifest in this document.
    })
    .finally(() => {
      if (pending !== job || disabled) return;
      if (profile !== mediaKey()) void loadIndex();
      else {
        switching = false;
        notify();
      }
    });
  pending = job;
  return job;
}
export function prepareOverview() {
  if (enabled()) void loadIndex();
}
export function useOverview() {
  const should = enabled();
  const atlas = React.useSyncExternalStore(subscribe, snapshot, snapshot);
  const [wait, set] = useState(should && !atlas);
  useLayoutEffect(() => {
    if (!should) return;
    let alive = true;
    const refresh = () => {
      if (disabled) return;
      void loadIndex().then(() => {
        if (alive) set(false);
      });
    };
    refresh();
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const scheme = matchMedia('(prefers-color-scheme:dark)');
    // End the previous signature's input eligibility in the media event,
    // before the next paint. Repeated mounted collections share one job.
    const changed = () => {
      if (requested !== mediaKey()) flushSync(refresh);
    };
    // Moving displays need not resize the canvas. Some embedded browsers
    // also change devicePixelRatio silently, without a media query event.
    let ratio = devicePixelRatio;
    let resolution = matchMedia(`(resolution: ${ratio}dppx)`);
    const checkRatio = () => {
      if (ratio === devicePixelRatio) return;
      ratio = devicePixelRatio;
      resolution.removeEventListener('change', checkRatio);
      resolution = matchMedia(`(resolution: ${ratio}dppx)`);
      resolution.addEventListener('change', checkRatio);
      changed();
    };
    resolution.addEventListener('change', checkRatio);
    const timer = window.setInterval(checkRatio, 250);
    window.addEventListener('resize', changed);
    media.addEventListener('change', changed);
    scheme.addEventListener('change', changed);
    return () => {
      alive = false;
      window.clearInterval(timer);
      resolution.removeEventListener('change', checkRatio);
      window.removeEventListener('resize', changed);
      media.removeEventListener('change', changed);
      scheme.removeEventListener('change', changed);
    };
  }, [should]);
  return should && wait;
}
// Canonical CSS dimensions belong to the signed row. Bucket size and
// compositor offsets never change frame or pin coordinates.
export function overviewFrame(src: string, width: number) {
  if (index && unchanged()) return matchingFootprint(index.rows, location.origin, src, width);
}
export function regionalOverview() {
  return index?.largeDecodedCache === true && index.regionalDetail === true;
}
type Photo = {
  row: Row;
  level: Level;
  url: string;
  cacheKey: string;
  band?: NativeBand;
  bandFailure?: () => void;
  keepTop?: boolean;
};
// A project capture can be expensive. Queue before sending the request so
// that pan or a new tour destination can still retire it. Decodes share a
// separate, bounded local budget and never queue ahead of an interactive wake.
const requests = new PassiveWork(1);
const work = new PassiveWork();
const decoded = new DecodedImages(48 * 1024 * 1024);
// One small, immediately paintable projection per visited render. Only
// downsample the verified PNG already in memory, never an iframe or DOM.
// It has its source level's exact projection and revision. A compressed
// cache hit can then decode over it without exposing a blank frame.
const coverKey = (level: Level) => 'cover:' + level.key;
const preparing = new WeakSet<Row>();
function prepareCover(row: Row, level: Level, signal: AbortSignal) {
  if (level.cols * level.rows <= 512 * 1024 || preparing.has(row) || row.levels.some((l) => decoded.peek(coverKey(l))))
    return;
  preparing.add(row);
  const start = () =>
    void work
      .run(signal, async () => {
        const source = decoded.peek(level.key);
        if (!source || !unchanged() || !row.levels.includes(level)) return;
        const scale = Math.min(144 / level.cols, 1024 / level.rows);
        const width = Math.ceil(level.cols * scale),
          height = Math.ceil(level.rows * scale);
        // Reserve space for the thumbnail, its PNG and temporary drawing surface.
        const pixels = width * height * 4;
        const bytes = pixels * 3;
        if (!decoded.reserve(bytes, true)) return;
        let url = '';
        let stored = false;
        const canvas = document.createElement('canvas');
        try {
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(source, 0, 0, width, height);
          const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
          if (!blob || blob.size > pixels || signal.aborted) return;
          const image = new Image();
          url = URL.createObjectURL(blob);
          image.src = url;
          await image.decode();
          if (signal.aborted || !unchanged() || !row.levels.includes(level)) return;
          const key = coverKey(level);
          decoded.store(key, image, bytes, true, index?.largeDecodedCache ? undefined : level.key);
          decoded.release(key);
          stored = true;
        } finally {
          canvas.width = canvas.height = 0;
          if (!stored) decoded.discard(bytes, url);
        }
      })
      .catch(() => {})
      .finally(() => preparing.delete(row));
  // Keep optional downsampling out of the layout commit and the initial paint.
  if (typeof requestIdleCallback === 'function') requestIdleCallback(start, { timeout: 250 });
  else window.setTimeout(start, 32);
}
// Keep painted projections through a pan. Foreground requests can reclaim
// idle leases with a compatible cover when the ordinary LRU runs out.
const idleProjections = new Set<() => void>();
function reservePixels(bytes: number, optional: boolean, distanceFloor = -Infinity) {
  if (decoded.reserve(bytes, optional)) return true;
  if (optional) return false;
  // Keep the closest sharp layers, especially compound strip surfaces.
  // Insertion order alone can evict the very next returning tile.
  if (!index?.largeDecodedCache) {
    // A parked page can share the same source as an active page. Give
    // up the parked lease first. Never trade a nearer layer for a guess.
    const entries = [...leadEntries].filter((e) => e.canCompact());
    const byDistance = entries.map((e) => {
      const v = e.root.getBoundingClientRect(),
        b = e.frame.getBoundingClientRect();
      return {
        e,
        d: e.row.band
          ? -1
          : e.root.closest('[data-colab-parked]')
            ? Infinity
            : Math.max(v.left - b.right, b.left - v.right, v.top - b.bottom, b.top - v.bottom),
      };
    });
    for (const { e, d } of byDistance.sort((a, b) => b.d - a.d)) {
      if (d <= distanceFloor) break;
      e.releaseIdle();
      if (decoded.reserve(bytes)) return true;
    }
    return false;
  }
  for (const release of idleProjections) {
    release();
    if (decoded.reserve(bytes)) return true;
  }
  return false;
}
async function decode(
  level: Pick<Level, 'key' | 'cols' | 'rows'>,
  signal: AbortSignal,
  overview: boolean,
  lead = false,
  cached?: { blob: Blob; distance: number },
) {
  const bytes = level.cols * level.rows * 4;
  // Keep the 50px viewport buffer. Farther out, use a smaller margin
  // between offscreen candidates so a nearer return can decode before entry.
  if (!reservePixels(bytes, lead, cached && Math.max(50, cached.distance + 8))) throw Error();
  const image = new Image();
  try {
    const fetchImage = () =>
      cache.read(
        level.key,
        async (owners) => {
          const res = await fetch(path, {
            method: 'POST',
            headers: headers(level.key),
            mode: 'same-origin',
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
            signal: AbortSignal.any([owners, AbortSignal.timeout(lead ? 1000 : 8500)]),
          });
          if (!res.ok || res.headers.get('Content-Type') !== 'image/png') throw Error();
          const blob = await res.blob();
          if (lead && blob.size > 128 * 1024) throw Error('over preview byte limit');
          return blob;
        },
        signal,
      );
    const blob = cached?.blob ?? (await (lead ? fetchImage() : requests.run(signal, fetchImage)));
    if (signal.aborted) throw Error();
    const load = async () => {
      image.src = URL.createObjectURL(blob);
      await image.decode();
      if (signal.aborted || !unchanged() || level.cols !== image.naturalWidth || level.rows !== image.naturalHeight)
        throw Error();
    };
    await (lead || cached ? load() : work.run(signal, load));

    if (signal.aborted || !unchanged()) throw Error();
    return decoded.store(level.key, image, bytes, overview);
  } catch (e) {
    decoded.discard(bytes, image.src);
    throw e;
  }
}
type View = {
  previous?: { photo: Photo; done: () => void };
  wake: boolean;
  photo?: Photo;
  zoomTarget?: boolean;
  needsStory?: boolean;
  band?: 'band' | 'topDetail';
};
// Read no layout on wheel. The next settled visibility pass already has
// the frame's projected bounds, including canvas pan and page offsets.
const zoomPoints = new WeakMap<Element, { x: number; y: number; until: number }>();
function rememberZoom(this: Element, event: Event) {
  const wheel = event as WheelEvent;
  if (wheel.ctrlKey || wheel.metaKey)
    zoomPoints.set(this, { x: wheel.clientX, y: wheel.clientY, until: performance.now() + 600 });
  else zoomPoints.delete(this);
}
const real = { wake: true, needsStory: true };
const dormant = { wake: false };
const updates = new Map<(hitsOnly?: boolean) => void, Element>();
let task = 0;
const observers = new Map<Element, { count: number; observer: MutationObserver }>();
type LeadEntry = {
  root: Element;
  frame: HTMLElement;
  row: Row;
  sync: (hitsOnly?: boolean) => void;
  releaseIdle: () => void;
  canCompact: () => boolean;
  compacted: () => Level | undefined;
  signal: AbortSignal;
  restore: () => void;
};
const leadEntries = new Set<LeadEntry>();
const leadPosition = new WeakMap<Element, { x: number; z: number; direction: number }>();
let leadTimer: ReturnType<typeof setTimeout> | undefined;
let leadOwner: Element | undefined;
let leadJob: { abort: AbortController; root: Element; direction: number } | undefined;
const failedLead = new WeakSet<Level>();
function warmLeadingPreview(root: Element, remaining = 0, slots = 16) {
  if (
    !index?.largeDecodedCache ||
    !observers.has(root) ||
    !unchanged() ||
    root.closest('[inert], [data-colab-parked]') ||
    root.hasAttribute('data-colab-tour-mode')
  )
    return;
  const style = root.querySelector<HTMLElement>('[data-view=canvas]')?.style.transform;
  if (!style) return;
  const camera = new DOMMatrixReadOnly(style);
  const before = leadPosition.get(root);
  const dx = before ? camera.e - before.x : 0;
  const direction = Math.abs(dx) > 3 ? -Math.sign(dx) : (before?.direction ?? 0);
  leadPosition.set(root, { x: camera.e, z: camera.a, direction });
  if (before && Math.abs(camera.a - before.z) > 0.0001) {
    if (leadJob?.root === root) leadJob.abort.abort();
    return;
  }
  if (leadJob) {
    if (leadJob.root !== root || leadJob.direction !== direction) leadJob.abort.abort();
    return;
  }
  const viewport = root.getBoundingClientRect();
  // Sample nearby signed frames at a bounded cadence, never on every pan
  // update. One small decoded resource may get ahead of the read.
  const ahead = Math.min(380, viewport.width * 0.22);
  let best: { entry: LeadEntry; level: Level; weight: number } | undefined;
  for (const entry of leadEntries) {
    if (entry.root !== root || !entry.row.levels.length || !index.rows.includes(entry.row)) continue;
    const level = entry.row.levels.at(-1)!;
    if (
      failedLead.has(level) ||
      level.zoom * 2 >= camera.a ||
      level.cols * level.rows * 4 > Math.min(remaining || Infinity, 1024 * 1024) ||
      entry.row.levels.some((l) => decoded.peek(l.key))
    )
      continue;
    const rect = entry.frame.getBoundingClientRect();
    if (!rect.width || rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
    const distance = direction < 0 ? viewport.left - rect.right : rect.left - viewport.right;
    const visible = rect.left < viewport.right && rect.right > viewport.left;
    // Once on entry, use the same single small-image lane to put a bounded
    // preview behind the row before the first gesture. Visible frames in
    // range already have a foreground request. Movement takes precedence.
    if (remaining) {
      if (direction || (visible && (entry.row.band ?? entry.row.levels[0]!).zoom >= camera.a - 0.00025)) continue;
    } else if (!visible && (!direction || distance < 0 || distance > ahead)) continue;
    const weight = visible ? -1 : Math.max(viewport.left - rect.right, rect.left - viewport.right);
    if (!best || weight < best.weight) best = { entry, level, weight };
  }
  if (!best) return;
  const { entry, level } = best;
  const job = { abort: new AbortController(), root, direction };
  leadJob = job;
  void decode(level, job.abort.signal, true, true)
    .then(() => {
      decoded.release(level.key);
      if (!job.abort.signal.aborted && leadEntries.has(entry)) entry.sync(true);
    })
    .catch(() => {
      if (!job.abort.signal.aborted) failedLead.add(level);
    })
    .finally(() => {
      if (leadJob === job) leadJob = undefined;
      const left = remaining - level.cols * level.rows * 4;
      if (left > 0 && slots > 1 && !job.abort.signal.aborted && leadEntries.has(entry))
        warmLeadingPreview(root, left, slots - 1);
    });
}
// At the ordinary budget the full row can exceed the decoded cache.
// Restore only an already verified, compressed hit at the identical zoom.
// No fetch or document boot. One decode at a time uses the normal budget.
let warming = false;
function warmReturn(root: Element, slots = 3) {
  if (
    warming ||
    index?.largeDecodedCache ||
    !unchanged() ||
    root.hasAttribute('data-colab-tour-mode') ||
    root.closest('[inert],[data-colab-parked]')
  )
    return;
  const v = root.getBoundingClientRect();
  let best: { e: LeadEntry; level: Level; blob: Blob; distance: number } | undefined;
  for (const e of leadEntries) {
    if (e.root !== root) continue;
    const level = e.compacted();
    if (!level || !e.row.levels.includes(level)) continue;
    const blob = cache.peek(level.key);
    if (!blob || level.rows * level.cols * 4 > 12 * 1024 * 1024) continue;
    const b = e.frame.getBoundingClientRect();
    const distance = Math.max(v.left - b.right, b.left - v.right);
    if (
      b.bottom <= v.top ||
      b.top >= v.bottom ||
      distance > v.width * 1.3 ||
      Math.abs(b.width / e.frame.offsetWidth - level.zoom) > 0.00025 ||
      (best && distance >= best.distance)
    )
      continue;
    best = { e, level, blob, distance };
  }
  if (!best) return;
  const { e, level } = best;
  warming = true;
  void decode(level, e.signal, false, false, best)
    .then(() => {
      try {
        if (!e.signal.aborted && unchanged() && e.row.levels.includes(level) && e.compacted() === level) e.restore();
      } finally {
        decoded.release(level.key);
      }
    })
    .then(
      () => {
        warming = false;
        if (slots > 1) warmReturn(root, slots - 1);
      },
      () => {
        warming = false;
      },
    );
}
let returnScheduled = false;
function queueLeadingPreview(root: Element) {
  if (index && !index.largeDecodedCache && !returnScheduled) {
    returnScheduled = true;
    requestAnimationFrame(() => {
      returnScheduled = false;
      warmReturn(root);
    });
  }
  if (!index?.largeDecodedCache) return;
  leadOwner = root;
  if (leadTimer) return;
  leadTimer = setTimeout(() => {
    leadTimer = undefined;
    if (leadOwner) warmLeadingPreview(leadOwner);
  }, 55);
}

function observe(root: Element) {
  let entry = observers.get(root);
  if (!entry) {
    const startRow = () => {
      if (index?.largeDecodedCache && !leadPosition.has(root))
        requestAnimationFrame(() => warmLeadingPreview(root, 6 * 1024 * 1024));
    };
    const observer = new MutationObserver((records) => {
      // A retained canvas may still display compact covers. Commit decoded
      // hits before the handoff samples it, without starting new work.
      if (records.some((r) => r.attributeName === 'data-colab-incoming') && root.closest('[data-colab-incoming]')) {
        flushSync(() => restoreDecoded(root));
      } else if (records.some((r) => r.attributeName === 'data-colab-incoming')) startRow();
      schedule();
    });
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-selected', 'data-colab-tour-mode', 'data-colab-position'],
      subtree: true,
    });
    const host = root.closest('[data-colab-kept]');
    if (host)
      observer.observe(host, {
        attributes: true,
        attributeFilter: ['data-colab-parked', 'data-colab-handoff', 'data-colab-incoming'],
      });
    entry = { count: 0, observer };
    observers.set(root, entry);
    startRow();
    root.addEventListener(CANVAS_MOVED_EVENT, moved);
    root.addEventListener('wheel', rememberZoom, { passive: true });
    root.addEventListener('colab-tour-wake', moved, true);
  }
  entry.count++;
  return () => {
    if (!--entry.count) {
      entry.observer.disconnect();
      root.removeEventListener(CANVAS_MOVED_EVENT, moved);
      root.removeEventListener('wheel', rememberZoom);
      zoomPoints.delete(root);
      if (leadJob?.root === root) leadJob.abort.abort();
      if (leadOwner === root) leadOwner = undefined;
      root.removeEventListener('colab-tour-wake', moved, true);
      observers.delete(root);
    }
  };
}
function reconcile() {
  for (const fn of updates.keys()) fn();
}
function restoreDecoded(canvas: Element) {
  for (const [sync, root] of updates) if (root === canvas) sync(true);
}
function moved(this: Element) {
  // Children mount before the parent's initial Fit transform. Pick up
  // decoded hits now inside that layout commit, before the first paint.
  // The optional small preview lane samples separately from this paint.
  if (this.closest('[data-colab-incoming]')) restoreDecoded(this);
  requests.hold(reconcile);
  work.hold(() => {});
  queueLeadingPreview(this);
}
function schedule() {
  if (task) return;
  task = requestAnimationFrame(() => {
    task = 0;
    reconcile();
  });
}
export function usePhoto(
  ref: RefObject<HTMLElement | null>,
  src: string,
  width: number,
  height: number | undefined,
  active: boolean,
  allow: boolean,
  visible: boolean,
) {
  const [view, set] = useState<View>(dormant);

  // Entering the viewport can reuse decoded pixels immediately. Only
  // the settled camera may issue a new request or start a decode.
  const enter = React.useRef<(() => void) | undefined>(undefined);
  const bandFailure = React.useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => {
    if (visible) enter.current?.();
  }, [visible]);
  const intent = React.useRef(active);
  intent.current = active;
  useLayoutEffect(() => {
    if (index) schedule();
  }, [active]);
  const scoped = React.useContext(OverviewScope);
  const atlas = React.useSyncExternalStore(subscribe, snapshot, snapshot);
  const row = scoped && allow && atlas && matchingRender(atlas.rows, location.origin, src, width, height);
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.closest<HTMLElement>('[data-colab-canvas]');
    if (!row || !el || !root) {
      set(dormant);
      return;
    }
    const lifetime = new AbortController();
    let photo: Photo | undefined, loading: AbortController | undefined, key: string | undefined;
    let superseded = false;
    let wantBand: View['band'];
    let needsStory = false;
    let zoomTarget = false;
    let badBand = false;
    bandFailure.current = () => {
      badBand = true;
      set((v) => ({ ...v, band: undefined, ...real }));
    };
    const present = (wake: boolean) =>
      set((v) =>
        !!v.needsStory === needsStory &&
        !!v.zoomTarget === zoomTarget &&
        v.wake === (wake || needsStory) &&
        v.photo === photo &&
        v.band === wantBand
          ? v
          : { wake: wake || needsStory, needsStory, zoomTarget, photo, band: wantBand },
      );
    const stop = () => {
      loading?.abort();
      loading = undefined;
      key = undefined;
    };
    const retire = () => {
      superseded = false;
      stop();
      if (photo) decoded.release(photo.cacheKey);
      photo = undefined;
    };
    const fail = () => {
      retire();
      set(real);
    };
    // Never drop a still-valid projection just because a higher level is
    // missing. It remains inert until the new pixels or the story commit.
    const compact = () => {
      for (const level of row.levels) {
        const cacheKey = coverKey(level);
        const url = decoded.acquire(cacheKey);
        if (url) return { level, cacheKey, url, row };
      }
    };
    const releaseIdle = () => {
      idleProjections.delete(releaseIdle);
      if (!photo || intent.current || !el.isConnected) return;
      if (root.closest('[data-colab-incoming], [data-colab-handoff]')) return;
      if (!root.closest('[data-colab-parked]')) {
        // A wheel can put this frame back on screen before the next settle.
        const b = el.getBoundingClientRect(),
          v = root.getBoundingClientRect();
        if (b.left < v.right && b.right > v.left && b.top < v.bottom && b.bottom > v.top) return;
      }
      // A foreground reservation needs the strip leases back before it
      // retries. Keep the full-page image underneath even without a cover.
      if (wantBand) {
        wantBand = undefined;
        flushSync(() => present(false));
      }
      if (photo.cacheKey !== photo.level.key) return;
      const small = compact();
      // Keep the only usable layer. A refused reservation uses the story fallback.
      if (!small) return;
      retire();
      photo = small;
      set(needsStory ? { ...real, photo } : { wake: false, photo });
    };
    const reuse = () => {
      // A parked canvas may still point to its tiny return thumbnail even
      // though its former full-resolution projection is still decoded.
      // Use the sharper cache hit before waking a story outside atlas range.
      const cover = photo && decoded.peek(photo.cacheKey);
      const candidate = sharperDecodedTier(
        row.levels,
        (key) => decoded.peek(key),
        photo &&
          cover && {
            level: photo.level,
            naturalWidth: cover.naturalWidth,
          },
      );
      if (candidate) {
        const url = decoded.acquire(candidate.key);
        if (url) {
          if (photo) decoded.release(photo.cacheKey);
          photo = { level: candidate, url, row, cacheKey: candidate.key };
          return true;
        }
      }
      if (photo) return false;
      photo = compact();
      return !!photo;
    };
    const wakeWithCover = () => {
      stop();
      needsStory = true;
      if (photo && unchanged() && row.levels.includes(photo.level)) present(true);
      else fail();
    };
    const sync = (hitsOnly = false) => {
      if (!unchanged() || !index?.rows.includes(row)) {
        stop();
        return;
      }
      if (!row.levels.length) {
        fail();
        return;
      }
      if (superseded) return;
      idleProjections.delete(releaseIdle);
      if (root.closest('[data-colab-parked]')) {
        stop();
        if (root.closest('[data-colab-handoff]')) return;
        // Keep the actual mounted pixels. A fresh img using a decoded
        // URL can still paint one frame late on a fast sidebar return.
        // Foreground pressure can reclaim these leases while parked.
        if (photo) idleProjections.add(releaseIdle);
        present(false);
        return;
      }
      const b = el.getBoundingClientRect(),
        v = root.getBoundingClientRect();
      if (!v.width || !v.height || !b.width) return;
      const inView = b.left < v.right && b.right > v.left && b.top < v.bottom && b.bottom > v.top;
      const z = b.width / (el.offsetWidth || 1);
      // Selection requests the chosen document only. Waking both
      // neighbors replaces their signed pixels and reboots them on return.
      // Tour slots and out-of-range detail still use their own wake paths.
      const wake = intent.current;
      // Reattach decoded siblings before a returning canvas can accept
      // another pan. This pass cannot request a missing image.
      if (!inView && !intent.current && !(hitsOnly && root.closest('[data-colab-incoming]'))) {
        stop();
        if (hitsOnly && !photo && reuse()) present(false);
        if (photo) idleProjections.add(releaseIdle);
        // Keep the entire presentation (including native strips) mounted.
        // Neither a new document nor a decode is requested for this frame.
        return;
      }
      // A frozen real document always wins above the highest detail level.
      const available = row.levels.filter((l) => l.zoom >= z - 0.00025);
      const ordinary = available[available.length - 1];
      // A band is a detail layer, never a new substitute for the whole-level
      // capture path. Keep an approved lower picture while it fills in.
      wantBand = !ordinary && row.band && row.band.zoom >= z - 0.00025 && !badBand ? 'band' : undefined;
      if (!ordinary && !wantBand && row.topDetail && !badBand) {
        // The crop starts at the story, below its title. A vertical pan,
        // larger viewport or closer zoom can expose unapproved rows.
        const stage = el.querySelector('[data-status] > :first-child')?.getBoundingClientRect();
        if (stage && coversTop(row.topDetail, z, devicePixelRatio, stage, v)) wantBand = 'topDetail';
      }
      needsStory = !ordinary && !wantBand;
      const point = needsStory && zoomPoints.get(root);
      zoomTarget =
        !!point &&
        !root.hasAttribute('data-colab-tour-mode') &&
        point.until > performance.now() &&
        point.x >= b.left &&
        point.x < b.right &&
        point.y >= b.top &&
        point.y < b.bottom;
      // Beyond the last signed tier the real document still owns detail.
      // Give it the strongest approved cover while it boots, never treating
      // that cover as sufficient resolution or delaying the document.
      if (needsStory && index?.largeDecodedCache && row.band && !badBand) wantBand = 'band';
      // Keep a full-length fallback underneath the regional crop. A small
      // base leaves room for the detail across the entire row.
      const choice =
        ordinary ??
        (wantBand === 'topDetail'
          ? row.levels.at(-1)
          : wantBand || index?.largeDecodedCache
            ? row.levels[0]
            : undefined);
      const exact = choice && Math.abs(z - choice.zoom) < 0.00025;
      const level =
        choice &&
        !exact &&
        photo &&
        photo.cacheKey === photo.level.key &&
        photo.level.zoom > choice.zoom &&
        z > choice.zoom * 0.86
          ? photo.level
          : choice;
      if (!level) {
        reuse();
        if (!hitsOnly || photo) wakeWithCover();
        return;
      }

      if (photo?.cacheKey === level.key && key !== level.key) {
        stop();
        key = level.key;
      }
      if (key === level.key) {
        if (photo?.cacheKey === key || reuse()) present(wake);
        return;
      }
      stop();
      key = level.key;
      // A verified, already decoded URL needs neither an idle interval nor
      // a loading fallback. Paint it in the same layout commit as the canvas.
      const hit = decoded.acquire(level.key);
      if (hit) {
        if (photo) decoded.release(photo.cacheKey);
        photo = { level, url: hit, row, cacheKey: level.key };
        prepareCover(row, level, lifetime.signal);
        present(wake);
        return;
      }
      // Prefer a ready tier of this exact signature over an empty box
      // during a cold decode of a different size on another canvas.
      if (reuse() || needsStory) present(wake);
      if (wake && !photo) {
        stop();
        set(real);
        return;
      }
      // While the outgoing canvas still owns its full-size textures,
      // reserving detail for a covered tile can evict the only decoded
      // image of a sibling on the return trip. Upgrade after activation.
      if (hitsOnly || (photo && root.closest('[data-colab-incoming]'))) {
        key = undefined;
        return;
      }
      const job = (loading = new AbortController());
      // Cold capture is opportunistic. Never hold content behind a busy
      // renderer and never drop the previous level during a detail upgrade.
      const fallback =
        !photo && !needsStory
          ? window.setTimeout(() => {
              if (!job.signal.aborted && !photo) set(real);
            }, 180)
          : undefined;
      void decode(level, job.signal, level === row.levels[row.levels.length - 1])
        .then(() => {
          // The camera may have moved while the browser was decoding.
          // Re-evaluate the desired level before replacing the visible URL.
          if (job.signal.aborted || !row.levels.includes(level) || !unchanged()) {
            decoded.release(level.key);
            return;
          }
          decoded.release(level.key);
          key = undefined;
          sync(true);
        })
        .catch(() => {
          if (!job.signal.aborted) wakeWithCover();
        })
        .finally(() => window.clearTimeout(fallback));
    };
    enter.current = () => {
      if (unchanged() && !root.closest('[data-colab-parked]')) sync(true);
    };
    const release = observe(root);
    updates.set(sync, root);
    const leadEntry = {
      root,
      frame: el,
      row,
      sync,
      releaseIdle,
      signal: lifetime.signal,
      canCompact: () => !!photo && photo.cacheKey === photo.level.key && !superseded && !intent.current,
      compacted: () =>
        photo && photo.cacheKey !== photo.level.key && !superseded && !loading ? photo.level : undefined,
      restore: () => {
        if (!superseded && reuse()) present(intent.current);
      },
    };
    leadEntries.add(leadEntry);
    const expired = (style = false) => {
      if (index && (!key || row.levels.some((l) => l.key === key)) && (!photo || row.levels.includes(photo.level)))
        return;
      if (
        style &&
        unchanged() &&
        photo &&
        !row.levels.includes(photo.level) &&
        !root.closest('[data-colab-parked]') &&
        (superseded || el.querySelector('img[data-colab-photo]'))
      ) {
        // The stale source is no longer a valid thumbnail. Keep only
        // this paint, inert and explicitly labeled, until replacement.
        stop();
        superseded = true;
        set({ wake: true, previous: { photo, done: fail } });
      } else fail();
    };
    revisions.add(expired);

    sync(true);
    schedule();
    return () => {
      enter.current = undefined;
      bandFailure.current = undefined;
      lifetime.abort();
      idleProjections.delete(releaseIdle);
      updates.delete(sync);
      leadEntries.delete(leadEntry);
      revisions.delete(expired);
      release();

      retire();
    };
  }, [ref, row]);
  if (atlas === null && scoped && allow) return { wake: active };
  return row
    ? {
        wake: active || view.wake,
        needsStory: view.needsStory,
        zoomTarget: view.photo?.row === row && view.zoomTarget,
        height: row.height,
        previous: unchanged() && view.previous?.photo.row === row ? view.previous : undefined,
        photo:
          unchanged() && view.photo?.row === row && row.levels.includes(view.photo.level)
            ? {
                ...view.photo,
                band: view.band && row[view.band],
                bandFailure: bandFailure.current,
                keepTop: view.needsStory,
              }
            : undefined,
      }
    : undefined;
}
// Hold a single mounted presentation through a media change. This is
// separate from the new row: no signature, hit target or comment identity
// transfers. Released strips and the base share the existing pixel budget.
export function useProfileCover(photo: Photo | undefined, identity: string, eligible: boolean) {
  type Presentation = { photo: Photo; identity: string; dpr: number };
  const [held, set] = useState<Presentation>();
  const painted = React.useRef<Presentation>();
  // An unrelated render may run between a silent DPR change and its
  // notification. Reuse the same mounted layer as an inert cover now.
  const prior = painted.current;
  const early =
    !held && !photo && eligible && prior?.identity === identity && index?.rows.includes(prior.photo.row) && !unchanged()
      ? prior
      : undefined;
  useLayoutEffect(() => {
    painted.current = undefined;
    if (early && decoded.acquire(early.photo.cacheKey)) set(early);
    if (!photo || !eligible || held || !index) return;
    const current = { photo, identity, dpr: index.dpr };
    painted.current = current;
    const hold = () => {
      if (index?.rows.includes(photo.row) && decoded.acquire(photo.cacheKey)) set(current);
    };
    beforeChange.add(hold);
    return () => {
      beforeChange.delete(hold);
    };
  }, [photo, eligible, identity, held, early]);
  useLayoutEffect(() => {
    if (!held) return;
    const clear = () => set(undefined);
    revisions.add(clear);
    const timeout = window.setTimeout(clear, 8500);
    return () => {
      window.clearTimeout(timeout);
      revisions.delete(clear);
      decoded.release(held.photo.cacheKey);
    };
  }, [held]);
  const current =
    held &&
    eligible &&
    held.identity === identity &&
    !disabled &&
    held.photo.row.levels[0]?.key !== photo?.row.levels[0]?.key
      ? held
      : undefined;
  useLayoutEffect(() => {
    if (held && !current) set(undefined);
  }, [held, current]);
  if (early) return { ...early, done: () => {} };
  return current && { ...current, done: () => set((value) => (value === current ? undefined : value)) };
}
type SharpStrip = { strip: NativeStrip; url: string };
function SharpBand({
  image,
  band,
  onFailure,
  onPaintable,
  frozen,
  previous,
  preparing,
  dpr,
}: {
  image: RefObject<HTMLImageElement | null>;
  band: NativeBand;
  onFailure?: () => void;
  onPaintable: (band: NativeBand) => void;
  frozen: boolean;
  previous: boolean;
  preparing: boolean;
  dpr: number;
}) {
  const [painted, setPainted] = useState<SharpStrip[]>([]);
  const [nativeScale, setNativeScale] = useState(false);
  const required = React.useRef<NativeStrip[]>([]);
  const loaded = React.useRef(new Set<string>());
  const paused = React.useRef(frozen);
  paused.current = frozen;
  useLayoutEffect(() => {
    const img = image.current;
    const stage = img?.parentElement;
    const root = img?.closest('[data-colab-canvas]');
    if (!img || !stage || !root) return;
    const life = new AbortController();
    const painted = new Map<string, SharpStrip>();
    const wanted = new Set<string>();
    const trailing = new Set<string>();
    const factor = band.zoom * dpr;
    let pending: { key: string; abort: AbortController } | undefined;
    let request: ReturnType<typeof requestAnimationFrame> | undefined;
    let sampling: boolean | undefined;
    let lastTop = 0;
    let direction = 1;
    const refresh = (hitsOnly = false) => {
      const stageRect = stage.getBoundingClientRect(),
        viewport = root.getBoundingClientRect();
      const z = stageRect.width / (stage.offsetWidth || 1);
      // An offscreen paused document can retire after its signed strips
      // have already painted. Reattach those hits immediately on remount.
      const outside = stageRect.right <= viewport.left || stageRect.left >= viewport.right;
      if (!unchanged() || !z) return;
      if (paused.current || root.closest('[data-colab-parked]') || (outside && !hitsOnly)) {
        pending?.abort.abort();
        pending = undefined;
        return;
      }
      const direct = nearNativeScale(z, band.zoom);
      if (sampling !== direct) {
        sampling = direct;
        setNativeScale(direct);
      }
      const top = (viewport.top - stageRect.top) * (factor / z) + band.dy;
      const bottom = (viewport.bottom - stageRect.top) * (factor / z) + band.dy;
      if (Math.abs(top - lastTop) > 1) direction = top >= lastTop ? 1 : -1;
      lastTop = top;
      const { visible, nearby, lead } = stripWindow(band.strips, top, bottom, direction);
      required.current = visible;
      if (visible.length > 5) {
        if (!outside) onFailure?.();
        return;
      }
      const order = [...visible, ...nearby];
      wanted.clear();
      for (const strip of order) wanted.add(strip.key);
      if (pending && !wanted.has(pending.key)) {
        pending.abort.abort();
        pending = undefined;
      }
      let changed = false;
      for (const [key] of painted)
        if (!wanted.has(key)) {
          painted.delete(key);
          loaded.current.delete(key);
          decoded.release(key);
          trailing.add(key);
          changed = true;
        }
      for (const key of wanted) trailing.delete(key);
      while (trailing.size > 2) {
        const key = trailing.values().next().value!;
        trailing.delete(key);
        decoded.evictUnused(key);
      }
      for (const strip of order)
        if (!painted.has(strip.key)) {
          const url = decoded.acquire(strip.key);
          if (url) {
            painted.set(strip.key, { strip, url });
            changed = true;
          }
        }
      if (changed) setPainted([...painted.values()].sort((a, b) => a.strip.y - b.strip.y));
      const missing = [...visible, ...(lead ? [lead] : [])].find((s) => !painted.has(s.key));
      if (hitsOnly || !missing || pending) return;
      const job = { key: missing.key, abort: new AbortController() };
      pending = job;
      void decode(missing, job.abort.signal, false)
        .then(() => {
          if (life.signal.aborted || job.abort.signal.aborted || paused.current || !wanted.has(missing.key)) {
            decoded.release(missing.key);
            return;
          }
          // The lease becomes the painted lease. No duplicate acquisition.
          const url = decoded.peek(missing.key)?.src;
          if (!url) {
            decoded.release(missing.key);
            return;
          }
          painted.set(missing.key, { strip: missing, url });
          setPainted([...painted.values()].sort((a, b) => a.strip.y - b.strip.y));
        })
        .catch(() => {
          if (!paused.current && !job.abort.signal.aborted && !life.signal.aborted) onFailure?.();
        })
        .finally(() => {
          if (pending === job) {
            pending = undefined;
            if (!life.signal.aborted) schedule();
          }
        });
    };
    const schedule = () => {
      if (request === undefined)
        request = requestAnimationFrame(() => {
          request = undefined;
          refresh();
        });
    };
    root.addEventListener(CANVAS_MOVED_EVENT, schedule);
    window.addEventListener('resize', schedule);
    // Lease already decoded sharp detail in the same commit as a warm
    // canvas return. The settle path still owns fresh requests and decodes.
    refresh(true);
    schedule();
    return () => {
      life.abort();
      root.removeEventListener(CANVAS_MOVED_EVENT, schedule);
      window.removeEventListener('resize', schedule);
      pending?.abort.abort();
      if (request !== undefined) cancelAnimationFrame(request);
      // Mount lifetime is not cache lifetime. Let the common pixel budget
      // reclaim released strips, instead of discarding a revisit's pixels.
      for (const key of painted.keys()) decoded.release(key);
    };
  }, [band, image, onFailure, dpr]);
  const factor = band.zoom * dpr;
  return painted.map(({ strip, url }) => (
    <img
      key={strip.key}
      src={url}
      data-colab-native-strip={previous || preparing ? undefined : strip.y}
      data-colab-retiring-strip={previous ? strip.y : undefined}
      onLoad={() => {
        loaded.current.add(strip.key);
        if (!frozen && required.current.length && required.current.every((s) => loaded.current.has(s.key)))
          onPaintable(band);
      }}
      alt=""
      aria-hidden
      draggable={false}
      style={{
        pointerEvents: 'none',
        position: 'absolute',
        maxWidth: 'none',
        visibility: preparing ? 'hidden' : undefined,
        imageRendering: nativeScale ? 'pixelated' : undefined,
        left: -band.dx / factor,
        top: (strip.cropY - band.dy) / factor,
        width: strip.cols / factor,
        height: strip.rows / factor,
      }}
    />
  ));
}
export function PhotoLayer({
  photo,
  previous = false,
  preparing = false,
  dpr = devicePixelRatio,
  onReady,
}: {
  photo: Photo;
  previous?: boolean;
  preparing?: boolean;
  dpr?: number;
  onReady?: () => void;
}) {
  const { level: l, url } = photo;
  const image = React.useRef<HTMLImageElement>(null);
  const factor = l.zoom * dpr;
  const [paintable, setPaintable] = useState<NativeBand>();
  const { band, topDetail } = photo.row;
  // Keep each layer in its own projection. When zooming into a warmed
  // page the old strips stay at their original scale until the new crop
  // has loaded in the DOM. A revised band cannot inherit this permission.
  const promoting = !!topDetail && photo.band === topDetail && paintable === band;
  // The regional crop can still cover part of a taller viewport. Keep
  // that exact region if the next band misses, until real pixels replace it.
  const retainingTop =
    !!topDetail && paintable === topDetail && photo.band !== topDetail && (!!photo.band || !!photo.keepTop);
  const painted = (next: NativeBand) => {
    if (previous || next !== photo.band) return;
    // A lower detail band is useful below a regional crop, but does
    // not replace the sharper rows while the real story is starting.
    if (!retainingTop || !photo.keepTop) setPaintable(next);
    onReady?.();
  };
  return (
    <>
      <img
        ref={image}
        data-colab-photo={previous || preparing ? undefined : l.bucket}
        data-colab-asset={previous || preparing ? undefined : l.key}
        data-colab-retiring-photo={previous ? '' : undefined}
        src={url}
        onLoad={photo.band ? undefined : onReady}
        aria-hidden
        alt=""
        draggable={false}
        style={{
          pointerEvents: 'none',
          position: 'absolute',
          maxWidth: 'none',
          visibility: preparing ? 'hidden' : undefined,
          left: -l.dx / factor,
          top: -l.dy / factor,
          width: l.cols / factor,
          height: l.rows / factor,
        }}
      />
      {band && (photo.band === band || promoting) && (
        <SharpBand
          key={band.strips[0]?.key}
          image={image}
          band={band}
          onFailure={photo.bandFailure}
          onPaintable={painted}
          dpr={dpr}
          previous={previous}
          preparing={preparing}
          frozen={previous || promoting}
        />
      )}
      {topDetail && (photo.band === topDetail || retainingTop) && (
        <SharpBand
          key={topDetail.strips[0]?.key}
          image={image}
          band={topDetail}
          onFailure={photo.bandFailure}
          onPaintable={painted}
          dpr={dpr}
          previous={previous}
          preparing={preparing}
          frozen={previous || retainingTop}
        />
      )}
    </>
  );
}
