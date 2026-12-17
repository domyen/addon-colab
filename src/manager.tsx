import React from 'react';

import {
  SET_CURRENT_STORY,
  STORY_CHANGED,
  STORY_INDEX_INVALIDATED,
  STORY_SPECIFIED,
} from 'storybook/internal/core-events';
import { addons, types } from 'storybook/manager-api';

import { type ChannelLike, onCollectionChanged } from './channel';
import { ADDON_ID, COLLECTION_RETARGET } from './constants';
import { isCollectionStoryId } from './collection-entry';
import { BackToCollectionTool } from './manager/BackToCollectionTool';
import { CollectionDialogHost, CollectionTool } from './manager/CollectionTool';
import { registerAddStories } from './manager/add-stories';
import { trackBrokenCollections } from './manager/broken-status';
import { installManagerChrome, isStorybookChromeHidden, StorybookChromeShortcut } from './manager/chrome';
import { holdStorybookZoomOnCollections, installCollectionLayout } from './manager/layout';
import { installFrameSelection } from './manager/frame-selection';
import { leaveCollection, leaveRemovedCollection } from './manager/navigation';
import { installThreadCounts } from './manager/sidebar-count';
import { installCollectionIcons } from './manager/sidebar-icon';
import { installManagerTheme } from './manager/theme';

const COLLECTION_TOOL_ID = `${ADDON_ID}/collections`;
const COLLECTION_PREVIEW_ID = `${ADDON_ID}/collection-dialogs`;
const BACK_TO_COLLECTION_ID = `${ADDON_ID}/back-to-collection`;

/** Installs the manager shortcut and lets the collection menu open its dialogs without native chrome. */
function WithCollectionManager({ children }: { children?: React.ReactNode }) {
  return (
    <>
      {children}
      <StorybookChromeShortcut />
      {hasCollectionServer && <CollectionDialogHost />}
    </>
  );
}

/**
 * Collections live on the dev server (`storybook dev`). A static build (`storybook build`) has no collection
 * server: its collection entries (unless `publishCollections` is false) are read-only pages, so the manager
 * gets their layout, icons and theme, and none of the tools that change collections.
 */
const hasCollectionServer = (globalThis as { CONFIG_TYPE?: string }).CONFIG_TYPE !== 'PRODUCTION';

// No addon panel and no Storybook toolbar on collection pages: the collection page has its own toolbar.
installCollectionLayout(addons, isStorybookChromeHidden);
// Collection icons on the "Collections" row and each collection row in the sidebar.
installCollectionIcons();

addons.register(ADDON_ID, (api) => {
  const channel = addons.getChannel();
  installManagerChrome(channel);
  // The preview receives the selection asynchronously. If the user changes
  // their mind during a handoff, veto the abandoned reveal before the next
  // paint. Storybook still owns navigation, history and the actual mount.
  channel.on(SET_CURRENT_STORY, (selection?: { storyId?: string; viewMode?: string }) => {
    if (selection?.viewMode !== 'story' || !isCollectionStoryId(selection.storyId)) return;
    const frame = document.querySelector<HTMLIFrameElement>('#storybook-preview-iframe');
    const cover = frame?.contentDocument?.querySelector('[data-colab-handoff]');
    cover?.dispatchEvent(new CustomEvent(COLLECTION_RETARGET, { detail: selection.storyId }));
  });
  // Collection pages follow the manager's theme, not the system colour scheme.
  installManagerTheme(channel as ChannelLike);
  // Storybook's zoom stays at 100% on collection pages, where its toolbar is hidden.
  holdStorybookZoomOnCollections(api, [STORY_CHANGED, STORY_SPECIFIED]);

  // The selected frame on a collection page is in the URL (`frame`); a story opened from a frame gets
  // "Back to <collection>" in the toolbar. Both only navigate, so read-only pages have them too.
  const selection = installFrameSelection(api, channel as ChannelLike);
  channel.on(STORY_CHANGED, () => selection.storyChanged());
  addons.add(BACK_TO_COLLECTION_ID, {
    type: types.TOOL,
    title: 'Back to collection',
    match: ({ viewMode }) => viewMode === 'story' || viewMode === 'docs',
    render: () => <BackToCollectionTool selection={selection} />,
  });

  // Keep the chrome shortcut available in static previews; only the collection dialogs need a server.
  addons.add(COLLECTION_PREVIEW_ID, {
    type: types.PREVIEW,
    render: WithCollectionManager,
  });

  if (!hasCollectionServer) return;

  // Collections toolbar menu: new, rename, delete, and the list of collections.
  addons.add(COLLECTION_TOOL_ID, {
    type: types.TOOL,
    title: 'Collections',
    match: ({ viewMode }) => viewMode === 'story' || viewMode === 'docs',
    render: () => <CollectionTool />,
  });

  // A collection deleted elsewhere (another tab, an MCP agent, a hand edit) while it is open: leave its
  // page. The store's event usually comes first; the index check catches deletes it does not see.
  // A warning icon on broken collection files in the sidebar.
  trackBrokenCollections(channel as ChannelLike);
  // The number of open threads on each collection row in the sidebar.
  installThreadCounts(addons, api, channel as ChannelLike);
  onCollectionChanged(channel as ChannelLike, (event) => {
    if (event.type === 'deleted') void leaveCollection(api, event.id);
  });
  channel.on(STORY_INDEX_INVALIDATED, () => void leaveRemovedCollection(api));

  // Adding stories: drag them from the sidebar onto a collection page, or "Add to collection" in the toolbar.
  registerAddStories(api);
});
