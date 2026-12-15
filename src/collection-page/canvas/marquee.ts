/** During the gesture the rectangle lives in canvas CSS pixels. Do not read
 * story documents or re-render the collection when the pointer moves. */
export function startMarquee(
  root: HTMLElement,
  start: PointerEvent,
  commit: (ids: string[], extend: boolean) => void,
  done: () => void,
) {
  const { pointerId, clientX: x, clientY: y } = start;
  const doc = root.ownerDocument;
  const origin = root.getBoundingClientRect();
  const box = doc.createElement('div');
  box.setAttribute('data-colab-marquee', '');
  const life = new AbortController();
  const options = { capture: true, signal: life.signal };
  let rect: DOMRect | undefined;
  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    const dx = event.clientX - x,
      dy = event.clientY - y;
    if (!rect && Math.hypot(dx, dy) < 3) return;
    if (!rect) root.append(box);
    rect = new DOMRect(Math.min(x, event.clientX), Math.min(y, event.clientY), Math.abs(dx), Math.abs(dy));
    Object.assign(box.style, {
      left: rect.left - origin.left + 'px',
      top: rect.top - origin.top + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
    });
  };
  const cancel = () => {
    life.abort();
    box.remove();
    root.removeAttribute('data-selecting');
    if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
    done();
  };
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    if (event.type !== 'pointerup') return cancel();
    move(event);
    const selection = rect;
    cancel();
    const ids: string[] = [];
    if (selection) {
      for (const tile of root.querySelectorAll<HTMLElement>('[data-colab-item]')) {
        const r = tile.getBoundingClientRect();
        if (
          r.right >= selection.left &&
          r.left <= selection.right &&
          r.bottom >= selection.top &&
          r.top <= selection.bottom
        )
          ids.push(tile.dataset.colabItem!);
      }
    }
    commit(ids, start.shiftKey || event.shiftKey);
  };
  root.setPointerCapture(pointerId);
  root.setAttribute('data-selecting', '');
  root.addEventListener('pointermove', move, options);
  root.addEventListener('pointerup', end, options);
  root.addEventListener('pointercancel', end, options);
  root.addEventListener('lostpointercapture', end, options);
  return cancel;
}
