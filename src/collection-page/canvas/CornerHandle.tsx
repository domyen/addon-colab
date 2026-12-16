/**
 * The corner handle at the bottom right of a story in the canvas view: one drag that does what the
 * width handle (`WidthHandle`) and the height handle (`HeightHandle`) do, together. The width it sets
 * is the story's temporary width (this tab only, never saved); the height is saved. Each axis snaps
 * on its own, as on its edge handle, with its own guide lines; Alt turns snapping off on both, also
 * when pressed or released mid-drag. Release keeps both; Escape cancels the drag.
 *
 * Pointer only: keyboard users have the two edge handles (sliders), so the corner takes no focus and
 * is hidden from assistive technology.
 */
import React, { useRef, useState } from 'react';

import { styled } from 'storybook/theming/emotion';

import type { ViewportOption } from '../../viewports';
import type { Rect, SnappedWidth } from './canvas-geometry';
import { type SnapGuide, type SnappedHeight, snapHeight, snapResize } from './canvas-snapping';
import { ResizeLabel, heightToSave } from './HeightHandle';
import { startResizeDrag } from './resize-drag';

/** The handle's hit area, in screen px at any zoom. */
const HANDLE = 16;

interface CornerHandleProps {
  /** The story's width now (as the width handle's `width`). */
  width: number;
  /** The story's body height now (as the height handle's `height`). */
  height: number;
  /** The story's own rendered height, when measured. */
  natural?: number;
  options: readonly ViewportOption[];
  zoom: () => number;
  onPreview: (size: { width: number; height: number } | null) => void;
  /**
   * Once per drag, with what changed: the temporary width, and the height to save (null: back to
   * fit). Together, so the page records one drag as one change (one undo step).
   */
  onCommit: (change: { width?: number; height?: number | null }) => void;
  onDragging: (dragging: boolean) => void;
  boxes: () => { own: Rect; others: readonly Rect[] } | undefined;
  onGuides: (guides: readonly SnapGuide[]) => void;
}

const Hit = styled.div(({ theme }) => ({
  position: 'absolute',
  left: '100%',
  top: '100%',
  width: `min(var(--colab-corner-room, 100%), ${HANDLE}px * var(--colab-unzoom, 1))`,
  height: `min(var(--colab-corner-room, 100%), ${HANDLE}px * var(--colab-unzoom, 1))`,
  zIndex: 3,
  cursor: 'nwse-resize',
  touchAction: 'none',
  // An L in the corner shows where to grab.
  '&::after': {
    content: '""',
    position: 'absolute',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    top: 0,
    left: 0,
    width: 'min(100%, 10px * var(--colab-unzoom, 1))',
    height: 'min(100%, 10px * var(--colab-unzoom, 1))',
    borderRight: `calc(3px * var(--colab-unzoom, 1)) solid ${theme.color.mediumdark}`,
    borderBottom: `calc(3px * var(--colab-unzoom, 1)) solid ${theme.color.mediumdark}`,
    borderBottomRightRadius: `calc(3px * var(--colab-unzoom, 1))`,
    opacity: 0,
    transition: 'opacity 120ms',
  },
  '[data-colab-item]:hover > &::after': { opacity: 1 },
  '&[data-active]::after': { opacity: 1, borderColor: theme.color.secondary },
}));

const Label = styled(ResizeLabel)({
  top: '100%',
  left: '100%',
  transform: 'scale(var(--colab-unzoom, 1))',
  transformOrigin: 'left top',
  marginTop: 4,
  marginLeft: 4,
});

export function CornerHandle({
  width,
  height,
  natural,
  options,
  zoom,
  onPreview,
  onCommit,
  onDragging,
  boxes,
  onGuides,
}: CornerHandleProps) {
  const [active, setActive] = useState<{ width: SnappedWidth; height: SnappedHeight } | null>(null);
  const latest = useRef({ onPreview, onCommit, natural });
  latest.current = { onPreview, onCommit, natural };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const scale = zoom();
    const canvas = boxes();
    const own = canvas?.own ?? { x: 0, y: 0, width, height };
    const others = canvas?.others ?? [];
    const extraX = own.width - width;
    const extraY = own.height - height;
    let current = { width: { width } as SnappedWidth, height: { height, guides: [] } as SnappedHeight };
    onDragging(true);
    startResizeDrag(event, {
      onUpdate: ({ dx, dy, altKey }) => {
        const nextWidth = snapResize(width + dx / scale, {
          zoom: scale,
          options,
          free: altKey,
          // Its right edge snaps along the story's new height, and its bottom edge along its new width.
          box: { x: own.x, y: own.y, height: current.height.height + extraY, extra: extraX },
          others,
        });
        const nextHeight = snapHeight(height + dy / scale, {
          zoom: scale,
          free: altKey,
          natural,
          box: { x: own.x, y: own.y, width: nextWidth.width + extraX, extra: extraY },
          others,
        });
        current = { width: { width: nextWidth.width, option: nextWidth.option }, height: nextHeight };
        setActive(current);
        latest.current.onPreview({ width: nextWidth.width, height: nextHeight.height });
        onGuides([...nextWidth.guides, ...nextHeight.guides]);
      },
      onEnd: (commit) => {
        onDragging(false);
        onGuides([]);
        if (commit) {
          const change: { width?: number; height?: number | null } = {};
          if (current.width.width !== width) change.width = current.width.width;
          if (current.height.height !== height)
            change.height = heightToSave(current.height.height, latest.current.natural);
          if ('width' in change || 'height' in change) latest.current.onCommit(change);
        }
        setActive(null);
        latest.current.onPreview(null);
      },
    });
  };

  return (
    <Hit
      aria-hidden
      title="Drag to set this story's width (this tab only) and height (Alt: no snapping)"
      data-colab-corner-handle=""
      data-active={active ? '' : undefined}
      onPointerDown={onPointerDown}
    >
      {active && (
        <Label data-colab-width-label="" data-colab-height-label="">
          {active.width.width} × {active.height.height} px
          {(active.width.option || active.height.fit) && (
            <span>{[active.width.option?.name, active.height.fit && 'Fit'].filter(Boolean).join(' · ')}</span>
          )}
        </Label>
      )}
    </Hit>
  );
}
