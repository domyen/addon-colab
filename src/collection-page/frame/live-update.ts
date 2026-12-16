// The manager preview and each Live document have independent Vite
// connections. Storybook can finish rendering a child whose socket failed
// to open. Report an unconfirmed edit, never replay or reload it implicitly.
const LIVE_UPDATED = 'colab-live-updated';
const listeners = new Set<(generation: number) => void>();

export function expectLiveUpdate(generation: number) {
  if (!Number.isSafeInteger(generation) || generation <= 0) return;
  for (const expectUpdate of listeners) expectUpdate(generation);
}

export function confirmLiveUpdate(frame: Element | null, child: Document, generation: number) {
  if (!frame?.matches('iframe[data-story-frame-iframe]') || (frame as HTMLIFrameElement).contentDocument !== child)
    return;
  frame.dispatchEvent(new CustomEvent(LIVE_UPDATED, { detail: generation }));
}

// Subscribe only for a mounted, ready Live story. A notice is diagnostic,
// never an input gate. Late delivery clears it, including while parked.
export function watchLiveUpdates(frame: HTMLIFrameElement, changed: (unconfirmed: boolean) => void) {
  const child = frame.contentDocument;
  if (!child || child.URL !== frame.src || !frame.closest('[data-colab-canvas] [data-story-frame-live]')) return;
  const current = () => frame.isConnected && child === frame.contentDocument && child.URL === frame.src;
  let received = 0,
    expected = 0;
  let reminder: ReturnType<typeof setTimeout> | undefined;
  function expectUpdate(generation: number) {
    if (!current() || generation <= Math.max(expected, received)) return;
    expected = generation;
    // A continuous stream of edits must not postpone the warning forever.
    reminder ??= setTimeout(() => {
      if (current() && expected > received) changed(true);
    }, 2000);
  }
  function confirm(event: Event) {
    const generation = (event as CustomEvent<number>).detail;
    if (!current() || !Number.isSafeInteger(generation) || generation <= received) return;
    received = generation;
    if (received >= expected) {
      clearTimeout(reminder);
      reminder = undefined;
      changed(false);
    }
  }
  listeners.add(expectUpdate);
  frame.addEventListener(LIVE_UPDATED, confirm);
  return () => {
    clearTimeout(reminder);
    listeners.delete(expectUpdate);
    frame.removeEventListener(LIVE_UPDATED, confirm);
  };
}
