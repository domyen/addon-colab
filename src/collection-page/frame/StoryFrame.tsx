/**
 * One story in its own iframe (`iframe.html?id=…&viewMode=story`), cheap enough to put many on a page:
 * - it loads only when near the viewport, through a shared queue that boots one frame at a time,
 *   and unloads when far away, leaving a placeholder of the same size;
 * - the collection requests Live by default, using any validated still under the boot. Explicit
 *   Pause and ordered review use the frozen story. Once frozen, element pickers can see into it
 *   (`paused-frame.ts`; the iframe is then marked `data-story-frame-open`).
 * - its height follows the story's rendered height (measured in the nested document, which is
 *   same-origin, at no height so a story that fills the viewport measures to its content) unless a
 *   height is given, in which case the story scrolls inside it;
 * - Cmd/Ctrl+wheel inside it is handed to the page (`forwardZoomWheel`), so the canvas zooms with the
 *   pointer over a live story too.
 *
 * Plain props only: it knows nothing about the collection file.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { storyTitle, storyTitleFromId } from './story-title';
import { StoryFrameView } from './StoryFrameView';
import { stableMeasurement } from './frame-size';
import { type FrameStatus, hasIframe, readPreviewStatus } from './frame-status';
import { measureNaturalStoryHeight, storyFrameUrl, storyManagerUrl } from './frame-url';
import { type LoadHandle, type LoadQueue, storyFrameQueue } from './load-queue';
import { createFrozenUpdateGate, FROZEN_UPDATE } from './frozen-update';
import { watchLiveUpdates } from './live-update';
import { rememberPlaybackScroll } from './playback-scroll';
import { openPausedFrame } from './paused-frame';
import { overviewFrame, regionalOverview, PhotoLayer, usePhoto, useProfileCover } from './atlas';
import { TourSlot, LiveOnly, ReturnFrames } from '../keep-alive';
import { useNearViewport } from './use-near-viewport';
import { needsDetailPool, rememberPaused } from './paused-return';
import { listenToStory } from '../canvas/frame-input';
import { forwardZoomWheel } from './zoom-wheel';

/** Body height before the story has been measured. */
const PLACEHOLDER_HEIGHT = 160;
const LOAD_TIMEOUT_MS = 20_000;
const MIN_BODY_HEIGHT = 40;
/** The height a frame's body is drawn at: `height` when given, else the story's measured height. */
export function storyBodyHeight(height: number | undefined, measured: number | undefined): number {
  return Math.max(MIN_BODY_HEIGHT, height ?? measured ?? PLACEHOLDER_HEIGHT);
}

interface StoryFrameProps {
  itemId?: string;
  requireReal?: boolean;
  activeComment?: boolean;
  parkOverview?: boolean;
  storyId: string;
  /** Width of the story in CSS pixels. */
  width: number;
  /** Fixed height; the story scrolls inside it. Without it the frame follows the story's height. */
  height?: number;
  /** Provisional body size until this story has a stable natural measurement. */
  estimatedHeight?: number;
  /** The item's note, shown under the header. */
  note?: string;
  /** Interactive and hot-reloading instead of frozen. */
  live?: boolean;
  /** Prefer interactive playback after the shared gestural boot hold, without a permanent lease. */
  autoPlay?: boolean;
  /** The Comments surface owns input without replacing the Live document. */
  commenting?: boolean;
  /** Playback may run while the comment surface owns input. */
  inspecting?: boolean;
  /** Called when the Live switch is pressed. The frame switches either way; `live` changes override it. */
  onLiveChange?: (live: boolean) => void;
  /** Shows the remove button. */
  onRemove?: () => void;
  /**
   * Opens the story in Storybook on a plain click of the title (e.g. with the `SELECT_STORY` channel
   * event). Without it the title is a link to the story's page that navigates the whole window.
   */
  onOpenStory?: (storyId: string) => void;
  /** Makes a click on the title select the frame; see `StoryFrameView`. */
  onSelect?: (storyId: string) => void;
  /** Draws the frame as selected. */
  selected?: boolean;
  /** Whether the header's controls always show or only on hover, selection and focus; see `StoryFrameView`. */
  controls?: 'always' | 'hover';
  /** The story's title and name; looked up in the preview's story index when not given. */
  story?: { title: string; name: string };
  /** The story's rendered height, whenever it is measured. */
  onMeasure?: (height: number, restorable: boolean) => void;
  /**
   * Draws the story smaller (or larger) than its `width`: the story is laid out at `width` and the
   * body is scaled, as for a thumbnail. Messages and the header are not scaled. Defaults to 1.
   */
  scale?: number;
  /** Shown at the start of the header, before the title (e.g. a drag handle). */
  headerStart?: React.ReactNode;
  /** How the note is shown; see `StoryFrameView`. */
  noteMode?: 'full' | 'line';
  /**
   * Draws the story (laid out at `width` × `height`) scaled to fit inside a body of this size,
   * centred, as grid cards do so cards stay equal whatever size their stories render at.
   */
  fit?: { width: number; height: number };
  /**
   * The value of Storybook's `viewport` global to load the story with (a viewport key, or e.g.
   * `390-100pct`), so the story's own tooling agrees with `width`. Changing it reloads the frame.
   */
  viewport?: string;
  /**
   * Storybook's other globals (theme, locale, …) to load the story with, in Storybook's URL form
   * (`theme:dark;locale:fr`). Changing them reloads the frame.
   */
  globals?: string;
  /** Keeps the frame from loading (e.g. until its viewport is known, so it does not load twice). */
  hold?: boolean;
  /** Shown in the header before the Live switch (e.g. the viewport menu). */
  headerActions?: React.ReactNode;
  /**
   * Drawn over the story's body, above the story and its status messages (e.g. comment pins and the
   * comment-mode surface). Called with the iframe while one is mounted, and the frame's status.
   */
  overlay?: (frame: StoryFrameOverlayProps) => React.ReactNode;
  /** For tests and stories; defaults to the queue all frames share. */
  queue?: LoadQueue;
}

