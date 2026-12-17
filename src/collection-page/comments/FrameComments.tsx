/**
 * Comments on one story frame, drawn over its body (`StoryFrame`'s `overlay`):
 * - in comment mode, a surface over the whole body that takes the pointer whether the story is
 *   paused or live: moving highlights the story
 *   element under the pointer, hit tested inside the iframe's own document (see `story-dom.ts`);
 *   pressing starts a thread on that element, or on the story as a whole where there is none
 *   (Alt: the exact element, not the button or link it is in). The wheel scrolls the nearest box
 *   under the pointer that can scroll that way (an inner list), else the story, else the page;
 * - one pin per open thread on this frame, at the picked point (legacy selectors use a corner),
 *   kept up to date as the story renders, scrolls, resizes, reloads or hot-reloads,
 *   and as the frame is scaled, resized or switched to another view. A pin whose element is gone is
 *   shown dashed at its fallback point (detached); one whose element is scrolled out of the frame, or out
 *   of a scrolling box inside the story, sits at the nearest edge of what hides it, dimmed. On a
 *   live story outside comment mode, pins let presses through to the story under them;
 * - the composer for a new thread, in a non-modal popover next to its pin (`NonModalPopover`), so the
 *   sidebar and the rest of the page stay usable while it is open. Pressing a thread's pin opens
 *   the thread in the sidebar (`ThreadSidebar`); the open thread's pin is marked. When the sidebar
 *   or J/K asks for it (`reveal`) the frame scrolls its element into
 *   view inside the story, and the pin is focused (`data-colab-pin-focused`) with its element highlighted. A thread on
 *   the story as a whole is not marked: the story itself is what is shown.
 * A stored story point can be drawn before a frame renders its document.
 */
