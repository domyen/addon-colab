/**
 * Keep the current and previous collection in their own stable roots. Reordering or
 * detaching an iframe reboots its preview. The roots never move, and the frames share
 * one document budget and one load queue. Only the selected page can take input.
 */
import React, { useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { type Root, createRoot } from 'react-dom/client';

import { SET_CURRENT_STORY, STORY_MISSING, STORY_RENDER_PHASE_CHANGED } from 'storybook/internal/core-events';

import { COLLECTION_RETARGET } from '../constants';
import { collectionStoryId } from '../collection-entry';
import type { ChannelLike } from '../channel';
import { isCollectionParked, setCollectionParked } from './parked';

export const PARKED_ATTRIBUTE = 'data-colab-parked';

interface Host {
  container: HTMLElement;
  root: Root;
  page?: React.ReactElement;
  slot?: Slot;
  protected?: boolean;
  retained?: ReadonlySet<string>;
  release?: () => void;
}

const HOSTS = Symbol.for('storybook-addon-colab/kept-collections');
type Store = { [HOSTS]?: Map<string, Host> };

function hosts() {
  return ((globalThis as Store)[HOSTS] ??= new Map<string, Host>());
}

// Storybook tears down the old decorator before the new root commits. Bridge
// only a known local collection-to-collection transition, not story/docs or cold loads.
interface Handoff {
  from: Host;
  target: string;
  stop: () => void;
  retarget: (story: string) => void;
  identify: (name: string | undefined) => void;
  reveal?: () => void;
  dispose?: () => void;
}
const HANDOFF_TIMEOUT_MS = 1400;
const HANDOFF_FEEDBACK_MS = 100;
const HANDOFF = Symbol.for('storybook-addon-colab/collection-handoff');
interface HandoffState {
  installed?: boolean;
  nextStory?: string;
  cover?: Handoff;
}
function handoffState(): HandoffState {
  return ((globalThis as { [HANDOFF]?: HandoffState })[HANDOFF] ??= {});
}

// Storybook aborts the old render before awaiting beforeEach cleanups. Its
// subsequent short teardown poll can expire before React commits an interrupted
// mount, reloading the whole preview. Only join that mount, never its images,
// play function or successor. The normal reload fallback still owns a hung render.
export function trackCollectionRender(channel: ChannelLike, id: string, signal: AbortSignal) {
  let rendering: number | undefined;
  let finish: (() => void) | undefined;
  const detach = () => channel.off(STORY_RENDER_PHASE_CHANGED, phase);
  const phase = (event: { storyId: string; renderId: number; newPhase: string }) => {
    if (event.storyId !== id) return;
    if (event.newPhase === 'rendering') {
      rendering ??= event.renderId;
    } else if (rendering !== undefined && event.renderId === rendering) {
      rendering = undefined;
      detach();
      finish?.();
    }
  };
  channel.on(STORY_RENDER_PHASE_CHANGED, phase);
  return () => {
    const cover = handoffState().cover;
    if (rendering === undefined || !signal.aborted || !cover || cover.target === id) {
      detach();
      return;
    }
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        detach();
        resolve();
      }, 200);
      finish = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  };
}

