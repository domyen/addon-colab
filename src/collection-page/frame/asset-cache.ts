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