import React, { memo, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';

import { CommentIcon } from '@storybook/icons';
import { keyframes, styled } from 'storybook/theming/emotion';

import { describeTarget, stackIndexes } from './comment-pins';
import { describeElement, identityFacts, labelFacts, resolveTarget, targetMatch } from './element-target';
import { type Thread, type ThreadMatch, isBareTarget } from '../../collection-file';
import type { DraftDetail, StopDetail } from '../../guidance/tour';
import type { FrameStatus } from '../frame/frame-status';
import {
  PIN_SIZE,
  type Point,
  type Rect,
  STACK_STEP,
  clipPinPoint,
  elementOffset,
  elementPinPoint,
  pageToStory,
  pinBox,
  scrollIntoScroller,
  storyOffset,
  storyPinPoint,
  storyRectToLayer,
} from './frame-geometry';
import {
  type FrameMeasure,
  elementAtStoryPoint,
  elementLayerRect,
  hitStory,
  loadStoryFacts,
  measureFrame,
  scrollAncestors,
  storyClipRect,
  storyDocument,
  storyFacts,
  storyRendered,
  storyRoot,
  visibleLayerRect,
  wheelScroller,
} from './story-dom';
import { type CloseReason, NonModalPopover } from './NonModalPopover';
import { Avatar } from './ThreadRow';
import { Composer, ComposerCard, Muted, authorLabel } from './thread-ui';
import { type Draft, type ThreadState, isTyping } from './use-threads';

/** What frames call back with; one stable object (a ref), so frames only re-render for their own threads. */
export type FrameCommentActions = Pick<
  ThreadState,
  | 'draft'
  | 'startDraft'
  | 'nudgeDraft'
  | 'setDraftText'
  | 'updateDraftAnchor'
  | 'cancelDraft'
  | 'submitDraft'
  | 'setMode'
  | 'fillTarget'
  | 'reportMatch'
> & {
  /** Client bounds after scrolling inside the story. Without an attached pin the page fits the story. */
  revealed: (n: number, target?: { pin: Rect; element: Rect }) => void;
  /** A pin was pressed: open its thread (in the sidebar). */
  openThread: (threadId: string) => void;
  setThreadPin?: (pin: HTMLButtonElement | null) => void;
  pressPreview?: (id: string, toggle: boolean, inspect: boolean, frozen?: boolean) => void;
  exitInspection?: () => void;
};

export interface FrameCommentsProps {
  itemId: string;
  storyId: string;
  /** The story's short name, for labels: "Button › Primary". */
  storyName: string;
  iframe: HTMLIFrameElement | null;
  status: FrameStatus;
  /**
   * Whether the story is live (takes the pointer). Outside comment mode its thread pins then let
   * presses through to the story under them; they stay focusable, and open from the sidebar.
   */
  live?: boolean;
  parked?: boolean;
  still?: boolean;
  renderKey?: string;
  /** This frame's threads (open and resolved). */
  threads: readonly Thread[] | undefined;
  /** Normal thread marks are hidden until Comments is requested. */
  showAnnotations?: boolean;
  mode: boolean;
  /** A frozen story is selectable until a double click enables its comment surface. */
  inspection?: 'select' | 'inspect';
  /** The draft, when it is on this frame. */
  draft: Draft | null;
  /** The open thread, when it is on this frame. */
  openId: string | null;
  /** A request to bring the open thread's pin into view (its number), when it is on this frame. */
  reveal?: number | null;
  actions: { readonly current: FrameCommentActions | null };
}

type PinState = 'attached' | 'detached' | 'hidden';

interface ShownPin {
  id: string;
  left: number;
  top: number;
  state: PinState;
  rect?: Rect;
  below?: boolean;
  offset?: { width: number; height: number; stack: number };
  /** A detached selector-only pin whose selector matches this many elements (so it is on none). */
  matches?: number;
}

interface HoverBox extends Rect {
  label: string;
  kind: 'element' | 'story';
}

const pulse = keyframes({
  '0%': { boxShadow: '0 0 0 0 rgba(2, 156, 253, 0.7)' },
  '100%': { boxShadow: '0 0 0 14px rgba(2, 156, 253, 0)' },
});

const Layer = styled.div({
  position: 'absolute',
  inset: 0,
  // A rotated button's bounding box can extend past an edge. Keep focusing it
  // from scrolling the frame body and taking the entire story with it.
  overflow: 'clip',
  // Keep the layer out of its own stacking context. Only the marker
  // should outrank an edge resize handle, never the full comment surface.
  pointerEvents: 'none',
  '&[data-mode]': { pointerEvents: 'auto', cursor: 'crosshair' },
  '&[data-pass-through] [data-colab-pin]': { pointerEvents: 'none' },
});

/**
 * In comment mode, the frame body as a button: a tab stop ("Comment on Button › Primary") where
 * Enter or Space starts a thread on the story as a whole. The pointer reaches it too (it fills the
 * body under the pins), and a press there goes on to the layer's own hit testing.
 */
const CommentSurface = styled.button(({ theme }) => ({
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  margin: 0,
  padding: 0,
  border: 0,
  background: 'transparent',
  appearance: 'none',
  cursor: 'inherit',
  '&:focus': { outline: 'none' },
  '&:focus-visible': { outline: `2px solid ${theme.color.secondary}`, outlineOffset: -2 },
}));

const Highlight = styled.div(({ theme }) => ({
  position: 'absolute',
  boxSizing: 'border-box',
  pointerEvents: 'none',
  // As Storybook's highlight feature draws it (`code/core/src/highlight/utils.ts`).
  outline: `2px solid ${theme.color.secondary}`,
  outlineOffset: -1,
  background: `${theme.color.secondary}14`,
  borderRadius: 2,
  '&[data-kind="story"]': { outlineStyle: 'dashed', outlineOffset: -2, background: 'transparent' },
}));

const HighlightLabel = styled.span(({ theme }) => ({
  position: 'absolute',
  left: -1,
  bottom: '100%',
  marginBottom: 3,
  padding: '1px 6px',
  borderRadius: 3,
  whiteSpace: 'nowrap',
  maxWidth: 280,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  fontFamily: theme.typography.fonts.base,
  fontSize: theme.typography.size.s1,
  lineHeight: '16px',
  color: theme.color.lightest,
  background: theme.color.secondary,
  '[data-label-inside] > &': { bottom: 'auto', top: 0, marginBottom: 0, borderRadius: '0 0 3px 0' },
}));

// Rotate the head inward around the tip at a frame edge. Keep it upright on zoom
// without reading layout again or relaying canvas movement through React.
function pickedStyle({ left, top, offset }: ShownPin) {
  if (!offset) return;
  const { width, height, stack } = offset;
  // Keep the 20px head inside the frame. Its center sits 14px from the tip.
  // Use the smallest tilt that leaves a 10px radius on both axes. CSS tracks
  // camera movement, including when a short story needs a sideways marker.
  const scale = `min(var(--colab-unzoom, 1), ${height / 20}, ${width / 20})`;
  const flip = top < height / 2 ? `clamp(0, (24 * var(--pin-scale) - ${top}) * 64, 1)` : '0';
  const side = left < width / 2 ? 1 : -1;
  const vertical = `acos(clamp(0, (${Math.max(top, height - top)} / var(--pin-scale) - 10) / 14, 1))`;
  const horizontal = `asin(clamp(0, (10 - ${Math.min(left, width - left)} / var(--pin-scale)) / 14, 1))`;
  // Coincident targets fan out around the same tip.
  const fan = stack ? (stack % 2 ? 1 : -1) * Math.min(70, Math.ceil(stack / 2) * 35) : 0;
  return {
    left: -10,
    top: -24,
    '--pin-scale': scale,
    '--pin-angle': `calc(${flip} * 180deg + ${side} * (1 - ${flip} * 2) * max(${vertical}, ${horizontal}) + ${fan}deg)`,
    transform: `translate(${left}px,${top}px) scale(var(--pin-scale)) rotate(var(--pin-angle))`,
  } as React.CSSProperties;
}

function PinShape() {
  return (
    <svg width="20" height="24" viewBox="0 0 20 24" aria-hidden>
      <path d="M10 23.3 3.3 16.7a9.5 9.5 0 1 1 13.4 0Z" />
    </svg>
  );
}
const Marker = styled.button({
  position: 'absolute',
  pointerEvents: 'auto',
  zIndex: 4,
  width: 20,
  height: 24,
  padding: 0,
  margin: 0,
  border: 0,
  background: 'transparent',
  cursor: 'pointer',
  color: '#5c6570',
  transformOrigin: '10px 24px',
  transform: 'scale(var(--colab-unzoom, 1))',
  '& > span': {
    position: 'absolute',
    left: 2,
    top: 2,
    transition: 'translate 120ms',
    transform: 'rotate(calc(-1 * var(--pin-angle,0deg)))',
  },
  '& > svg': {
    position: 'absolute',
    inset: 0,
    fill: 'white',
    stroke: 'currentColor',
    filter: 'drop-shadow(0 1px 1.5px #0002)',
    overflow: 'visible',
    transformOrigin: '10px 24px',
    transition: 'scale 120ms, fill 120ms, stroke 120ms',
  },
  '&:hover, &:focus-visible, &[data-open]': {
    zIndex: 5,
    '& > svg': { scale: '1 1.08' },
    '& > span': { translate: '0 -1px' },
  },
  '&:focus-visible': { outline: 'none', '& > svg': { stroke: '#0069e0', strokeWidth: 2 } },
  '&[data-open] > svg': { fill: '#0069e0', stroke: '#0069e0' },
  '&[data-colab-draft-pin] > svg': { fill: '#0069e0', stroke: 'white' },
  '&[data-flash]': { borderRadius: '50%', animation: `${pulse} 0.6s ease-out 2` },
  '&[data-state="hidden"]': { opacity: 0.55 },
  '&[data-state="detached"] > svg': { strokeDasharray: '3 2' },
  '&[data-colab-tour-active]': { outline: '4px solid #087bea', outlineOffset: 4 },
  '@media (prefers-reduced-motion: reduce)': {
    '& > *': { transition: 'none' },
    '&[data-flash]': { animation: 'none' },
  },
});

const CountBadge = styled.span(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 3,
  padding: '0 4px',
  fontSize: theme.typography.size.s1,
  lineHeight: '20px',
  color: theme.textMutedColor,
  fontVariantNumeric: 'tabular-nums',
  '& svg': { width: 12, height: 12 },
}));

/** "1 open thread", "3 open threads". */
function threadCountLabel(count: number): string {
  return count === 1 ? '1 open thread' : `${count} open threads`;
}

/** A frame header's count of open threads on its story; shown whether the story is loaded or not. */
export function ThreadCount({ count }: { count: number }) {
  if (count === 0) return null;
  const label = threadCountLabel(count);
  return (
    <CountBadge role="img" aria-label={label} title={label} data-colab-thread-count={count}>
      <CommentIcon aria-hidden />
      {count}
    </CountBadge>
  );
}

