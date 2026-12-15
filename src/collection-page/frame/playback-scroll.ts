import { queryUnique, selectorFor } from '../comments/element-target';

// Take one position snapshot on a playback change. Nothing is persisted and no
// document references survive the swap. Never move the canvas or focus the story.
export function rememberPlaybackScroll(doc: Document) {
  const offsets: { selector: string | null; tag: string; left: number; top: number }[] = [];
  const root = doc.getElementById('storybook-root');
  if (root) {
    for (const node of [root, ...root.querySelectorAll('*')]) {
      if (!node.scrollTop && !node.scrollLeft) continue;
      offsets.push({
        selector: node === root ? null : selectorFor(node, root),
        tag: node.localName,
        left: node.scrollLeft,
        top: node.scrollTop,
      });
    }
  }
  const left = doc.scrollingElement?.scrollLeft ?? 0,
    top = doc.scrollingElement?.scrollTop ?? 0;
  return (next: Document) => {
    const target = next.getElementById('storybook-root');
    if (!target) return;
    if (left || top) next.scrollingElement?.scrollTo({ left, top, behavior: 'instant' });
    for (const offset of offsets) {
      const node = offset.selector === null ? target : queryUnique(target, offset.selector);
      if (node?.localName === offset.tag) node.scrollTo({ left: offset.left, top: offset.top, behavior: 'instant' });
    }
  };
}
