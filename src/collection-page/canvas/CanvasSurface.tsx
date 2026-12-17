/**
 * The collection page's canvas: an area that pans and zooms, with the story frames placed on it at
 * their world positions. Plain positioned elements under one CSS transform (`translate(x, y) scale(zoom)`).
 *
 * - Pan: drag in hand mode, drag anywhere with the middle button or while Space is held, scroll
 *   (Shift+scroll goes sideways), or the arrow keys while the canvas itself has focus.
 * - Zoom (10% to 400%): pinch or Ctrl/⌘+scroll around the pointer, the toolbar's zoom controls, or
 *   + and − (0 for 100%, Shift+1 to fit) while focus is on the canvas and not in a text box.
 * - Pan and zoom are kept for the browser tab (sessionStorage), never in the file. The first visit
 *   zooms to fit.
 * - Frames load near the visible area and unload far from it: the area is their observer root (`data-story-frame-root`).
 * - Jumping to a thread centres its pin, or fits the story when there is no attached element.
 * - Anything that scrolls "the stories' scroller" to bring something into view (a focused control,
 *   a pin inside a story) pans instead: `scrollIntoScroller` sends a `PAN_EVENT` to an element marked
 *   `data-colab-pan`, and a browser scroll of the area (focus) is turned into a pan.
 * - Tab moves through the stories in reading order (top to bottom, left to right), not the order
 *   their elements were added in, then to the floating controls (`controls`, the zoom panel).
 * - The floating controls sit over the area, outside the part that pans and zooms. Presses and the
 *   wheel on them never pan, and focusing them never pans. They fade out while a story's size label
 *   (shown while its width or height is set) would be under them.
 */
import React, {
  forwardRef,
  useMemo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { ThemeProvider, styled, useTheme } from 'storybook/theming/emotion';

import { resolveTheme } from '../../ui-theme';

import { CANVAS_MOVED_EVENT, PAN_EVENT, type PanEventDetail } from '../comments/frame-geometry';
import { framePointInPage } from '../frame/zoom-wheel';
import { startMarquee } from './marquee';
import { canvasInputs } from './frame-input';
import { isTyping } from '../comments/use-threads';
import { storyFrameQueue } from '../frame/load-queue';
import { isCollectionParked, useParked } from '../parked';
import { ControlScaleContext, createCanvasControlScale } from './control-scale';
import { type CanvasBackground, DEFAULT_CANVAS_BACKGROUND, canvasColors, canvasScheme } from './canvas-background';
import {
  type Point,
  type Rect,
  START_VIEWPORT,
  type Size,
  type Viewport,
  dotGrid,
  fitViewport,
  focusPinViewport,
  focusViewport,
  panBy,
  parseStoredViewport,
  screenToWorld,
  stepZoom,
  tweenViewport,
  viewportStorageKey,
  wheelDeltaToPixels,
  wheelZoomFactor,
  zoomAt,
} from './canvas-geometry';

/** While the view pans or zooms, stories wait this long after the last move before they boot. */
const MOVE_SETTLE_MS = 150;
/** Save a pointer/wheel gesture only after it settles, not once per repaint. */
const PERSIST_SETTLE_MS = 150;
/** The arrow keys pan this far (screen px), and with Shift. */
const KEY_PAN = 50;
const KEY_PAN_LARGE = 200;
/** Margin kept around something brought into view (screen px). */
const REVEAL_MARGIN = 24;
/** How long `focus` takes to move the view. */
const FOCUS_MS = 240;

/** What the page can do with the canvas. */
export interface CanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  /** To 100%, around the middle of the area. */
  resetZoom: () => void;
  /** Shows every story. */
  fit: () => void;
  /** The world point under a client point (e.g. where something was dropped). */
  worldAt: (client: Point) => Point;
  /** The current zoom. */
  zoom: () => number;
  /** Keep the same point of the story at the centre when a provisional layout settles. */
  preserveAnchor: (before: (Rect & { id: string })[], after: ReadonlyMap<string, Point>) => void;
  /** Pans so that a client rect is in view (with a margin), moving as little as possible. */
  reveal: (client: ClientBox) => void;
  /**
   * Fits a story, or centres a pin with its element at 100% or the current closer zoom: a short move,
   * or at once with reduced motion. Any other pan or zoom stops it.
   */
  focus: (client: ClientBox, element?: ClientBox) => void;
}

type ClientBox = { left: number; top: number; width: number; height: number };