function aboutText(thread: Pick<Thread, 'anchor'>, storyName: string): string {
  const { anchor } = thread;
  if (anchor.type === 'element') return `${describeTarget(anchor.target)} in ${storyName}`;
  return storyName;
}

/** Why a detached pin is shown on its story: several elements match its selector, or none is there. */
function detachedReason(matches: number | undefined): string {
  return matches ? `its selector matches ${matches} elements` : 'its element is gone';
}

function pinLabel(thread: Thread, storyName: string, state: PinState, matches?: number): string {
  const where = state === 'detached' ? ` (${detachedReason(matches)})` : '';
  const replies = thread.replies.length
    ? `, ${thread.replies.length} repl${thread.replies.length === 1 ? 'y' : 'ies'}`
    : '';
  return `Thread by ${authorLabel(thread.author).toLowerCase()} on ${aboutText(thread, storyName)}${where}${replies}`;
}

/** Calls `bump` at most once per animation frame. */
function useFrameThrottle(bump: () => void) {
  const pending = useRef(0);
  useEffect(() => () => cancelAnimationFrame(pending.current), []);
  return useCallback(() => {
    if (pending.current) return;
    pending.current = requestAnimationFrame(() => {
      pending.current = 0;
      bump();
    });
  }, [bump]);
}

/**
 * Re-renders (through `onChange`) whenever what the pins depend on may have moved: the story's DOM
 * (render, state change, hot reload), its scroll position (the document or any scroller in it), its
 * size, a reload of the iframe, and the size of the frame body.
 */
function useStoryChanges(iframe: HTMLIFrameElement | null, layer: HTMLElement | null, onChange: () => void) {
  const [loads, setLoads] = useState(0);
  useEffect(() => {
    if (!iframe) return;
    const onLoad = () => setLoads((n) => n + 1);
    iframe.addEventListener('load', onLoad);
    return () => iframe.removeEventListener('load', onLoad);
  }, [iframe]);

  useEffect(() => {
    const doc = storyDocument(iframe);
    const win = doc?.defaultView;
    if (!doc || !win) return;
    const mutations = new MutationObserver((records) => {
      // Lifting `inert` to hit test (story-dom.ts) is not a change.
      if (records.every((record) => record.attributeName === 'inert')) return;
      onChange();
    });
    mutations.observe(doc.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    // Do not keep resize observations of an outgoing document in the
    // canvas window during a frozen Storybook hot reload.
    const sizes = new (doc.defaultView?.ResizeObserver ?? ResizeObserver)(onChange);
    const stop = () => {
      mutations.disconnect();
      sizes.disconnect();
    };
    win.addEventListener('pagehide', stop, { once: true });
    sizes.observe(doc.documentElement);
    const root = storyRoot(doc);
    if (root) sizes.observe(root);
    win.addEventListener('scroll', onChange, { capture: true, passive: true });
    win.addEventListener('resize', onChange);
    onChange();
    return () => {
      stop();
      win.removeEventListener('pagehide', stop);
      win.removeEventListener('scroll', onChange, { capture: true });
      win.removeEventListener('resize', onChange);
    };
  }, [iframe, loads, onChange]);

  useEffect(() => {
    if (!layer) return;
    const sizes = new ResizeObserver(onChange);
    sizes.observe(layer);
    return () => sizes.disconnect();
  }, [layer, onChange]);
}

/**
 * `C` and Escape in a story that has focus (a live one; a frozen story is inert and never has it) do
 * what they do on the page: toggle and leave comment mode.
 */
function useStoryKeys(iframe: HTMLIFrameElement | null, actions: FrameCommentsProps['actions']) {
  const [loads, setLoads] = useState(0);
  useEffect(() => {
    if (!iframe) return;
    const onLoad = () => setLoads((n) => n + 1);
    iframe.addEventListener('load', onLoad);
    return () => iframe.removeEventListener('load', onLoad);
  }, [iframe]);
  useEffect(() => {
    const doc = storyDocument(iframe);
    if (!doc) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTyping(event)) return;
      if ((event.key === 'c' || event.key === 'C') && !event.shiftKey) {
        event.preventDefault();
        actions.current?.setMode((on) => !on);
      } else if (event.key === 'Escape') {
        actions.current?.setMode(false);
      }
    };
    doc.addEventListener('keydown', onKeyDown);
    return () => doc.removeEventListener('keydown', onKeyDown);
  }, [iframe, loads, actions]);
}

interface Placement {
  point: Point;
  exact?: boolean;
  /** `hidden`: the element is scrolled out of a box inside the story; the point is on that box's edge. */
  state: PinState;
  /** The element an element anchor resolved to. */
  element?: Element;
  /** That element's rect on the layer, which its pin keeps clear of when it can. */
  rect?: Rect;
  /** For an element anchor: what its target matched, as the agent tools report it. */
  match?: ThreadMatch;
}

/** Where an anchor's pin point is on the layer, or null while the story has not rendered. */
function placeAnchor(anchor: Draft['anchor'], iframe: HTMLIFrameElement | null, layer: HTMLElement): Placement | null {
  const doc = storyDocument(iframe);
  if (!iframe || !doc || !storyRendered(doc)) return null;
  const measure: FrameMeasure = measureFrame(iframe, layer);
  if (anchor.type === 'story') {
    return {
      exact: anchor.x !== undefined,
      point: storyPinPoint(
        anchor,
        measure.scroll,
        measure.iframeRect,
        measure.layerRect,
        measure.scale,
        measure.layerScale,
      ),
      state: 'attached',
    };
  }
  const resolved = resolveTarget(storyRoot(doc)!, anchor.target);
  const match = targetMatch(resolved);
  const detached = (): Placement => ({
    state: 'detached',
    match,
    exact: !!anchor.point,
    point: anchor.point
      ? storyPinPoint(
          anchor.point,
          measure.scroll,
          measure.iframeRect,
          measure.layerRect,
          measure.scale,
          measure.layerScale,
        )
      : { x: 0, y: PIN_SIZE },
  });
  if (resolved.kind === 'detached') return detached();
  const rect = elementLayerRect(resolved.element, measure);
  // An element that takes no space (display: none) has nowhere to be: its thread is detached.
  if (rect.width === 0 || rect.height === 0) return detached();
  const storyClip = storyClipRect(resolved.element);
  const clip =
    storyClip && storyRectToLayer(storyClip, measure.iframeRect, measure.layerRect, measure.scale, measure.layerScale);
  const { point, hidden } = clipPinPoint(elementPinPoint(rect, anchor.point), clip);
  return {
    point,
    exact: !!anchor.point,
    state: hidden ? 'hidden' : 'attached',
    element: resolved.element,
    rect,
    match,
  };
}