/** What `overlay` is told about the frame. */
interface StoryFrameOverlayProps {
  /** The story's iframe while one is mounted (it unmounts when the frame is far away). */
  iframe: HTMLIFrameElement | null;
  status: FrameStatus;
  still?: boolean;
  renderKey?: string;
  live: boolean;
  guided: boolean;
}

interface IndexEntry {
  title: string;
  name: string;
}

/** The story's entry in this preview's story index (the page the frame is on is a Storybook preview). */
function lookupStory(storyId: string): IndexEntry | undefined {
  const preview = (globalThis as { __STORYBOOK_PREVIEW__?: unknown }).__STORYBOOK_PREVIEW__ as
    | { storyStoreValue?: { storyIndex?: { entries?: Record<string, IndexEntry> } } }
    | undefined;
  const entry = preview?.storyStoreValue?.storyIndex?.entries?.[storyId];
  return entry && typeof entry.title === 'string' && typeof entry.name === 'string' ? entry : undefined;
}

/** The titles a frame shows for a story: from `story` or the preview's index, else made from the id. */
export function storyFrameTitles(storyId: string, story?: { title: string; name: string }) {
  const entry = story ?? lookupStory(storyId);
  return entry ? storyTitle(entry) : storyTitleFromId(storyId);
}

const SCROLL_STYLE_ID = 'colab-story-frame-scroll';