interface CanvasSurfaceProps {
  collectionId: string;
  label: string;
  /** The world box around every story, for zoom to fit; undefined while there are none. */
  bounds: () => Rect | undefined;
  /** Ids of the stories in reading order, for Tab. */
  readingOrder: () => readonly string[];
  onMarquee?: (ids: string[], extend: boolean) => void;
  /** Something is being moved or resized: live stories let the pointer through. */
  interacting: boolean;
  /** Drop target highlight. */
  dropActive: boolean;
  /**
   * Floating controls (the zoom panel), fixed over the area, given the current zoom. Controls that
   * take presses must carry `data-colab-canvas-controls`. Rendered with the surface, so the zoom they show changes in the
   * same frame as the picture.
   */
  controls?: (zoom: number) => React.ReactNode;
  /** The dot grid and the colour behind the stories (the person's own setting). */
  background?: CanvasBackground;
  children: React.ReactNode;
}

/** The floating controls' marker: nothing on them pans the canvas. */
const CONTROLS = '[data-colab-canvas-controls]';
/** Elements that Space activates, so a Space press on one is left to it while it has the keyboard. */
const CONTROL = 'button, [role="button"], [role="switch"], [role="checkbox"], [role="radio"], [role="tab"]';

const Root = styled.div(({ theme }) => ({
  position: 'relative',
  flex: '1 1 auto',
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
  outline: 'none',
  cursor: 'default',
  touchAction: 'none',
  // A dot in the middle of each tile (so the tile edges are clear and no seams show at any size);
  // tile size and position follow the view (`gridStyle`), colours the background setting (`fillStyle`).
  backgroundColor: 'var(--colab-canvas-fill)',
  '&[data-dots]': {
    backgroundImage: 'radial-gradient(circle at center, var(--colab-canvas-dot) 1px, transparent 1.5px)',
  },
  '&[data-space]:not([data-panning])': { cursor: 'grab' },
  '&[data-panning]': { cursor: 'grabbing' },
  // Pan takes precedence over item controls. Floating zoom controls sit outside the surface.
  '&:is([data-space], [data-panning]) [data-view="canvas"] *': { cursor: 'inherit' },
  '&:focus-visible, &[data-drop-active]': { boxShadow: `inset 0 0 0 2px ${theme.color.secondary}` },
  // Frozen stories take no input: the pointer pans and zooms the canvas and drops land on it. Once
  // frozen, a paused iframe takes the pointer so element pickers can see into it, and passes the
  // wheel on to the canvas (frame/paused-frame.ts). While a story is moved or resized, or anything
  // is dragged (a story from the sidebar, from its start) or panned, every story lets it through.
  '& [data-story-frame]:not([data-story-frame-live]) iframe:not([data-story-frame-open])': { pointerEvents: 'none' },
  '& [data-colab-marquee]': {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: 5,
    boxSizing: 'border-box',
    border: `1px solid ${theme.color.secondary}`,
    background: 'rgba(30,150,255,.12)',
  },
  '&:is([data-selecting],[data-interacting],[data-panning],[data-space]) [data-colab-hover]': { display: 'none' },
  '&[data-selecting] iframe, &[data-interacting] iframe, &[data-panning] iframe, &[data-space] iframe': {
    pointerEvents: 'none',
  },
  // Never propagate the per-frame inverse zoom into story headers or fixed controls.
  // They don't counter-scale. Pins, resize handles and overlays still inherit it.
  [`& [data-story-frame] > header, & ${CONTROLS}`]: { '--colab-unzoom': '1' },
  // Don't propagate inverse zoom through every retained frame. The camera
  // sets it locally on near and protected owners before the same paint.
  '&[data-colab-scoped-inverse] [data-colab-item]': { '--colab-unzoom': '1' },
  [`& ${CONTROLS}[data-colab-covered]`]: { opacity: 0, pointerEvents: 'none' },
}));

const Surface = styled.div({
  position: 'absolute',
  top: 0,
  left: 0,
  width: 0,
  height: 0,
  transformOrigin: '0 0',
});

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

function tabbables(container: Element): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      element.getAttribute('aria-hidden') !== 'true' &&
      !element.closest('[inert]') &&
      element.getClientRects().length > 0,
  );
}

function readStoredViewport(collectionId: string): Viewport | undefined {
  try {
    return parseStoredViewport(sessionStorage.getItem(viewportStorageKey(collectionId)));
  } catch {
    return undefined;
  }
}

