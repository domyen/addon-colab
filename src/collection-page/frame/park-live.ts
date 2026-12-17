// Inlined in previewHead before the renderer takes references. Strictly confined
// to our same-origin Live child, never the manager, standalone stories or frozen layers.
export function installParking(w: Window & typeof globalThis) {
  const frame = w.frameElement;
  const host = frame?.closest('[data-colab-kept]');
  const params = new URLSearchParams(w.location.search);
  if (
    !host ||
    !frame?.matches('iframe[data-story-frame-iframe]') ||
    !frame.closest('[data-story-frame-live]') ||
    w.location.pathname !== '/iframe.html' ||
    params.has('freeze') ||
    params.get('viewMode') !== 'story' ||
    params.get('id') !== frame.closest('[data-story-frame]')?.getAttribute('data-story-frame')
  )
    return;

  const doc = w.document;
  const canvas = frame.closest('[data-story-frame-root]');
  const owner = frame.closest('[data-story-frame]');
  const lease = owner?.parentElement;
  const auto = params.get('embed') === 'true' && owner?.hasAttribute('data-colab-auto-live');
  const raf = w.requestAnimationFrame.bind(w),
    caf = w.cancelAnimationFrame.bind(w);
  const later = w.setTimeout.bind(w),
    every = w.setInterval.bind(w),
    clear = w.clearTimeout.bind(w);
  const now = () => w.performance.now();
  type Job = { handle: number; due: number; remaining: number; arm: () => void };
  const timers = new Map<number, Job>(),
    frames = new Map<number, Job>();
  let parked = false;
  // Keep a stable public handle even when the native handle changes. Use
  // browser-issued IDs to prevent collisions with other users of the timer pool.
  const schedule =
    (repeat: boolean) =>
    (fn: TimerHandler, delay = 0, ...args: unknown[]) => {
      if (typeof fn !== 'function') return (repeat ? every : later)(fn, delay, ...args);
      const ms = Math.max(0, Number(delay) | 0);
      const invoke = () => {
        if (parked || timers.get(id) !== job) return;
        if (!repeat) timers.delete(id);
        else job.due = now() + ms;
        fn.apply(w, args);
      };
      const job: Job = {
        handle: 0,
        due: now() + ms,
        remaining: ms,
        arm() {
          job.due = now() + job.remaining;
          job.handle = later(() => {
            if (parked || timers.get(id) !== job) return;
            if (repeat) job.handle = every(invoke, ms);
            invoke();
          }, job.remaining);
        },
      };
      const id = (repeat ? every : later)(invoke, ms);
      job.handle = id;
      if (parked) clear(id);
      timers.set(id, job);
      return id;
    };
  w.setTimeout = schedule(false) as typeof w.setTimeout;
  w.setInterval = schedule(true) as typeof w.setInterval;
  w.clearTimeout = w.clearInterval = ((id?: number) => {
    const key = Number(id) | 0;
    clear(timers.get(key)?.handle ?? key);
    timers.delete(key);
  }) as typeof w.clearTimeout & typeof w.clearInterval;
  w.requestAnimationFrame = (fn) => {
    if (typeof fn !== 'function') return raf(fn);
    const invoke = (t: number) => {
      if (parked || !frames.delete(id)) return;
      fn.call(w, t);
    };
    const id = raf(invoke);
    if (parked) caf(id);
    frames.set(id, {
      handle: id,
      due: 0,
      remaining: 0,
      arm() {
        this.handle = raf(invoke);
      },
    });
    return id;
  };
  w.cancelAnimationFrame = (id) => {
    const key = Number(id) >>> 0;
    caf(frames.get(key)?.handle ?? key);
    frames.delete(key);
  };
  const animations: Animation[] = [];
  const playing = new Map<HTMLMediaElement, string>();
  let pressedDuringMotion = false;
  const update = () => {
    const moving = !!auto && !!canvas?.hasAttribute('data-colab-camera-moving');
    if (!moving) pressedDuringMotion = false;
    // Keep the last actual pixels and the same connected document. Only quiesce a
    // passive, already-painted Auto preview, never boot, editing or manual Play.
    const idlePreview =
      moving &&
      !pressedDuringMotion &&
      frame.getAttribute('aria-hidden') !== 'true' &&
      !lease?.hasAttribute('data-colab-motion-protected') &&
      frame.ownerDocument.activeElement !== frame;
    const next =
      host.hasAttribute('data-colab-parked') || frame.hasAttribute('data-story-frame-retained') || idlePreview;
    if (next === parked) return;
    parked = next;
    if (parked) {
      const at = now();
      for (const job of frames.values()) caf(job.handle);
      for (const job of timers.values()) {
        job.remaining = Math.max(0, job.due - at);
        clear(job.handle);
      }
      for (const a of doc.getAnimations()) {
        if (a.playState !== 'running') continue;
        try {
          a.pause();
          animations.push(a);
        } catch {
          /* Not seekable. */
        }
      }
      for (const el of doc.querySelectorAll<HTMLMediaElement>('video,audio')) {
        if (el.paused || el.ended || el.srcObject || !el.currentSrc) continue;
        playing.set(el, el.currentSrc);
        el.pause();
      }
    } else {
      for (const job of timers.values()) job.arm();
      for (const job of frames.values()) job.arm();
      for (const a of animations.splice(0)) {
        try {
          if (a.playState === 'paused') a.play();
        } catch {
          /* The renderer retired it. */
        }
      }
      for (const [el, src] of playing) {
        if (el.isConnected && el.currentSrc === src && el.paused && !el.ended && !el.srcObject)
          void el.play().catch(() => {});
      }
      playing.clear();
    }
  };
  const observer = new w.MutationObserver(update);
  observer.observe(frame, {
    attributes: true,
    attributeFilter: auto ? ['data-story-frame-retained', 'aria-hidden'] : ['data-story-frame-retained'],
  });
  observer.observe(host, { attributes: true, attributeFilter: ['data-colab-parked'] });
  // If a real input event lands before the settle microtask, resume the passive
  // preview synchronously without swallowing that event or taking back its focus.
  const engage = (event: Event) => {
    if (!event.isTrusted || (event.type === 'pointerdown' && (event as PointerEvent).button !== 0)) return;
    if (!canvas?.hasAttribute('data-colab-camera-moving')) return;
    pressedDuringMotion = true;
    update();
  };
  if (auto && canvas && lease) {
    observer.observe(canvas, { attributes: true, attributeFilter: ['data-colab-camera-moving'] });
    observer.observe(lease, { attributes: true, attributeFilter: ['data-colab-motion-protected'] });
    w.addEventListener('focus', engage, true);
    w.addEventListener('pointerdown', engage, true);
  }
  w.addEventListener(
    'pagehide',
    () => {
      observer.disconnect();
      if (auto) {
        w.removeEventListener('focus', engage, true);
        w.removeEventListener('pointerdown', engage, true);
      }
    },
    { once: true },
  );
  update();
}
export const PARK_LIVE_SCRIPT = `<script data-colab-park-live>(${String(installParking)})(window);</script>`;
