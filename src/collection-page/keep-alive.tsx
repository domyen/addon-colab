/**
 * Keeps the last collection page alive while another story is shown, so coming back to it is instant
 * (issue #38). Storybook unmounts a story's tree when another story is selected, and a story frame's
 * iframe that leaves the document boots its whole Storybook preview again when it comes back. So the
 * page is not rendered in the story's tree: it lives in its own React root on the preview's `<body>`,
 * and the collection entry renders `KeptCollectionPage`, which shows it while mounted and parks it
 * (hidden, inert, still subscribed to its collection) when unmounted.
 *
 * Only one page is kept: opening another collection replaces it, so the frames of one collection at
 * most stay loaded in the background.
 */
import React, { useLayoutEffect } from 'react';
import { type Root, createRoot } from 'react-dom/client';

import { setCollectionParked } from './parked';

/** On the kept page's container while it is parked. */
export const PARKED_ATTRIBUTE = 'data-colab-parked';

interface Host {
  container: HTMLElement;
  root: Root;
  /** The page it shows (the collection's file id), or null before the first. */
  key: string | null;
}

const HOST = Symbol.for('storybook-addon-colab/kept-collection');

type Store = { [HOST]?: Host };

function existingHost(): Host | undefined {
  const host = (globalThis as Store)[HOST];
  return host?.container.isConnected ? host : undefined;
}

function host(): Host {
  const existing = existingHost();
  if (existing) return existing;
  const container = document.createElement('div');
  container.setAttribute('data-colab-kept', '');
  document.body.appendChild(container);
  const created: Host = { container, root: createRoot(container), key: null };
  (globalThis as Store)[HOST] = created;
  return created;
}

function setParked({ container, key }: Host, parked: boolean, { notify = true }: { notify?: boolean } = {}) {
  setCollectionParked(parked, { key: key ?? undefined, notify });
  if (parked) {
    container.setAttribute(PARKED_ATTRIBUTE, '');
    container.setAttribute('inert', '');
    container.setAttribute('aria-hidden', 'true');
    // Hidden, not `display: none`: the story frames keep their size and their measured heights.
    container.style.visibility = 'hidden';
    container.style.pointerEvents = 'none';
  } else {
    container.removeAttribute(PARKED_ATTRIBUTE);
    container.removeAttribute('inert');
    container.removeAttribute('aria-hidden');
    container.style.visibility = '';
    container.style.pointerEvents = '';
  }
}

/** Shows `page` as the kept page for `key`, replacing any other kept page. */
export function showKeptPage(key: string, page: React.ReactElement): void {
  const current = host();
  // The same page shown again is told so (`onCollectionShown`); a new page mounts instead.
  const same = current.key === key;
  current.key = key;
  setParked(current, false, { notify: same });
  current.root.render(<React.Fragment key={key}>{page}</React.Fragment>);
}

/** Hides the kept page for `key`, keeping it alive. Does nothing if another page has replaced it. */
export function parkKeptPage(key: string): void {
  const current = existingHost();
  if (current?.key === key) setParked(current, true);
}

/**
 * Rendered in the story's tree in place of `page`: shows `page` (kept, see above) while mounted, with
 * its latest props, and parks it on unmount.
 */
export function KeptCollectionPage({ pageKey, page }: { pageKey: string; page: React.ReactElement }) {
  useLayoutEffect(() => {
    showKeptPage(pageKey, page);
  });
  useLayoutEffect(() => () => parkKeptPage(pageKey), [pageKey]);
  return null;
}
