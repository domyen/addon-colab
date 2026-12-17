/**
 * The collection channel: event names and payload types shared by the storage server (preset),
 * the manager and the preview. Safe to import anywhere: no Node APIs and no runtime
 * dependencies beyond `./constants`.
 *
 * It follows the request/response pattern Storybook's own server channel features use
 * (`SAVE_STORY_REQUEST`/`SAVE_STORY_RESPONSE`, `experimental_requestResponse`): the browser emits
 * `COLLECTION_REQUEST` with `{ id, payload }`, the server answers on `COLLECTION_RESPONSE` with
 * `{ id, payload }`, and every client filters responses by `id`. The server also broadcasts
 * `COLLECTION_CHANGED` whenever a collection changes, whoever changed it. Payloads are JSON strings so the
 * transport cannot change them; use `requestCollection` and `onCollectionChanged` rather than raw events.
 */
import type { Channel } from 'storybook/internal/channels';

import type {
  CollectionFile,
  CollectionView,
  Reply,
  StoryItem,
  TargetIdentityFacts,
  Thread,
  ThreadMatch,
  ViewportChoice,
  Position,
} from './collection-file';
import { ADDON_ID } from './constants';
import type { ViewportOption } from './viewports';

/** Browser → server. Payload: `CollectionRequest`. Send with `requestCollection`. */
export const COLLECTION_REQUEST = `${ADDON_ID}/collection-request`;
/** Server → browser. Payload: `CollectionResponse`. */
export const COLLECTION_RESPONSE = `${ADDON_ID}/collection-response`;
/** Server → browser, broadcast on every change. Payload: an encoded `CollectionChangeEvent`; subscribe with `onCollectionChanged`. */
export const COLLECTION_CHANGED = `${ADDON_ID}/collection-changed`;

/** One row of the collection list. */
export interface CollectionSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  view: CollectionView;
  itemCount: number;
  threadCount: number;
  openThreadCount: number;
}

/** A file in the collection directory that could not be read as a collection. It is never overwritten. */
export interface InvalidCollection {
  /** The file name without `.json`. Not necessarily a valid collection id. */
  id: string;
  /** File name inside the collection directory, e.g. `broken.json`. */
  file: string;
  errors: string[];
}

export interface CollectionListing {
  /** Sorted by name, then id. */
  collections: CollectionSummary[];
  invalid: InvalidCollection[];
}

/** Who caused a change: this store (browser, MCP agent) or something else writing the file (a person, git). */
export type CollectionChangeSource = 'store' | 'external';

export type CollectionChangeEvent =
  /** Created or updated. */
  | { type: 'changed'; id: string; collection: CollectionFile; source: CollectionChangeSource }
  | { type: 'deleted'; id: string; source: CollectionChangeSource }
  /** The file was edited on disk and no longer validates. Only external edits can cause this. */
  | { type: 'invalid'; id: string; errors: string[]; source: 'external' };

/** A story to add. The store gives it an id. */
type StoryItemInput = Omit<StoryItem, 'id'>;
type ThreadInput = Pick<Thread, 'author' | 'body' | 'anchor'>;
type ReplyInput = Pick<Reply, 'author' | 'body'>;

/**
 * Every store operation: its arguments and its result. The store (`src/server/collection-store.ts`)
 * implements one method per key with exactly this signature, and the channel forwards requests
 * to it unchanged, so the browser and in-process callers (MCP tools) share one API.
 *
 * Operations that would change nothing (moving an item to where it is, setting the view it already
 * has) answer without writing the file, so `updatedAt` stays and no change event is sent.
 */
