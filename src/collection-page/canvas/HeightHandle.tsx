/**
 * The height handle on the bottom edge of a story in the canvas view. Unlike the width handle, it
 * SAVES the story's height to the collection file (`setItemHeight`), as moving a story saves its
 * position: the story then scrolls inside that height. A story without a saved height is as tall as
 * it renders ("fit").
 *
 * - Drag: the story's body grows or shrinks as it moves, with the height in px shown under the
 *   handle. Its bottom edge snaps to the top and bottom edges of the other stories, with a guide line,
 *   and its height snaps to the story's own rendered height, labelled "Fit" (`snapHeight`); the nearer
 *   snap wins. Alt turns snapping off, also when pressed or released mid-drag. A drag of 100 screen px
 *   at 50% zoom is 200 px of height. Release saves the height (released at the story's own height, it
 *   saves none, so the story follows its content again); Escape cancels the drag.
 * - Keyboard (a focusable `slider`): ↓/→ and ↑/← change the height by 10 px (50 px with Shift), Home
 *   goes back to fit. Each key shows at once; the height is saved once the keys stop.
 * - Double-click: back to fit.
 */
import React, { useEffect, useRef, useState } from 'react';

import { styled } from 'storybook/theming/emotion';

import { MAX_STORY_HEIGHT, MIN_STORY_HEIGHT } from '../../collection-file';
import type { Rect } from './canvas-geometry';
import { type SnapGuide, type SnappedHeight, clampHeight, snapHeight } from './canvas-snapping';
import { startResizeDrag } from './resize-drag';

/** The height label stays this long after the last height key, and the height is then saved. */
const KEY_LABEL_MS = 600;
/** The handle's hit area, in screen px at any zoom. */
const HANDLE = 12;
const STEP = 10;
const STEP_LARGE = 50;

/** A height to show: in px, and whether it is the story's own rendered height. */
export interface ShownHeight {
  height: number;
  fit?: boolean;
}

/** The change in height for a key, or undefined. Down and right grow the story, as the drag does. */
export function heightStepFor(key: string, large: boolean): number | undefined {
  const step = large ? STEP_LARGE : STEP;
  if (key === 'ArrowDown' || key === 'ArrowRight') return step;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return -step;
  return undefined;
}

/** What to save for a height the handle settled on: none when it is the story's own height. */
export function heightToSave(height: number, natural: number | undefined): number | null {
  return natural !== undefined && clampHeight(natural) === height ? null : height;
}

interface HeightHandleProps {
  /** The story's body height now: its saved height, else as tall as it renders. */
  height: number;
  /** The story's own rendered height, when measured. */
  natural?: number;
  /** Whether the story has a saved height. */
  saved: boolean;
  title: string;
  /** The canvas zoom when a drag starts. */
  zoom: () => number;
  /** The height to show while dragging or stepping, or null when done. */
  onPreview: (height: number | null) => void;
  /** Saves the story's height; null goes back to fit. */
  onCommit: (height: number | null) => void;
  /** A drag is in progress (live stories let the pointer through). */
  onDragging: (dragging: boolean) => void;
  /** When a drag starts: this story's box and the other stories' boxes on the canvas, to snap to. */
  boxes: () => { own: Rect; others: readonly Rect[] } | undefined;
  /** The guide lines to draw while dragging (none when done). */
  onGuides: (guides: readonly SnapGuide[]) => void;
}

const Hit = styled.div(({ theme }) => ({
  position: 'absolute',
  left: 0,
  right: 0,
  zIndex: 2,
  cursor: 'ns-resize',
  touchAction: 'none',
  outline: 'none',
  // A short bar in the middle of the edge shows where to grab.
  '&::after': {
    content: '""',
    position: 'absolute',
    pointerEvents: 'none',
    top: '50%',
    left: '50%',
    width: `calc(32px * var(--colab-unzoom, 1))`,
    height: `calc(4px * var(--colab-unzoom, 1))`,
    transform: 'translate(-50%, -50%)',
    borderRadius: `calc(2px * var(--colab-unzoom, 1))`,
    background: theme.color.mediumdark,
    opacity: 0,
    transition: 'opacity 120ms',
  },
  '[data-colab-item]:hover > &::after, &[data-active]::after': { opacity: 1 },
  '&:focus-visible::after, &[data-active]::after': { background: theme.color.secondary, opacity: 1 },
  '&:focus-visible': {
    boxShadow: `inset 0 0 0 calc(2px * var(--colab-unzoom, 1)) ${theme.color.secondary}`,
    borderRadius: `calc(3px * var(--colab-unzoom, 1))`,
  },
}));

