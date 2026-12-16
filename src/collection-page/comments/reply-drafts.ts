import type { Thread } from '../../collection-file';

interface ReplyDraft {
  text: string;
  pending?: Promise<void>;
  replyId?: string;
  error?: string;
}

// Match the store's reply ID format on both localhost and plain HTTP review hosts,
// where crypto.randomUUID() may be unavailable.
export function newReplyId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return 'reply-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// One preview document can cycle through many disposable page roots. Keep only occupied
// buffers here. Never persist unsent text to the collection, the manager or browser storage.
const previewDrafts = new Map<string, ReplyDraft>();

export function replyDraftsFor(id?: string, createdAt?: string) {
  // Standalone sidebar stories get their own private buffers.
  const entries = id ? previewDrafts : new Map<string, ReplyDraft>();
  const key = (thread: Thread) => JSON.stringify([id, createdAt, thread.id, thread.createdAt]);
  return {
    get: (thread: Thread) => entries.get(key(thread)),
    set: (thread: Thread, draft: ReplyDraft) => entries.set(key(thread), draft),
    delete: (thread: Thread) => entries.delete(key(thread)),
  };
}
export type ReplyDrafts = ReturnType<typeof replyDraftsFor>;