export interface CollectionOperations {
  list: { args: void; result: CollectionListing };
  /** Reads version 3 only: a file from an older version fails with `INVALID_FILE` and is never upgraded or rewritten. */
  get: { args: { id: string }; result: CollectionFile };
  /**
   * `id` defaults to a slug of `name`, with `-2`, `-3`… appended if taken. An explicit `id` that is
   * taken fails. `view` defaults to `grid`.
   */
  create: {
    args: { name: string; id?: string; description?: string; view?: CollectionView; viewport?: ViewportChoice };
    result: CollectionFile;
  };
  /** Changes the display name only; the id and file name stay the same. */
  rename: { args: { id: string; name: string }; result: CollectionFile };
  /** `null` or blank text removes the description. */
  setDescription: { args: { id: string; description: string | null }; result: CollectionFile };
  /**
   * With `arrange`, every story's position is removed in the same write, so the page lays them all
   * out in the view's arrangement (the collection page's Arrange menu). `order` (item ids, the page's
   * reading order) puts the items in that order first, so the new layout keeps it.
   */
  setView: {
    args: { id: string; view: CollectionView; arrange?: boolean; order?: readonly string[] };
    result: CollectionFile;
  };
  /**
   * The viewport for every story that has neither its own viewport nor a per-story one; `null` is
   * "Auto" (each view's default). Names are not checked against the project's list here. With
   * `applyToAll`, every per-story viewport is removed in the same write, so the setting reaches every
   * story that does not set a viewport in its story file.
   */
  setViewport: {
    args: { id: string; viewport: ViewportChoice | null; applyToAll?: boolean };
    result: CollectionFile;
  };
  delete: { args: { id: string }; result: { id: string } };
  /**
   * Adds stories at `index` in the list (clamped; the end when absent), in the given order, in one
   * write. The same story may be added more than once. `items` in the result are the added ones.
   */
  addItems: {
    args: { collectionId: string; items: StoryItemInput[]; index?: number };
    result: { collection: CollectionFile; items: StoryItem[] };
  };
  /** Threads anchored to the item are kept; their anchors still name the story. `index` is where it was. */
  removeItem: {
    args: { collectionId: string; itemId: string };
    result: { collection: CollectionFile; item: StoryItem; index: number };
  };
  /**
   * Puts a removed item back with the same id (undo of `removeItem`), at `index` in the list
   * (clamped; the end when absent). Fails with `ALREADY_EXISTS` when the id is in the collection.
   */
  restoreItem: {
    args: { collectionId: string; item: StoryItem; index?: number };
    result: { collection: CollectionFile; item: StoryItem };
  };
  /** Moves an item to `index` in the list (clamped), shifting the others. */
  moveItem: {
    args: { collectionId: string; itemId: string; index: number };
    result: { collection: CollectionFile; item: StoryItem };
  };
  /** `null` or blank text removes the note. */
  setItemNote: {
    args: { collectionId: string; itemId: string; note: string | null };
    result: { collection: CollectionFile; item: StoryItem };
  };
  /** One story's viewport, ahead of its own and the collection's; `null` goes back to its default. */
  setItemViewport: {
    args: { collectionId: string; itemId: string; viewport: ViewportChoice | null };
    result: { collection: CollectionFile; item: StoryItem };
  };
  /**
   * One story's height on the canvas view (its body, in px; it scrolls inside); `null` lets it follow
   * the story's own height again.
   */
  setItemHeight: {
    args: { collectionId: string; itemId: string; height: number | null };
    result: { collection: CollectionFile; item: StoryItem };
  };
  /**
   * Places stories on the canvas view, in one write: each entry sets an item's position, or with
   * `null` removes it (the canvas then lays the story out automatically). Entries that change nothing
   * are skipped; when none changes anything, nothing is written.
   */
  setItemPositions: {
    args: { collectionId: string; positions: { itemId: string; position: Position | null }[] };
    result: { collection: CollectionFile; items: StoryItem[] };
  };
  addThread: {
    args: { collectionId: string; thread: ThreadInput };
    result: { collection: CollectionFile; thread: Thread };
  };
  addReply: {
    args: { collectionId: string; threadId: string; replyId?: string; reply: ReplyInput };
    result: { collection: CollectionFile; thread: Thread; reply: Reply };
  };
  /**
   * Fills in an element thread's target that came with a selector only (an agent's start_thread):
   * the page found its element and says what it is (html, text, role, name, look-alikes). Writes
   * nothing when the target already has those facts, so a fill never overwrites one.
   */
  fillThreadTarget: {
    args: { collectionId: string; threadId: string; facts: TargetIdentityFacts };
    result: { collection: CollectionFile; thread: Thread };
  };
  /**
   * The page says what an element thread's target matched when it placed the pin (see
   * `ThreadMatch`), so the agent tools can tell an agent its selector matched several elements or
   * none. Kept in the dev server's memory only; the latest report wins. Writes nothing to the file.
   */
  reportThreadMatch: {
    args: { collectionId: string; threadId: string; match: ThreadMatch };
    result: { match: ThreadMatch };
  };
  resolveThread: {
    args: { collectionId: string; threadId: string };
    result: { collection: CollectionFile; thread: Thread };
  };
  reopenThread: {
    args: { collectionId: string; threadId: string };
    result: { collection: CollectionFile; thread: Thread };
  };
  deleteThread: { args: { collectionId: string; threadId: string }; result: { collection: CollectionFile } };
  /**
   * Puts a deleted thread back with the same id, replies, status and timestamps (undo of
   * `deleteThread`), at `index` in `threads` (clamped; the end when absent). Fails with
   * `ALREADY_EXISTS` when the id is in the collection.
   */
  restoreThread: {
    args: { collectionId: string; thread: Thread; index?: number };
    result: { collection: CollectionFile; thread: Thread };
  };
  /**
   * The page says which viewports the project's Storybook offers (its `parameters.viewport.options`,
   * or Storybook's defaults), so the agent tools can check viewport names. Kept in the dev server's
   * memory only; the latest report wins. An empty list forgets it.
   */
  reportViewportOptions: { args: { options: ViewportOption[] }; result: { count: number } };
}

