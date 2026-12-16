import type { Tour } from './target';
import { scrollAncestors, storyDocument, storyRendered } from '../collection-page/comments/story-dom';
import { frameScale, storyRectToLayer, scrollIntoScroller } from '../collection-page/comments/frame-geometry';

export interface StopDetail {
  pinId: string;
  element?: Element;
  caption?: string;
}
export interface DraftDetail {
  element: Element;
  caption: string;
  staged?: boolean;
}

/** A tour exists only while its collection is in the foreground. Relative moves
 * are valid only for the exact same ordered list in this manager. */
export function createTour(
  visible: (element: HTMLElement) => boolean,
  selectFrame: (canvas: HTMLElement, itemId: string, wait: () => Promise<void>) => Promise<void>,
) {
  let current: { canvas: HTMLElement; order: string; index: number } | undefined;
  let cancel = () => {};
  let held: AbortController | undefined;
  function close() {
    held?.abort();
    held = undefined;
    cancel();
    current = undefined;
  }
  async function show(
    canvas: HTMLElement,
    tour: Tour,
    expires: number,
    check: () => void,
    timing?: { frameReady: number; firstVisible: number; settled: number },
  ) {
    const order = JSON.stringify([tour.session, tour.stops]);
    const resolved = (id: string) => {
      const detail: { id: string; resolved?: boolean } = { id };
      canvas.dispatchEvent(new CustomEvent('colab-tour-status', { detail, bubbles: true }));
      return tour.resolved?.includes(id) || detail.resolved;
    };
    if (tour.action !== 'show' && (current?.canvas !== canvas || current.order !== order)) throw Error('not found');
    if (tour.action !== 'end' && tour.from && tour.stops[current!.index]?.pinId !== tour.from)
      throw Error('navigation changed');
    if (tour.action === 'end') {
      const previous = tour.stops[current!.index]!;
      close();
      return previous;
    }
    let index =
      tour.action === 'show'
        ? tour.stops.findIndex((s) => s.pinId === tour.pinId)
        : current!.index + (tour.action === 'next' ? 1 : -1);
    if (tour.action !== 'show') {
      while (tour.stops[index] && resolved(tour.stops[index]!.pinId)) index += tour.action === 'next' ? 1 : -1;
    }
    const stop = tour.stops[index];
    if (!stop || resolved(stop.pinId)) throw Error('not found');
    if (tour.action === 'show') close();
    else {
      cancel();
      current = undefined;
    }
    const doc = canvas.ownerDocument;
    const life = new AbortController();
    const options = { capture: true, signal: life.signal };
    const outline = doc.createElement('div');
    outline.dataset.colabTourTarget = stop.pinId;
    outline.style.cssText =
      'position:absolute;pointer-events:none;outline:3px solid #087bea;outline-offset:2px;box-sizing:border-box;border-radius:3px';
    const panel = doc.createElement('div');
    panel.setAttribute('role', 'status');
    panel.dataset.colabTour = stop.pinId;
    panel.style.cssText =
      'position:absolute;top:14px;left:50%;transform:translateX(-50%);max-width:min(480px,70%);border-radius:10px;padding:12px 18px;box-shadow:0 3px 18px #0003;background:#172338;color:#fff;pointer-events:none;z-index:10;font:14px/1.45 system-ui;overflow-wrap:anywhere';
    const heading = doc.createElement('strong');
    heading.style.cssText = 'display:block;color:#9fdaff;font-size:12px;margin-bottom:4px';
    heading.textContent = `Change ${index + 1} of ${tour.stops.length}    ·    ← Previous    → Next    Esc Exit`;
    let pin: HTMLElement | undefined;
    let timer = 0;
    let observer: MutationObserver | undefined;
    cancel = () => {
      clearTimeout(timer);
      observer?.disconnect();
      life.abort();
      panel.remove();
      outline.remove();
      pin?.removeAttribute('data-colab-tour-active');
    };
    const guard = () => {
      check();
      if (
        life.signal.aborted ||
        Date.now() >= expires ||
        document.hidden ||
        !canvas.isConnected ||
        canvas.closest('[inert]')
      )
        throw Error('expired');
      if (
        canvas.matches('[data-panning],[data-interacting],[data-selecting],[data-space]') ||
        canvas.querySelector('[data-colab-draft-pin]')
      )
        throw Error('frame unavailable');
    };
    const wait = async () => {
      // A missing paint (hidden or suspended tab) must never count as success.
      await new Promise<void>((resolve, reject) => {
        const frame = requestAnimationFrame(() => {
          clearTimeout(timeout);
          resolve();
        });
        const timeout = window.setTimeout(
          () => {
            cancelAnimationFrame(frame);
            reject(Error('expired'));
          },
          Math.max(1, expires - Date.now()),
        );
      });
      guard();
    };
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        event.shiftKey
      )
        return;
      if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      if (event.target !== doc.body && event.target !== canvas && event.target !== document.body) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        close();
        return;
      }
      if (!current) return;
      const next = event.key === 'ArrowRight' ? 1 : -1;
      if (!tour.stops[current.index + next]) return;
      void show(
        canvas,
        { ...tour, from: undefined, resolved: undefined, action: next === 1 ? 'next' : 'previous', pinId: undefined },
        Date.now() + 8000,
        () => {},
      ).catch(() => {});
    };
    doc.addEventListener('keydown', key, options);
    document.addEventListener('keydown', key, options);

    try {
      guard();
      const matches = Array.from(canvas.querySelectorAll<HTMLElement>('[data-colab-item]')).filter(
        (i) => i.dataset.colabItem === stop.itemId,
      );
      const item = matches[0];
      if (matches.length !== 1 || item?.dataset.colabItemStory !== stop.storyId) throw Error('not found');
      const holder = item.querySelector<HTMLElement>('[data-story-frame]');
      if (!holder || holder.hasAttribute('data-story-frame-live')) throw Error('frame unavailable');
      // Hold at most five already rendered, paused tour destinations.
      // Never boot another frame for this purpose. A new session, Escape,
      // visibility change, navigation, error or expiry releases all of them.
      if (tour.session && tour.action === 'show') {
        held = new AbortController();
        const destinations = new Set(tour.stops.filter((s) => !resolved(s.pinId)).map((s) => s.itemId));
        let budget = 5;
        for (const entry of canvas.querySelectorAll<HTMLElement>('[data-colab-item]')) {
          if (!budget) break;
          const itemId = entry.dataset.colabItem;
          if (!itemId || !destinations.delete(itemId)) continue;
          const frame = entry.querySelector<HTMLElement>(
            '[data-story-frame][data-story-frame-status="ready"]:not([data-story-frame-live])',
          );
          if (!frame?.querySelector('iframe[data-story-frame-open]')) continue;
          frame.dispatchEvent(new CustomEvent('colab-tour-hold', { detail: held.signal, bubbles: true }));
          budget--;
        }
      }
      const cold = holder.dataset.storyFrameStatus !== 'ready';
      holder.dispatchEvent(new CustomEvent('colab-tour-wake', { bubbles: true, detail: life.signal }));
      while (holder.dataset.storyFrameStatus !== 'ready') {
        if (!holder.isConnected || holder.dataset.storyFrameStatus === 'error') throw Error('frame unavailable');
        await wait();
      }
      const iframe = holder.querySelector<HTMLIFrameElement>('iframe[data-story-frame-iframe]');
      const story = storyDocument(iframe);
      if (
        !iframe ||
        !story ||
        story.location.origin !== location.origin ||
        story.location.pathname !== '/iframe.html' ||
        new URL(story.URL).searchParams.get('id') !== stop.storyId ||
        !storyRendered(story) ||
        story.defaultView?.innerWidth !== Number(holder.dataset.storyFrameWidth)
      )
        throw Error('frame unavailable');
      const resolve = () => {
        const pins = Array.from(holder.querySelectorAll<HTMLElement>('[data-colab-pin]')).filter(
          (p) => p.dataset.colabPin === stop.pinId,
        );
        const p = pins[0];
        if (
          !p ||
          pins.length !== 1 ||
          !p.isConnected ||
          p.dataset.state === 'detached' ||
          storyDocument(iframe) !== story
        )
          throw Error('not found');
        const detail: StopDetail = { pinId: stop.pinId };
        p.dispatchEvent(new CustomEvent('colab-tour-stop', { detail, bubbles: true }));
        if (!detail.element || detail.element.ownerDocument !== story || !detail.element.isConnected || !detail.caption)
          throw Error('not found');
        return { pin: p, element: detail.element, caption: detail.caption };
      };
      if (cold || !holder.querySelector('[data-colab-pin]')) await wait();
      if (timing) timing.frameReady = Date.now();
      const match = resolve();
      pin = match.pin;
      let scrolled = false;
      for (const ancestor of [...scrollAncestors(match.element), story.scrollingElement]) {
        if (!ancestor) continue;
        const left = ancestor.scrollLeft,
          top = ancestor.scrollTop;
        scrollIntoScroller(ancestor, match.element.getBoundingClientRect(), 24);
        if (left !== ancestor.scrollLeft || top !== ancestor.scrollTop) scrolled = true;
      }
      // The preview coalesces scroll updates into a separate React render.
      // Wait for that marker, not a fixed number of frames on a fast display.
      if (scrolled) await wait();
      const scrollDeadline = Date.now() + 500;
      while (pin.dataset.state === 'hidden' && Date.now() < scrollDeadline) await wait();
      if (!pin.isConnected || pin.dataset.state !== 'attached') throw Error('not visible');
      const layer = pin.closest<HTMLElement>('[data-colab-comment-layer]');
      if (!layer) throw Error('frame unavailable');
      const update = () => {
        const frame = iframe.getBoundingClientRect();
        const area = layer.getBoundingClientRect();
        const rect = match.element.getBoundingClientRect();
        const scale = frameScale(frame, iframe.offsetWidth);
        const bounds = storyRectToLayer(rect, frame, area, scale, frameScale(area, layer.offsetWidth));
        Object.assign(outline.style, {
          left: bounds.left + 'px',
          top: bounds.top + 'px',
          width: bounds.width + 'px',
          height: bounds.height + 'px',
        });
        return storyRectToLayer(rect, frame, { left: 0, top: 0 }, scale);
      };
      // No intermediate move to the frame header. Frame the element and its pin together.
      const box = update();
      if (!box.width || !box.height) throw Error('not visible');
      const marker = pin.getBoundingClientRect();
      const left = Math.min(box.left, marker.left),
        top = Math.min(box.top, marker.top);
      canvas.dispatchEvent(
        new CustomEvent('colab-guide-focus', {
          detail: {
            left,
            top,
            width: Math.max(box.left + box.width, marker.right) - left,
            height: Math.max(box.top + box.height, marker.bottom) - top,
          },
        }),
      );
      // The ephemeral camera transform is synchronous. Verify the marker
      // before selecting, then allow a paint with the exact outline in place.
      if (!visible(pin)) await wait();
      if (!visible(pin)) throw Error('not visible');
      const initial = update();
      layer.prepend(outline);
      await wait();
      const first = outline.getBoundingClientRect();
      const view = canvas.getBoundingClientRect();
      if (
        !visible(pin) ||
        !outline.isConnected ||
        !match.element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
        first.width <= 0 ||
        first.height <= 0 ||
        first.right <= view.left ||
        first.left >= view.right ||
        first.top >= view.bottom ||
        first.bottom <= view.top
      )
        throw Error('not visible');
      if (timing) timing.firstVisible = Date.now();
      await selectFrame(canvas, stop.itemId, wait);
      guard();
      const last = resolve();
      if (
        last.pin !== pin ||
        last.element !== match.element ||
        last.caption !== match.caption ||
        pin.dataset.state !== 'attached' ||
        !visible(pin)
      )
        throw Error('not visible');
      const resize = new ResizeObserver(() => update());
      resize.observe(match.element);
      story.addEventListener('scroll', update, options);
      life.signal.addEventListener('abort', () => resize.disconnect(), { once: true });
      const settled = update();
      if (Math.abs(initial.top - settled.top) > 1 || Math.abs(initial.left - settled.left) > 1)
        throw Error('not visible');
      await wait();
      const final = update();
      const drawn = outline.getBoundingClientRect();
      const area = canvas.getBoundingClientRect();
      const centerX = drawn.left + drawn.width / 2,
        centerY = drawn.top + drawn.height / 2;
      if (
        !visible(pin) ||
        !outline.isConnected ||
        resolved(stop.pinId) ||
        !match.element.isConnected ||
        centerX < area.left ||
        centerX > area.right ||
        centerY < area.top ||
        centerY > area.bottom ||
        (['left', 'top', 'width', 'height'] as const).some(
          (k) => Math.abs(final[k] - settled[k]) > 1 || Math.abs(drawn[k] - final[k]) > 1,
        )
      )
        throw Error('not visible');
      // The user may resolve a pin, switch this frame to Live or leave
      // the canvas without sending another CLI command.
      observer = new MutationObserver(() => {
        // A manual resolution removes the marker, not the ordered cursor.
        // Keep Escape, expiry and the next/previous handlers until a new stop.
        if (!pin?.isConnected && resolved(stop.pinId)) {
          panel.remove();
          outline.remove();
          resize.disconnect();
          observer?.disconnect();
          return;
        }
        if (
          !pin?.isConnected ||
          pin.dataset.state !== 'attached' ||
          holder.hasAttribute('data-story-frame-live') ||
          !match.element.isConnected
        )
          close();
      });
      observer.observe(holder, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-state', 'data-story-frame-live'],
      });
      pin.setAttribute('data-colab-tour-active', '');
      panel.append(heading, doc.createTextNode(match.caption));
      canvas.append(panel);
      if (timing) timing.settled = Date.now();
      current = { canvas, order, index };
      timer = window.setTimeout(close, 120000);
      return stop;
    } catch (e) {
      if (!life.signal.aborted) close();
      throw e;
    }
  }
  return { show, close };
}