export function installCollectionHandoff(channel: ChannelLike): void {
  const state = handoffState();
  // Manager preview only. Child frames do not receive the manager’s outer selection request.
  if (state.installed || typeof window === 'undefined' || window.frameElement?.id !== 'storybook-preview-iframe')
    return;
  state.installed = true;
  const select = (selection: { storyId?: string; viewMode?: string } | undefined) => {
    if (selection?.storyId === state.nextStory && selection?.viewMode === 'story') return;
    state.nextStory =
      selection?.viewMode === 'story' && /^colab-collection-[a-z0-9-]+--collection$/.test(selection.storyId ?? '')
        ? selection.storyId
        : undefined;
    const cover = state.cover;
    // Even a return to the source has a gap between the selection event
    // and the decorator mounting. Keep its paint leased through that gap.
    if (!state.nextStory) {
      cover?.stop();
      return;
    }
    if (cover) {
      cover.retarget(state.nextStory);
      return;
    }
    if (!document.querySelector('meta[name="colab-fit"]')) return;
    const pages = [...hosts()];
    const current = pages.find(
      ([key, host]) =>
        collectionStoryId(key) !== state.nextStory &&
        !host.container.hasAttribute(PARKED_ATTRIBUTE) &&
        host.container.querySelector('[data-colab-collection-state="ready"]'),
    )?.[1];
    // Storybook can paint its native preparing screen before the old story's
    // cleanup runs. Lease the old paint at selection time on a cold switch.
    if (current) keepPaint(current, state.nextStory);
  };
  // A direct entry can already be selected before this channel listener
  // mounts. Subsequent manager selections (including leaving for docs or a
  // standalone story) always supersede this initial route.
  const initial = new URLSearchParams(window.location.search);
  select({ storyId: initial.get('id') ?? undefined, viewMode: initial.get('viewMode') ?? undefined });
  channel.on(SET_CURRENT_STORY, select);
  document.addEventListener(
    COLLECTION_RETARGET,
    (event) => {
      const storyId = (event as CustomEvent<string>).detail;
      if (state.cover && event.target === state.cover.from.container && typeof storyId === 'string')
        select({ storyId, viewMode: 'story' });
    },
    true,
  );
  channel.on(STORY_MISSING, (id: unknown) => {
    if (id === state.cover?.target) state.cover?.stop();
  });
}

// A physical cover is not a keyboard owner. Do not let late cleanup of
// another page withdraw ownership from the destination.
function withdraw(container: HTMLElement) {
  const key = container.dataset.colabKept;
  if (key && !isCollectionParked(key)) setCollectionParked(true, { key });
}

// Cached roots can still contain decoded offscreen images. Use the same
// viewport test on first mount and resume, after restoring the camera.
function visibleDestination(shell: Element) {
  const canvas = shell.querySelector('[data-colab-canvas]');
  if (!canvas) return false;
  const clip = canvas.getBoundingClientRect();
  const visible = (el: Element) => el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true;
  for (const body of canvas.querySelectorAll('[data-colab-paint] [data-status]')) {
    const frame = body.closest('[data-colab-paint]')!;
    const b = body.getBoundingClientRect();
    if (
      Math.min(b.right, clip.right) <= Math.max(b.left, clip.left) ||
      Math.min(b.bottom, clip.bottom) <= Math.max(b.top, clip.top)
    )
      continue;
    if (frame.matches('[data-colab-paint="error"]') && visible(body)) return true;
    if (frame.matches('[data-colab-paint="ready"]')) {
      const image = body.querySelector<HTMLImageElement>('img[data-colab-photo]');
      const story = body.matches('[data-status="ready"]') && body.querySelector('iframe[data-story-frame-iframe]');
      if ((image?.complete && image.naturalWidth && visible(image)) || (story && visible(story))) return true;
    }
  }
  // Exact placeholders establish layout but contain no destination pixels.
  // The handoff deadline still frees an empty viewport or a stalled load.
  return false;
}

