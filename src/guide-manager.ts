import { STORY_CHANGED, STORY_RENDERED } from 'storybook/internal/core-events';
import { addons, type API } from 'storybook/manager-api';
import { isGeneratedId, labelFacts } from './collection-page/comments/element-target';
import { frameScale, scrollIntoScroller, storyRectToLayer } from './collection-page/comments/frame-geometry';
import {
  elementAtStoryPoint,
  scrollAncestors,
  storyDocument,
  storyRendered,
  storyRoot,
} from './collection-page/comments/story-dom';
import { FRAME_QUERY_PARAM, FRAME_SELECTION, type FrameSelectionAnswer } from './frame-selection';
import { createTour, type DraftDetail } from './guidance/tour';
import type { GuideTarget } from './guidance/target';

function preview(frame: HTMLIFrameElement | null) {
  const doc = storyDocument(frame);
  if (!doc || doc.location.origin !== location.origin || doc.location.pathname !== '/iframe.html')
    throw Error('frame unavailable');
  return doc;
}

function unique<T>(items: T[]) {
  if (items.length !== 1) throw Error(items.length ? 'ambiguous' : 'not found');
  return items[0]!;
}

function resolveElement(doc: Document, [kind, value]: NonNullable<GuideTarget['anchor']>) {
  const root = storyRoot(doc);
  if (!root || (kind === 'id' && isGeneratedId(value))) throw Error('not found');
  const selector = kind === 'id' ? '[id]' : 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  return unique(
    Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((el) => {
      if (
        el.closest('[aria-hidden="true"],[hidden]') ||
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        return false;
      if (kind === 'id') return el.id === value;
      const facts = labelFacts(el);
      return facts.role === 'heading' && facts.name === value;
    }),
  );
}

function outerBox(frame: HTMLIFrameElement, el: Element) {
  const rect = frame.getBoundingClientRect();
  return storyRectToLayer(el.getBoundingClientRect(), rect, { left: 0, top: 0 }, frameScale(rect, frame.offsetWidth));
}

// Check the center through every transformed frame, including an inert, frozen story.
function visible(el: HTMLElement) {
  const box = el.getBoundingClientRect();
  let point = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  let current: Element = el;
  for (;;) {
    const doc = current.ownerDocument;
    if (
      !current.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      !current.contains(elementAtStoryPoint(doc, point))
    )
      return false;
    if (doc === document) return true;
    const frame = doc.defaultView?.frameElement as HTMLIFrameElement | null;
    if (!frame) return false;
    const rect = frame.getBoundingClientRect();
    const scale = frameScale(rect, frame.offsetWidth);
    point = { x: rect.left + point.x * scale, y: rect.top + point.y * scale };
    current = frame;
  }
}

function install(api: API) {
  const channel = addons.getChannel();
  // Commit only a verified destination. Reuse the same selection channel
  // as deep links and wait for both the item and the actual manager URL.
  const selectFrame = async (canvas: HTMLElement, itemId: string, wait: () => Promise<void>) => {
    const collectionId = canvas.dataset.colabCollectionId;
    if (!collectionId || canvas.closest('[inert]')) throw Error('navigation changed');
    const ready = () => {
      const selection = canvas.querySelectorAll<HTMLElement>('[data-colab-item][data-selected]');
      return (
        selection.length === 1 &&
        selection[0]?.dataset.colabItem === itemId &&
        new URLSearchParams(location.search).get(FRAME_QUERY_PARAM) === itemId
      );
    };
    if (ready()) return;
    channel.emit(FRAME_SELECTION, { collectionId, itemId, guided: true } satisfies FrameSelectionAnswer);
    for (let attempt = 0; attempt < 30; attempt++) {
      await wait();
      if (!canvas.isConnected || canvas.closest('[inert]')) throw Error('navigation changed');
      if (ready()) return;
    }
    throw Error('not confirmed');
  };
  const tour = createTour(visible, selectFrame);
  let rendered: string | undefined;
  let active: string | undefined;
  let transferring: string | undefined;
  let stamp: { route?: number; selected?: number; render?: number; canvas?: number } = {};
  let clear = () => {};
  const managerFrame = () => document.querySelector<HTMLIFrameElement>('#storybook-preview-iframe');
  channel.on(STORY_CHANGED, () => {
    rendered = undefined;
    if (!transferring || transferring !== active) tour.close();
    clear();
  });
  channel.on(STORY_RENDERED, (storyId: string) => {
    rendered = storyId;
    if (transferring) stamp.render = Date.now();
  });

  async function guide(id: string, expires: number, target: GuideTarget) {
    const managerReceived = Date.now();
    const { storyId, collectionId, frame, anchor } = target;
    if (!target.tour) tour.close();
    const outer = preview(managerFrame());
    const check = () => {
      if (active !== id || Date.now() >= expires) throw Error('expired');
      if (document.hidden || preview(managerFrame()) !== outer) throw Error('navigation changed');
    };
    const selected = () => api.getUrlState().path === '/story/' + storyId && api.getCurrentStoryData()?.id === storyId;
    // A cross-collection turn must continue the exact route and cursor
    // already confirmed in this visible manager. A bare show cannot switch.
    const step = target.tour;
    const transfer = step?.transfer;
    let promoted = false;
    const source = api.getCurrentStoryData()?.id;
    if (step && transfer) {
      const canvas = outer.querySelector<HTMLElement>('[data-colab-kept]:not([inert]) [data-colab-canvas]');
      if (
        !canvas ||
        canvas.dataset.colabCollectionId !== transfer.source ||
        source !== rendered ||
        selected() ||
        document.hidden ||
        api.getUrlState().path !== '/story/' + source ||
        new URL(outer.URL).searchParams.get('id') !== source
      )
        throw Error('navigation changed');
      tour.transfer(step, canvas);
      stamp = { route: Date.now() };
      transferring = id;
    } else if ((target.tour || target.draft) && !selected()) throw Error('navigation changed');
    const wait = async () => {
      await new Promise((resolve) => setTimeout(resolve, transfer ? 4 : 40));
      check();
    };
    check();
    // A manual return can wake an explicitly Live story. Agent navigation must
    // never replay a play function in a previously parked collection.
    if (collectionId && !selected()) {
      const parked = Array.from(outer.querySelectorAll<HTMLElement>('[data-colab-parked]')).find(
        (host) => host.dataset.colabKept === collectionId,
      );
      if (parked?.querySelector('[data-story-frame-live]:not([data-colab-auto-live])'))
        throw Error('frame unavailable');
    }
    clear();
    const url = new URL(outer.URL);
    // Storybook 11 reads embed when constructing StoryRender. Scope it to this selection,
    // leaving the manager URL, story globals and later manual navigation alone.
    const previousEmbed = url.searchParams.get('embed');
    const suppressPlay = !selected() && !collectionId && previousEmbed !== 'true';
    const history = outer.defaultView!.history;
    try {
      if (!selected()) {
        if (suppressPlay) {
          url.searchParams.set('embed', 'true');
          history.replaceState(history.state, '', url);
        }
        rendered = undefined;
        api.selectStory(storyId);
      }
      let arrived = false;
      for (;;) {
        // The current collection can already be rendered. Never skip validation.
        if (!target.tour || arrived || rendered !== storyId) await wait();
        check();
        if (target.tour && !selected() && (!transfer || api.getCurrentStoryData()?.id !== source))
          throw Error('navigation changed');
        if (!selected()) {
          if (arrived) throw Error('navigation changed');
          continue;
        }
        if (!arrived && transfer && step && collectionId) {
          stamp.selected = Date.now();
          const next = step.stops.find((s) => s.pinId === transfer.destination);
          const host = outer.querySelector<HTMLElement>('[data-colab-kept="' + CSS.escape(collectionId) + '"][inert]');
          if (host && next) {
            const detail = { item: next.itemId, promoted: false };
            host.dispatchEvent(new CustomEvent('colab-tour-promote', { detail }));
            promoted = detail.promoted;
          }
        }
        arrived = true;
        if (promoted) break;
        if (
          rendered === storyId &&
          (collectionId || storyRendered(outer)) &&
          new URL(outer.URL).searchParams.get('id') === storyId
        )
          break;
      }
    } finally {
      if (suppressPlay && outer.defaultView) {
        const current = new URL(outer.URL);
        if (previousEmbed === null) current.searchParams.delete('embed');
        else current.searchParams.set('embed', previousEmbed);
        history.replaceState(history.state, '', current);
      }
    }
    const stillSelected = () => {
      check();
      if (!selected() || (!promoted && rendered !== storyId)) throw Error('navigation changed');
    };
    let doc = outer;
    let inner: HTMLIFrameElement | null = null;
    let canvas: HTMLElement | null = null;
    const focus = (rect: Pick<DOMRect, 'top' | 'left' | 'width' | 'height'>) =>
      canvas?.dispatchEvent(new CustomEvent('colab-guide-focus', { detail: rect }));
    if (collectionId) {
      let first = true;
      do {
        if (!target.tour || !first) await wait();
        first = false;
        stillSelected();
        canvas = outer.querySelector('[data-colab-kept]:not([inert]) [data-colab-canvas]');
      } while (!canvas || canvas.dataset.colabCollectionId !== collectionId);
      if (target.tour) {
        if (transfer) stamp.canvas = Date.now();
        const timing = { ...(transfer ? stamp : {}), managerReceived, frameReady: 0, firstVisible: 0, settled: 0 };
        const stop = await tour.show(
          canvas,
          target.tour,
          expires,
          stillSelected,
          timing,
          promoted
            ? async () => {
                // Show the real frame immediately. Acknowledge only after the
                // native renderer and the preview URL agree and geometry still matches.
                while (rendered !== storyId || new URL(outer.URL).searchParams.get('id') !== storyId) {
                  await wait();
                  stillSelected();
                }
                promoted = false;
                Object.assign(timing, stamp);
              }
            : undefined,
        );
        stillSelected();
        return {
          ok: true,
          visible: true,
          storyId,
          pinId: stop.pinId,
          itemId: stop.itemId,
          timing: target.tour.session && timing.settled ? timing : undefined,
        };
      }
      if (frame) {
        const item = unique(
          Array.from(canvas.querySelectorAll<HTMLElement>('[data-colab-item]')).filter(
            (el) => el.dataset.colabItem === frame.itemId,
          ),
        );
        if (item.dataset.colabItemStory !== frame.storyId) throw Error('frame unavailable');
        const holder = item.querySelector<HTMLElement>('[data-story-frame]');
        if (!holder) throw Error('frame unavailable');
        if (Number(holder.dataset.storyFrameWidth) !== frame.width) throw Error('wrong viewport');
        // Agent-guided picking requires a paused source. Auto retains no
        // playback override after this bounded guide lease ends.
        const automatic = holder.hasAttribute('data-colab-auto-live');
        if (automatic) {
          if (
            holder.querySelector('iframe:focus') ||
            item.hasAttribute('data-colab-has-draft') ||
            item.hasAttribute('data-inspecting')
          )
            throw Error('frame unavailable');
          const lease = new AbortController();
          clear = () => {
            lease.abort();
            clear = () => {};
          };
          holder.dispatchEvent(new CustomEvent('colab-tour-wake', { bubbles: true, detail: lease.signal }));
        }
        // Focusing an evicted explicitly Live frame could replay its script.
        if (!holder.querySelector('iframe')) {
          if (!automatic && holder.hasAttribute('data-story-frame-live')) throw Error('frame unavailable');
          focus(holder.getBoundingClientRect());
          holder.dispatchEvent(new Event('colab-wake', { bubbles: true }));
        }
        while (
          holder.dataset.storyFrameStatus !== 'ready' ||
          (automatic && holder.hasAttribute('data-story-frame-live'))
        ) {
          await wait();
          stillSelected();
          if (!holder.isConnected || ['missing', 'error'].includes(holder.dataset.storyFrameStatus!))
            throw Error('frame unavailable');
        }
        inner = holder.querySelector<HTMLIFrameElement>('iframe[data-story-frame-iframe]');
        doc = preview(inner);
        if (!storyRendered(doc) || new URL(doc.URL).searchParams.get('id') !== frame.storyId)
          throw Error('frame unavailable');
        if (doc.defaultView!.innerWidth !== frame.width) throw Error('wrong viewport');
      }
    }
    if (!anchor && !visible(managerFrame()!)) throw Error('not visible');
    if (anchor) {
      if (target.draft && (outer.querySelector('[data-colab-draft-pin]') || inner?.closest('[data-story-frame-live]')))
        throw Error('frame unavailable');
      const element = resolveElement(doc, anchor);
      if (inner) {
        for (const box of [...scrollAncestors(element), doc.scrollingElement]) {
          if (box) scrollIntoScroller(box, element.getBoundingClientRect(), 24);
        }
        focus(outerBox(inner, element));
      } else {
        element.scrollIntoView({
          block: 'center',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        });
      }
      const stop = Date.now() + 1800;
      let previous: number | undefined;
      do {
        await wait();
        stillSelected();
        const top = element.getBoundingClientRect().top;
        if (previous === top && visible(element)) break;
        previous = top;
      } while (Date.now() < stop);
      if (inner && (preview(inner) !== doc || doc.defaultView!.innerWidth !== frame?.width))
        throw Error('wrong viewport');
      if (!visible(element) || resolveElement(doc, anchor) !== element) throw Error('not visible');
      if (canvas && frame && !target.draft) {
        await selectFrame(canvas, frame.itemId, wait);
        stillSelected();
        if (!inner || preview(inner) !== doc || !visible(element) || resolveElement(doc, anchor) !== element)
          throw Error('navigation changed');
      }
      if (target.draft && inner) {
        const layer = inner.closest('[data-story-frame]')?.querySelector<HTMLElement>('[data-colab-comment-layer]');
        if (!layer || outer.querySelector('[data-colab-draft-pin]')) throw Error('frame unavailable');
        const detail: DraftDetail = { element, caption: target.draft };
        layer.dispatchEvent(new CustomEvent('colab-stage-pin', { detail }));
        if (!detail.staged) throw Error('frame unavailable');
        for (let i = 0; i < 15 && !outer.querySelector('[data-colab-agent-draft]'); i++) {
          await wait();
          stillSelected();
        }
        const draft = outer.querySelector<HTMLElement>('[data-colab-agent-draft]');
        if (
          !draft ||
          draft.querySelector('textarea')?.value !== target.draft ||
          !layer.querySelector('[data-colab-draft-pin][data-state=attached]')
        )
          throw Error('not confirmed');
      }
      // A manager timer also expires the outline when the nested story's timers are frozen.
      const original = element.style.outline;
      const offset = element.style.outlineOffset;
      element.style.outline = '3px solid #087bea';
      element.style.outlineOffset = '4px';
      const release = clear;
      const timer = setTimeout(() => clear(), 3000);
      clear = () => {
        clearTimeout(timer);
        release();
        element.style.outline = original;
        element.style.outlineOffset = offset;
        clear = () => {};
      };
    } else clear();
    stillSelected();
    return {
      ok: true,
      visible: true,
      storyId,
      itemId: frame?.itemId,
      width: frame?.width,
      anchor,
      staged: !!target.draft,
    };
  }

  const socket = new WebSocket('ws://' + location.host + '/__colab-guide');
  const reset = () => {
    active = undefined;
    transferring = undefined;
    tour.close();
    clear();
  };
  document.addEventListener('visibilitychange', () => {
    reset();
    if (socket.readyState === WebSocket.OPEN) socket.send('changed');
  });
  window.addEventListener('pagehide', () => socket.close());
  socket.onclose = reset;
  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.probe) return socket.send(JSON.stringify({ id: message.probe, visible: !document.hidden }));
    if (message.cancel) {
      if (active === message.cancel) reset();
      return;
    }
    const { id, expires, target } = message;
    active = id;
    const response = await guide(id, expires, target).catch((error) => {
      if (transferring === id) tour.close();
      if (active === id) clear();
      return { ok: false, error: error.message };
    });
    if (transferring === id) transferring = undefined;
    if (active === id && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id, ...response }));
  };
}
if (window.top === window && location.protocol === 'http:' && location.hostname === '127.0.0.1')
  addons.register('addon-colab/guidance', install);
