/**
 * "Back to <collection>": a toolbar button shown on a story opened from a collection page's frame
 * (double-click on its title, or its Open button). It goes back to the collection with that frame
 * selected again. It goes away once any collection page is open again.
 */
import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import { createPortal } from 'react-dom';
import { Button } from 'storybook/internal/components';
import { ArrowLeftIcon } from '@storybook/icons';
import { useStorybookApi, useStorybookState } from 'storybook/manager-api';

import { collectionStoryId } from '../collection-entry';
import type { FrameSelectionManager } from './frame-selection';

// Storybook 11 puts built-in tools before addons. Insert only our own
// mount in the existing left tool group so Tab and visual order agree.
// Fall back to the normal TOOL position on unfamiliar manager layouts.
function LeadingTool({ children }: { children: React.ReactElement }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [mount, setMount] = useState<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const group = marker.current?.parentElement;
    if (!group?.closest('[data-testid="sb-preview-toolbar"]') || group.tagName !== 'DIV') return;
    const host = group.ownerDocument.createElement('span');
    host.style.display = 'contents';
    host.dataset.colabBackSlot = '';
    group.prepend(host);
    setMount(host);
    return () => host.remove();
  }, []);
  return (
    <>
      <span ref={marker} hidden />
      {mount ? createPortal(children, mount) : children}
    </>
  );
}

export function BackToCollectionTool({ selection }: { selection: FrameSelectionManager }) {
  const api = useStorybookApi();
  const { storyId } = useStorybookState();
  const target = useSyncExternalStore(selection.subscribe, selection.returnTarget);
  if (!target) return null;
  const collection = collectionStoryId(target.collectionId);
  if (storyId === collection) return null;
  const name = (api.getData(collection) as { name?: string } | undefined)?.name ?? target.collectionId;
  return (
    <LeadingTool>
      <Button
        variant="ghost"
        padding="small"
        ariaLabel={`Back to ${name}`}
        tooltip={`Back to the ${name} canvas`}
        data-colab-back-to-collection={target.collectionId}
        onClick={() => selection.back()}
      >
        <ArrowLeftIcon />
        <span
          style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', maxWidth: 'min(26vw, 240px)' }}
        >
          Back to {name}
        </span>
      </Button>
    </LeadingTool>
  );
}