function keepPaint(from: Host, target: string) {
  const state = handoffState();
  state.cover?.stop();
  const { container } = from;
  const bodyStyle = document.body.style;
  const fillProperty = '--colab-handoff-fill';
  const oldFill = bodyStyle.getPropertyValue(fillProperty);
  const fill = container
    .querySelector<HTMLElement>('[data-colab-canvas]')
    ?.style.getPropertyValue('--colab-canvas-fill');
  if (fill) bodyStyle.setProperty(fillProperty, fill);
  const shield = document.createElement('div');
  shield.dataset.colabHandoffShield = '';
  Object.assign(shield.style, { position: 'fixed', inset: '0', zIndex: '2147483647' });
  const toolbar = container.querySelector<HTMLElement>('[data-colab-collection-toolbar]');
  const toolbarStyle = getComputedStyle(toolbar ?? document.body);
  const labelColor = toolbarStyle.color;
  const labelBackground = toolbarStyle.backgroundColor;
  const labelBorder = toolbarStyle.borderBottom;
  const labelHeight = toolbar?.getBoundingClientRect().height || 40;
  const status = document.createElement('div');
  status.dataset.colabHandoffStatus = '';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  status.hidden = true;
  // Replace the outgoing title row only while it is acting as a visual cover.
  // No fixed-height placeholder or white wash over the old, usable pixels.
  Object.assign(status.style, {
    position: 'absolute',
    inset: '0 0 auto',
    minHeight: `${labelHeight}px`,
    boxSizing: 'border-box',
    padding: '10px 16px',
    background: labelBackground,
    borderBottom: labelBorder,
    color: labelColor,
    font: '13px/20px system-ui',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  });
  shield.appendChild(status);
  document.body.appendChild(shield);
  let statusName: string | undefined;
  const updateStatus = () => {
    const message = statusName ? `Opening ${statusName}…` : 'Opening collection…';
    if (status.textContent !== message) status.textContent = message;
  };
  const showStatus = () => {
    status.hidden = false;
    updateStatus();
  };
  container.dataset.colabHandoff = '';
  container.setAttribute('inert', '');
  container.setAttribute('aria-hidden', 'true');
  container.style.visibility = '';
  container.style.position = 'relative';
  container.style.zIndex = '2147483646';
  const task: Handoff = {
    from,
    target,
    identify: (name) => {
      statusName = name;
      if (!status.hidden) updateStatus();
    },
    retarget: (story) => {
      // A second sidebar click outran the incoming canvas. Keep the
      // last real paint and disconnect the abandoned page's observer.
      task.target = story;
      statusName = undefined;
      status.hidden = true;
      status.textContent = '';
      clearTimeout(feedback);
      feedback = setTimeout(showStatus, HANDOFF_FEEDBACK_MS);
      const abandon = task.reveal;
      task.reveal = undefined;
      abandon?.();
      clearTimeout(timer);
      timer = setTimeout(task.stop, HANDOFF_TIMEOUT_MS);
    },
    stop: () => {
      if (state.cover !== task) return;
      state.cover = undefined;
      clearTimeout(timer);
      clearTimeout(feedback);
      delete container.dataset.colabHandoff;
      if (fill) {
        if (oldFill) bodyStyle.setProperty(fillProperty, oldFill);
        else bodyStyle.removeProperty(fillProperty);
      }
      container.style.position = '';
      container.style.zIndex = '';
      // A reversal already returned input ownership to this same host.
      if (isCollectionParked(container.dataset.colabKept)) hide(from);
      else {
        container.removeAttribute('inert');
        container.removeAttribute('aria-hidden');
      }
      shield.remove();
      task.reveal?.();
      if (task.dispose) task.dispose();
      else if (from.retained && container.hasAttribute(PARKED_ATTRIBUTE)) render(from);
    },
  };
  let feedback = setTimeout(showStatus, HANDOFF_FEEDBACK_MS);
  // The outgoing view is inert. Always expose a slow or failed destination
  // so the user can navigate, retry, or pan out of an empty viewport.
  let timer = setTimeout(task.stop, HANDOFF_TIMEOUT_MS);
  state.cover = task;
  withdraw(container);
}

function hide({ container }: Host) {
  if (!container.hasAttribute(PARKED_ATTRIBUTE)) container.dispatchEvent(new Event('colab-before-park'));
  container.setAttribute(PARKED_ATTRIBUTE, '');
  container.setAttribute('inert', '');
  container.setAttribute('aria-hidden', 'true');
  if (!container.hasAttribute('data-colab-handoff')) container.style.visibility = 'hidden';
  container.style.pointerEvents = 'none';
  withdraw(container);
}

