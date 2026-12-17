import { priority } from './priority';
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
  // One cancellable lease per destination, including a single prepared
  // adjacent collection. Reuse the same document on forward and back.
  const leases = new Map<string, AbortController>();
  let lens: HTMLElement | undefined;
  const focusMode = (next?: HTMLElement) => {
    if (lens === next) return;
    if (lens) {
      delete lens.dataset.colabTourMode;
      if (!lens.closest('[inert]')) lens.dispatchEvent(new Event('colab-tour-mode'));
    }
    lens = next;
    if (next) {
      next.dataset.colabTourMode = '';
      next.dispatchEvent(new Event('colab-tour-mode'));
    }
  };
  function lease(id: string) {
    const existing = leases.get(id);
    if (existing) return existing.signal;
    const control = new AbortController();
    leases.set(id, control);
    return control.signal;
  }
  function transfer(route: Tour, canvas: HTMLElement) {
    const prior = current && route.stops[current.index];
    if (
      !route.transfer ||
      !route.session ||
      !current ||
      current.canvas !== canvas ||
      current.order !== JSON.stringify([route.session, route.stops]) ||
      !prior ||
      prior.pinId !== route.from ||
      prior.collectionId !== route.transfer.source ||
      canvas.matches('[data-panning],[data-interacting],[data-selecting],[data-space]') ||
      canvas.querySelector(
        '[data-colab-has-draft],[data-colab-draft-pin],[data-story-frame-live]:not([data-colab-auto-live]),iframe:focus,[data-inspecting],textarea:focus,input:focus',
      ) ||
      canvas.querySelector('[data-colab-item][data-selected]')?.getAttribute('data-colab-item') !== prior.itemId
    )
      throw Error('navigation changed');
    canvas.dispatchEvent(
      new CustomEvent('colab-tour-prepare', { bubbles: true, detail: { ...prior, signal: lease(prior.pinId) } }),
    );
    cancel();
    current = undefined;
  }
  function close() {
    for (const control of leases.values()) control.abort();
    leases.clear();
    focusMode();
    cancel();
    current = undefined;
  }
  async function show(
    canvas: HTMLElement,
    tour: Tour,
    expires: number,
    check: () => void,
    timing?: { frameReady: number; firstVisible: number; settled: number },
    confirmRoute?: () => Promise<void>,
  ) {
    const order = JSON.stringify([tour.session, tour.stops]);
    const resolved = (id: string) => {
      const detail: { id: string; resolved?: boolean } = { id };
      canvas.dispatchEvent(new CustomEvent('colab-tour-status', { detail, bubbles: true }));
      return tour.resolved?.includes(id) || detail.resolved;
    };
    if (!tour.transfer && tour.action !== 'show' && (current?.canvas !== canvas || current.order !== order))
      throw Error('not found');
    if (!tour.transfer && tour.action !== 'end' && tour.from && tour.stops[current!.index]?.pinId !== tour.from)
      throw Error('navigation changed');
    if (tour.action === 'end') {
      const previous = tour.stops[current!.index]!;
      close();
      return previous;
    }
    let index =
      tour.action === 'show' || tour.transfer
        ? tour.stops.findIndex((s) => s.pinId === (tour.transfer?.destination ?? tour.pinId))
        : current!.index + (tour.action === 'next' ? 1 : -1);
    if (!tour.transfer && tour.action !== 'show') {
      while (tour.stops[index] && resolved(tour.stops[index]!.pinId)) index += tour.action === 'next' ? 1 : -1;
    }
    const stop = tour.stops[index];
    if (!stop || (stop.collectionId && stop.collectionId !== canvas.dataset.colabCollectionId) || resolved(stop.pinId))
      throw Error('not found');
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
        {
          ...tour,
          transfer: undefined,
          from: undefined,
          resolved: tour.resolved,
          action: next === 1 ? 'next' : 'previous',
          pinId: undefined,
        },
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
      if (
        !holder ||
        holder.matches('[data-story-frame-live]:not([data-colab-auto-live])') ||
        holder.querySelector('iframe:focus')
      )
        throw Error('frame unavailable');
      const standard = tour.session;
      const ring = standard ? priority(tour.stops, index, resolved) : [];
      const local = (s: Tour['stops'][number]) =>
        !s.collectionId || s.collectionId === canvas.dataset.colabCollectionId;
      const find = (s: Tour['stops'][number]) => {
        const items = canvas.querySelectorAll<HTMLElement>('[data-colab-item="' + CSS.escape(s.itemId) + '"]');
        if (items.length !== 1 || items[0]?.dataset.colabItemStory !== s.storyId) return null;
        return items[0].querySelector<HTMLElement>(
          '[data-story-frame]:not([data-story-frame-live]:not([data-colab-auto-live])):not(:has(iframe:focus))',
        );
      };
      for (const [id, ctrl] of leases)
        if (!ring.some((s) => s.pinId === id)) {
          ctrl.abort();
          leases.delete(id);
        }
      // Retention cannot start any work. Hold ready adjacent frames before
      // moving the camera can evict them. Cold work starts only after acknowledgement.
      for (const s of ring) {
        if (!local(s)) continue;
        const frame = find(s);
        if (frame?.dataset.storyFrameStatus === 'ready' && frame.querySelector('iframe[data-story-frame-open]'))
          frame.dispatchEvent(new CustomEvent('colab-tour-hold', { bubbles: true, detail: lease(s.pinId) }));
      }
      function prepare() {
        let cursor = 1;
        const requested = new WeakSet<HTMLElement>();
        const deadline = Date.now() + 10000;
        const tick = () => {
          if (
            life.signal.aborted ||
            !canvas.isConnected ||
            document.hidden ||
            canvas.closest('[inert]') ||
            Date.now() >= deadline
          )
            return;
          const s = ring[cursor];
          if (!s) return;
          if (
            canvas.matches('[data-panning],[data-interacting],[data-selecting],[data-space]') ||
            canvas.querySelector('[data-colab-draft-pin]')
          )
            return;
          if (resolved(s.pinId)) {
            cursor++;
            tick();
            return;
          }
          if (!local(s)) {
            canvas.dispatchEvent(
              new CustomEvent('colab-tour-prepare', { detail: { ...s, signal: lease(s.pinId) }, bubbles: true }),
            );
            // A staged collection may mount only its single requested story.
            const other = doc.querySelector<HTMLElement>(
              '[data-colab-kept="' +
                CSS.escape(s.collectionId!) +
                '"][inert] [data-colab-item="' +
                CSS.escape(s.itemId) +
                '"] [data-story-frame]',
            );
            if (other?.dataset.storyFrameStatus === 'ready') cursor++;
          } else {
            const frame = find(s);
            if (!frame || frame.dataset.storyFrameStatus === 'error' || frame.dataset.storyFrameStatus === 'missing') {
              cursor++;
              tick();
              return;
            }
            if (frame.dataset.storyFrameStatus === 'ready' && frame.querySelector('iframe[data-story-frame-open]')) {
              frame.dispatchEvent(new CustomEvent('colab-tour-hold', { detail: lease(s.pinId), bubbles: true }));
              cursor++;
            } else if (
              frame.dataset.storyFrameStatus === 'idle' ||
              frame.dataset.storyFrameStatus === 'queued' ||
              frame.hasAttribute('data-colab-auto-live')
            ) {
              if (!requested.has(frame)) {
                requested.add(frame);
                frame.dispatchEvent(new CustomEvent('colab-tour-next', { detail: lease(s.pinId), bubbles: true }));
              }
            }
          }
          if (cursor < ring.length) timerId = window.setTimeout(tick, 50);
        };
        let timerId = window.setTimeout(tick, 0);
        life.signal.addEventListener('abort', () => clearTimeout(timerId), { once: true });
      }
      const cold = holder.dataset.storyFrameStatus !== 'ready' || holder.hasAttribute('data-colab-auto-live');
      holder.dispatchEvent(new CustomEvent('colab-tour-wake', { bubbles: true, detail: life.signal }));
      while (holder.dataset.storyFrameStatus !== 'ready' || holder.hasAttribute('data-story-frame-live')) {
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
      if (confirmRoute) await confirmRoute();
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
      if (standard) {
        holder.dispatchEvent(new CustomEvent('colab-tour-wake', { detail: lease(stop.pinId), bubbles: true }));
        canvas.dispatchEvent(new Event('colab-tour-arrived', { bubbles: true }));
        focusMode(canvas);
        prepare();
      }
      timer = window.setTimeout(close, 120000);
      return stop;
    } catch (e) {
      if (!life.signal.aborted) close();
      throw e;
    }
  }
  return { show, close, transfer };
}
