/**
 * What a story frame shows. The frame reads the nested preview's state from its document (same
 * origin): Storybook's preview marks its `<body>` with one `sb-show-*` class per mode and writes
 * render errors into `#error-message` / `#error-stack`.
 */

export type FrameStatus =
  /** Far from the viewport: no iframe, a same-size placeholder. */
  | { kind: 'idle' }
  /** Near the viewport, waiting for a load slot. */
  | { kind: 'queued' }
  /** The iframe is loading or the story is rendering. */
  | { kind: 'loading' }
  | { kind: 'ready' }
  /** The story id is not in this Storybook. */
  | { kind: 'missing' }
  | { kind: 'error'; message: string; detail: string; timedOut?: boolean };

/** The parts of the preview document the status is read from. */
interface PreviewDocumentLike {
  body: { classList: { contains: (name: string) => boolean } } | null;
  getElementById: (id: string) => { textContent: string | null } | null;
}

/** Storybook's messages for a story id it does not know. */
const MISSING_PATTERN = /Couldn't find story matching|Couldn't find any stories|No Preview/i;

/** The frame status the preview document shows, or `loading` while it shows none yet. */
export function readPreviewStatus(doc: PreviewDocumentLike | null | undefined): FrameStatus {
  const body = doc?.body;
  if (!doc || !body) return { kind: 'loading' };
  if (body.classList.contains('sb-show-errordisplay')) {
    const message = doc.getElementById('error-message')?.textContent?.trim() ?? '';
    const detail = doc.getElementById('error-stack')?.textContent?.trim() ?? '';
    if (MISSING_PATTERN.test(message)) return { kind: 'missing' };
    return { kind: 'error', message: message || 'The story failed to render', detail };
  }
  if (body.classList.contains('sb-show-nopreview')) return { kind: 'missing' };
  if (body.classList.contains('sb-show-main')) return { kind: 'ready' };
  return { kind: 'loading' };
}

/** Whether the iframe element is mounted for this status. */
export const hasIframe = (status: FrameStatus) =>
  status.kind !== 'idle' && status.kind !== 'queued' && !(status.kind === 'error' && status.timedOut);