// A tour can prepare one adjacent collection, never a second visible canvas.
// Its inert root uses the real collection channel, theme, viewports and globals.
// Only the requested paused story can mount. Promotion keeps the same DOM tree.
interface Slot {
  itemId: string;
  storyId: string;
  signal: AbortSignal;
}
export const TourSlot = React.createContext<Slot | undefined>(undefined);

// Older canvases may keep a bounded subset of already paused stories.
// An open Live document belongs to the user.
export const LiveOnly = React.createContext(false);
export const ReturnFrames = React.createContext<ReadonlySet<string> | undefined>(undefined);
function protect(host: Host) {
  // Closing a composer keeps its draft, even if the pin is temporarily
  // unmounted. Protect the owning React state across further evictions.
  return (
    !!document.querySelector('meta[name="colab-park-live"]') &&
    !!host.container.querySelector(
      '[data-story-frame-live]:not([data-colab-auto-live]), [data-colab-draft], [data-colab-has-draft]',
    )
  );
}
function render(host: Host) {
  host.root.render(
    <LiveOnly.Provider value={!!host.protected}>
      <ReturnFrames.Provider value={host.retained}>
        <TourSlot.Provider value={host.slot}>{host.page}</TourSlot.Provider>
      </ReturnFrames.Provider>
    </LiveOnly.Provider>,
  );
}
function release(host: Host) {
  host.release?.();
  host.release = undefined;
  host.slot = undefined;
  delete host.container.dataset.colabPreparing;
}
function reserve(key: string, host: Host, slot: Slot) {
  release(host);
  host.slot = slot;
  host.container.dataset.colabPreparing = slot.itemId;
  const clear = () => {
    if (host.slot !== slot) return;
    release(host);
    if (hosts().get(key) !== host) return;
    if (!host.container.hasAttribute(PARKED_ATTRIBUTE) || protect(host)) {
      render(host);
      return;
    }
    hosts().delete(key);
    queueMicrotask(() => {
      host.root.unmount();
      host.container.remove();
    });
  };
  slot.signal.addEventListener('abort', clear, { once: true });
  // The manager has selected this exact collection. Reuse the already
  // rendered document while Storybook finishes its animation checks.
  const promote = (event: Event) => {
    const detail = (event as CustomEvent<{ item: string; promoted?: boolean }>).detail;
    if (
      !detail ||
      detail.item !== slot.itemId ||
      slot.signal.aborted ||
      host.slot !== slot ||
      !host.page ||
      !host.container.hasAttribute(PARKED_ATTRIBUTE) ||
      hosts().get(key) !== host ||
      !host.container.querySelector('[data-story-frame-status="ready"] iframe[data-story-frame-open]')
    )
      return;
    flushSync(() => showKeptPage(key, host.page!));
    detail.promoted = true;
  };
  host.container.addEventListener('colab-tour-promote', promote);
  host.release = () => {
    slot.signal.removeEventListener('abort', clear);
    host.container.removeEventListener('colab-tour-promote', promote);
  };
}
function prepare(owner: Host, e: Event) {
  const detail = (e as CustomEvent<Slot & { collectionId: string }>).detail;
  if (!owner.page || !detail?.signal || detail.signal.aborted || owner.container.hasAttribute(PARKED_ATTRIBUTE)) return;
  const key = detail.collectionId;
  if (!key || !detail.itemId || !detail.storyId || !document.querySelector('meta[name="colab-guidance"]')) return;
  if (key === owner.container.dataset.colabKept) {
    // Keep only this frame if the manager commits a handoff.
    reserve(key, owner, detail);
    return;
  }
  if (hosts().has(key) || hosts().size !== 1) return;
  const container = document.createElement('div');
  container.dataset.colabKept = key;
  const host: Host = {
    container,
    root: createRoot(container),
    page: React.cloneElement(owner.page as React.ReactElement<{ fileId: string }>, { fileId: key }),
  };
  hide(host);
  reserve(key, host, detail);
  hosts().set(key, host);
  document.body.appendChild(container);
  render(host);
}

