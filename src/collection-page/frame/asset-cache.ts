// Per-preview LRU of compressed public blobs. Decoded images are separate and
// released on retirement. Never keep a document, object URL or bearer credential here.
export class AssetCache {
  private entries = new Map<string, Blob>();
  private pending = new Map<string, Promise<Blob>>();
  private size = 0;
  constructor(readonly limit: number) {}
  get bytes() {
    return this.size;
  }
  remove(key: string) {
    this.size -= this.entries.get(key)?.size ?? 0;
    this.entries.delete(key);
    this.pending.delete(key);
  }
  clear() {
    this.pending.clear();
    this.entries.clear();
    this.size = 0;
  }
  read(key: string, fetcher: () => Promise<Blob>) {
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return Promise.resolve(existing);
    }
    const current = this.pending.get(key);
    if (current) return current;
    const job = fetcher()
      .then((value) => {
        if (this.pending.get(key) !== job) throw Error('superseded');
        if (value.size <= this.limit) {
          while (this.size + value.size > this.limit) this.remove(this.entries.keys().next().value!);
          this.entries.set(key, value);
          this.size += value.size;
        }
        return value;
      })
      .finally(() => {
        if (this.pending.get(key) === job) this.pending.delete(key);
      });
    this.pending.set(key, job);
    return job;
  }
}

// Share the decoded resource (and its stable object URL) across canvases. A
// pinned entry cannot be evicted, including while two mounts briefly overlap.
// In-flight decodes and idle returns all draw from the same pixel budget.
export class DecodedImages {
  private images = new Map<string, { image: HTMLImageElement; bytes: number; users: number }>();
  private used = 0;
  constructor(private readonly limit: number) {}
  reserve(bytes: number) {
    for (const [key, entry] of this.images) {
      if (this.used + bytes <= this.limit) break;
      if (!entry.users) this.remove(key);
    }
    if (this.used + bytes > this.limit) return false;
    this.used += bytes;
    return true;
  }
  discard(bytes: number, url: string) {
    this.used -= bytes;
    if (url) URL.revokeObjectURL(url);
  }
  remove(key: string) {
    const e = this.images.get(key);
    if (!e) return;
    this.images.delete(key);
    this.discard(e.bytes, e.image.src);
  }
  clear() {
    for (const key of this.images.keys()) this.remove(key);
  }
  acquire(key: string) {
    const entry = this.images.get(key);
    if (!entry) return;
    this.images.delete(key);
    this.images.set(key, entry);
    entry.users++;
    return entry.image.src;
  }
  store(key: string, image: HTMLImageElement, bytes: number) {
    const existing = this.acquire(key);
    if (existing) {
      this.discard(bytes, image.src);
      return existing;
    }
    this.images.set(key, { image, bytes, users: 1 });
    return image.src;
  }
  release(key: string) {
    const entry = this.images.get(key);
    if (entry) entry.users--;
  }
}
