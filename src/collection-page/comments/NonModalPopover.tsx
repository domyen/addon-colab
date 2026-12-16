/**
 * A popover that leaves the rest of the page usable: Storybook's `Popover` look, placed next to its
 * anchor (to the right, else to the left, kept inside the window), in a portal so the frame's
 * clipping doesn't cut it.
 *
 * Storybook's `PopoverProvider` is modal (react-aria): while it is open, everything else on the page
 * is inert and a press outside only closes it. That blocked the thread sidebar while a new thread
 * was being written. Here a press outside goes on to whatever it was meant for, and the owner is
 * told (`onClose('outside', target)`) so it can decide what happens to its content. Escape closes
 * it too (`onClose('escape')`) and gives focus back to the anchor.
 */
import React, { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { Popover } from 'storybook/internal/components';
import { styled } from 'storybook/theming/emotion';

import { CANVAS_MOVED_EVENT } from './frame-geometry';

const GAP = 8;
const MARGIN = 8;

const Positioner = styled.div({
  position: 'fixed',
  left: 0,
  top: 0,
  // Above the page's own layers (pins, sidebar), like Storybook's popovers.
  zIndex: 2147483000,
  outline: 'none',
  '&[data-hidden]': { visibility: 'hidden' },
});

export type CloseReason = 'escape' | 'outside';

interface NonModalPopoverProps {
  /** The element it is placed next to (and which a press on doesn't count as outside). */
  anchor: HTMLElement;
  /** Its accessible name, e.g. "New thread". */
  ariaLabel: string;
  /**
   * The area the anchor can be seen in (the stories' scroller): while the anchor is scrolled out
   * of it, the popover is hidden instead of floating over the rest of the page.
   */
  clip?: Element | null;
  /** Escape was pressed in it, or a press landed outside it and its anchor (`target`). */
  onClose: (reason: CloseReason, target?: Element) => void;
  /** The corresponding inline disclosure, available even when the pin card cannot fit. */
  discussionRow?: React.RefObject<HTMLButtonElement | null>;
  children?: ReactNode;
}

/** Where a box of `size` goes next to `anchor`, inside a `view`-sized window: right, else left. */
export function popoverPosition(
  anchor: { left: number; top: number; right: number },
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  let left = anchor.right + GAP;
  if (left + size.width > view.width - MARGIN) left = anchor.left - GAP - size.width;
  left = Math.max(MARGIN, Math.min(left, view.width - MARGIN - size.width));
  const top = Math.max(MARGIN, Math.min(anchor.top, view.height - MARGIN - size.height));
  return { left, top };
}

/** Keep the review rail free and choose the first side with room for the pinned discussion. */
export function discussionPosition(a: DOMRect, box: DOMRect, right: number, bottom: number, ceiling = 12) {
  const x = Math.max(12, Math.min(a.left, right - box.width));
  const y = Math.max(ceiling, Math.min(a.top, bottom - box.height));
  if (a.right + 24 + box.width <= right) return { left: a.right + 24, top: Math.max(ceiling, y - 14) };
  if (a.left >= box.width + 24) return { left: a.left - box.width - 12, top: y };
  if (a.bottom + 12 + box.height <= bottom) return { left: x, top: a.bottom + 12 };
  if (a.top >= ceiling + box.height + 12) return { left: x, top: a.top - box.height - 12 };
  return { left: a.left > right - a.right ? 12 : Math.max(12, right - box.width), top: y };
}

export function NonModalPopover({ anchor, ariaLabel, clip, onClose, discussionRow, children }: NonModalPopoverProps) {
  const discussion = !!discussionRow;
  const box = useRef<HTMLDivElement>(null);
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  const doc = anchor.ownerDocument;

  // Follows the anchor as the page scrolls, resizes or re-renders.
  useLayoutEffect(() => {
    const element = box.current;
    const win = doc.defaultView;
    if (!element || !win) return;
    const zoomControls = discussion ? doc.querySelector('[data-colab-canvas-zoom]') : null;
    // The canvas can cross the card's fit threshold several times during a single reveal.
    // Follow that transition only for a keyboard-opened pin, while focus is still ours.
    let owner: HTMLElement | null =
      discussion && doc.activeElement === anchor && anchor.matches(':focus-visible') ? anchor : null;
    const releaseFocus = (event: FocusEvent) => {
      if (event.target !== owner) owner = null;
    };
    if (owner) doc.addEventListener('focusin', releaseFocus);
    let frame = 0;
    const place = () => {
      frame = 0;
      const a = anchor.getBoundingClientRect();

      const view = { width: doc.documentElement.clientWidth, height: doc.documentElement.clientHeight };
      const area = clip?.getBoundingClientRect();
      const ceiling = (area?.top ?? 0) + 12;
      const right = Math.min(view.width - 12, (area?.right ?? view.width) - 8);
      const toolbarTop = zoomControls?.getBoundingClientRect().top;
      const bottom = Math.min(view.height, area?.bottom ?? view.height, toolbarTop || view.height) - 12;
      let compact = false;
      if (discussion) {
        const width = Math.max(0, Math.min(320, right - 12));
        const beside = a.right + 24 + width <= right || a.left >= width + 24;
        const room = beside ? bottom - ceiling : Math.max(a.top - ceiling - 12, bottom - a.bottom - 12);
        // At phone widths the rail already contains the same discussion. Avoid covering
        // its trigger or squeezing a second composer into the remaining strip of canvas.
        compact = width < 232 || room < 224;
        element.style.setProperty('--discussion-width', width + 'px');
        const height = Math.min(560, Math.max(224, Math.floor(room))) + 'px';
        if (element.style.getPropertyValue('--discussion-height') !== height) {
          element.style.setProperty('--discussion-height', height);
          element.dispatchEvent(new Event('discussion-resize'));
        }
      }
      const b = element.getBoundingClientRect();
      const { left, top } = discussion ? discussionPosition(a, b, right, bottom, ceiling) : popoverPosition(a, b, view);
      element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      // At review zoom the element can be visible with only the edge of
      // its pin onscreen. Let the composer follow that visible portion.
      const outside =
        !anchor.isConnected ||
        (area &&
          (Math.max(a.left, area.left) >= Math.min(a.right, area.right) ||
            Math.max(a.top, area.top) >= Math.min(a.bottom, area.bottom)));
      const hidden = compact || !!outside;
      const active = doc.activeElement;
      element.toggleAttribute('data-hidden', hidden);
      const row = discussionRow?.current;
      if (
        !row ||
        !row.isConnected ||
        !anchor.isConnected ||
        row.dataset.colabThreadRow !== anchor.dataset.colabPin ||
        row.getAttribute('aria-expanded') !== 'true'
      )
        return;
      if (owner !== active) owner = null;
      if (owner) {
        const target = hidden ? row : element.querySelector<HTMLElement>('[data-pin-messages]');
        if (target && target !== owner) {
          owner = target;
          target.focus({ preventScroll: true });
        }
      } else if (hidden && active instanceof HTMLTextAreaElement && element.contains(active)) {
        // If the preview disappears mid-edit, keep typing in the same thread and selection.
        const editor = row.parentElement?.querySelector<HTMLTextAreaElement>('[data-colab-composer="reply"]');
        editor?.focus({ preventScroll: true });
        editor?.setSelectionRange(active.selectionStart, active.selectionEnd, active.selectionDirection);
      }
    };
    const schedule = () => {
      if (!frame) frame = win.requestAnimationFrame(place);
    };
    place();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    observer.observe(anchor);
    if (clip) observer.observe(clip);
    // A live element can move inside its iframe without resizing the marker.
    const changes = new MutationObserver(schedule);
    changes.observe(anchor, { attributes: true, attributeFilter: ['style'] });
    // On scroll or a canvas pan or zoom, at once: it is never a frame behind its pin (and never
    // hidden after its pin came back into view, which matters to whoever focuses something inside it
    // right after scrolling or panning).
    const onScroll = (event: Event) => {
      if (discussion && (event.target as Element)?.closest?.('[data-colab-thread-sidebar], [data-colab-discussion]'))
        return;
      if (frame) win.cancelAnimationFrame(frame);
      place();
    };
    doc.addEventListener('scroll', onScroll, true);
    doc.addEventListener(CANVAS_MOVED_EVENT, onScroll, true);
    win.addEventListener('resize', schedule);
    return () => {
      if (frame) win.cancelAnimationFrame(frame);
      changes.disconnect();
      doc.removeEventListener('focusin', releaseFocus);
      observer.disconnect();
      doc.removeEventListener('scroll', onScroll, true);
      doc.removeEventListener(CANVAS_MOVED_EVENT, onScroll, true);
      win.removeEventListener('resize', schedule);
    };
  }, [anchor, doc, clip, discussion, discussionRow]);

  // A press outside: the press goes on to its target; the owner decides what closes.
  useEffect(() => {
    const onPointerDown = (event: Event) => {
      const target = event.target as Element | null;
      if (anchor.closest('[data-colab-parked]') || !target || box.current?.contains(target) || anchor.contains(target))
        return;
      latestClose.current('outside', target);
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('colab-frame-press', onPointerDown, true);
    const manager =
      doc.defaultView?.frameElement?.id === 'storybook-preview-iframe' ? doc.defaultView.parent.document : null;
    manager?.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('colab-frame-press', onPointerDown, true);
      manager?.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [doc, anchor]);

  return createPortal(
    <Positioner
      ref={box}
      role="dialog"
      aria-label={ariaLabel}
      data-colab-popover=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        // Handled here: the page's Escape (leave comment mode) checks defaultPrevented.
        event.preventDefault();
        event.stopPropagation();
        latestClose.current('escape');
        anchor.focus({ preventScroll: true });
      }}
    >
      {discussion ? (
        children
      ) : (
        <Popover hasChrome padding={0}>
          {children}
        </Popover>
      )}
    </Positioner>,
    anchor.closest('[data-colab-kept]') ?? doc.body,
  );
}
