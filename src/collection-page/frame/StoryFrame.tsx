/**
 * One story in its own iframe (`iframe.html?id=…&viewMode=story`), cheap enough to put many on a page:
 * - it loads only when near the viewport, through a shared queue that boots a few frames at a time,
 *   and unloads when far away, leaving a placeholder of the same size;
 * - it is frozen by default (`freeze=finished`: animations finished and paused, no interaction);
 *   once frozen, element pickers can see into it (`paused-frame.ts`; the iframe is then marked
 *   `data-story-frame-open`); the Live switch reloads it without `freeze`, so it is interactive and
 *   hot-reloads;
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
import { type FrameStatus, hasIframe, readPreviewStatus } from './frame-status';
import { measureNaturalStoryHeight, storyFrameUrl, storyManagerUrl } from './frame-url';
import { type LoadHandle, type LoadQueue, storyFrameQueue } from './load-queue';
import { openPausedFrame } from './paused-frame';
import { useNearViewport } from './use-near-viewport';
import { forwardZoomWheel } from './zoom-wheel';

/** Body height before the story has been measured. */
const PLACEHOLDER_HEIGHT = 160;
const MIN_BODY_HEIGHT = 40;

/** The height a frame's body is drawn at: `height` when given, else the story's measured height. */
export function storyBodyHeight(height: number | undefined, measured: number | undefined): number {
  return Math.max(MIN_BODY_HEIGHT, height ?? measured ?? PLACEHOLDER_HEIGHT);
}

interface StoryFrameProps {
  storyId: string;
  /** Width of the story in CSS pixels. */
  width: number;
  /** Fixed height; the story scrolls inside it. Without it the frame follows the story's height. */
  height?: number;
  /** The item's note, shown under the header. */
  note?: string;
  /** Interactive and hot-reloading instead of frozen. */
  live?: boolean;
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
  onMeasure?: (height: number) => void;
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
  storyId,
  width,
  height,
  note,
  live: liveProp = false,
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
  const near = useNearViewport(rootRef);
  const [load, setLoad] = useState<{ key: string; status: FrameStatus }>({ key: '', status: { kind: 'idle' } });
  const [lastReady, setLastReady] = useState<{
    key: string;
    storyId: string;
    src: string;
    width: number;
    height: number;
  }>();
  const [measured, setMeasured] = useState<number | undefined>(undefined);
  /** Bumped to reload the iframe (Retry). */
  const [boot, setBoot] = useState(0);
  const [live, setLive] = useState(liveProp);
  useEffect(() => setLive(liveProp), [liveProp]);
  const toggleLive = useCallback(
    (next: boolean) => {
      setLive(next);
      onLiveChange?.(next);
    },
    [onLiveChange],
  );
  const onMeasureRef = useRef(onMeasure);
  onMeasureRef.current = onMeasure;

  const src = storyFrameUrl(storyId, { live, base: document.baseURI, viewport, globals });

  const key = src + '#' + boot;
  const status: FrameStatus = !near
    ? { kind: 'idle' }
    : load.key === key && (!hold || load.status.kind === 'ready')
      ? load.status
      : { kind: hold ? 'idle' : 'queued' };
  const mounted = hasIframe(status);
  // Never carry a previous story across an item change, or keep offscreen frames alive.
  const retained = near && lastReady?.storyId === storyId && lastReady.key !== key ? lastReady : undefined;

  useEffect(() => {
    if (!near) {
      setLastReady(undefined);
      return;
    }
    if (hold) return;
    setLoad({ key, status: { kind: 'queued' } });
    const handle = queue.enqueue(() => setLoad({ key, status: { kind: 'loading' } }));
    handleRef.current = handle;
    return () => {
      handle.release();
      handleRef.current = null;
    };
  }, [near, hold, queue, key]);

  useEffect(() => {
    if (status.kind === 'ready' || status.kind === 'missing' || status.kind === 'error') handleRef.current?.release();
  }, [key, status.kind]);

  useEffect(() => {
    if (status.kind !== 'loading') return;
    const timer = setTimeout(() => {
      setLoad((current) =>
        current.key === key && current.status.kind === 'loading'
          ? { key, status: { kind: 'error', message: 'The story took too long to load', detail: '' } }
          : current,
      );
    }, 20000);
    return () => clearTimeout(timer);
  }, [key, status.kind]);