export const ResizeLabel = styled.div(({ theme }) => ({
  position: 'absolute',
  padding: '4px 8px',
  borderRadius: theme.appBorderRadius,
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
  fontSize: theme.typography.size.s1,
  fontWeight: theme.typography.weight.bold,
  fontVariantNumeric: 'tabular-nums',
  color: theme.color.lightest,
  background: theme.color.secondary,
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.2)',
  '& span': { fontWeight: theme.typography.weight.regular, marginLeft: 6 },
}));

const Label = styled(ResizeLabel)({
  top: '100%',
  left: '50%',
  transform: 'translate(-50%, 0) scale(var(--colab-unzoom, 1))',
  transformOrigin: 'center top',
  marginTop: 4,
});

function spoken(value: ShownHeight, saved: boolean): string {
  if (value.fit || !saved) return `${value.height} pixels, fits the story`;
  return `${value.height} pixels`;
}

export function HeightHandle({
  height,
  natural,
  saved,
  title,
  zoom,
  onPreview,
  onCommit,
  onDragging,
  boxes,
  onGuides,
}: HeightHandleProps) {
  const [active, setActive] = useState<ShownHeight | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingKey = useRef<ShownHeight | null>(null);
  const latest = useRef({ onCommit, onPreview, natural, height });
  latest.current = { onCommit, onPreview, natural, height };

  const show = (value: ShownHeight | null) => {
    setActive(value);
    latest.current.onPreview(value ? value.height : null);
  };

  // Keys are saved once they stop (one write, not one per key).
  const endKeys = () => {
    clearTimeout(keyTimer.current);
    const pending = pendingKey.current;
    if (!pending) return;
    pendingKey.current = null;
    if (pending.fit) latest.current.onCommit(null);
    else if (pending.height !== latest.current.height) {
      latest.current.onCommit(heightToSave(pending.height, latest.current.natural));
    }
    show(null);
  };
  useEffect(() => () => clearTimeout(keyTimer.current), []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    endKeys();
    const scale = zoom();
    const canvas = boxes();
    const box = canvas
      ? { x: canvas.own.x, y: canvas.own.y, width: canvas.own.width, extra: canvas.own.height - height }
      : { x: 0, y: 0, width: 0, extra: 0 };
    const others = canvas?.others ?? [];
    let current: SnappedHeight = { height, guides: [] };
    onDragging(true);
    startResizeDrag(event, {
      onUpdate: ({ dy, altKey }) => {
        current = snapHeight(height + dy / scale, { zoom: scale, free: altKey, natural, box, others });
        show(current);
        onGuides(current.guides);
      },
      onEnd: (commit) => {
        onDragging(false);
        onGuides([]);
        if (commit && current.height !== height) {
          latest.current.onCommit(heightToSave(current.height, latest.current.natural));
        }
        show(null);
      },
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const base = pendingKey.current?.height ?? height;
    let next: ShownHeight | undefined;
    const step = heightStepFor(event.key, event.shiftKey);
    if (step !== undefined) next = { height: clampHeight(base + step) };
    else if (event.key === 'Home') {
      if (!saved && !pendingKey.current) return;
      next = { height: natural !== undefined ? clampHeight(natural) : base, fit: true };
    }
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    pendingKey.current = next;
    show(next);
    clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(endKeys, KEY_LABEL_MS);
  };

  const shown = active ?? { height };
  // Keep the centre of a short preview selectable even at overview scale.
  // Centre the hit strip on the bottom edge, with at most 20% inside.
  const half = `min(${shown.height / 5}px, calc(${HANDLE / 2}px * var(--colab-unzoom, 1)))`;
  return (
    <Hit
      role="slider"
      tabIndex={0}
      aria-label={`Height of ${title}`}
      aria-orientation="vertical"
      aria-valuemin={MIN_STORY_HEIGHT}
      aria-valuemax={MAX_STORY_HEIGHT}
      aria-valuenow={shown.height}
      aria-valuetext={spoken(shown, active ? !active.fit : saved)}
      aria-keyshortcuts="ArrowUp ArrowDown Home"
      title="Drag to set this story's height (Alt: no snapping). Arrow keys: 10px, Shift: 50px, Home or double-click: fit the story"
      data-colab-height-handle=""
      style={{ bottom: `calc(-1 * ${half})`, height: `calc(2 * ${half})` }}
      data-active={active ? '' : undefined}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onBlur={endKeys}
      onDoubleClick={() => {
        if (saved) latest.current.onCommit(null);
      }}
    >
      {active && (
        <Label data-colab-height-label="" aria-hidden>
          {active.height} px{active.fit && <span>Fit</span>}
        </Label>
      )}
    </Hit>
  );
}
