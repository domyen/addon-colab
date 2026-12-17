/**
 * URLs and measurements for a story frame: the nested preview it loads, the manager page its title
 * opens, and the height of the story rendered in it.
 */
import { viewportGlobalsParam } from '../../viewports';

/**
 * The preview URL for one story, relative to `base` (the page the frame is on; defaults to the
 * current document). A frozen frame uses `embed=true`, the mode Storybook's review page uses for its
 * thumbnails (no "preparing" screens, play functions do not run), and `freeze=finished`, which
 * finishes and pauses animations and blocks interaction once the story has rendered. A live frame
 * drops freeze: it is interactive and hot-reloads. Explicit Live also runs the story's play
 * function. Automatic Live keeps embed so simply looking at a frame never runs scripted steps.
 * `viewport` is the value of Storybook's `viewport` global to load the story with (a viewport key, or
 * `390-100pct` for a width); see `src/viewports.ts`. `globals` is the page's other globals, already in
 * Storybook's URL form (`theme:dark;locale:fr`; see `frameGlobalsParam`).
 */
export function storyFrameUrl(
  storyId: string,
  {
    live = false,
    suppressPlay = false,
    base,
    viewport,
    globals,
  }: { live?: boolean; suppressPlay?: boolean; base?: string; viewport?: string; globals?: string } = {},
) {
  const params = new URLSearchParams({ id: storyId, viewMode: 'story' });
  if (!live || suppressPlay) params.set('embed', 'true');
  if (!live) params.set('freeze', 'finished');
  // Storybook's viewport global, as its own URLs set it (`globals=viewport.value:mobile1`), so the
  // story's tooling agrees with the width the frame draws it at.
  const allGlobals = [globals, viewport && viewportGlobalsParam(viewport)].filter(Boolean).join(';');
  if (allGlobals) params.set('globals', allGlobals);
  const path = `iframe.html?${params.toString()}`;
  return base ? new URL(path, base).href : path;
}

/**
 * The manager's page for a story. The preview (`…/iframe.html`) and the manager (`…/`) are served
 * from the same folder, so `./?path=…` resolved against the preview's URL is the manager.
 */
export function storyManagerUrl(storyId: string, base?: string) {
  const path = `./?path=/story/${encodeURIComponent(storyId)}`;
  return base ? new URL(path, base).href : path;
}

/** The parts of the preview document a story's height is measured from. */
interface MeasurableDocument {
  getElementById: (id: string) => Element | null;
  body: Element;
  defaultView: { getComputedStyle: (element: Element) => CSSStyleDeclaration } | null;
}

/**
 * The height the story needs: `#storybook-root` and anything inside it that sticks out below it
 * (margins included), plus the body's padding (Storybook's `padded` and `centered` layouts). Measuring
 * the root rather than the document keeps a `centered` story, whose body is at least as tall as the
 * iframe, from never shrinking. Null when there is no story root.
 */
export function measureStoryHeight(doc: MeasurableDocument): number | null {
  const root = doc.getElementById('storybook-root');
  const view = doc.defaultView;
  if (!root || !view) return null;
  const rootRect = root.getBoundingClientRect();
  let bottom = rootRect.bottom;
  for (const child of Array.from(root.children)) {
    const rect = child.getBoundingClientRect();
    const margin = parseFloat(view.getComputedStyle(child).marginBottom) || 0;
    bottom = Math.max(bottom, rect.bottom + margin);
  }
  const body = view.getComputedStyle(doc.body);
  const padding = (parseFloat(body.paddingTop) || 0) + (parseFloat(body.paddingBottom) || 0);
  const height = Math.ceil(bottom - rootRect.top + padding);
  return height > 0 ? height : null;
}

/** The story's iframe, as `measureNaturalStoryHeight` resizes it. */
interface ResizableFrame {
  style: { height: string };
}

/** The preview document, as `measureNaturalStoryHeight` keeps its scroll position. */
interface ScrollableDocument extends MeasurableDocument {
  documentElement?: HTMLElement;
  scrollingElement?: { scrollTop: number; scrollLeft: number } | null;
}

/**
 * Collapsing an iframe can introduce a classic scrollbar and narrow the story. A responsive
 * image then gets shorter, so the measured frame can keep that scrollbar indefinitely.
 * Measure Fit at the width it will have without that temporary gutter. Keep gutters the story
 * explicitly requests, and leave nested scrollers alone.
 */
function autoScrollbarRoot(doc: ScrollableDocument) {
  const html = doc.documentElement;
  const view = doc.defaultView;
  if (!html || !view) return;
  const css = view.getComputedStyle(html);
  if (
    css.scrollbarGutter?.includes('stable') ||
    css.scrollbarWidth === 'none' ||
    css.overflowY === 'scroll' ||
    (css.overflowY === 'visible' && view.getComputedStyle(doc.body).overflowY === 'scroll')
  )
    return;
  return html;
}

/**
 * `measureStoryHeight` with the iframe collapsed to no height while it measures, so the result is
 * the story's own height and not the frame's. A story that fills the viewport (`min-height: 100vh`,
 * `height: 100%` all the way up) is as tall as the iframe; measured at the iframe's height it would
 * never shrink, and in the `padded` layout it would grow by the body's padding on every measurement,
 * since the frame grows to fit what was measured. The iframe is put back before anything is painted
 * (and before resize observers run), and so is the document's scroll position, which the collapse
 * resets.
 */
export function measureNaturalStoryHeight(doc: ScrollableDocument, iframe: ResizableFrame): number | null {
  const scroller = doc.scrollingElement;
  const scroll = scroller ? { top: scroller.scrollTop, left: scroller.scrollLeft } : null;
  const previous = iframe.style.height;
  const html = autoScrollbarRoot(doc);
  const previousStyle = html?.getAttribute('style');
  try {
    html?.style.setProperty('scrollbar-width', 'none', 'important');
    iframe.style.height = '0px';
    return measureStoryHeight(doc);
  } finally {
    iframe.style.height = previous;
    if (previousStyle == null) html?.removeAttribute('style');
    else html?.setAttribute('style', previousStyle);
    if (scroller && scroll) {
      scroller.scrollTop = scroll.top;
      scroller.scrollLeft = scroll.left;
    }
  }
}
