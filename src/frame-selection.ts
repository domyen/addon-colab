/**
 * The selected frame on a collection page, and opening a story from one, between the preview (the
 * collection page) and the manager (the URL and the toolbar). Safe to import anywhere.
 *
 * - The selected frame is the manager URL's `frame` query parameter (the item id), so a selection
 *   can be linked: `?path=/story/colab-collection-design-review--collection&frame=item-3`.
 * - The page asks for it when it opens (`FRAME_SELECTION_REQUEST`); the manager answers with
 *   `FRAME_SELECTION`. The page reports every change with `FRAME_SELECTED`, which the manager writes
 *   to the URL (replacing the history entry, so selecting does not fill Back).
 * - Opening a story from a frame (`OPEN_FROM_COLLECTION`) goes through the manager, which remembers
 *   where it came from and shows "Back to <collection>" in the toolbar; going back selects the frame
 *   again.
 */
import { ADDON_ID } from './constants';

/** The manager URL's query parameter holding the selected item id. */
export const FRAME_QUERY_PARAM = 'frame';

/** Preview → manager. Payload: `FrameSelection`. */
export const FRAME_SELECTED = `${ADDON_ID}/frame-selected`;
/** Preview → manager, when a collection page opens. Payload: `{ collectionId }`. */
export const FRAME_SELECTION_REQUEST = `${ADDON_ID}/frame-selection-request`;
/** Manager → preview, restore a link or select a verified guide target. Payload: `FrameSelectionAnswer`. */
export const FRAME_SELECTION = `${ADDON_ID}/frame-selection`;
/** Preview → manager. Payload: `OpenFromCollection`. */
export const OPEN_FROM_COLLECTION = `${ADDON_ID}/open-from-collection`;

export interface FrameSelection {
  /** The collection file id. */
  collectionId: string;
  /** The selected item's id, or `null` for none. */
  itemId: string | null;
}

/** An already-validated guidance anchor owns the camera during its selection. */
export interface FrameSelectionAnswer extends FrameSelection {
  guided?: true;
}

export interface OpenFromCollection extends FrameSelection {
  /** The story to open. */
  storyId: string;
}

/** A query parameter value as an item id: a non-empty string, else `null`. */
export function frameParam(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