export function StoryFrame({
  itemId,
  requireReal = false,
  activeComment = false,
  parkOverview = false,
  storyId,
  width,
  height,
  estimatedHeight,
  note,
  live: liveProp = false,
  autoPlay = false,
  commenting = false,
  inspecting = false,
  onLiveChange,
  onRemove,
  onOpenStory,
  onSelect,
  selected,
  controls,
  story,
  onMeasure,
  scale = 1,
  headerStart,
  noteMode,
  fit,
  viewport,
  globals,
  hold = false,
  headerActions,
  overlay,
  queue = storyFrameQueue,
}: StoryFrameProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [iframeElement, setIframeElement] = useState<HTMLIFrameElement | null>(null);
  const handleRef = useRef<LoadHandle | null>(null);
  const slot = React.useContext(TourSlot);
  const retained = React.useContext(ReturnFrames);
  const protectedOnly = React.useContext(LiveOnly);
  const liveOnly = protectedOnly || !!(!slot && retained && itemId && !retained.has(itemId));
  const { near: classic, visible } = useNearViewport(rootRef, !!slot);
  const [load, setLoad] = useState<{ key: string; status: FrameStatus }>({ key: '', status: { kind: 'idle' } });
  const [measurement, setMeasurement] = useState<{ size: string; height: number }>();
  const size = JSON.stringify([storyId, width, viewport, globals]);
  const measured = measurement?.size === size ? measurement.height : undefined;
  /** Bumped to reload the iframe (Retry). */
  const [boot, setBoot] = useState(0);
  // Auto requests the Live URL even before intersection. The visibility/queue gate below still
  // owns mounting. In particular, a new visible tile must not boot a frozen document first.
  const [live, setLive] = useState(() => liveProp || (autoPlay && !slot));
  const autoLive = autoPlay && live && !liveProp;
  const blockInput = inspecting || commenting;
  const src = storyFrameUrl(storyId, { live, suppressPlay: autoLive, base: document.baseURI, viewport, globals });

  const [acceptUpdate] = useState(createFrozenUpdateGate);
  const [refresh, setRefresh] = useState<{
    serial: number;
    previous?: { key: string; src: string; size: string; height: number; playbackTarget?: string };
  }>({ serial: 0 });
  const key = src + '#' + boot + ':' + refresh.serial;
  // Capture scroll before changing playback. A frozen document cannot resume
  // its timers, so switching playback replaces only this frame's document.
  const scroll = useRef<{ size: string; restore: ReturnType<typeof rememberPlaybackScroll> } | null>(null);
  const playback = useCallback(
    (next: boolean) => {
      if (next === live) return;
      const doc = iframeElement?.contentDocument;
      // A rapid reversal can still be showing the last ready owner over a
      // blank or partly rendered replacement. Keep that owner's snapshot.
      if (load.key === key && load.status.kind === 'ready' && doc?.URL === src)
        scroll.current = { size, restore: rememberPlaybackScroll(doc) };
      setLive(next);
    },
    [live, iframeElement, load, key, src, size],
  );
  const [measuredAutoDocuments] = useState(() => new WeakSet<Document>());
  const onMeasureRef = useRef(onMeasure);
  onMeasureRef.current = onMeasure;

  // Only a requested paused tour destination may boot ahead of the camera.
  // The manager aborts this lease on cancellation, departure or timeout.
  const [prefetch, setPrefetch] = useState(false);
  const [tourLease, setTourLease] = useState<AbortSignal>();
  useEffect(() => {
    const root = rootRef.current;
    if (!root || (live && !autoLive) || !document.querySelector('meta[name="colab-guidance"]')) return;
    const wake = (event: Event) => {
      const signal = (event as CustomEvent<AbortSignal>).detail;
      if (!signal || signal.aborted || typeof signal.addEventListener !== 'function') return;
      setPrefetch(event.type === 'colab-tour-next');
      setTourLease(signal);
      signal.addEventListener('abort', () => setTourLease((current) => (current === signal ? undefined : current)), {
        once: true,
      });
    };
    root.addEventListener('colab-tour-wake', wake);
    root.addEventListener('colab-tour-next', wake);
    return () => {
      root.removeEventListener('colab-tour-wake', wake);
      root.removeEventListener('colab-tour-next', wake);
    };
  }, [live, autoLive]);
  const requestedTour = !!tourLease && !tourLease.aborted;
  const touring = !!tourLease && !tourLease.aborted && !live;
  // Preserve a ready, unchanged paused document while this ordered review
  // is active. Unlike a wake, this signal cannot start or restart a load.
  const [retainedTour, setRetainedTour] = useState<{ key: string; signal: AbortSignal }>();
  const readyForTour = !live && !hold && load.key === key && load.status.kind === 'ready';
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !readyForTour || !document.querySelector('meta[name="colab-guidance"]')) return;
    const retain = (event: Event) => {
      const signal = (event as CustomEvent<AbortSignal>).detail;
      if (!signal || signal.aborted || typeof signal.addEventListener !== 'function') return;
      setRetainedTour({ key, signal });
      signal.addEventListener(
        'abort',
        () => setRetainedTour((current) => (current?.signal === signal ? undefined : current)),
        { once: true },
      );
    };
    root.addEventListener('colab-tour-hold', retain);
    return () => root.removeEventListener('colab-tour-hold', retain);
  }, [readyForTour, key]);
  const keep = readyForTour && retainedTour?.key === key && !retainedTour.signal.aborted;
  const frozenSrc = live ? storyFrameUrl(storyId, { base: document.baseURI, viewport, globals }) : src;
  const pinnedLive = live && !autoLive;
  const photo = usePhoto(
    rootRef,
    // Keep an existing frozen layer strictly as a noninteractive cover
    // through the first Live render. Never capture a Live document.
    frozenSrc,
    width,
    height ?? measured,
    // Auto loads the real story passively but still lets a cold signed
    // cover decode while it queues or boots. Only explicit work wakes
    // the atlas, which can bypass a missing still.
    pinnedLive || !!selected || requireReal || !!inspecting || touring,
    !protectedOnly && !slot && !hold && !fit && !boot && !(live && load.key === key && load.status.kind === 'ready'),
    visible,
  );
  const covered = useRef(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  // The iframe's own focus is in a different document. A plain pointer click can focus its
  // owner without a React focus event, but focus is still observable when an eviction is proposed.
  const inUse = keyboardFocus || (!!iframeElement && iframeElement === iframeElement.ownerDocument.activeElement);
  const focused = inUse || selected || inspecting || activeComment || pinnedLive || (touring && !prefetch);
  const started = load.key === key && load.status.kind !== 'idle' && load.status.kind !== 'queued';
  // Use hysteresis for already mounted documents, never for issuing new work.
  // A Live document or an active draft must survive a pan outside the canvas.
  const eligible = visible || (started && (classic || pinnedLive || inUse || activeComment || inspecting));
  // An incoming canvas is inert under the outgoing paint, but may boot
  // visible stories through the same queue before input ownership changes.
  const incoming = parkOverview && !!rootRef.current?.closest('[data-colab-incoming]');
  // Reversing a pan must not enqueue the same frozen story again. Keep a
  // bounded set of measured rows without a compatible image. Closer zooms
  // also keep the ordinary spatial margin and the existing return allowance.
  const signedGeometry = itemId || overlay ? overviewFrame(frozenSrc, width) : undefined;
  const [recent, setRecent] = useState<false | 'detail' | 'ordinary'>(false);
  const regional = !!signedGeometry?.levels.length && regionalOverview();
  const canRemember =
    !!itemId && !!signedGeometry && readyForTour && (!photo || (regional && photo.needsStory)) && !slot && !liveOnly;
  useLayoutEffect(() => {
    const canvas = rootRef.current?.closest('[data-colab-canvas]');
    if (!canRemember || !canvas) return;
    const area = width * (height ?? measured ?? signedGeometry.height);
    const detail = regional && needsDetailPool(canvas, area);
    return rememberPaused(canvas, (held) => setRecent(held && (detail ? 'detail' : 'ordinary')), area, detail);
  }, [canRemember, key, width, height, measured, signedGeometry, regional]);
  const retainedPause = readyForTour && ((canRemember && recent) || (photo?.needsStory && (classic || parkOverview)));
  // A real renderer is already usable. Prepare a returning signed
  // projection underneath it, including every visible detail strip.
  const [prepared, setPrepared] = useState<string>();
  const target = photo?.photo;
  const targetKey = target && (target.band?.strips[0]?.key ?? target.cacheKey);
  const preparing = visible && !parkOverview && readyForTour && photo && !photo.wake && !keep && targetKey !== prepared;
  useLayoutEffect(() => {
    if (!readyForTour && prepared) setPrepared(undefined);
  }, [readyForTour, prepared]);
  const near = liveOnly
    ? (pinnedLive || inUse || activeComment) && load.key === key && load.status.kind === 'ready'
    : slot
      ? !live && slot.itemId === itemId && slot.storyId === storyId
      : (eligible &&
          (!parkOverview || incoming || readyForTour || pinnedLive || inUse || activeComment) &&
          (autoLive || !photo || photo.wake || (visible && readyForTour && (!target || preparing)))) ||
        touring ||
        keep ||
        retainedPause;
  // Keep the actual last painted iframe through a viewport replacement and
  // its retries. HMR has its own same-size cover, and a signed image wins
  // over either an old viewport or a document that has already left the DOM.
  const lastReady = useRef<{
    key: string;
    src: string;
    storyId: string;
    width: number;
    height: number;
    live: boolean;
    globals?: string;
  }>();
  const last = lastReady.current;
  // A → B → A before B paints. Reuse only the connected, matching
  // document still serving as the resize cover, never a detached ready flag.
  const returning =
    near && !hold && !slot && !parkOverview && load.key !== key && last?.key === key && last.width === width
      ? rootRef.current?.querySelector<HTMLIFrameElement>('iframe[data-story-frame-retained]')
      : null;
  const resume =
    returning?.contentDocument?.URL === src && readPreviewStatus(returning.contentDocument).kind === 'ready';
  const failed = load.key === key && (load.status.kind === 'error' || load.status.kind === 'missing');
  const status: FrameStatus = !near
    ? { kind: 'idle' }
    : resume
      ? { kind: 'ready' }
      : load.key === key && (!hold || load.status.kind === 'ready')
        ? load.status
        : { kind: hold ? 'idle' : 'queued' };
  const mounted = near && hasIframe(status);
  const [attempt, setAttempt] = useState(0);
  useLayoutEffect(() => {
    if (!resume || !returning) return;
    returning.inert = blockInput;
    setLoad({ key, status: { kind: 'ready' } });
  }, [resume, returning, blockInput, key]);
  useEffect(() => {
    if (!near) {
      // A jump back must not let the evicted iframe's ready status release its new queue slot.
      setLoad((current) => (current.key ? { key: '', status: { kind: 'idle' } } : current));
      return;
    }
    if (hold || (lastReady.current?.key === key && rootRef.current?.querySelector('iframe[data-story-frame-iframe]')))
      return;
    setLoad({ key, status: { kind: 'queued' } });
    const handle = queue.enqueue(
      () => setLoad({ key, status: { kind: 'loading' } }),
      () => {
        // Yield only an uncommitted passive navigation. React unmounts it
        // before the effect cleanup releases the slot and retries this row.
        const frame = rootRef.current?.querySelector<HTMLIFrameElement>('iframe[data-story-frame-iframe]');
        if (frame?.contentDocument?.URL !== 'about:blank') return;
        setLoad({ key, status: { kind: 'queued' } });
        setAttempt((n) => n + 1);
      },
    );
    handleRef.current = handle;
    return () => {
      handle.release();
      handleRef.current = null;
    };
  }, [near, hold, queue, key, attempt]);
  // Refresh a reviewed story ahead of passive replacements. A second
  // edit can arrive with an entire overview still waiting for its turn.
  const reviewing = !!refresh.previous && requireReal;
  useEffect(() => {
    if (!near || hold) return;
    handleRef.current?.prioritize(
      focused ? 'focus' : slot || touring || reviewing ? 'adjacent' : photo?.zoomTarget ? 'zoom' : 'visible',
      pinnedLive,
    );
  }, [focused, touring, reviewing, slot, near, hold, key, queue, photo?.zoomTarget, pinnedLive, attempt]);

  useEffect(() => {
    if (status.kind === 'ready' || status.kind === 'missing' || status.kind === 'error') handleRef.current?.release();
  }, [key, status.kind]);

  useEffect(() => {
    if (status.kind !== 'loading') return;
    const timer = setTimeout(() => {
      setLoad((current) =>
        current.key === key && current.status.kind === 'loading'
          ? { key, status: { kind: 'error', message: 'The story took too long to load', detail: '', timedOut: true } }
          : current,
      );
    }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [key, status.kind]);

  // Follow the preview's state and size while the iframe is mounted. A height being dragged changes
  // on every move; only whether there is one matters here.
  const fixedHeight = height !== undefined;
  useLayoutEffect(() => {
    const iframe = iframeElement;
    if (!mounted || !iframe || !iframe.hasAttribute('data-story-frame-iframe') || iframe.src !== src) return;
    let mutations: MutationObserver | undefined;
    let sizes: ResizeObserver | undefined;
    let unforward: (() => void) | undefined;
    let closePaused: (() => void) | undefined;
    let disposeMeasurement: (() => void) | undefined;
    let observed: Document | undefined;

    let probe: ReturnType<typeof setInterval>;
    let stopProbe: ReturnType<typeof setTimeout>;
    const watchDocument = () => {
      clearInterval(probe);
      clearTimeout(stopProbe);
      probe = setInterval(attach, 100);
      stopProbe = setTimeout(() => clearInterval(probe), LOAD_TIMEOUT_MS);
    };

    const attach = () => {
      const doc = iframe.contentDocument;
      if (
        !doc?.body ||
        doc.URL === 'about:blank' ||
        !iframe.isConnected ||
        !iframe.hasAttribute('data-story-frame-iframe')
      )
        return;
      if (new URL(doc.URL).searchParams.get('id') !== storyId) return;
      if (doc.readyState === 'loading' && !doc.getElementById('storybook-root')) return;
      if (observed === doc) return;
      clearInterval(probe);
      observed = doc;
      disposeMeasurement?.();
      mutations?.disconnect();
      sizes?.disconnect();
      unforward?.();
      const wheel = forwardZoomWheel(iframe, live && !!iframe.closest('[data-colab-canvas]'));
      const input = listenToStory(iframe, doc, !live);
      unforward = () => {
        input?.();
        wheel();
      };
      closePaused?.();
      closePaused = undefined;
      const previewDoc = doc;
      if (!live) closePaused = openPausedFrame(iframe, doc);
      if (fixedHeight && !doc.getElementById(SCROLL_STYLE_ID)) {
        // The story scrolls inside a fixed-height frame; reaching its end must not scroll the page.
        const style = doc.createElement('style');
        style.id = SCROLL_STYLE_ID;
        style.textContent = 'html, body { overscroll-behavior: contain; }';
        doc.head.appendChild(style);
      }
      const root = previewDoc.getElementById('storybook-root');
      const current = () =>
        observed === previewDoc &&
        iframe.isConnected &&
        iframe.contentDocument === previewDoc &&
        iframe.hasAttribute('data-story-frame-iframe');
      const publish = (next: FrameStatus) => {
        setLoad((state) => {
          if (state.key !== key || !hasIframe(state.status)) return state;
          if (state.status.kind === next.kind && next.kind !== 'error') return state;
          return { key, status: next };
        });
      };
      // Storybook shows the main body before the story has necessarily rendered. Do not replace
      // a valid measurement with a height from the empty shell during this interval.
      const measurement = stableMeasurement(
        () => {
          if (
            !current() ||
            readPreviewStatus(previewDoc).kind !== 'ready' ||
            !root?.hasChildNodes() ||
            (covered.current && previewDoc.fonts.status !== 'loaded') ||
            root.getAttribute('aria-busy') === 'true'
          )
            return null;
          return measureNaturalStoryHeight(previewDoc, iframe);
        },
        (next) => {
          setMeasurement({ size, height: next });
          // The first stable Auto size is measured before the frame admits input.
          // It restores row boxes on reload like a frozen measurement, without
          // saving later geometry produced by interaction with a Live document.
          const firstAutoMeasure = autoLive && !measuredAutoDocuments.has(previewDoc);
          if (firstAutoMeasure) measuredAutoDocuments.add(previewDoc);
          onMeasureRef.current?.(next, !live || firstAutoMeasure);
          publish({ kind: 'ready' });
        },
      );
      const update = () => {
        if (!current()) return;
        const next = readPreviewStatus(previewDoc);
        if (next.kind !== 'ready') publish(next);
        measurement.sample();
      };
      // A frozen Storybook document navigates on HMR without changing
      // iframe.src. Cover its empty shell until its replacement has settled.
      const leaving = () => {
        if (!current()) return;
        publish({ kind: 'loading' });
        measurement.dispose();
        sizes?.disconnect();
        mutations?.disconnect();
        watchDocument();
      };
      const life = new AbortController();
      previewDoc.defaultView?.addEventListener('pagehide', leaving, { signal: life.signal });
      previewDoc.fonts.addEventListener('loadingdone', measurement.sample);
      previewDoc.fonts.addEventListener('loadingerror', measurement.sample, { signal: life.signal });
      let resize: number | undefined;
      disposeMeasurement = () => {
        if (resize !== undefined) cancelAnimationFrame(resize);
        life.abort();
        measurement.dispose();
        previewDoc.fonts.removeEventListener('loadingdone', measurement.sample);
      };
      // Natural height measurement temporarily resizes the iframe. Never
      // perform those writes inside ResizeObserver's delivery phase.
      const Observer = previewDoc.defaultView?.ResizeObserver ?? ResizeObserver;
      sizes = new Observer(() => {
        if (resize !== undefined) return;
        resize = requestAnimationFrame(() => {
          resize = undefined;
          measurement.sample();
        });
      });
      if (root) sizes.observe(root);
      mutations = new MutationObserver(() => {
        update();
        // New story content (rendering, or a live story changing): watch its elements' sizes too.
        for (const child of Array.from(root?.children ?? [])) sizes?.observe(child);
      });
      mutations.observe(previewDoc.body, { attributes: true, attributeFilter: ['class'] });
      if (root) mutations.observe(root, { childList: true, attributes: true, attributeFilter: ['aria-busy'] });
      const errorMessage = previewDoc.getElementById('error-message');
      if (errorMessage) mutations.observe(errorMessage, { childList: true, subtree: true, characterData: true });
      for (const child of Array.from(root?.children ?? [])) sizes.observe(child);
      update();
    };

    // The ref initially points at about:blank. An unrelated image can delay iframe.load long
    // after Storybook has rendered. Start observing the real document as soon as it appears.
    // The load listener also handles late recovery after the deadline and same-frame reloads.
    iframe.addEventListener('load', attach);
    watchDocument();
    attach();
    return () => {
      observed = undefined;
      clearTimeout(stopProbe);
      clearInterval(probe);
      disposeMeasurement?.();
      mutations?.disconnect();
      sizes?.disconnect();
      unforward?.();
      closePaused?.();
      iframe.removeEventListener('load', attach);
    };
  }, [mounted, iframeElement, key, fixedHeight, live, autoLive, src, storyId, width, size, measuredAutoDocuments]);

  const retry = useCallback(() => setBoot((value) => value + 1), []);

  const titles = storyFrameTitles(storyId, story);
  const bodyHeight = storyBodyHeight(height, measured ?? photo?.height ?? estimatedHeight ?? measurement?.height);
  const ready = status.kind === 'ready';
  // Keep the actual keyed document in its stage while the other playback
  // mode boots. A paused story may have no compatible photo at this zoom.
  const changePlayback = useCallback(
    (next: boolean, explicit = false) => {
      if (next === live) return;
      const outgoing =
        ready && iframeElement?.contentDocument?.URL === src
          ? { key, src, size, height: bodyHeight }
          : refresh.previous?.playbackTarget === src
            ? refresh.previous
            : undefined;
      if (itemId && outgoing) {
        // A second click before readiness supersedes the pending boot.
        // Never give the incoming iframe the outgoing node's key.
        const playbackTarget = storyFrameUrl(storyId, {
          live: next,
          suppressPlay: !explicit && autoPlay && !liveProp,
          base: document.baseURI,
          viewport,
          globals,
        });
        setRefresh(({ serial }) => ({ serial: serial + 1, previous: { ...outgoing, playbackTarget } }));
      }
      playback(next);
    },
    [
      live,
      ready,
      iframeElement,
      src,
      key,
      size,
      bodyHeight,
      refresh.previous,
      itemId,
      storyId,
      viewport,
      globals,
      playback,
      autoPlay,
      liveProp,
    ],
  );
  const previousRequest = useRef({ autoPlay, liveProp });
  useLayoutEffect(() => {
    const previous = previousRequest.current;
    previousRequest.current = { autoPlay, liveProp };
    if (autoPlay || previous.autoPlay || previous.liveProp !== liveProp)
      changePlayback(liveProp || (autoPlay && !slot && !requestedTour));
  }, [autoPlay, liveProp, slot, requestedTour, changePlayback]);
  const toggleLive = (next: boolean) => {
    changePlayback(next, true);
    onLiveChange?.(next);
  };
  const [unconfirmed, setUnconfirmed] = useState(false);
  useLayoutEffect(() => {
    setUnconfirmed(false);
    if (!ready || !live || !iframeElement || iframeElement.src !== src) return;
    return watchLiveUpdates(iframeElement, setUnconfirmed);
  }, [ready, live, iframeElement, src]);

  const reloadLive = () => {
    const doc = iframeElement?.contentDocument;
    if (!live || !unconfirmed || !doc || doc.URL !== src) return;
    scroll.current = { size, restore: rememberPlaybackScroll(doc) };
    retry();
  };

  // Vite hot updates on an already frozen document use the normal queue.
  // Retain its keyed node as a labelled, inert outgoing layer until the
  // replacement has rendered. Never copy pixels, or retain it across a
  // story, viewport, layout or playback change.
  useLayoutEffect(() => {
    if (!mounted || live || !iframeElement || !iframeElement.closest('[data-colab-canvas]')) return;
    const update = (event: Event) => {
      if (!iframeElement.hasAttribute('data-story-frame-iframe') || iframeElement.src !== src) return;
      if (!acceptUpdate(event, itemId, src)) return;
      setRefresh((current) => ({
        serial: current.serial + 1,
        previous: ready ? { key, src, size, height: bodyHeight } : current.previous,
      }));
    };
    iframeElement.addEventListener(FROZEN_UPDATE, update);
    return () => iframeElement.removeEventListener(FROZEN_UPDATE, update);
  }, [mounted, live, iframeElement, ready, key, src, size, bodyHeight, itemId, acceptUpdate]);
  const resizing =
    near &&
    !ready &&
    !slot &&
    !parkOverview &&
    !photo?.photo &&
    last?.storyId === storyId &&
    last.live === live &&
    last.globals === globals &&
    last.src !== src
      ? last
      : undefined;
  useLayoutEffect(() => {
    if (ready) lastReady.current = { key, src, storyId, width, height: bodyHeight, live, globals };
    else if (!resizing) lastReady.current = undefined;
  }, [ready, resizing, key, src, storyId, width, bodyHeight, live, globals]);

  const previous = refresh.previous;
  // A parked host can temporarily be the inert handoff surface during
  // decorator teardown. Keep only its existing visible cover, never a boot.
  const handingOff =
    parkOverview && visible && !liveOnly && !slot && !!rootRef.current?.closest('[data-colab-handoff]');
  const retiring =
    (near || handingOff) &&
    !failed &&
    !ready &&
    previous &&
    (previous.playbackTarget ?? previous.src) === src &&
    previous.size === size &&
    previous.height === bodyHeight
      ? previous
      : undefined;
  useLayoutEffect(() => {
    if (previous && !retiring)
      setRefresh((current) => (current.previous === previous ? { serial: current.serial } : current));
  }, [previous, retiring]);
  const outgoingFrame = resizing ?? retiring;
  const overview = !ready && !failed && !outgoingFrame ? photo?.photo : undefined;
  const outgoing = photo?.previous;
  const prior =
    visible && near && !failed && !ready && !outgoingFrame && !parkOverview && !live && !inspecting
      ? outgoing
      : undefined;
  useLayoutEffect(() => {
    if (outgoing && !prior) outgoing.done();
  }, [outgoing, prior]);
  const cover = useProfileCover(
    overview,
    key,
    visible && !parkOverview && !live && !ready && !failed && !outgoingFrame && !prior,
  );
  const layer = overview ?? prior?.photo ?? cover?.photo;
  covered.current = !!layer || !!refresh.previous || !!resizing;
  const incomingPhoto = preparing ? target : overview;
  const renderKey = overlay && signedGeometry?.levels[0]?.key;
  // A declared height, this exact document's last measurement, or compatible signed
  // CSS dimensions can stand in for pixels. Never turn a loose viewport estimate into
  // a rectangle that would promise the wrong size, or cover a usable foreground layer.
  const exactHeight = height ?? measured ?? signedGeometry?.height;
  const placeholder =
    !!itemId && (!live || autoLive) && !ready && !failed && !outgoingFrame && !layer && exactHeight === bodyHeight;
  useLayoutEffect(() => {
    if (!near || failed || scroll.current?.size !== size) scroll.current = null;
    if (ready && scroll.current && iframeElement?.contentDocument && iframeElement.src === src) {
      scroll.current.restore(iframeElement.contentDocument);
      scroll.current = null;
    }
  }, [size, near, failed, ready, iframeElement, src]);
  useLayoutEffect(() => {
    if (!iframeElement || (!blockInput && !retiring?.playbackTarget)) return;
    iframeElement.inert = true;
    return () => {
      iframeElement.inert = false;
    };
  }, [iframeElement, blockInput, retiring?.playbackTarget]);
  // Inspection cleanup can make the old document interactive again.
  useLayoutEffect(() => {
    rootRef.current?.querySelector('[data-story-frame-retained]')?.setAttribute('inert', '');
  }, [outgoingFrame?.key, iframeElement, inspecting]);
  return (
    <div
      ref={rootRef}
      data-colab-paused-return={canRemember && recent ? (recent === 'detail' ? 'detail' : '') : undefined}
      data-colab-in-view={visible ? '' : undefined}
      data-colab-motion-protected={focused || blockInput ? '' : undefined}
      data-colab-placeholder={placeholder ? '' : undefined}
      data-colab-paint={
        prior || outgoingFrame || cover ? 'updating' : ready || overview ? 'ready' : failed ? 'error' : 'pending'
      }
      onFocusCapture={() => setKeyboardFocus(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardFocus(false);
      }}
    >
      <StoryFrameView
        storyId={storyId}
        title={titles.short}
        fullTitle={titles.full}
        href={storyManagerUrl(storyId, document.baseURI)}
        width={resizing?.width ?? width}
        bodyHeight={resizing?.height ?? height ?? cover?.photo.row.height ?? bodyHeight}
        retaining={!!resizing}
        note={note}
        live={live}
        autoLive={autoLive}
        inspecting={inspecting}
        status={status}
        onLiveChange={toggleLive}
        onRemove={onRemove}
        onRetry={retry}
        onReloadLive={live && ready && unconfirmed ? reloadLive : undefined}
        onOpenStory={onOpenStory}
        onSelect={onSelect}
        selected={selected}
        controls={controls}
        scale={scale}
        headerStart={headerStart}
        noteMode={noteMode}
        fit={fit}
        headerActions={headerActions}
        overview={!!layer || !!retiring}
        placeholder={placeholder}
        stableChrome={!!itemId}
        overlay={overlay?.({
          iframe: ready ? iframeElement : null,
          status,
          still: !!overview && !cover,
          renderKey: cover ? undefined : renderKey,
          live,
          guided: touring || keep,
        })}
      >
        {[
          incomingPhoto && (
            <PhotoLayer
              key={incomingPhoto.row.levels[0]!.key}
              photo={incomingPhoto}
              preparing={!!preparing}
              onReady={preparing ? () => setPrepared(targetKey) : cover?.done}
            />
          ),
          cover && <PhotoLayer key={cover.photo.row.levels[0]!.key} photo={cover.photo} dpr={cover.dpr} previous />,
          prior && <PhotoLayer key="style" photo={prior.photo} previous />,
        ]}
        {outgoingFrame && (
          <iframe
            key={outgoingFrame.key}
            src={outgoingFrame.src}
            aria-hidden
            tabIndex={-1}
            data-colab-retiring={retiring ? '' : undefined}
            data-story-frame-retained=""
            title={titles.full}
            style={{
              position: 'absolute',
              inset: 0,
              visibility: 'visible',
              pointerEvents: 'none',
              filter: resizing ? 'saturate(0.35)' : undefined,
            }}
            ref={(el) => {
              if (el) {
                el.inert = true;
                el.removeAttribute('data-story-frame-open');
              }
            }}
          />
        )}
        {retiring?.playbackTarget && (
          <span role="status" style={{ position: 'absolute', clipPath: 'inset(50%)', pointerEvents: 'none' }}>
            {live ? 'Starting Live…' : 'Pausing…'}
          </span>
        )}
        {((retiring && !retiring.playbackTarget) || prior || cover) && (
          <span
            role="status"
            style={{
              position: 'absolute',
              top: 8,
              left: 8,
              zIndex: 1,
              transform: 'scale(clamp(1, var(--colab-unzoom, 1), 1.5))',
              transformOrigin: 'top left',
              background: '#27272a',
              color: '#fff',
              padding: '4px 8px',
              borderRadius: 4,
              pointerEvents: 'none',
            }}
          >
            Previous · Updating…
          </span>
        )}
        {mounted && (
          <iframe
            key={key}
            ref={setIframeElement}
            src={src}
            title={titles.full}
            data-story-frame-iframe=""
            aria-hidden={!ready || undefined}
            style={
              resizing
                ? {
                    position: 'absolute',
                    inset: 0,
                    width,
                    height: bodyHeight,
                    visibility: 'hidden',
                    pointerEvents: 'none',
                  }
                : retiring?.playbackTarget
                  ? { visibility: 'visible', pointerEvents: 'none' }
                  : undefined
            }
            tabIndex={live && ready && !blockInput ? 0 : -1}
          />
        )}
      </StoryFrameView>
    </div>
  );
}
