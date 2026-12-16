// The queue owns issuance only. In particular a browser decode that already
// started keeps its slot (and byte reservation) until its promise settles.
export class PassiveWork {
  private running = 0;
  private pending = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private readonly parallel = 3,
    private readonly limit = 32,
  ) {}
  hold(reconcile: () => void, ms = 125) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // Reconcile against the final camera before releasing stale requests.
      try {
        reconcile();
      } finally {
        this.timer = undefined;
        this.pump();
      }
    }, ms);
  }
  run<T>(signal: AbortSignal, start: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      if (signal.aborted || this.pending.size >= this.limit) {
        reject(Error('retired or full'));
        return;
      }
      const cancel = () => {
        this.pending.delete(begin);
        reject(Error('retired'));
      };
      const begin = async () => {
        this.pending.delete(begin);
        signal.removeEventListener('abort', cancel);
        this.running++;
        try {
          resolve(await start());
        } catch (error) {
          reject(error);
        } finally {
          this.running--;
          this.pump();
        }
      };
      signal.addEventListener('abort', cancel, { once: true });
      this.pending.add(begin);
      this.pump();
    });
  }
  private pump() {
    while (this.timer === undefined && this.running < this.parallel && this.pending.size)
      this.pending.values().next().value!();
  }
}
