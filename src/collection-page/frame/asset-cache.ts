// Per-preview LRU of compressed public blobs. Decoded images are separate and
// released on retirement. Never keep a document, object URL or bearer credential here.
export class AssetCache {
  private entries = new Map<string, Blob>();
  private pending = new Map<string, { job: Promise<Blob>; controller: AbortController; readers: number }>();
  private size = 0;
  constructor(readonly limit: number) {}
  peek(key: string) {
    return this.entries.get(key);
  }
  get bytes() {
    return this.size;
  }
  remove(key: string) {
    this.size -= this.entries.get(key)?.size ?? 0;
    this.entries.delete(key);
    this.pending.get(key)?.controller.abort();
    this.pending.delete(key);
  }
  clear() {
    for (const request of this.pending.values()) request.controller.abort();
    this.pending.clear();
    this.entries.clear();
    this.size = 0;
  }
  read(key: string, fetcher: (signal: AbortSignal) => Promise<Blob>, signal?: AbortSignal) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return Promise.resolve(existing);
    }
    const request = this.pending.get(key) ?? this.start(key, fetcher);
    request.readers++;
    if (!signal) return request.job;
    // A second canvas can share an in-flight image. Stop the fetch only
    // when the final owner leaves, before a new reader can join it.
    const leave = () => {
      if (--request.readers === 0 && this.pending.get(key) === request) this.remove(key);
    };
    signal.addEventListener('abort', leave, { once: true });
    return request.job.finally(() => signal.removeEventListener('abort', leave));
  }
  private start(key: string, fetcher: (signal: AbortSignal) => Promise<Blob>) {
    const controller = new AbortController();
    const job = fetcher(controller.signal)
      .then((value) => {
        if (this.pending.get(key)?.job !== job) throw Error('superseded');
        if (value.size <= this.limit) {
          while (this.size + value.size > this.limit) this.remove(this.entries.keys().next().value!);
          this.entries.set(key, value);
          this.size += value.size;
        }
        return value;
      })
      .finally(() => {
        if (this.pending.get(key)?.job === job) this.pending.delete(key);
      });
    const request = { job, controller, readers: 0 };
    this.pending.set(key, request);
    return request;
  }
}

// Share the decoded resource (and its stable object URL) across canvases. A
// pinned entry cannot be evicted, including while two mounts briefly overlap.
// In-flight decodes and idle returns all draw from the same pixel budget.
export class DecodedImages {
  private images = new Map<
    string,
    {
      image: HTMLImageElement;
      bytes: number;
      users: number;
      overview: boolean;
      fallbackFor?: string;
      retired?: boolean;
    }
  >();
  private used = 0;
  constructor(private limit: number) {}
  setLimit(limit: number) {
    this.limit = limit;
  }
  // Optional return covers may use spare space but must never evict a
  // requested tier. A lookup here doesn't pin or promote the source.
  peek(key: string) {
    const entry = this.images.get(key);
    return entry?.retired ? undefined : entry?.image;
  }
  reserve(bytes: number, optional = false) {
    if (optional && this.used + bytes > this.limit) return false;
    if (this.used + bytes > this.limit) {
      // Evict detail levels before the smallest projection of each render.
      // Keep LRU order within each class. A failed reservation must not
      // destroy the only warm overview while current images are pinned.
      let needed = this.used + bytes - this.limit;
      const victims: string[] = [];
      for (const overview of [false, true]) {
        for (const [key, entry] of this.images) {
          if (needed <= 0) break;
          // The compact copy lets a mounted large image release its lease
          // without leaving an empty stage. Keep the pair swappable.
          if (
            !entry.users &&
            entry.overview === overview &&
            !(entry.fallbackFor && this.images.get(entry.fallbackFor)?.users)
          ) {
            victims.push(key);
            needed -= entry.bytes;
          }
        }
      }
      if (needed > 0) return false;
      for (const key of victims) this.remove(key);
    }
    this.used += bytes;
    return true;
  }
  discard(bytes: number, url: string) {
    this.used -= bytes;
    if (url) URL.revokeObjectURL(url);
  }
  remove(key: string, keepDisplayed = false) {
    const e = this.images.get(key);
    if (!e) return;
    // Refuse every new reader immediately. A retiring CSS layer still
    // counts against the budget until its final display lease ends.
    if (keepDisplayed && e.users) {
      e.retired = true;
      return;
    }
    this.images.delete(key);
    this.discard(e.bytes, e.image.src);
  }
  clear() {
    for (const key of this.images.keys()) this.remove(key);
  }
  evictUnused(key: string) {
    const entry = this.images.get(key);
    if (entry && entry.users === 0) this.remove(key);
  }
  acquire(key: string) {
    const entry = this.images.get(key);
    if (!entry || entry.retired) return;
    this.images.delete(key);
    this.images.set(key, entry);
    entry.users++;
    return entry.image.src;
  }
  store(key: string, image: HTMLImageElement, bytes: number, overview = false, fallbackFor?: string) {
    const existing = this.acquire(key);
    if (existing) {
      this.discard(bytes, image.src);
      return existing;
    }
    this.images.set(key, { image, bytes, users: 1, overview, fallbackFor });
    return image.src;
  }
  release(key: string) {
    const entry = this.images.get(key);
    if (entry && --entry.users === 0 && entry.retired) this.remove(key);
  }
}