export type CollectionOperation = keyof CollectionOperations;
export type CollectionOperationArgs<Op extends CollectionOperation> = CollectionOperations[Op]['args'];
export type CollectionOperationResult<Op extends CollectionOperation> = CollectionOperations[Op]['result'];

export const COLLECTION_OPERATIONS = [
  'list',
  'get',
  'create',
  'rename',
  'setDescription',
  'setView',
  'setViewport',
  'delete',
  'addItems',
  'removeItem',
  'restoreItem',
  'moveItem',
  'setItemNote',
  'setItemViewport',
  'setItemHeight',
  'setItemPositions',
  'addThread',
  'addReply',
  'fillThreadTarget',
  'reportThreadMatch',
  'resolveThread',
  'reopenThread',
  'deleteThread',
  'restoreThread',
  'reportViewportOptions',
] as const satisfies readonly CollectionOperation[];

/**
 * Why an operation failed.
 * - `NOT_FOUND`: no such collection, story item or thread.
 * - `ALREADY_EXISTS`: `create` with an explicit id that is taken, or a restore of an id that is in the collection.
 * - `INVALID_INPUT`: the arguments are malformed or would produce an invalid collection; `errors` says why.
 * - `INVALID_FILE`: the collection file on disk does not validate; it is left untouched.
 * - `CONFLICT`: the file kept changing under the store; nothing was written.
 * - `UNKNOWN_OPERATION`: the channel received an operation name that is not in `COLLECTION_OPERATIONS`.
 * - `INTERNAL`: an unexpected server error, or a response the helper could not decode.
 */
export type CollectionErrorCode =
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'INVALID_INPUT'
  | 'INVALID_FILE'
  | 'CONFLICT'
  | 'UNKNOWN_OPERATION'
  | 'INTERNAL';

/**
 * What travels on the channel. Everything except the request `id` is a JSON string (see
 * `encodeCollectionMessage`), so the transport's serialiser cannot alter it: Storybook's WebSocket
 * transport (telejson) turns any string that looks like an ISO timestamp into a `Date`, in both
 * directions, and limits nesting depth. A JSON string is opaque to it.
 *
 * Browser → server on `COLLECTION_REQUEST`. `payload` encodes `CollectionRequestBody`.
 */
export interface CollectionRequest {
  id: string;
  payload: string;
}

export interface CollectionRequestBody<Op extends CollectionOperation = CollectionOperation> {
  op: Op;
  args: CollectionOperationArgs<Op>;
}

/** Server → browser on `COLLECTION_RESPONSE`. `payload` encodes `CollectionResponseBody`. */
export interface CollectionResponse {
  id: string;
  payload: string;
}

export type CollectionResponseBody<Op extends CollectionOperation = CollectionOperation> =
  | { success: true; result: CollectionOperationResult<Op> }
  | { success: false; error: string; code: CollectionErrorCode; errors?: string[] };

/** Server → browser on `COLLECTION_CHANGED`: an encoded `CollectionChangeEvent`. Decode with `onCollectionChanged`. */
export type CollectionChangedMessage = string;

/** Encodes a channel payload. JSON keeps strings as strings and has no depth limit. */
export function encodeCollectionMessage(value: unknown): string {
  return JSON.stringify(value === undefined ? null : value);
}

/** Decodes a channel payload; `undefined` if it is not an encoded payload. */
export function decodeCollectionMessage<T>(data: unknown): T | undefined {
  if (typeof data !== 'string') return undefined;
  try {
    return JSON.parse(data) as T;
  } catch {
    return undefined;
  }
}

/** The part of a Storybook channel this module needs; manager, preview and server channels all fit. */
export type ChannelLike = Pick<Channel, 'emit' | 'on' | 'off'>;

/** Rejection from `requestCollection`: the server's message plus a `code` to branch on. */
export class CollectionRequestError extends Error {
  readonly code: CollectionErrorCode | 'TIMEOUT';
  readonly errors: string[];

