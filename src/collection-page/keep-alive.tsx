/**
 * Keep the current and previous collection in their own stable roots. Reordering or
 * detaching an iframe reboots its preview. The roots never move, and the frames share
 * one document budget and one load queue. Only the selected page can take input.
 */
import React, { useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { type Root, createRoot } from 'react-dom/client';

import { SET_CURRENT_STORY, STORY_MISSING } from 'storybook/internal/core-events';

import { collectionStoryId } from '../collection-entry';
import type { ChannelLike } from '../channel';
import { setCollectionParked } from './parked';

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
  reveal?: () => void;
  dispose?: () => void;
}
const HANDOFF_TIMEOUT_MS = 1400;
const HANDOFF = Symbol.for('storybook-addon-colab/collection-handoff');
interface HandoffState {
  installed?: boolean;
  nextStory?: string;
  cover?: Handoff;
}
function handoffState(): HandoffState {
  return ((globalThis as { [HANDOFF]?: HandoffState })[HANDOFF] ??= {});
}

export function installCollectionHandoff(channel: ChannelLike): void {
  const state = handoffState();
  // Manager preview only. Child frames do not receive the manager’s outer selection request.
  if (state.installed || typeof window === 'undefined' || window.frameElement?.id !== 'storybook-preview-iframe')
    return;
  state.installed = true;
  channel.on(SET_CURRENT_STORY, (selection: { storyId?: string; viewMode?: string } | undefined) => {
    if (selection?.storyId === state.nextStory && selection?.viewMode === 'story') return;
    state.nextStory =
      selection?.viewMode === 'story' && /^colab-collection-[a-z0-9-]+--collection$/.test(selection.storyId ?? '')
        ? selection.storyId
        : undefined;
    const cover = state.cover;
    // Even a return to the source has a gap between the selection event
    // and the decorator mounting. Keep its paint leased through that gap.
    if (state.nextStory) cover?.retarget(state.nextStory);
    else cover?.stop();
  });
  channel.on(STORY_MISSING, (id: unknown) => {
    if (id === state.cover?.target) state.cover?.stop();
  });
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
  shield.setAttribute('aria-hidden', 'true');
  Object.assign(shield.style, { position: 'fixed', inset: '0', zIndex: '2147483647' });
  document.body.appendChild(shield);
  container.dataset.colabHandoff = '';
  container.style.visibility = '';
  container.style.position = 'relative';
  container.style.zIndex = '2147483646';
  const task: Handoff = {
    from,
    target,
    retarget: (story) => {
      // A second sidebar click outran the incoming canvas. Keep the
      // last real paint and disconnect the abandoned page's observer.
      task.target = story;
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
      if (container.hasAttribute(PARKED_ATTRIBUTE)) container.style.visibility = 'hidden';
      shield.remove();
      task.reveal?.();
      if (task.dispose) task.dispose();
      else if (from.retained && container.hasAttribute(PARKED_ATTRIBUTE)) render(from);
    },
  };
  const feedback = setTimeout(() => {
    const label = document.createElement('span');
    label.textContent = 'Loading collection…';
    Object.assign(label.style, {
      position: 'absolute',
      top: '12px',
      right: '12px',
      padding: '6px 10px',
      background: '#27272a',
      color: '#fff',
      borderRadius: '6px',
      font: '13px system-ui',
    });
    shield.appendChild(label);
  }, 180);
  // The outgoing view is inert. Always expose a slow or failed destination
  // so the user can navigate, retry, or pan out of an empty viewport.
  let timer = setTimeout(task.stop, HANDOFF_TIMEOUT_MS);
  state.cover = task;
}

function hide({ container }: Host) {
  if (!container.hasAttribute(PARKED_ATTRIBUTE)) container.dispatchEvent(new Event('colab-before-park'));
  container.setAttribute(PARKED_ATTRIBUTE, '');
  container.setAttribute('inert', '');
  container.setAttribute('aria-hidden', 'true');
  if (!container.hasAttribute('data-colab-handoff')) container.style.visibility = 'hidden';
  container.style.pointerEvents = 'none';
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

// Only the current canvas and one ordinary return slot may hold
// frozen frames. An open Live document belongs to the user.
export const LiveOnly = React.createContext(false);
export const ReturnFrames = React.createContext<ReadonlySet<string> | undefined>(undefined);
function protect(host: Host) {
  // Closing a composer keeps its draft, even if the pin is temporarily
  // unmounted. Protect the owning React state across further evictions.
  return (
    !!document.querySelector('meta[name="colab-park-live"]') &&
    !!host.container.querySelector('[data-story-frame-live], [data-colab-draft], [data-colab-has-draft]')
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

/** The newest entry is last. The previous page stays subscribed to file changes. */
export function showKeptPage(key: string, page: React.ReactElement, limit = 1): void {
  const transition = handoffState();
  const cover = transition.cover;
  const pages = hosts();
  let current = pages.get(key);
  const resume = current?.container.hasAttribute(PARKED_ATTRIBUTE);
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
  pages.set(key, current);
  const inactive = [...pages].filter(([, host]) => host !== current && !protect(host));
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
    setCollectionParked(false, { key, notify: !!resume });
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
    container.dataset.colabIncoming = '';
    const revealWhenPaintable = () => {
      const shell = container.querySelector(
        '[data-colab-collection-state]:not([data-colab-collection-state="loading"])',
      );
      if (!shell) return;
      const hasImage = () =>
        Array.from(shell.querySelectorAll<HTMLImageElement>('img[data-colab-photo]')).some(
          (img) => img.complete && img.naturalWidth,
        );
      if (!hasImage()) {
        if (
          shell.querySelector('[data-colab-item]') &&
          !shell.querySelector(
            '[data-story-frame-status="ready"] iframe, [data-story-frame-status="error"], [data-story-frame-status="missing"]',
          )
        )
          return;
        handoff.stop();
        return;
      }
      // A cache hit may have a decoded source but a newly inserted
      // element. Give sibling images one paint opportunity together.
      // Never wait for a missing thumbnail or its real document.
      if (paint === undefined) {
        paint = requestAnimationFrame(() => {
          paint = requestAnimationFrame(() => {
            paint = undefined;
            if (shell.isConnected && hasImage()) handoff.stop();
            else revealWhenPaintable();
          });
        });
      }
    };
    let paint: number | undefined;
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
        'data-colab-photo',
        'data-colab-in-view',
        'data-colab-paint',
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
  hide(current);
  const { nextStory } = handoffState();
  if (
    nextStory &&
    nextStory !== collectionStoryId(key) &&
    document.querySelector('meta[name="colab-fit"]') &&
    !handoffState().cover &&
    current.container.querySelector('[data-colab-collection-state="ready"]')
  )
    keepPaint(current, nextStory);
  setCollectionParked(true, { key });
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
