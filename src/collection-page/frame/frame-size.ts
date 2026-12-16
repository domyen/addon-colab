/** Only natural body dimensions go into the tab's restore hint. No document, pixels, globals or layout writes. */
export interface FrameSize {
  width: number;
  height: number;
}

export function frameSizeKey(collection: string, item: string, story: string) {
  return 'addon-colab/frame-size/' + JSON.stringify([collection, item, story]);
}

function valid(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= 1_000_000;
}

export function readFrameSize(key: string): FrameSize | undefined {
  try {
    const size = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (size && valid(size.width) && valid(size.height)) return { width: size.width, height: size.height };
  } catch {
    // No access to storage, or an unreadable entry. Fall back to the viewport estimate.
  }
  return undefined;
}

export function rememberFrameSize(key: string, width: number, height: number) {
  if (!valid(width) || !valid(height)) return;
  try {
    sessionStorage.setItem(key, JSON.stringify({ width, height }));
  } catch {
    // The mounted frame still has its own last measurement.
  }
}

/**
 * Scoped to one mounted preview document. Require two equal, nonempty measurements separated
 * by a quiet period. The second read catches a change even if ResizeObserver hasn't run yet.
 * A small story can legitimately replace a large one. Never clamp to the old height.
 */
export function stableMeasurement(read: () => number | null, commit: (height: number) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let candidate: number | null = null;
  let committed: number | null = null;
  let disposed = false;

  function sample() {
    if (disposed) return;
    const next = read();
    if (next === candidate) return;
    clearTimeout(timer);
    candidate = next;
    if (next === null) {
      committed = null;
      return;
    }
    if (next === committed) return;
    timer = setTimeout(() => {
      sample();
      if (!disposed && candidate === next) {
        committed = next;
        commit(next);
      }
    }, 150);
  }

  return {
    sample,
    dispose() {
      disposed = true;
      clearTimeout(timer);
    },
  };
}
