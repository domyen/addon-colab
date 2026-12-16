export const ADDON_ID = 'addon-colab';

/** The drag data type a sidebar story row carries (set in the manager, read on the collection page); the value is the story id. */
export const STORY_DRAG_TYPE = 'application/x-storybook-story';

/**
 * Manager → collection page: a story drag from the sidebar started (`true`) or ended (`false`). The
 * page turns pointer events off on every story iframe for the whole drag, so the drag and its drop
 * reach the page even over a paused story that takes the pointer (`frame/paused-frame.ts`).
 */
export const STORY_DRAG_EVENT = `${ADDON_ID}/story-drag`;

/** Same-origin notification to a preview that is already holding a collection cover. */
export const COLLECTION_RETARGET = `${ADDON_ID}/collection-retarget`;
