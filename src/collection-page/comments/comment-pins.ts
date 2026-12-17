/**
 * Where comment pins go and how comments are listed. Pure, so it runs in Node tests; the DOM side
 * (finding an element's offset in its frame) is left to the page.
 *
 * A pin's point comes from its anchor:
 * - `story`: the frame's top-left corner plus the anchor's `x`/`y` offset (the corner without one);
 * - `element`: the picked point inside the element, or the top-right for a selector alone.
 *   A detached pick uses its saved story position, and older targets fall back to the frame corner.
 * An anchor whose frame is no longer in the collection has no place on the page (`orphan`); the comment
 * still shows in the list. A `collection` anchor (about the collection as a whole) has no pin at all.
 */
import type { Anchor, ElementTarget, Thread as Comment } from '../../collection-file';

export interface Point {
  x: number;
  y: number;
}

/** An anchor that can have a pin: on a story or an element in it. */
type PinnedAnchor = Exclude<Anchor, { type: 'collection' }>;

interface PinFrame {
  id: string;
  x: number;
  y: number;
  width: number;
}

/**
 * How an element anchor resolved in its frame: an offset (CSS px, from the frame's top-left),
 * `detached` (the element is not there), or `pending` (the story has not rendered yet).
 */
export type ElementOffset = { kind: 'offset'; offset: Point } | { kind: 'detached' } | { kind: 'pending' };

type PinPlacement =
  | { state: 'attached' | 'detached' | 'pending'; point: Point; frameId?: string }
  | { state: 'orphan'; frameId: string };

/** The frame an anchor belongs to, if any. */
export function anchorFrameId(anchor: Anchor): string | undefined {
  return anchor.type === 'collection' ? undefined : anchor.itemId;
}

/** The story an anchor is about, if any (it survives the frame's removal). */
export function anchorStoryId(anchor: Anchor): string | undefined {
  if (anchor.type === 'element') return anchor.target.storyId;
  if (anchor.type === 'story') return anchor.storyId;
  return undefined;
}

export function pinPlacement(
  anchor: PinnedAnchor,
  frames: ReadonlyMap<string, PinFrame>,
  elementOffset: (anchor: Extract<Anchor, { type: 'element' }>) => ElementOffset,
): PinPlacement {
  const frame = frames.get(anchor.itemId);
  if (!frame) return { state: 'orphan', frameId: anchor.itemId };
  if (anchor.type === 'story') {
    return {
      state: 'attached',
      point: { x: frame.x + (anchor.x ?? 0), y: frame.y + (anchor.y ?? 0) },
      frameId: frame.id,
    };
  }
  const resolved = elementOffset(anchor);
  if (resolved.kind === 'offset') {
    return {
      state: 'attached',
      point: { x: frame.x + resolved.offset.x, y: frame.y + resolved.offset.y },
      frameId: frame.id,
    };
  }
  return {
    state: resolved.kind,
    point: { x: frame.x + (anchor.point?.x ?? 0), y: frame.y + (anchor.point?.y ?? 0) },
    frameId: frame.id,
  };
}

/**
 * Pins that land on the same spot (several comments on one anchor, or on one element) stack: each
 * gets its index within its spot, so the page can fan them out. Keys are rounded points.
 */
export function stackIndexes(pins: readonly { id: string; point: Point }[]): Map<string, number> {
  const counts = new Map<string, number>();
  const indexes = new Map<string, number>();
  for (const pin of pins) {
    const key = `${Math.round(pin.point.x)}:${Math.round(pin.point.y)}`;
    const index = counts.get(key) ?? 0;
    counts.set(key, index + 1);
    indexes.set(pin.id, index);
  }
  return indexes;
}

/** Open comments first, then resolved; oldest first within each. */
export function sortComments(comments: readonly Comment[]): Comment[] {
  return [...comments].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function quoteText(value: string, max = 40): string {
  const text = value.length > max ? `${value.slice(0, max - 1)}…` : value;
  return `“${text}”`;
}

/** A short description of an element target: `button “Log in”`, `img “Logo”`, `h1`. */
export function describeTarget(target: Pick<ElementTarget, 'html' | 'role' | 'name' | 'text'>): string {
  const tag = /^<([a-zA-Z][\w-]*)/.exec(target.html)?.[1]?.toLowerCase();
  const kind = target.role ?? tag ?? 'element';
  const label = target.name ?? (target.text || undefined);
  return label ? `${kind} ${quoteText(label)}` : kind;
}

/** What a comment is about, in a few words, for the list and the thread header. */
export function describeAnchor(anchor: Anchor, storyName: (storyId: string) => string): string {
  if (anchor.type === 'collection') return 'In the collection';
  if (anchor.type === 'story') return storyName(anchor.storyId);
  return `${describeTarget(anchor.target)} in ${storyName(anchor.target.storyId)}`;
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", or the date. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const seconds = Math.max(0, (now.getTime() - then.getTime()) / 1000);
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  if (seconds < 7 * 86400) return `${Math.round(seconds / 86400)} d ago`;
  return then.toISOString().slice(0, 10);
}