function transformOf(view: Viewport): string {
  return `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
}

/** The background dot grid's tile size and position for a view. */
function gridStyle(view: Viewport): { backgroundSize: string; backgroundPosition: string } {
  const grid = dotGrid(view);
  return { backgroundSize: `${grid.size}px ${grid.size}px`, backgroundPosition: `${grid.x}px ${grid.y}px` };
}

/** The colour behind the stories and of the dots, from the background setting and the theme. */
function fillStyle(background: CanvasBackground, theme: { background: { app: string }; appBorderColor: string }) {
  const colors = canvasColors(background.fill, { color: theme.background.app, dot: theme.appBorderColor });
  return { ['--colab-canvas-fill' as string]: colors.color, ['--colab-canvas-dot' as string]: colors.dot };
}

export const CanvasSurface = forwardRef<CanvasHandle, CanvasSurfaceProps>(function CanvasSurface(
  {
    collectionId,
    label,
    bounds,
    readingOrder,
    onMarquee,
    interacting,
    dropActive,
    controls,
    background = DEFAULT_CANVAS_BACKGROUND,
    children,
  },
  ref,
) {
  const theme = useTheme();
  // On a fixed background colour, what is drawn on the canvas uses the theme that reads on it. Always
  // the same provider, so changing the background never remounts (and reloads) the stories.
  const scheme = canvasScheme(background.fill);
  const contentTheme = useMemo(() => (scheme && scheme !== theme.base ? resolveTheme(scheme) : theme), [scheme, theme]);
  const rootRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [controlScale] = useState(createCanvasControlScale);
  const [stored] = useState(() => readStoredViewport(collectionId));
  const initial = stored ?? START_VIEWPORT;
  const viewRef = useRef<Viewport>(initial);
  const [level, setLevel] = useState(initial.zoom);
  const [panning, setPanning] = useState(false);

  const latest = useRef({ bounds, readingOrder });
  latest.current = { bounds, readingOrder };

  // The running `focus` move: its frame and where it ends.
  const move = useRef<{ frame: number; to: Viewport } | null>(null);

  // An explicit Fit can include unmeasured placeholders. Preserve that request as
  // the first real sizes arrive, until the user moves the camera or loading settles.
  const fitting = useRef(false);
  const transient = useRef<Viewport | null>(null);
  // Integrate each input against the previous logical camera. Publish one
  // transform per display frame, even on a high-rate trackpad. React only
  // needs the level for the controls. Never read layout after painting.
  const paintFrame = useRef<number | null>(null);
  const save = useCallback(() => {
    const view = viewRef.current;
    if (view === transient.current || isCollectionParked(collectionId)) return;
    try {
      sessionStorage.setItem(viewportStorageKey(collectionId), JSON.stringify(view));
    } catch {
      // The camera still works when storage is unavailable.
    }
  }, [collectionId]);
  const persist = useRef<{ at: number; timer: number | null }>({ at: 0, timer: null });
  const flushSave = useCallback(() => {
    const pending = persist.current;
    if (pending.timer !== null) window.clearTimeout(pending.timer);
    pending.timer = null;
    save();
  }, [save]);
  const scheduleSave = useCallback(() => {
    const pending = persist.current;
    pending.at = performance.now() + PERSIST_SETTLE_MS;
    if (pending.timer !== null) return;
    const check = () => {
      const remaining = pending.at - performance.now();
      if (remaining > 0) pending.timer = window.setTimeout(check, Math.ceil(remaining));
      else flushSave();
    };
    pending.timer = window.setTimeout(check, PERSIST_SETTLE_MS);
  }, [flushSave]);

  // Do not update an invisible grid. Realign it before showing it again.
  const paintGrid = useCallback((view: Viewport) => {
    const root = rootRef.current;
    if (!root?.hasAttribute('data-dots')) return;
    const { backgroundSize, backgroundPosition } = gridStyle(view);
    if (root.style.backgroundSize !== backgroundSize) root.style.backgroundSize = backgroundSize;
    if (root.style.backgroundPosition !== backgroundPosition) root.style.backgroundPosition = backgroundPosition;
  }, []);
  useLayoutEffect(() => paintGrid(viewRef.current), [background.dots, paintGrid]);

  const painted = useRef(initial);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root) return controlScale.attach(root, painted.current);
  }, [controlScale]);
  // The existing boot hold defines the same moving/settled boundary for passive Live
  // previews. Keep the marker on the single canvas root, not one React write per frame.
  const canParkLive = useMemo(() => !!document.querySelector('meta[name="colab-park-live"]'), []);
  const settlePreviewMotion = useCallback(() => rootRef.current?.removeAttribute('data-colab-camera-moving'), []);
  const paint = useCallback(
    (inGesture = false) => {
      paintFrame.current = null;
      const next = viewRef.current;
      const root = rootRef.current;
      if (!root || !surfaceRef.current) return;
      surfaceRef.current.style.transform = transformOf(next);
      if (next.zoom !== painted.current.zoom) {
        root.style.setProperty('--colab-unzoom', String(1 / next.zoom));
        setLevel(next.zoom);
      }
      painted.current = next;
      controlScale.move(next);
      paintGrid(next);
      root.dispatchEvent(new Event(CANVAS_MOVED_EVENT, { bubbles: true }));
      if (!isCollectionParked(collectionId)) {
        if (canParkLive && !root.hasAttribute('data-colab-camera-moving'))
          root.setAttribute('data-colab-camera-moving', '');
        storyFrameQueue.hold(MOVE_SETTLE_MS, canParkLive ? settlePreviewMotion : undefined);
      }
      if (inGesture) scheduleSave();
      else flushSave();
    },
    [canParkLive, collectionId, controlScale, flushSave, paintGrid, scheduleSave, settlePreviewMotion],
  );
  const applyView = useCallback(
    (next: Viewport, defer = false) => {
      fitting.current = false;
      const current = viewRef.current;
      if (current.x === next.x && current.y === next.y && current.zoom === next.zoom) return;
      viewRef.current = next;
      if (defer) {
        paintFrame.current ??= requestAnimationFrame(() => paint(true));
      } else {
        if (paintFrame.current !== null) cancelAnimationFrame(paintFrame.current);
        paint();
      }
    },
    [paint],
  );
  const setView = useCallback(
    (next: Viewport, defer = false) => {
      if (move.current) cancelAnimationFrame(move.current.frame);
      move.current = null;
      applyView(next, defer);
    },
    [applyView],
  );
  useEffect(() => {
    const flush = () => {
      if (paintFrame.current !== null || persist.current.timer !== null) flushSave();
    };
    const host = rootRef.current?.closest('[data-colab-kept]');
    host?.addEventListener('colab-before-park', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      host?.removeEventListener('colab-before-park', flush);
      window.removeEventListener('pagehide', flush);
      storyFrameQueue.cancelSettled(settlePreviewMotion);
      settlePreviewMotion();
      flush();
      if (move.current) cancelAnimationFrame(move.current.frame);
      if (paintFrame.current !== null) cancelAnimationFrame(paintFrame.current);
      paintFrame.current = null;
    };
  }, [flushSave, settlePreviewMotion]);

  const size = useCallback((): Size => {
    const root = rootRef.current;
    return { width: root?.clientWidth ?? 0, height: root?.clientHeight ?? 0 };
  }, []);

  const fit = useCallback(() => {
    const box = latest.current.bounds();
    const area = size();
    if (!box || !area.width || !area.height) return setView(START_VIEWPORT);
    setView(fitViewport(box, area));
    fitting.current = !!rootRef.current?.querySelector(
      '[data-story-frame-status="idle"], [data-story-frame-status="queued"], [data-story-frame-status="loading"]',
    );
  }, [setView, size]);

  // The first visit (nothing kept for this tab) zooms to fit, once the stories have been laid out.
  const fitted = useRef(!!stored);
  useLayoutEffect(() => {
    if (fitted.current) return;
    const area = size();
    if (!area.width || !area.height) return;
    if (!latest.current.bounds()) return;
    fitted.current = true;
    fit();
    // On first visit keep the item under the centre anchored as measurements arrive.
    fitting.current = false;
  });

  const zoomAround = useCallback(
    (zoom: (current: number) => number, anchor?: Point) => {
      const area = size();
      const current = viewRef.current;
      setView(zoomAt(current, anchor ?? { x: area.width / 2, y: area.height / 2 }, zoom(current.zoom)));
    },
    [setView, size],
  );

  const reveal = useCallback(
    (client: ClientBox) => {
      const root = rootRef.current;
      if (!root) return;
      const box = root.getBoundingClientRect();
      const along = (start: number, length: number, viewStart: number, viewLength: number) => {
        const from = viewStart + REVEAL_MARGIN;
        const to = viewStart + viewLength - REVEAL_MARGIN;
        if (start >= from && start + length <= to) return 0;
        if (length > to - from || start < from) return from - start;
        return to - (start + length);
      };
      const dx = along(client.left, client.width, box.left, root.clientWidth);
      const dy = along(client.top, client.height, box.top, root.clientHeight);
      if (dx || dy) setView(panBy(viewRef.current, dx, dy));
    },
    [setView],
  );

  const focus = useCallback(
    (client: ClientBox, element?: ClientBox, ephemeral = false) => {
      const root = rootRef.current;
      const area = size();
      if (!root || !area.width || !area.height) return;
      const box = root.getBoundingClientRect();
      const from = viewRef.current;
      const world = (rect: ClientBox) => ({
        x: (rect.left - box.left - from.x) / from.zoom,
        y: (rect.top - box.top - from.y) / from.zoom,
        width: rect.width / from.zoom,
        height: rect.height / from.zoom,
      });
      const to = element
        ? focusPinViewport(world(client), world(element), area, from.zoom)
        : focusViewport(world(client), area);
      if (ephemeral) {
        transient.current = to;
        return setView(to);
      }
      const near = (a: Viewport, b: Viewport) =>
        Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 1e-3;
      if (move.current && near(move.current.to, to)) return;
      if (near(from, to) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setView(to);
      if (move.current) cancelAnimationFrame(move.current.frame);
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / FOCUS_MS);
        const eased = 1 - (1 - t) ** 3;
        applyView(tweenViewport(from, to, area, eased));
        if (t < 1 && move.current) move.current.frame = requestAnimationFrame(step);
        else move.current = null;
      };
      move.current = { frame: requestAnimationFrame(step), to };
    },
    [applyView, setView, size],
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoomAround((zoom) => stepZoom(zoom, 1)),
      zoomOut: () => zoomAround((zoom) => stepZoom(zoom, -1)),
      resetZoom: () => zoomAround(() => 1),
      fit,
      worldAt: (client) => {
        const box = rootRef.current?.getBoundingClientRect();
        return screenToWorld(viewRef.current, { x: client.x - (box?.left ?? 0), y: client.y - (box?.top ?? 0) });
      },
      zoom: () => viewRef.current.zoom,
      preserveAnchor: (before, after) => {
        const view = viewRef.current;
        if (move.current || panning || interacting || view === transient.current || isCollectionParked(collectionId))
          return;
        if (fitting.current) return fit();
        const area = size();
        const centre = screenToWorld(view, { x: area.width / 2, y: area.height / 2 });
        const anchor = before.find(
          (box) =>
            box.x <= centre.x && centre.x < box.x + box.width && box.y <= centre.y && centre.y < box.y + box.height,
        );
        if (!anchor) return;
        // In a progressive grid the point at the centre can be a reserved,
        // invisible tile. Following it moves stories the reader can already
        // see when an earlier row shrinks. Anchor only to painted content.
        const root = rootRef.current;
        if (
          root?.closest('[data-colab-progressive]') &&
          root.querySelector(`[data-colab-item="${CSS.escape(anchor.id)}"] [data-colab-paint="pending"]`)
        )
          return;
        const next = after.get(anchor.id);
        if (next && (next.x !== anchor.x || next.y !== anchor.y))
          setView(panBy(view, (anchor.x - next.x) * view.zoom, (anchor.y - next.y) * view.zoom));
      },
      reveal,
      focus,
    }),
    [zoomAround, fit, reveal, focus, panning, interacting, size, setView],
  );

  // While a story's width or height is set (drag or keys) its size label shows; the floating controls fade
  // out whenever it would be under them. Checked every frame while a label is on the canvas.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const controls = root.querySelector(CONTROLS);
      const label = root.querySelector('[data-colab-width-label], [data-colab-height-label]');
      const a = controls?.getBoundingClientRect();
      const b = label?.getBoundingClientRect();
      const covered = !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      controls?.toggleAttribute('data-colab-covered', covered);
      if (label) frame = requestAnimationFrame(check);
    };
    const observer = new MutationObserver(() => {
      if (!frame) check();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  // Wheel: pan, or zoom around the pointer with Ctrl/⌘ (and a trackpad pinch). Not passive, so the
  // preview never scrolls. A wheel a story's comment layer already used (inner scroll) is left alone.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      if ((event.target as Element | null)?.closest?.(CONTROLS)) return;
      const dx = wheelDeltaToPixels(event.deltaX, event.deltaMode, event.deltaMode === 2 ? root.clientWidth : 0);
      const dy = wheelDeltaToPixels(event.deltaY, event.deltaMode, event.deltaMode === 2 ? root.clientHeight : 0);
      if (event.ctrlKey || event.metaKey) {
        const box = root.getBoundingClientRect();
        const anchor = { x: event.clientX - box.left, y: event.clientY - box.top };
        const current = viewRef.current;
        setView(zoomAt(current, anchor, current.zoom * wheelZoomFactor(dy)), true);
        return;
      }
      // Shift turns a vertical wheel sideways where the system has not already done so.
      if (event.shiftKey && dx === 0) setView(panBy(viewRef.current, -dy, 0), true);
      else setView(panBy(viewRef.current, -dx, -dy), true);
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [setView]);

  // Scrolling the area (focus moving to something off screen, `scrollIntoScroller`) pans instead.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onScroll = () => {
      const { scrollLeft, scrollTop } = root;
      if (!scrollLeft && !scrollTop) return;
      root.scrollLeft = 0;
      root.scrollTop = 0;
      setView(panBy(viewRef.current, -scrollLeft, -scrollTop));
    };
    const onPan = (event: Event) => {
      const { dx, dy } = (event as CustomEvent<PanEventDetail>).detail;
      setView(panBy(viewRef.current, -dx, -dy));
    };
    // Same-document camera request, restricted to an opted-in development preview.
    const onGuide = (event: Event) => focus((event as CustomEvent<ClientBox>).detail, undefined, true);
    if (document.querySelector('meta[name="colab-guidance"]')) root.addEventListener('colab-guide-focus', onGuide);
    root.addEventListener('scroll', onScroll);
    root.addEventListener(PAN_EVENT, onPan);
    return () => {
      root.removeEventListener('colab-guide-focus', onGuide);
      root.removeEventListener('scroll', onScroll);
      root.removeEventListener(PAN_EVENT, onPan);
    };
  }, [setView, focus]);

  const stopPan = useRef<(() => void) | null>(null);
  const beginPan = useCallback(
    (event: PointerEvent, anywhere: boolean, onBackground: boolean, child?: Window) => {
      const root = rootRef.current!;
      if (stopPan.current) return;
      // Pointer deselection is not keyboard navigation. Leave the tab stop in
      // place without transferring :focus-visible from a keyboard move handle.
      const focused = root.ownerDocument.activeElement;
      if (!anywhere && onBackground && focused instanceof HTMLElement && root.contains(focused)) focused.blur();
      // Pointer capture belongs to the document where the press occurred.
      // A captured story moves with the camera, so its client coordinates
      // must be mapped back to the canvas, including its current zoom.
      const { pointerId } = event;
      const capture = child?.document.documentElement ?? root;
      const frame = child?.frameElement as HTMLIFrameElement | null;
      const point = (e: PointerEvent) =>
        frame && e.currentTarget === child
          ? framePointInPage(frame, e.clientX, e.clientY)
          : { x: e.clientX, y: e.clientY };
      capture.setPointerCapture(pointerId);
      const life = new AbortController();
      let last = point(event);
      let moving = anywhere;
      if (moving) setPanning(true);
      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== pointerId) return;
        const now = point(move);
        if (!moving) {
          if (Math.hypot(now.x - last.x, now.y - last.y) < 3) return;
          moving = true;
          setPanning(true);
        }
        setView(panBy(viewRef.current, now.x - last.x, now.y - last.y), true);
        last = now;
      };
      const stop = () => {
        stopPan.current = null;
        life.abort();
        if (capture.hasPointerCapture(pointerId)) capture.releasePointerCapture(pointerId);
        setPanning(false);
      };
      const onEnd = (end: PointerEvent) => {
        if (end.pointerId === pointerId) stop();
      };
      stopPan.current = stop;
      const options = { capture: true, signal: life.signal };
      for (const view of child ? [window, child] : [window]) {
        view.addEventListener('pointermove', onMove, options);
        view.addEventListener('pointerup', onEnd, options);
        view.addEventListener('pointercancel', onEnd, options);
        view.addEventListener('lostpointercapture', onEnd, options);
        view.addEventListener('pagehide', stop, options);
      }
    },
    [setView],
  );

  const parked = useParked(collectionId);
  // The manager, canvas and individual story documents can each have keyboard focus.
  // Never move focus to arm the hand. Only hand mode bypasses iframe hit testing.
  useLayoutEffect(() => {
    if (parked) return;
    const root = rootRef.current!;
    const manager = window.frameElement?.id === 'storybook-preview-iframe' ? window.parent : null;
    let held = false;
    let hand = false;
    const sync = () => root.toggleAttribute('data-space', held || hand);
    const blur = () => {
      held = hand = false;
      sync();
      stopPan.current?.();
    };
    let pointerControl: Element | null = null;
    const key = (event: KeyboardEvent) => {
      if (event.type === 'keyup') {
        if (event.code === 'Space' || event.key === ' ') {
          held = false;
          sync();
        }
        return;
      }
      if (event.key === 'Tab') {
        pointerControl = null;
        blur();
        return;
      }
      if (event.repeat && event.code === 'Space' && held) event.preventDefault();
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        isTyping(event) ||
        isCollectionParked(collectionId)
      )
        return;
      const target = event.target as HTMLElement | null;
      if (
        !target?.closest ||
        target.isContentEditable ||
        target.closest('[role="textbox"], [role="slider"], [role="menu"], [role="dialog"], [role="combobox"]')
      )
        return;
      // A mouse click on Fit or Live can leave a toolbar button focused.
      // Preserve keyboard activation unless the pointer moved onto the canvas.
      if (
        (event.key === ' ' || target.ownerDocument !== document) &&
        target.closest(CONTROL) &&
        !(target === pointerControl && root.matches(':hover') && !target.matches(':hover'))
      )
        return;
      if (target.ownerDocument === document && target !== document.body && !root.contains(target)) return;
      if (root.hasAttribute('data-selecting') && (event.key === ' ' || event.key === 'h')) stopPan.current?.();
      if (event.key === ' ') held = true;
      else if (event.key === 'h') hand = true;
      else if ((event.key === 'v' || event.key === 'Escape') && (hand || held || stopPan.current)) blur();
      else if (event.shiftKey && event.code === 'Digit1') fit();
      else if (event.shiftKey && event.code === 'Digit2') {
        const rects = Array.from(root.querySelectorAll('[data-colab-item][data-selected]'), (item) =>
          item.getBoundingClientRect(),
        );
        if (!rects.length) return;
        const left = Math.min(...rects.map((r) => r.left)),
          top = Math.min(...rects.map((r) => r.top));
        focus({
          left,
          top,
          width: Math.max(...rects.map((r) => r.right)) - left,
          height: Math.max(...rects.map((r) => r.bottom)) - top,
        });
      } else return;
      event.preventDefault();
      event.stopPropagation();
      sync();
    };
    // A click in Storybook's sidebar leaves a row focused, and a click on empty canvas never moves focus
    // (the background press is cancelled). So with the pointer over the canvas, the manager's keys are the
    // canvas's too (#76); `key` still leaves typing, menus and keyboard-activated controls alone.
    const managerKey = (event: KeyboardEvent) => {
      if (event.type === 'keyup' || event.key === 'Tab' || root.matches(':hover')) key(event);
    };
    canvasInputs.set(root, {
      key,
      blur,
      middle(event, win) {
        event.preventDefault();
        event.stopPropagation();
        beginPan(event, true, false, win);
      },
    });
    const life = new AbortController();
    const options = { signal: life.signal };
    root.addEventListener(
      'pointerdown',
      (event) => {
        pointerControl = (event.target as Element).closest('button, [role="switch"]');
      },
      { ...options, capture: true },
    );
    document.addEventListener('keydown', key, options);
    document.addEventListener('keyup', key, { ...options, capture: true });
    window.addEventListener('blur', blur, options);
    document.addEventListener('visibilitychange', blur, options);
    manager?.addEventListener(
      'pointerdown',
      (event) => {
        pointerControl = (event.target as Element).closest?.(CONTROL) ?? null;
      },
      { ...options, capture: true },
    );
    manager?.addEventListener('keydown', managerKey, { ...options, capture: true });
    manager?.addEventListener('keyup', managerKey, { ...options, capture: true });
    manager?.addEventListener('blur', blur, options);
    return () => {
      life.abort();
      canvasInputs.delete(root);
      blur();
    };
  }, [parked, collectionId, beginPan, fit, focus]);

  const onPointerDownCapture = (event: React.PointerEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    if (target.closest(CONTROLS)) return;
    const onBackground = target === rootRef.current || target === surfaceRef.current;
    const anywhere = event.button === 1 || (event.button === 0 && event.currentTarget.hasAttribute('data-space'));
    if (!anywhere && !(onBackground && event.button === 0)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!anywhere && onMarquee && event.pointerType !== 'touch') {
      if (stopPan.current) return;
      const root = event.currentTarget;
      const focused = root.ownerDocument.activeElement;
      if (focused instanceof HTMLElement && root.contains(focused)) focused.blur();
      stopPan.current = startMarquee(root, event.nativeEvent, onMarquee, () => {
        stopPan.current = null;
      });
      return;
    }
    beginPan(event.nativeEvent, anywhere, onBackground);
  };

  // Keys: arrows pan while the canvas itself has focus; + − 0 Shift+1 zoom anywhere on it outside text boxes.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (isTyping(event.nativeEvent)) return;
    const target = event.target as Element;
    if (target.closest('[role="slider"], [role="menu"], [role="dialog"]')) return;
    if (event.key === 'Escape' && target instanceof HTMLElement && target.matches('[data-colab-item-grip]')) {
      // Release the move button so Space can pan on the next drag. Let selection handle Escape too.
      target.blur();
      return;
    }
    if (target === rootRef.current) {
      const step = event.shiftKey ? KEY_PAN_LARGE : KEY_PAN;
      const pan = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[
        event.key
      ];
      if (pan) {
        event.preventDefault();
        setView(panBy(viewRef.current, pan[0]!, pan[1]!));
        return;
      }
    }
    const zoom = { '+': 1, '=': 1, '-': -1 }[event.key] as 1 | -1 | undefined;
    if (zoom) {
      event.preventDefault();
      zoomAround((current) => stepZoom(current, zoom));
    } else if (event.key === '0') {
      event.preventDefault();
      zoomAround(() => 1);
    } else if (event.code === 'Digit1' && event.shiftKey) {
      // Shift+1, as in design tools; a plain 1 is Storybook's own "focus the sidebar" shortcut.
      event.preventDefault();
      fit();
    }
  };

  // Tab follows the reading order of the stories; inside a story it follows the story's own order.
  const onKeyDownCapture = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const root = rootRef.current;
    const active = document.activeElement as HTMLElement | null;
    if (!root || !active) return;
    const back = event.shiftKey;
    const itemOf = (id: string) => root.querySelector(`[data-colab-item="${CSS.escape(id)}"]`);
    const order = latest.current.readingOrder();
    const focusItem = (from: number, step: 1 | -1): boolean => {
      for (let index = from; index >= 0 && index < order.length; index += step) {
        const element = itemOf(order[index]!);
        const list = element ? tabbables(element) : [];
        const next = step > 0 ? list[0] : list.at(-1);
        if (next) {
          next.focus();
          return true;
        }
      }
      return false;
    };
    const controlsList = () => {
      const element = root.querySelector(CONTROLS);
      return element ? tabbables(element) : [];
    };
    if (active === root) {
      if (back) return;
      if (focusItem(0, 1)) event.preventDefault();
      return;
    }
    // Shift+Tab from the first floating control: the last story in reading order.
    if (back && active.closest(CONTROLS) && controlsList()[0] === active) {
      event.preventDefault();
      if (!focusItem(order.length - 1, -1)) root.focus();
      return;
    }
    const item = active.closest('[data-colab-item]');
    if (!item || !root.contains(item)) return;
    const list = tabbables(item);
    const at = list.indexOf(active);
    if (at === -1) return;
    if (back ? at > 0 : at < list.length - 1) return;
    event.preventDefault();
    const index = order.indexOf(item.getAttribute('data-colab-item')!);
    if (focusItem(index + (back ? -1 : 1), back ? -1 : 1)) return;
    if (back) {
      root.focus();
      return;
    }
    // After the last story: the floating controls, then whatever comes after the canvas on the page.
    const first = controlsList()[0];
    if (first) {
      first.focus();
      return;
    }
    const after = tabbables(document.body).find(
      (element) =>
        !root.contains(element) && !!(root.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING),
    );
    after?.focus();
  };

  // Shift+Tab from after the canvas lands on the last story in reading order, not the last in the DOM.
  // Only for Shift+Tab itself: focus coming back from elsewhere (a closing popover) stays where it goes.
  const shiftTabAt = useRef(0);
  // A press focuses what it lands on; that must not pan the story away from under the pointer.
  const pressedAt = useRef(-Infinity);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && event.shiftKey) shiftTabAt.current = performance.now();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      // A press on the floating controls focuses nothing on the canvas: what is focused next (by a
      // key or a script) is still brought into view.
      if (rootRef.current?.contains(target) && !target.closest?.(CONTROLS)) pressedAt.current = performance.now();
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    const pressStory = () => {
      pressedAt.current = performance.now();
    };
    const root = rootRef.current;
    root?.addEventListener('colab-frame-press', pressStory);
    return () => {
      root?.removeEventListener('colab-frame-press', pressStory);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);
  const onFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const root = rootRef.current;
    const from = event.relatedTarget as Node | null;
    const target = event.target as HTMLElement;
    const byShiftTab = performance.now() - shiftTabAt.current < 300;
    if (root && from && byShiftTab && !root.contains(from) && target !== root && !target.closest(CONTROLS)) {
      const fromAfter = !!(root.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING);
      const order = latest.current.readingOrder();
      if (fromAfter && order.length) {
        for (const id of [...order].reverse()) {
          const element = root.querySelector(`[data-colab-item="${CSS.escape(id)}"]`);
          const last = element ? tabbables(element).at(-1) : undefined;
          if (last) {
            if (last !== target) last.focus();
            break;
          }
        }
      }
    }
    // Whatever gets focus on the canvas from the keyboard (or a script) is brought into view by
    // panning; focus from a press is left where it is.
    if (performance.now() - pressedAt.current < 500) return;
    const focused = document.activeElement;
    if (focused && focused !== root && root?.contains(focused) && !focused.closest(CONTROLS)) {
      reveal(focused.getBoundingClientRect());
    }
  };

  return (
    <Root
      ref={rootRef}
      data-colab-collection-scroller=""
      data-colab-canvas=""
      data-colab-collection-id={collectionId}
      data-colab-pan=""
      data-story-frame-root=""
      data-panning={panning ? '' : undefined}
      data-interacting={interacting ? '' : undefined}
      data-drop-active={dropActive ? '' : undefined}
      data-dots={background.dots ? '' : undefined}
      data-colab-canvas-fill={background.fill}
      tabIndex={0}
      role="region"
      aria-roledescription="canvas"
      aria-label={label}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - 0 Shift+1 Shift+2 H V"
      style={{
        ['--colab-unzoom' as string]: String(1 / initial.zoom),
        ...gridStyle(initial),
        ...fillStyle(background, theme),
      }}
      onPointerDownCapture={onPointerDownCapture}
      onKeyDown={onKeyDown}
      onKeyDownCapture={onKeyDownCapture}
      onFocus={onFocus}
    >
      <ThemeProvider theme={contentTheme}>
        <Surface ref={surfaceRef} data-view="canvas" style={{ transform: transformOf(initial) }}>
          <ControlScaleContext.Provider value={controlScale}>{children}</ControlScaleContext.Provider>
        </Surface>
        {controls?.(level)}
      </ThemeProvider>
    </Root>
  );
});
