import { STORY_RENDERED } from 'storybook/internal/core-events';
import type { ChannelLike } from '../../channel';
import { describeElement, resolveTarget } from '../comments/element-target';

const pending = new WeakMap<Document, () => void>();

// A native story edit may replace the focused control without navigating
// the Live iframe. Only restore an equivalent element in this same story
// if the browser dropped focus to body and the user hasn't moved on.
export function rememberLiveFocus(doc: Document, channel: ChannelLike) {
  pending.get(doc)?.();
  const frame = doc.defaultView?.frameElement;
  const id = frame?.closest('[data-story-frame-live]')?.getAttribute('data-story-frame');
  const root = doc.getElementById('storybook-root');
  const active = doc.activeElement;
  if (
    !frame?.matches('iframe[data-story-frame-iframe]') ||
    !id ||
    !root ||
    !active?.matches('button,a[href]') ||
    !root.contains(active)
  )
    return;
  if (frame.ownerDocument.activeElement !== frame || frame.closest('[inert]')) return;
  const target = describeElement(active, root, { storyId: id, title: '', importPath: '' });
  if (!target.name || (target.lookAlikes ?? 1) > 1) return;
  function cancel() {
    pending.delete(doc);
    clearTimeout(timeout);
    channel.off(STORY_RENDERED, rendered);
    doc.removeEventListener('focusin', cancel, true);
    doc.removeEventListener('pointerdown', cancel, true);
    doc.removeEventListener('keydown', cancel, true);
  }
  function rendered(storyId: string) {
    cancel();
    if (
      !frame?.isConnected ||
      (frame as HTMLIFrameElement).contentDocument !== doc ||
      storyId !== id ||
      frame.ownerDocument.activeElement !== frame ||
      frame.closest('[inert]')
    )
      return;
    if (doc.activeElement !== doc.body || active?.isConnected) return;
    const next = doc.getElementById('storybook-root');
    if (!next) return;
    const match = resolveTarget(next, target);
    if (
      match.kind === 'found' &&
      match.element instanceof HTMLElement &&
      match.element.ownerDocument === doc &&
      match.element.localName === active?.localName
    )
      match.element.focus({ preventScroll: true });
  }
  const timeout = setTimeout(cancel, 2000);
  channel.on(STORY_RENDERED, rendered);
  doc.addEventListener('focusin', cancel, true);
  doc.addEventListener('pointerdown', cancel, true);
  doc.addEventListener('keydown', cancel, true);
  pending.set(doc, cancel);
  return cancel;
}