function samePins(a: readonly ShownPin[], b: readonly ShownPin[]): boolean {
  return (
    a.length === b.length &&
    a.every((pin, i) => {
      const other = b[i]!;
      return (
        pin.id === other.id &&
        pin.state === other.state &&
        pin.matches === other.matches &&
        pin.below === other.below &&
        pin.offset?.width === other.offset?.width &&
        pin.offset?.height === other.offset?.height &&
        pin.offset?.stack === other.offset?.stack &&
        pin.rect?.width === other.rect?.width &&
        pin.rect?.height === other.rect?.height &&
        pin.rect?.top === other.rect?.top &&
        pin.rect?.left === other.rect?.left &&
        Math.abs(pin.left - other.left) < 0.001 &&
        Math.abs(pin.top - other.top) < 0.001
      );
    })
  );
}

/** The key of the draft's pin among the frame's pins. */
const DRAFT_PIN = '\u0000draft';

type ImageDraft = {
  renderKey: string;
  width: number;
  height: number;
  anchor: Draft['anchor'];
  point: Point;
};

export const FrameComments = memo(function FrameComments({
  itemId,
  storyId,
  storyName,
  iframe,
  status,
  live = false,
  parked = false,
  still = false,
  renderKey,
  threads,
  showAnnotations = true,
  mode,
  inspection,
  draft,
  openId,
  reveal = null,
  actions,
}: FrameCommentsProps) {
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  const changed = useFrameThrottle(bump);
  const [pins, setPins] = useState<readonly ShownPin[]>([]);
  const [hover, setHover] = useState<HoverBox | null>(null);
  const [hoveredPin, setHoveredPin] = useState<string | null>(null);
  const [focusedPin, setFocusedPin] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(true);
  const ready = status.kind === 'ready' && !!iframe;
  const pending = useRef<ImageDraft | null>(null);

  // The store can echo a new thread a frame before the addThread reply.
  // Keep the draft and its focused composer until confirmation, without
  // drawing a second marker or fanning the draft away from the pointer.
  const [posting, setPosting] = useState<{
    draft: Draft;
    body: string;
    existing: Set<string>;
  } | null>(null);
  const submit = async (body: string) => {
    if (!draft || !actions.current) return false;
    const request = { draft, body: body.trim(), existing: new Set(threads?.map((t) => t.id)) };
    setPosting(request);
    try {
      return await actions.current.submitDraft(body);
    } finally {
      setPosting((now) => (now === request ? null : now));
    }
  };

  const shown = (showAnnotations ? (threads ?? []) : []).filter(
    (thread) => thread.anchor.type !== 'collection' && (thread.status === 'open' || thread.id === openId),
  );
  // Only frames with pins follow their story's changes (an animated live story changes every frame).
  useStoryChanges(showAnnotations && (shown.length > 0 || draft) ? iframe : null, layer, changed);
  useStoryKeys(iframe, actions);

  // Every pin, measured after each render (the story or the frame may have moved).
  useLayoutEffect(() => {
    // Keep focused pin state while hidden, without resolving or reporting targets.
    if (!layer || parked) return;
    const size = { width: layer.clientWidth, height: layer.clientHeight };
    const placed: { id: string; placement: Placement }[] = [];
    // While a frozen document is waking, keep the saved story point. Never invent
    // a DOM match from an image, or rewrite the thread when the real frame arrives.
    for (const thread of shown) {
      const anchor = thread.anchor;
      if (anchor.type === 'collection') continue;
      if (
        posting &&
        draft &&
        posting.draft.initialAnchor === draft.initialAnchor &&
        !posting.existing.has(thread.id) &&
        thread.body === posting.body &&
        thread.author === (posting.draft.agent ? 'agent' : 'user')
      ) {
        const picked = posting.draft.anchor;
        const point = picked.type === 'story' ? picked : picked.point;
        const echoed = anchor.type === 'story' ? anchor : anchor.point;
        if (point?.x !== undefined && point.x === echoed?.x && point.y === echoed.y) continue;
      }
      const placement = ready && !still ? placeAnchor(anchor, iframe, layer) : null;
      if (!placement) {
        const fallback = anchor.type === 'story' ? anchor : anchor.point;
        const source = anchor.type === 'story' ? anchor.storyId : anchor.target.storyId;
        if (source === storyId && fallback?.x !== undefined && fallback.y !== undefined)
          placed.push({
            id: thread.id,
            placement: { point: { x: fallback.x, y: fallback.y }, state: 'attached', exact: true },
          });
        continue;
      }
      placed.push({ id: thread.id, placement });
      if (placement.match) actions.current?.reportMatch(thread.id, placement.match);
      // A selector-only target (an agent's) found its element: store what it is, so from now on
      // it is matched as strictly as a pin made here.
      if (placement.element && thread.anchor.type === 'element' && isBareTarget(thread.anchor.target)) {
        const doc = storyDocument(iframe);
        const root = doc && storyRoot(doc);
        if (root) actions.current?.fillTarget(thread.id, identityFacts(placement.element, root));
      }
    }
    if (showAnnotations && draft) {
      const actual = ready && !still ? placeAnchor(draft.anchor, iframe, layer) : null;
      const placement: Placement | null =
        actual ??
        (draft.imagePoint
          ? {
              point: { x: draft.imagePoint.x * size.width, y: draft.imagePoint.y * size.height },
              state: 'attached',
              exact: true,
            }
          : null);
      if (placement) placed.push({ id: DRAFT_PIN, placement });
    }
    const stacks = stackIndexes(placed.map(({ id, placement }) => ({ id, point: placement.point })));
    const next = placed.map(({ id, placement }) => {
      const box = pinBox(placement.point, size, PIN_SIZE, placement.rect);
      const stack = stacks.get(id) ?? 0;
      const exact = placement.exact && !box.hidden && placement.state !== 'hidden';
      const shift = exact ? 0 : stack * STACK_STEP;
      return {
        id,
        left: placement.point.x + shift,
        top: !placement.exact && placement.state === 'detached' ? 0 : placement.point.y,
        offset: exact ? { ...size, stack } : undefined,
        rect: placement.rect,
        below: !!placement.rect && Math.abs(box.top - placement.rect.top - placement.rect.height) < 0.01,
        state:
          placement.state === 'detached'
            ? 'detached'
            : placement.state === 'hidden' || box.hidden
              ? 'hidden'
              : 'attached',
        ...(placement.state === 'detached' && placement.match?.state === 'ambiguous'
          ? { matches: placement.match.matches }
          : {}),
      } satisfies ShownPin;
    });
    setPins((current) => (samePins(current, next) ? current : next));
  });
  void tick;

  // A new draft opens its composer.
  const draftAnchor = draft?.initialAnchor ?? draft?.anchor;
  useEffect(() => {
    if (draftAnchor) setComposerOpen(true);
  }, [draftAnchor]);

  // The composer is not modal: a press outside it reaches its target. On a story in comment mode,
  // that layer handles it (a new draft, or a nudge when this one has text: see `startDraft`).
  // Anywhere else (the sidebar, the toolbar), an empty draft is dropped and one with text is kept,
  // with its pin, and its composer closes (press the pin to reopen it). Escape does the same.
  const [draftPin, setDraftPin] = useState<HTMLButtonElement | null>(null);
  const draftText = draft?.text ?? '';
  const closeComposer = useCallback(
    (reason: CloseReason, target?: Element) => {
      // The comment surface handles the matching click so dismissing an empty
      // composer cannot immediately open another one. Pins remain ordinary controls.
      if (reason === 'outside' && target?.closest('[data-colab-comment-surface]')) return;
      if (draftText.trim()) setComposerOpen(false);
      else actions.current?.cancelDraft();
    },
    [draftText, actions],
  );

  // A press elsewhere while the draft has text (see `startDraft`): its composer comes back with the
  // cursor at the end of the text, and its pin comes into view and flashes.
  const nudges = draft?.nudges ?? 0;
  const [draftFlash, setDraftFlash] = useState(0);
  useEffect(() => {
    if (!showAnnotations || !nudges || !layer) return;
    setDraftFlash(nudges);
    let frame = 0;
    // After the press is done, so the press doesn't take the focus back.
    const reopen = setTimeout(() => {
      setComposerOpen(true);
      frame = requestAnimationFrame(() => {
        const pin = layer.querySelector('[data-colab-draft-pin]');
        const scroller = layer.closest('[data-colab-collection-scroller]');
        if (pin && scroller) scrollIntoScroller(scroller, pin.getBoundingClientRect(), 24);
        // The popover follows its pin on the next frame (and is hidden while the pin was out of
        // view); a hidden text box can't take the focus, so focus it once it has caught up.
        frame = requestAnimationFrame(() => {
          const box = (layer.closest('[data-colab-kept]') ?? layer.ownerDocument).querySelector<HTMLTextAreaElement>(
            '[data-colab-composer="thread"]',
          );
          if (box) {
            box.focus();
            box.setSelectionRange(box.value.length, box.value.length);
          }
        });
      });
    }, 50);
    const timer = setTimeout(() => setDraftFlash(0), 1300);
    return () => {
      clearTimeout(reopen);
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [nudges, layer, showAnnotations]);

  // Local guidance asks the pin owner to confirm the exact recorded anchor.
  // No selector or note body goes across the server transport.
  useEffect(() => {
    if (
      !layer ||
      !iframe ||
      !ready ||
      parked ||
      still ||
      live ||
      !document.querySelector('meta[name="colab-guidance"]')
    )
      return;
    const life = new AbortController();
    const options = { signal: life.signal };
    layer.addEventListener(
      'colab-tour-stop',
      (event) => {
        const detail = (event as CustomEvent<StopDetail>).detail;
        const doc = storyDocument(iframe);
        const root = doc && storyRoot(doc);
        const thread = threads?.find((t) => t.id === detail?.pinId && t.status === 'open');
        const anchor = thread?.anchor;
        if (
          !root ||
          !thread ||
          anchor?.type !== 'element' ||
          anchor.itemId !== itemId ||
          anchor.target.storyId !== storyId
        )
          return;
        const resolved = resolveTarget(root, anchor.target);
        if (resolved.kind !== 'found' || resolved.by !== 'selector') return;
        detail.element = resolved.element;
        detail.caption = thread.body.slice(0, 240);
      },
      options,
    );
    layer.addEventListener(
      'colab-stage-pin',
      (event) => {
        const detail = (event as CustomEvent<DraftDetail>).detail;
        const doc = storyDocument(iframe);
        const root = doc && storyRoot(doc);
        const facts = storyFacts(storyId);
        if (
          !root ||
          !detail?.element ||
          !root.contains(detail.element) ||
          !facts ||
          typeof detail.caption !== 'string' ||
          !detail.caption.trim() ||
          detail.caption.length > 180
        )
          return;
        const target = describeElement(detail.element, root, facts);
        detail.staged = actions.current?.startDraft(
          { type: 'element', itemId, target },
          'Agent draft · ' + storyName,
          detail.caption,
        );
      },
      options,
    );
    return () => life.abort();
  }, [layer, iframe, ready, parked, still, live, threads, itemId, storyId, storyName, actions]);

  const beginRenderedDraft = useCallback(
    (point: Point, exact = false) => {
      const act = actions.current;
      if (!act || !iframe || !layer) return false;
      const hit = hitStory(iframe, layer, point, { exact });
      if (!hit) return false;
      const rect = hit.measure.layerRect;
      const draftPoint = { x: (point.x - rect.left) / rect.width, y: (point.y - rect.top) / rect.height };
      const picked =
        hit.element &&
        hit.storyPoint &&
        elementOffset(hit.storyPoint, hit.measure.scroll, hit.element.getBoundingClientRect());
      if (!hit.element || !picked) {
        const offset = hit.storyPoint ? storyOffset(hit.storyPoint, hit.measure.scroll) : undefined;
        return act.startDraft({ type: 'story', itemId, storyId, ...offset }, storyName, undefined, draftPoint);
      }
      const facts = storyFacts(storyId);
      const target = describeElement(
        hit.element,
        hit.root,
        facts ?? { storyId, title: storyId, importPath: 'unknown' },
      );
      const anchor = { type: 'element' as const, itemId, target, point: picked };
      const started = act.startDraft(
        anchor,
        `${describeTarget({ html: target.html, ...labelFacts(hit.element) })} in ${storyName}`,
        undefined,
        draftPoint,
      );
      if (started && !facts) {
        void loadStoryFacts(storyId).then((loaded) => {
          if (loaded) actions.current?.updateDraftAnchor(anchor, { ...anchor, target: { ...target, ...loaded } });
        });
      }
      return started;
    },
    [actions, iframe, layer, itemId, storyId, storyName],
  );

  // The freezer consumes clicks at document capture. Listen on this frame's
  // window, leaving ordinary hit testing and every Live interaction alone.
  useEffect(() => {
    if (!inspection || parked || !layer) return;
    const win = storyDocument(iframe)?.defaultView;
    const canvas = layer.closest('[data-colab-canvas]');
    if (!canvas) return;
    const life = new AbortController();
    const options = { capture: true, signal: life.signal };
    if (inspection === 'select') {
      if (!ready || !iframe || still || !win) return;
      let start: Point | undefined;
      const busy = () =>
        canvas.matches('[data-selecting],[data-panning],[data-space],[data-interacting],[data-drop-active]');
      win.addEventListener(
        'pointerdown',
        (event) => {
          start = event.button === 0 && !busy() ? { x: event.clientX, y: event.clientY } : undefined;
        },
        options,
      );
      win.addEventListener(
        'click',
        (event) => {
          const press = start;
          start = undefined;
          if (
            !press ||
            busy() ||
            (!live && !iframe.hasAttribute('data-story-frame-open')) ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.button !== 0 ||
            !event.detail ||
            Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4
          )
            return;
          // Live controls and text editing keep their normal activation and selection gestures.
          if (
            live &&
            (event.detail !== 2 ||
              event.shiftKey ||
              event.defaultPrevented ||
              (event.target as Element | null)?.closest?.(
                'a,button,input,select,textarea,label,summary,[contenteditable],[role="button"],[role="textbox"],[role="link"],[tabindex]',
              ))
          )
            return;
          const inspect = event.detail === 2 && !event.shiftKey;
          if (!live && inspect) {
            // This exact paused document already contains the target. Keep its
            // pixels and focus the draft without a second navigation to Live.
            const { iframeRect, scale } = measureFrame(iframe, layer);
            beginRenderedDraft({
              x: iframeRect.left + event.clientX * scale,
              y: iframeRect.top + event.clientY * scale,
            });
            event.preventDefault();
            event.stopPropagation();
            actions.current?.pressPreview?.(itemId, false, true, true);
            return;
          }
          actions.current?.pressPreview?.(itemId, event.shiftKey, inspect);
        },
        options,
      );
    } else {
      const exit = (event: KeyboardEvent) => {
        if (
          canvas.closest('[inert]') ||
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          isTyping(event) ||
          canvas.matches('[data-space],[data-panning]')
        )
          return;
        const target = event.target as Element | null;
        if (target?.closest?.('[role="menu"],[role="dialog"],[data-colab-draft]')) return;
        if (
          event.currentTarget === window.parent &&
          window !== window.parent &&
          (target !== window.parent.document.body || !canvas.matches(':hover'))
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        actions.current?.exitInspection?.();
      };
      win?.addEventListener('keydown', exit, options);
      window.addEventListener('keydown', exit, options);
      if (window.frameElement?.id === 'storybook-preview-iframe')
        window.parent.addEventListener('keydown', exit, options);
    }
    return () => life.abort();
  }, [inspection, ready, iframe, parked, still, itemId, actions, live, layer, beginRenderedDraft]);

  // An image is only enough to choose a position. Start writing there immediately;
  // only the exact, real story document can turn that draft into an element anchor.
  const beginImageDraft = useCallback(
    (point: Point) => {
      const act = actions.current;
      if (!layer || !still || !renderKey || !act || parked || pending.current || act.draft || openId) return false;
      if (layer.closest('[data-space],[data-panning],[data-selecting],[data-interacting]')) return false;
      const rect = layer.getBoundingClientRect();
      const x = (point.x - rect.left) / rect.width;
      const y = (point.y - rect.top) / rect.height;
      if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) return false;
      const width = layer.clientWidth,
        height = layer.clientHeight;
      const anchor = {
        type: 'story' as const,
        itemId,
        storyId,
        ...storyOffset({ x: x * width, y: y * height }, { x: 0, y: 0 }),
      };
      if (!act.startDraft(anchor, storyName, undefined, { x, y })) return false;
      pending.current = { anchor, point: { x, y }, renderKey, width, height };
      return true;
    },
    [actions, layer, still, renderKey, parked, openId, itemId, storyId, storyName],
  );
  useLayoutEffect(() => {
    if (!layer || !inspection) return;
    const pick = (event: Event) => {
      if (beginImageDraft((event as CustomEvent<Point>).detail)) event.preventDefault();
    };
    layer.addEventListener('colab-image-draft', pick);
    return () => layer.removeEventListener('colab-image-draft', pick);
  }, [layer, inspection, beginImageDraft]);
  useLayoutEffect(() => {
    const point = pending.current;
    if (!point) return;
    if (
      !layer ||
      parked ||
      !mode ||
      draft?.anchor !== point.anchor ||
      point.renderKey !== renderKey ||
      point.width !== layer.clientWidth ||
      point.height !== layer.clientHeight
    ) {
      pending.current = null;
      return;
    }
    if (!ready || !iframe || still) {
      if (status.kind === 'error' || status.kind === 'missing') pending.current = null;
      return;
    }
    pending.current = null;
    const doc = storyDocument(iframe);
    const win = doc?.defaultView;
    if (
      live ||
      !doc ||
      !win ||
      !iframe.isConnected ||
      iframe.src !== doc.URL ||
      new URL(doc.URL).searchParams.get('id') !== storyId ||
      win.innerWidth !== point.width ||
      win.innerHeight !== point.height ||
      win.scrollX ||
      win.scrollY ||
      !storyRoot(doc)?.hasChildNodes() ||
      !storyRendered(doc)
    )
      return;
    const box = layer.getBoundingClientRect();
    const hit = hitStory(
      iframe,
      layer,
      { x: box.left + point.point.x * box.width, y: box.top + point.point.y * box.height },
      { exact: false },
    );
    if (!hit?.element || !hit.storyPoint) return;
    const picked = elementOffset(hit.storyPoint, hit.measure.scroll, hit.element.getBoundingClientRect());
    if (!picked) return;
    const facts = storyFacts(storyId);
    const target = describeElement(hit.element, hit.root, facts ?? { storyId, title: storyId, importPath: 'unknown' });
    const anchor = { type: 'element' as const, itemId, target, point: picked };
    actions.current?.updateDraftAnchor(point.anchor, anchor);
    if (!facts) {
      void loadStoryFacts(storyId).then((loaded) => {
        if (loaded) actions.current?.updateDraftAnchor(anchor, { ...anchor, target: { ...target, ...loaded } });
      });
    }
  });

  // Leaving comment mode, or the frame going away, drops the highlight.
  useEffect(() => {
    if (!mode || !ready) setHover(null);
  }, [mode, ready]);

  const describeHit = useCallback(
    (page: Point, exact: boolean) => {
      if (!layer) return null;
      const hit = hitStory(iframe, layer, page, { exact });
      if (!hit) return null;
      const box: HoverBox = hit.element
        ? {
            ...visibleLayerRect(hit.element, hit.measure, layer),
            kind: 'element',
            label: describeTarget({ html: `<${hit.element.tagName.toLowerCase()}>`, ...labelFacts(hit.element) }),
          }
        : { left: 0, top: 0, width: layer.clientWidth, height: layer.clientHeight, kind: 'story', label: storyName };
      return { hit, box };
    },
    [iframe, layer, storyName],
  );

  const hoverFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(hoverFrame.current), []);
  /** Whether an event is on the comment surface itself (not a pin, nor a popover portalled from it). */
  const onSurface = (event: React.SyntheticEvent) => {
    const target = event.target as Element | null;
    return !!layer && !!target && layer.contains(target) && !target.closest('[data-colab-pin], [data-colab-draft-pin]');
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!mode || !ready) return;
    if (
      event.buttons ||
      layer?.closest('[data-space],[data-panning],[data-selecting],[data-interacting]') ||
      !onSurface(event)
    ) {
      cancelAnimationFrame(hoverFrame.current);
      setHover(null);
      return;
    }
    const page = { x: event.clientX, y: event.clientY };
    const exact = event.altKey;
    cancelAnimationFrame(hoverFrame.current);
    hoverFrame.current = requestAnimationFrame(() => setHover(describeHit(page, exact)?.box ?? null));
  };

  /** Starts a thread on the story as a whole, from the keyboard. */
  const startStoryThread = () => {
    if (!mode || !ready) return;
    actions.current?.startDraft({ type: 'story', itemId, storyId }, storyName);
  };

  const onClick = (event: React.MouseEvent) => {
    // A click from the keyboard (Enter/Space on the surface, detail 0) is handled on key down.
    if (!mode || event.button !== 0 || event.detail === 0 || !onSurface(event)) return;
    // The second event of a double click never dismisses the draft that the first opened.
    if (event.detail === 2 && draft) return;
    if (still) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.ctrlKey && !event.metaKey && !event.shiftKey) beginImageDraft({ x: event.clientX, y: event.clientY });
      return;
    }
    if (!ready) return;
    event.preventDefault();
    if (inspection && event.shiftKey) {
      actions.current?.pressPreview?.(itemId, true, false);
      return;
    }
    const act = actions.current;
    if (!act) return;
    if (act.draft && !act.draft.text.trim()) {
      act.cancelDraft();
      return;
    }
    beginRenderedDraft({ x: event.clientX, y: event.clientY }, event.altKey);
  };

  // The wheel over the comment surface scrolls what is under the pointer in the story: the nearest
  // box that can scroll that way (an inner list), else the story itself, else (not handled) the page.
  useEffect(() => {
    if (!layer || !mode) return;
    const onWheel = (event: WheelEvent) => {
      const doc = storyDocument(iframe);
      if (!iframe || !doc || event.ctrlKey) return;
      const measure = measureFrame(iframe, layer);
      const scale = measure.scale || 1;
      const point = pageToStory({ x: event.clientX, y: event.clientY }, measure.iframeRect, scale);
      const hit = elementAtStoryPoint(doc, point);
      const scroller = wheelScroller(doc, hit, event.deltaX, event.deltaY);
      if (!scroller) return;
      event.preventDefault();
      scroller.scrollBy({ left: event.deltaX / scale, top: event.deltaY / scale });
    };
    layer.addEventListener('wheel', onWheel, { passive: false });
    return () => layer.removeEventListener('wheel', onWheel);
  }, [layer, mode, iframe]);

  // Only an explicit jump moves the canvas. The pin can move continuously in a live story.
  const setActivePin = useCallback(
    (node: HTMLButtonElement | null) => actions.current?.setThreadPin?.(node),
    [actions],
  );
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    if (focused && focused !== openId) setFocused(null);
  }, [focused, openId]);
  const anchor = shown.find((thread) => thread.id === openId)?.anchor;
  const placed = pins.some((pin) => pin.id === openId);
  useLayoutEffect(() => {
    if (reveal === null || !openId || !layer || !ready || !placed || !anchor || anchor.type === 'collection') return;
    const pin = layer.querySelector<HTMLElement>('[data-colab-pin][data-open]');
    if (!pin || pin.dataset.colabPin !== openId) return;
    if (pin.dataset.state === 'hidden' && anchor.type === 'element') {
      const element = placeAnchor(anchor, iframe, layer)?.element;
      const root = element?.ownerDocument.scrollingElement;
      if (element && root) {
        for (const box of [...scrollAncestors(element), root]) {
          scrollIntoScroller(box, element.getBoundingClientRect(), 16);
        }
        // Remeasure all pins, including any stack offsets, before reading the committed button.
        bump();
      }
    }
    const frame = requestAnimationFrame(() => {
      const element =
        anchor.type === 'element' && pin.dataset.state === 'attached'
          ? placeAnchor(anchor, iframe, layer)?.element
          : undefined;

      setFocused(anchor.type === 'story' ? null : openId);
      if (!element) return actions.current?.revealed(reveal);
      const measure = measureFrame(iframe, layer);
      const rect = visibleLayerRect(element, measure, layer);
      const { layerRect, layerScale } = measure;
      actions.current?.revealed(reveal, {
        pin: pin.getBoundingClientRect(),
        element: {
          left: layerRect.left + rect.left * layerScale,
          top: layerRect.top + rect.top * layerScale,
          width: rect.width * layerScale,
          height: rect.height * layerScale,
        },
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, openId, layer, ready, placed, anchor, iframe, actions]);

  const threadById = new Map(shown.map((thread) => [thread.id, thread]));
  const highlightLabelInside = hover ? hover.top < 20 : false;

  return (
    <Layer
      ref={setLayer}
      data-colab-comment-layer={itemId}
      data-mode={mode && (ready || still) ? '' : undefined}
      data-pass-through={live && !mode ? '' : undefined}
      onPointerMove={onPointerMove}
      onPointerLeave={() => {
        cancelAnimationFrame(hoverFrame.current);
        setHover(null);
      }}
      onClick={onClick}
    >
      {mode && (ready || still) && (
        <CommentSurface
          type="button"
          aria-label={`Comment on ${storyName}`}
          data-colab-comment-surface={itemId}
          // Preserve keyboard activation for Tab, but a mouse press must not
          // leave Space bound to the full-frame button after dismissal.
          onMouseDown={(event) => {
            if (event.button === 0) event.preventDefault();
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            event.stopPropagation();
            startStoryThread();
          }}
          onFocus={(event) => {
            if (!layer || !event.currentTarget.matches(':focus-visible')) return;
            setHover({
              left: 0,
              top: 0,
              width: layer.clientWidth,
              height: layer.clientHeight,
              kind: 'story',
              label: storyName,
            });
          }}
          onBlur={() => setHover(null)}
        />
      )}
      {showAnnotations && hover && !draft && (
        <Highlight
          data-colab-hover={hover.kind}
          data-kind={hover.kind}
          data-label-inside={highlightLabelInside ? '' : undefined}
          style={{ left: hover.left, top: hover.top, width: hover.width, height: hover.height }}
        >
          <HighlightLabel>{hover.label}</HighlightLabel>
        </Highlight>
      )}
      {showAnnotations &&
        pins.map((pin) => {
          const style = pickedStyle(pin) ?? {
            left: `calc(clamp(10px * var(--colab-unzoom,1), ${pin.left}px - ${pin.below ? 10 : 0}px * var(--colab-unzoom,1), 100% - 10px * var(--colab-unzoom,1)) - 10px)`,
            top: `calc(clamp(24px * var(--colab-unzoom,1), ${pin.below && pin.rect ? pin.rect.top + pin.rect.height : pin.top}px + ${pin.below ? 24 : 0}px * var(--colab-unzoom,1), 100%) - 24px)`,
          };
          if (pin.id === DRAFT_PIN) {
            if (!draft) return null;
            return (
              <React.Fragment key={pin.id}>
                <Marker
                  ref={setDraftPin}
                  type="button"
                  aria-label={`New thread on ${draft.label}`}
                  aria-haspopup="dialog"
                  aria-expanded={composerOpen}
                  data-colab-draft-pin=""
                  data-flash={draftFlash ? '' : undefined}
                  data-author="user"
                  data-state={pin.state}
                  style={style}
                  onClick={(event) => {
                    event.stopPropagation();
                    setComposerOpen((open) => !open);
                  }}
                >
                  <PinShape />
                </Marker>
                {composerOpen && draftPin && (
                  <NonModalPopover
                    anchor={draftPin}
                    ariaLabel="New thread"
                    clip={layer?.closest('[data-colab-collection-scroller]')}
                    onClose={closeComposer}
                  >
                    <ComposerCard data-colab-draft="" data-colab-agent-draft={draft.agent ? '' : undefined}>
                      <Muted title={draft.label}>{draft.label}</Muted>
                      <Composer
                        name="thread"
                        placeholder="Add a comment…"
                        submitLabel="Comment"
                        initial={draft.text}
                        autoFocus={!draft.agent}
                        onTextChange={(text) => actions.current?.setDraftText(text)}
                        onSubmit={submit}
                        onCancel={() => actions.current?.cancelDraft()}
                      />
                    </ComposerCard>
                  </NonModalPopover>
                )}
              </React.Fragment>
            );
          }
          const thread = threadById.get(pin.id);
          if (!thread) return null;
          const isOpen = openId === thread.id;
          const highlight =
            pin.state === 'attached' && (isOpen || hoveredPin === thread.id || focusedPin === thread.id);
          return (
            <React.Fragment key={pin.id}>
              {highlight && pin.rect && (
                <Highlight
                  data-colab-pin-area={thread.id}
                  style={{
                    ...pin.rect,
                    outline: 'calc(1.5px * var(--colab-unzoom,1)) solid #0069e0',
                    background: 'rgba(0,105,224,.06)',
                  }}
                />
              )}
              <Marker
                ref={isOpen ? setActivePin : undefined}
                aria-haspopup="dialog"
                aria-expanded={isOpen}
                type="button"
                aria-label={pinLabel(thread, storyName, pin.state, pin.matches)}
                aria-pressed={isOpen}
                title={
                  pin.state === 'detached'
                    ? pin.matches
                      ? `Its selector matches ${pin.matches} elements: shown on its story`
                      : 'Its element is gone: shown on its story'
                    : pin.state === 'hidden'
                      ? 'Its element is scrolled out of view'
                      : undefined
                }
                data-colab-pin={thread.id}
                data-author={thread.author}
                data-state={pin.state}
                data-matches={pin.matches}
                data-open={isOpen ? '' : undefined}
                data-colab-pin-focused={isOpen && focused === thread.id ? '' : undefined}
                onMouseEnter={() => setHoveredPin(thread.id)}
                onMouseLeave={() => setHoveredPin(null)}
                onFocus={() => setFocusedPin(thread.id)}
                onBlur={() => setFocusedPin(null)}
                style={style}
                onClick={(event) => {
                  event.stopPropagation();
                  actions.current?.openThread(thread.id);
                }}
              >
                <PinShape />
                <Avatar author={thread.author} />
              </Marker>
            </React.Fragment>
          );
        })}
    </Layer>
  );
});