// A URL cache can restore signed photos after unmount, but losing an
// image-less paused iframe means a full, serialized story boot. Beyond
// the immediately previous page, keep only existing measured pauses
// and selections. A selected frame can own a document even with a still.
// Share the allowance across the next three roots, newest first.
function olderPauses(pages: Map<string, Host>, previous?: Host) {
  const keep = new Set<Host>();
  if (!document.querySelector('meta[name="colab-fit"]')) return keep;
  let slots = 12;
  let pixels = 24 * 1024 * 1024;
  for (const page of [...pages.values()].reverse()) {
    if (keep.size === 3) break;
    if (page === previous || page.slot || protect(page) || !page.container.hasAttribute(PARKED_ATTRIBUTE)) continue;
    const frames = page.container.querySelectorAll<HTMLIFrameElement>(
      ':is([data-colab-paused-return], [data-colab-item][data-selected]) [data-story-frame-status="ready"]:not([data-story-frame-live]) iframe[data-story-frame-iframe]',
    );
    // Preserve a selection made while its document was still queued,
    // without starting new work on the parked page.
    if (!frames.length && !page.container.querySelector('[data-colab-item][data-selected]')) continue;
    // Regional detail leases are already bounded across this document,
    // including the active page. Count only the ordinary return budget.
    let ordinary = 0;
    const ids = new Set<string>();
    let area = 0;
    for (const frame of frames) {
      const id = frame.closest<HTMLElement>('[data-colab-item]')?.dataset.colabItem;
      if (id) ids.add(id);
      if (!frame.closest('[data-colab-paused-return="detail"]')) {
        ordinary++;
        area += frame.clientWidth * frame.clientHeight || Infinity;
      }
    }
    if (ids.size !== frames.length || ordinary > slots || area > pixels) continue;
    slots -= ordinary;
    pixels -= area;
    keep.add(page);
    if (page.retained?.size === ids.size && [...ids].every((id) => page.retained?.has(id))) continue;
    page.retained = ids;
    render(page);
  }
  return keep;
}

