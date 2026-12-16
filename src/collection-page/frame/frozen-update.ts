// The outer preview and a connected child can receive the same Vite
// broadcast in either order. Only the mounted StoryFrame owns replacement.
export const FROZEN_UPDATE = 'colab-frozen-update';

export function updateGeneration(payload: { updates: { timestamp: number }[] }) {
  let generation = 0;
  for (const { timestamp } of payload.updates) {
    if (Number.isSafeInteger(timestamp) && timestamp > generation) generation = timestamp;
  }
  return generation;
}

// Keep this gate on the owning component, across iframe replacements.
// A late copy from the other socket must be acknowledged too. Otherwise
// Storybook would issue its own reload outside the shared queue.
export function createFrozenUpdateGate() {
  let last: { itemId?: string; src: string; generation: number } | undefined;
  return (event: Event, itemId: string | undefined, src: string) => {
    const generation = (event as CustomEvent<number>).detail;
    if (!Number.isSafeInteger(generation) || generation <= 0) return false;
    event.preventDefault();
    if (last && last.itemId === itemId && last.src === src && generation <= last.generation) return false;
    last = { itemId, src, generation };
    return true;
  };
}

function ownsFrozenDocument(frame: HTMLIFrameElement) {
  if (!frame.isConnected || !frame.closest('[data-colab-canvas] [data-colab-item]')) return false;
  const story = frame.closest<HTMLElement>('[data-story-frame]');
  if (!story || story.hasAttribute('data-story-frame-live')) return false;
  if (!frame.matches('iframe[data-story-frame-iframe], iframe[data-colab-retiring]') || !frame.src) return false;
  const url = new URL(frame.src);
  const preview = new URL('iframe.html', frame.ownerDocument.location.href);
  const doc = frame.contentDocument;
  return (
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.origin === preview.origin &&
    url.pathname === preview.pathname &&
    !url.username &&
    !url.password &&
    url.searchParams.get('viewMode') === 'story' &&
    url.searchParams.get('embed') === 'true' &&
    url.searchParams.get('freeze') === 'finished' &&
    url.searchParams.get('id') === story.dataset.storyFrame &&
    (doc?.URL === frame.src || (doc?.URL === 'about:blank' && story.dataset.storyFrameStatus === 'loading'))
  );
}

export function requestFrozenUpdate(frame: HTMLIFrameElement, generation: number) {
  if (!generation || !ownsFrozenDocument(frame)) return false;
  // A second edit can reach the outgoing document before pagehide.
  // It must not independently reload the inert cover.
  if (frame.hasAttribute('data-colab-retiring')) return true;
  return !frame.dispatchEvent(new CustomEvent(FROZEN_UPDATE, { cancelable: true, detail: generation }));
}

export function refreshFrozenFrames(doc: Document, generation: number) {
  for (const frame of doc.querySelectorAll<HTMLIFrameElement>(
    '[data-colab-canvas] :is([data-story-frame-status="loading"],[data-story-frame-status="ready"]):not([data-story-frame-live]) iframe[data-story-frame-iframe]',
  ))
    requestFrozenUpdate(frame, generation);
}