  // Follow the preview's state and size while the iframe is mounted. A height being dragged changes
  // on every move; only whether there is one matters here.
  const fixedHeight = height !== undefined;
  useEffect(() => {
    const iframe = iframeElement;
    if (!mounted || !iframe) return;
    let mutations: MutationObserver | undefined;
    let sizes: ResizeObserver | undefined;
    let unforward: (() => void) | undefined;
    let closePaused: (() => void) | undefined;
    let settled = false;

    const attach = () => {
      mutations?.disconnect();
      sizes?.disconnect();
      unforward?.();
      unforward = forwardZoomWheel(iframe);
      closePaused?.();
      closePaused = undefined;
      let doc: Document | null = null;
      try {
        doc = iframe.contentDocument;
      } catch {
        // cross-origin: not expected (same Storybook), nothing to read
      }
      if (!doc?.body) return;
      const previewDoc = doc;
      if (!live) closePaused = openPausedFrame(iframe, doc);
      if (fixedHeight && !doc.getElementById(SCROLL_STYLE_ID)) {
        // The story scrolls inside a fixed-height frame; reaching its end must not scroll the page.
        const style = doc.createElement('style');
        style.id = SCROLL_STYLE_ID;
        style.textContent = 'html, body { overscroll-behavior: contain; }';
        doc.head.appendChild(style);
      }
      const measure = () => {
        if (!settled || !previewDoc.body.classList.contains('sb-show-main')) return;
        const next = measureNaturalStoryHeight(previewDoc, iframe);
        if (next === null) return;
        setMeasured((current) => (current === next ? current : next));
        onMeasureRef.current?.(next);
      };
      const update = () => {
        const next = readPreviewStatus(previewDoc);
        settled = next.kind === 'ready';
        setLoad((current) => {
          if (current.key !== key || !hasIframe(current.status)) return current;
          if (current.status.kind === next.kind && next.kind !== 'error') return current;
          return { key, status: next };
        });
        measure();
      };
      sizes = new ResizeObserver(measure);
      const root = previewDoc.getElementById('storybook-root');
      if (root) sizes.observe(root);
      mutations = new MutationObserver(() => {
        update();
        // New story content (rendering, or a live story changing): watch its elements' sizes too.
        for (const child of Array.from(root?.children ?? [])) sizes?.observe(child);
      });
      mutations.observe(previewDoc.body, { attributes: true, attributeFilter: ['class'] });
      if (root) mutations.observe(root, { childList: true });
      const errorMessage = previewDoc.getElementById('error-message');
      if (errorMessage) mutations.observe(errorMessage, { childList: true, subtree: true, characterData: true });
      for (const child of Array.from(root?.children ?? [])) sizes.observe(child);
      update();
    };

    iframe.addEventListener('load', attach);
    attach();
    return () => {
      mutations?.disconnect();
      sizes?.disconnect();
      unforward?.();
      closePaused?.();
      iframe.removeEventListener('load', attach);
    };
  }, [mounted, iframeElement, key, fixedHeight, live]);

  const retry = useCallback(() => setBoot((value) => value + 1), []);

  const titles = storyFrameTitles(storyId, story);
  const settledHeight = status.kind === 'missing' || status.kind === 'error' ? undefined : measured;
  const bodyHeight = storyBodyHeight(height, settledHeight);
  const ready = status.kind === 'ready';
  useLayoutEffect(() => {
    if (ready) setLastReady({ key, storyId, src, width, height: bodyHeight });
  }, [ready, key, storyId, src, width, bodyHeight]);
  const showRetained = !!retained && !ready;
  useLayoutEffect(() => {
    rootRef.current?.querySelector('[data-story-frame-retained]')?.setAttribute('inert', '');
  }, [showRetained, retained?.key]);
  const layers = [
    ...(showRetained ? [{ ...retained, stale: true }] : []),
    ...(mounted ? [{ key, src, width, height: bodyHeight, stale: false }] : []),
  ];

  return (
    <div ref={rootRef}>
      <StoryFrameView
        storyId={storyId}
        title={titles.short}
        fullTitle={titles.full}
        href={storyManagerUrl(storyId, document.baseURI)}
        width={showRetained ? retained.width : width}
        bodyHeight={showRetained ? retained.height : bodyHeight}
        retaining={showRetained}
        note={note}
        live={live}
        status={status}
        onLiveChange={toggleLive}
        onRemove={onRemove}
        onRetry={retry}
        onOpenStory={onOpenStory}
        onSelect={onSelect}
        selected={selected}
        controls={controls}
        scale={scale}
        headerStart={headerStart}
        noteMode={noteMode}
        fit={fit}
        headerActions={headerActions}
        overlay={overlay?.({ iframe: ready ? iframeElement : null, status })}
      >
        {layers.map((layer) => (
          <iframe
            key={layer.key}
            ref={layer.stale ? null : setIframeElement}
            src={layer.src}
            title={titles.full}
            data-story-frame-iframe={layer.stale ? undefined : ''}
            data-story-frame-retained={layer.stale ? '' : undefined}
            aria-hidden={layer.stale || !ready ? true : undefined}
            tabIndex={!layer.stale && ready && live ? undefined : -1}
            style={{
              position: 'absolute',
              inset: 0,
              width: layer.width,
              height: layer.height,
              ...(layer.stale
                ? { filter: 'saturate(0.35)', pointerEvents: 'none' }
                : ready
                  ? {}
                  : { visibility: 'hidden', pointerEvents: 'none' }),
            }}
          />
        ))}
      </StoryFrameView>
    </div>
  );
}