/** The newest entry is last. The previous page stays subscribed to file changes. */
export function showKeptPage(key: string, page: React.ReactElement, limit = 1): void {
  const transition = handoffState();
  const cover = transition.cover;
  if (cover && cover.target !== collectionStoryId(key)) return;
  const pages = hosts();
  let current = pages.get(key);
  const resume = current && (current.container.hasAttribute(PARKED_ATTRIBUTE) || cover?.from === current);
  pages.delete(key);
  // On a rapid second navigation the abandoned incoming page must
  // yield its slot before mounting the destination.
  const previous = cover?.from ?? [...pages.values()].at(-1);
  for (const other of pages.values()) {
    // A draft already protects its own root. It can use the ordinary
    // previous-page allowance for ready siblings until the next switch.
    // Keep one return row. Tiny frozen controls may use more slots
    // within a separate area ceiling. No additional Live or pending boots.
    if (
      other === previous &&
      !other.slot &&
      !other.retained &&
      other.container.querySelector('[data-colab-progressive]')
    ) {
      const ready = other.container.querySelectorAll<HTMLElement>(
        '[data-story-frame-status="ready"]:not([data-story-frame-live]) iframe[data-story-frame-iframe]',
      );
      if (ready.length > 5) {
        const ids = new Set<string>();
        let area = 0;
        for (const frame of ready) {
          if (!frame.closest('[data-colab-in-view]')) continue;
          const id = frame.closest<HTMLElement>('[data-colab-item]')?.dataset.colabItem;
          if (!id) continue;
          const pixels = frame.clientWidth * frame.clientHeight;
          area += pixels || Infinity;
          if (ids.size >= 5 && (ids.size >= 12 || area > 480_000)) break;
          ids.add(id);
        }
        // The separate paused-return count and area caps still apply.
        // A new inspection or draft must not displace those image-less
        // stories just because they aren't in the last visible slice.
        for (const frame of ready) {
          if (!frame.closest('[data-colab-paused-return]')) continue;
          const id = frame.closest<HTMLElement>('[data-colab-item]')?.dataset.colabItem;
          if (id) ids.add(id);
        }
        other.retained = ids;
        // Trimming while the outgoing page is our visual cover would
        // erase most of the grid just before the new page appears.
        if (cover?.from !== other) render(other);
      }
    }
    const smallReturn =
      other === previous &&
      !!document.querySelector('meta[name="colab-fit"]') &&
      !!other.container.querySelector('[data-colab-photo], [data-story-frame-status="ready"]') &&
      (!!other.retained || other.container.querySelectorAll('[data-story-frame-status="ready"] iframe').length <= 5);
    const protectedPage = protect(other);
    if (protectedPage && !smallReturn) {
      hide(other);
      if (!other.protected) {
        other.protected = true;
        release(other);
        render(other);
      }
      continue;
    }
    // Keep at most one small return canvas. A late sibling can yield its
    // load slot without evicting every ready frame on the same canvas.
    if (smallReturn && !protectedPage) limit = 2;
    hide(other);
    if (other.slot && !other.slot.signal.aborted) {
      limit = 2;
      // Let the destination paint before removing the old collection's
      // paused documents. Disposing dozens synchronously can block the paint.
      if (!other.container.hasAttribute('data-colab-trim')) {
        other.container.dataset.colabTrim = '';
        const trim = () => {
          delete other.container.dataset.colabTrim;
          if (other.container.isConnected && other.container.hasAttribute(PARKED_ATTRIBUTE) && other.slot)
            render(other);
        };
        setTimeout(trim, 180);
      }
    }
  }
  if (!current?.container.isConnected) {
    const container = document.createElement('div');
    container.setAttribute('data-colab-kept', key);
    document.body.appendChild(container);
    current = { container, root: createRoot(container) };
  }
  const paused = olderPauses(pages, previous);
  pages.set(key, current);
  const inactive = [...pages].filter(([, host]) => host !== current && !paused.has(host) && !protect(host));
  // Retain the last painted page instead of a canceled destination.
  if (cover && inactive.length === 2 && inactive[0]?.[1] === previous && !inactive[1]?.[1].slot) inactive.reverse();
  for (const [oldest, evicted] of inactive.slice(0, Math.max(0, inactive.length + 1 - limit))) {
    pages.delete(oldest);
    release(evicted);
    // Storybook is in a React layout effect. Unmount the discarded root outside that commit.
    const dispose = () =>
      queueMicrotask(() => {
        evicted.root.unmount();
        evicted.container.remove();
      });
    if (cover?.from === evicted) cover.dispose = dispose;
    else dispose();
  }
  current.protected = false;
  current.retained = undefined;
  const { container } = current;
  container.removeAttribute(PARKED_ATTRIBUTE);
  const activate = () => {
    container.removeAttribute('inert');
    container.removeAttribute('aria-hidden');
    container.style.visibility = '';
    container.style.pointerEvents = '';
    // A fresh page mounted behind a cover could not request its frame
    // selection while inert. Let it reconcile the URL once it owns input.
    setCollectionParked(false, { key, notify: !!resume || !!handoff });
  };
  const handoff = cover?.target === collectionStoryId(key) ? cover : undefined;
  if (handoff?.from === current) {
    // The requested canvas is still on screen. Reclaim it before
    // releasing the shield, without another image or iframe handoff.
    activate();
    handoff.stop();
  } else if (handoff && !handoff.reveal) {
    container.setAttribute('inert', '');
    container.setAttribute('aria-hidden', 'true');
    // A previously parked page must be able to paint underneath the inert cover.
    container.style.visibility = '';
    container.dataset.colabIncoming = '';
    const ownsLease = () =>
      transition.cover === handoff &&
      handoff.target === collectionStoryId(key) &&
      pages.get(key) === current &&
      container.hasAttribute('data-colab-incoming');
    let paint: number | undefined;
    const revealWhenPaintable = () => {
      if (!ownsLease()) return;
      const shell = container.querySelector(
        '[data-colab-collection-state]:not([data-colab-collection-state="loading"])',
      );
      if (!shell) return;
      handoff.identify(shell.querySelector<HTMLElement>('[data-colab-collection-name]')?.dataset.colabCollectionName);
      if (
        shell.getAttribute('data-colab-collection-state') !== 'ready' ||
        shell.querySelector('[data-colab-collection-message="empty"]')
      ) {
        handoff.stop();
        return;
      }
      // Sample once per paint, then recheck after a paint opportunity.
      // An abandoned destination cannot release a retargeted cover.
      if (paint !== undefined) return;
      paint = requestAnimationFrame(() => {
        paint = undefined;
        if (!ownsLease() || !shell.isConnected || !visibleDestination(shell)) return;
        paint = requestAnimationFrame(() => {
          paint = undefined;
          if (ownsLease() && shell.isConnected && visibleDestination(shell)) handoff.stop();
        });
      });
    };
    const observer = new MutationObserver(revealWhenPaintable);
    handoff.reveal = () => {
      observer.disconnect();
      if (paint !== undefined) cancelAnimationFrame(paint);
      container.removeEventListener('load', revealWhenPaintable, true);
      delete container.dataset.colabIncoming;
      if (transition.nextStory === collectionStoryId(key)) activate();
      else hide(current);
    };
    container.addEventListener('load', revealWhenPaintable, true);
    observer.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'data-colab-collection-state',
        'data-story-frame-status',
        'data-story-frame-open',
        'data-colab-photo',
        'data-colab-in-view',
        'data-colab-paint',
        'data-status',
        'data-colab-collection-name',
        'data-selected',
      ],
    });
    revealWhenPaintable();
  } else if (!handoff) activate();
  current.page = page;
  if (current.slot && resume) {
    // Keep the reserved frame through the focus commit. Normal viewport
    // loading resumes immediately after the camera lands, or on cancellation.
    const host = current,
      slot = current.slot;
    const done = () => {
      if (host.slot !== slot || host.container.hasAttribute(PARKED_ATTRIBUTE)) return;
      release(host);
      render(host);
    };
    const timer = setTimeout(done, 1500);
    container.addEventListener('colab-tour-arrived', done, { once: true });
    const old = host.release;
    host.release = () => {
      clearTimeout(timer);
      container.removeEventListener('colab-tour-arrived', done);
      old?.();
    };
  }
  render(current);
}

