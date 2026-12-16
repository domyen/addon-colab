/**
 * The width handle on the right edge of a story in the canvas view. It sets the story's TEMPORARY
 * width (`./temporary-widths`): a preview in this browser tab only, never saved to the collection
 * file or sent over the channel. A width is saved only from a viewport menu (or `set_story_viewport`
 * for an agent), which also clears the temporary width.
 *
 * - Drag: the story re-lays out at the new width as it moves (the frame's width changes; its URL does
 *   not, so it does not reload), with the width in px shown beside the handle. The width snaps to a
 *   viewport's width (the project's list, as in the viewport menu) when within `SNAP_DISTANCE` screen
 *   px of it, at any zoom, and the label names it. The story's right edge also snaps to the left and
 *   right edges of the other stories, with a guide line (`snapResize`); the nearer snap wins. Alt
 *   turns snapping off, also when pressed or released mid-drag. A drag of 100 screen px at
 *   50% zoom is 200 px of width. Release keeps the width; Escape cancels the drag.
 * - Keyboard (a focusable `slider`): ←/↓ and →/↑ change the width by 10 px (50 px with Shift), Page
 *   Down and Page Up jump to the next smaller or larger viewport. Each key applies at once; the label
 *   stays for a moment after the last one.
 */
import React, { useEffect, useRef, useState } from 'react';

import { styled } from 'storybook/theming/emotion';

import { MAX_VIEWPORT_WIDTH, MIN_VIEWPORT_WIDTH } from '../../collection-file';
import type { ViewportOption } from '../../viewports';
import { type Rect, type SnappedWidth, clampWidth, nextViewportWidth, widthStepFor } from './canvas-geometry';
import { type SnapGuide, snapResize } from './canvas-snapping';
import { startResizeDrag } from './resize-drag';

/** The width label stays this long after the last width key. */
const KEY_LABEL_MS = 600;
/** The handle's hit area, in screen px at any zoom. */
const HANDLE = 12;

interface WidthHandleProps {
  /** The story's width now: its temporary width, else its viewport's, else the view default. */
  width: number;
  options: readonly ViewportOption[];
  title: string;
  /** The canvas zoom when a drag starts. */
  zoom: () => number;
  /** The width to show while dragging or stepping, or null when done. */
  onPreview: (width: number | null) => void;
  /**
   * Sets the story's temporary width: a drag released, or a width key (`step`: one of a run of key
   * presses, which make one undo step together).
   */
  onCommit: (width: number, step?: boolean) => void;
  /** A drag is in progress (live stories let the pointer through). */
  onDragging: (dragging: boolean) => void;
  /** When a drag starts: this story's box and the other stories' boxes on the canvas, to snap to. */
  boxes: () => { own: Rect; others: readonly Rect[] } | undefined;
  /** The guide lines to draw while dragging (none when done). */
  onGuides: (guides: readonly SnapGuide[]) => void;
}

const Hit = styled.div(({ theme }) => ({
  position: 'absolute',
  top: 0,
  bottom: 0,
  // Only the clear gutter belongs to this item, even at Fit.
  left: '100%',
  width: `min(var(--colab-right-room, 100%), ${HANDLE}px * var(--colab-unzoom, 1))`,
  zIndex: 2,
  cursor: 'ew-resize',
  touchAction: 'none',
  outline: 'none',
  // A short bar in the middle of the edge shows where to grab.
  '&::after': {
    content: '""',
    position: 'absolute',
    top: '50%',
    left: '50%',
    pointerEvents: 'none',
    width: 'min(100%, 4px * var(--colab-unzoom, 1))',
    height: 'min(100%, 32px * var(--colab-unzoom, 1))',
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

const Label = styled.div(({ theme }) => ({
  position: 'absolute',
  top: '50%',
  left: '100%',
  transform: 'translate(0, -50%) scale(var(--colab-unzoom, 1))',
  transformOrigin: 'left center',
  marginLeft: 4,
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

function spoken(value: SnappedWidth): string {
  return value.option ? `${value.width} pixels, ${value.option.name}` : `${value.width} pixels`;
}

export function WidthHandle({
  width,
  options,
  title,
  zoom,
  onPreview,
  onCommit,
  onDragging,
  boxes,
  onGuides,
}: WidthHandleProps) {
  const [active, setActive] = useState<SnappedWidth | null>(null);
  const keyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingKey = useRef<SnappedWidth | null>(null);
  const latest = useRef({ onCommit, onPreview });
  latest.current = { onCommit, onPreview };

  const show = (value: SnappedWidth | null) => {
    setActive(value);
    latest.current.onPreview(value ? value.width : null);
  };

  const endKeys = () => {
    clearTimeout(keyTimer.current);
    if (!pendingKey.current) return;
    pendingKey.current = null;
    setActive(null);
  };
  useEffect(() => () => clearTimeout(keyTimer.current), []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    endKeys();
    const scale = zoom();
    const canvas = boxes();
    const box = canvas
      ? { x: canvas.own.x, y: canvas.own.y, height: canvas.own.height, extra: canvas.own.width - width }
      : { x: 0, y: 0, height: 0, extra: 0 };
    const others = canvas?.others ?? [];
    let current: SnappedWidth = { width };
    onDragging(true);
    startResizeDrag(event, {
      onUpdate: ({ dx, altKey }) => {
        const snapped = snapResize(width + dx / scale, { zoom: scale, options, free: altKey, box, others });
        current = { width: snapped.width, option: snapped.option };
        show(current);
        onGuides(snapped.guides);
      },
      onEnd: (commit) => {
        onDragging(false);
        onGuides([]);
        if (commit && current.width !== width) latest.current.onCommit(current.width);
        show(null);
      },
    });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const base = pendingKey.current?.width ?? width;
    let next: SnappedWidth | undefined;
    const step = widthStepFor(event.key, event.shiftKey);
    if (step !== undefined) {
      next = { width: clampWidth(base + step) };
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const option = nextViewportWidth(base, event.key === 'PageUp' ? 1 : -1, options);
      if (option) next = { width: option.width, option };
      else {
        event.preventDefault();
        return;
      }
    }
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    pendingKey.current = next;
    setActive(next);
    if (next.width !== base) latest.current.onCommit(next.width, true);
    clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(endKeys, KEY_LABEL_MS);
  };

  const shown = active ?? { width };
  return (
    <Hit
      role="slider"
      tabIndex={0}
      aria-label={`Temporary width of ${title}`}
      aria-orientation="horizontal"
      aria-valuemin={MIN_VIEWPORT_WIDTH}
      aria-valuemax={MAX_VIEWPORT_WIDTH}
      aria-valuenow={shown.width}
      aria-valuetext={spoken(shown)}
      aria-keyshortcuts="ArrowLeft ArrowRight PageUp PageDown"
      title="Drag to try this story at another width, in this tab only (Alt: no snapping). Arrow keys: 10px, Shift: 50px, Page Up/Down: next viewport"
      data-colab-width-handle=""
      data-active={active ? '' : undefined}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onBlur={endKeys}
    >
      {active && (
        <Label data-colab-width-label="" aria-hidden>
          {active.width} px{active.option && <span>{active.option.name}</span>}
        </Label>
      )}
    </Hit>
  );
}