  constructor(message: string, code: CollectionErrorCode | 'TIMEOUT', errors: string[] = []) {
    super(message);
    this.name = 'CollectionRequestError';
    this.code = code;
    this.errors = errors;
  }
}

/**
 * Runs a store operation on the server and resolves with its result. Works with the manager channel
 * (`addons.getChannel()` from `storybook/manager-api`) and the preview channel (`addons.getChannel()`
 * from `storybook/preview-api`); mirrors `experimental_requestResponse`, which only exists in the manager.
 */
export function requestCollection<Op extends CollectionOperation>(
  channel: ChannelLike,
  op: Op,
  ...[args, options]: CollectionOperationArgs<Op> extends void
    ? [args?: undefined, options?: { timeout?: number }]
    : [args: CollectionOperationArgs<Op>, options?: { timeout?: number }]
): Promise<CollectionOperationResult<Op>> {
  const timeout = options?.timeout ?? 5000;
  const body: CollectionRequestBody<Op> = { op, args: args as CollectionOperationArgs<Op> };
  const request: CollectionRequest = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    payload: encodeCollectionMessage(body),
  };
  return new Promise((resolve, reject) => {
    const onResponse = (response: CollectionResponse) => {
      if (response?.id !== request.id) return;
      clearTimeout(timer);
      channel.off(COLLECTION_RESPONSE, onResponse);
      const decoded = decodeCollectionMessage<CollectionResponseBody<Op>>(response.payload);
      if (!decoded || typeof decoded !== 'object') {
        reject(new CollectionRequestError(`Unreadable response from the collection server (${op})`, 'INTERNAL'));
      } else if (decoded.success) {
        resolve(decoded.result);
      } else {
        reject(new CollectionRequestError(decoded.error, decoded.code, decoded.errors));
      }
    };
    const timer = setTimeout(() => {
      channel.off(COLLECTION_RESPONSE, onResponse);
      reject(new CollectionRequestError(`Timed out waiting for the collection server (${op})`, 'TIMEOUT'));
    }, timeout);
    channel.on(COLLECTION_RESPONSE, onResponse);
    channel.emit(COLLECTION_REQUEST, request);
  });
}

/**
 * Calls `listener` with every `CollectionChangeEvent` the server broadcasts, decoded. Returns a function
 * that unsubscribes. Use this instead of listening to `COLLECTION_CHANGED` directly.
 */
export function onCollectionChanged(
  channel: ChannelLike,
  listener: (event: CollectionChangeEvent) => void,
): () => void {
  const handler = (message: CollectionChangedMessage) => {
    const event = decodeCollectionMessage<CollectionChangeEvent>(message);
    if (event && typeof event === 'object') listener(event);
  };
  channel.on(COLLECTION_CHANGED, handler);
  return () => channel.off(COLLECTION_CHANGED, handler);
}

/**
 * Preview → manager: the collection page's menu asks the manager to open a collection or one of its
 * dialogs (they live in the manager, over the whole window). Payload: an encoded `CollectionUiRequest`;
 * send with `requestCollectionUi`, subscribe with `onCollectionUiRequest`.
 */
export const COLLECTION_UI_REQUEST = `${ADDON_ID}/collection-ui-request`;

export type CollectionUiRequest =
  | { action: 'open'; id: string }
  | { action: 'create' }
  | { action: 'rename'; id: string }
  | { action: 'delete'; id: string }
  | { action: 'add-stories'; id: string };

const UI_ACTIONS: readonly CollectionUiRequest['action'][] = ['open', 'create', 'rename', 'delete', 'add-stories'];

export function requestCollectionUi(channel: ChannelLike, request: CollectionUiRequest): void {
  channel.emit(COLLECTION_UI_REQUEST, encodeCollectionMessage(request));
}

/** Calls `listener` with every well-formed `CollectionUiRequest`; returns a function that unsubscribes. */
export function onCollectionUiRequest(
  channel: ChannelLike,
  listener: (request: CollectionUiRequest) => void,
): () => void {
  const handler = (message: string) => {
    const request = decodeCollectionMessage<CollectionUiRequest>(message);
    if (!request || typeof request !== 'object' || !UI_ACTIONS.includes(request.action)) return;
    if (request.action !== 'create' && typeof request.id !== 'string') return;
    listener(request);
  };
  channel.on(COLLECTION_UI_REQUEST, handler);
  return () => channel.off(COLLECTION_UI_REQUEST, handler);
}