/** Storybook may unmount an old entry after showing the next one. */
export function parkKeptPage(key: string): void {
  const current = hosts().get(key);
  if (!current || current.container.hasAttribute(PARKED_ATTRIBUTE)) return;
  const { nextStory } = handoffState();
  // Vite can remount this same decorator while a reviewed frame has
  // already handed its paint to the replacement queue. Lease the outgoing
  // pixels only, with the same input exclusion and expiry as navigation.
  if (
    nextStory &&
    (nextStory !== collectionStoryId(key) || current.container.querySelector('[data-colab-retiring]')) &&
    document.querySelector('meta[name="colab-fit"]') &&
    !handoffState().cover &&
    current.container.querySelector('[data-colab-collection-state="ready"]')
  )
    keepPaint(current, nextStory);
  hide(current);
}

export function KeptCollectionPage({ pageKey, page }: { pageKey: string; page: React.ReactElement }) {
  useLayoutEffect(() => {
    showKeptPage(pageKey, page);
  });
  useLayoutEffect(() => {
    const host = hosts().get(pageKey);
    if (!host || !document.querySelector('meta[name="colab-guidance"]')) return;
    const onPrepare = (event: Event) => prepare(host, event);
    host.container.addEventListener('colab-tour-prepare', onPrepare);
    return () => host.container.removeEventListener('colab-tour-prepare', onPrepare);
  }, [pageKey]);
  useLayoutEffect(() => () => parkKeptPage(pageKey), [pageKey]);
  return null;
}
