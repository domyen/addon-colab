import { createContext } from 'react';

import { screenToWorld, type Rect, type Size, type Viewport } from './canvas-geometry';

// Include the hit targets that protrude past a story box at a tight gutter.
// Wider transient controls (resize labels, replies) are protected explicitly.
const CONTROL_HALO = 48;

interface Item {
  box: Rect;
  protected: boolean;
  zoom?: number;
}

/** Update inverse-scaled chrome before the existing camera paint, without affecting frame admission. */
export function createCanvasControlScale() {
  const items = new Map<HTMLElement, Item>();
  let root: HTMLElement | undefined;
  let size: Size | undefined;
  let view: Viewport | undefined;
  let scheduled: number | undefined;

  const move = (next: Viewport) => {
    view = next;
    if (scheduled !== undefined) cancelAnimationFrame(scheduled);
    scheduled = undefined;
    if (!root || !size?.width || !size.height) return; // preserve the last projection while parked

    // Native focus scrolling is normalized into this camera by CanvasSurface.
    // Do not add it again here, or a focus move briefly affects the wrong frame.
    const start = screenToWorld(next, { x: -CONTROL_HALO, y: -CONTROL_HALO });
    const right = start.x + (size.width + 2 * CONTROL_HALO) / next.zoom;
    const bottom = start.y + (size.height + 2 * CONTROL_HALO) / next.zoom;
    const focus = root.ownerDocument.activeElement?.closest('[data-colab-item]');
    const scale = String(1 / next.zoom);

    // A linear pass is cheaper than maintaining another spatial index at the
    // sizes we measured. It reads cached world geometry, never DOM layout.
    for (const [element, item] of items) {
      if (item.zoom === next.zoom) continue;
      const { x, y, width, height } = item.box;
      const near = x < right && y < bottom && x + width > start.x && y + height > start.y;
      if (!near && !item.protected && element !== focus) continue;
      element.style.setProperty('--colab-unzoom', scale);
      item.zoom = next.zoom;
    }

    // Non-item decorations (e.g. SnapGuides) still inherit the canvas value.
    // Apply the boundary only once we can correctly scale the visible items.
    if (!root.hasAttribute('data-colab-scoped-inverse')) root.setAttribute('data-colab-scoped-inverse', '');
  };

  const schedule = () => {
    if (!root || scheduled !== undefined) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = undefined;
      if (view) move(view);
    });
  };

  return {
    move,
    attach(element: HTMLElement, initial: Viewport) {
      root = element;
      const measure = () => {
        size = { width: element.clientWidth, height: element.clientHeight };
      };
      const resize = new ResizeObserver(() => {
        measure();
        schedule();
      });
      resize.observe(element);
      measure();
      move(initial);
      return () => {
        resize.disconnect();
        if (scheduled !== undefined) cancelAnimationFrame(scheduled);
        scheduled = undefined;
        root = undefined;
        size = undefined;
        element.removeAttribute('data-colab-scoped-inverse');
        for (const [owner, item] of items) {
          owner.style.removeProperty('--colab-unzoom');
          item.zoom = undefined;
        }
      };
    },
    set(element: HTMLElement, box: Rect, protect: boolean) {
      const prior = items.get(element);
      if (
        prior?.box.x === box.x &&
        prior.box.y === box.y &&
        prior.box.width === box.width &&
        prior.box.height === box.height &&
        prior.protected === protect
      )
        return;
      items.set(element, { box, protected: protect, zoom: prior?.zoom });
      schedule();
    },
    remove(element: HTMLElement) {
      items.delete(element);
      element.style.removeProperty('--colab-unzoom');
    },
  };
}

export const ControlScaleContext = createContext<ReturnType<typeof createCanvasControlScale> | null>(null);
