/**
 * Boots story frames a few at a time, so a page with many frames does not start every Storybook
 * preview at once. Mirrors the load queue of Storybook 11's review page (`previewScheduler.ts`):
 * a task waits in the queue until a slot is free, then holds the slot until it is released (its story
 * has rendered, failed, or the frame left the viewport) or a deadline passes, whichever comes first.
 */

interface LoadQueueOptions {
  /** Frames booting at the same time. */
  concurrency?: number;
  /** A started task gives its slot back after this long even if it never settles (ms). */
  settleTimeout?: number;
  /** For tests. */
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export interface LoadHandle {
  /** Starts the task now if it is still queued, even when every slot is taken. */
  forceStart: () => void;
  /** Prefetch uses the next available slot, respecting pan holds and concurrency. */
  prioritize?: () => void;
  /** Gives the slot back (or leaves the queue). Safe to call more than once. */
  release: () => void;
}

export interface LoadQueue {
  /** Queues `start`; it runs (synchronously, if a slot is free) once the task gets a slot. */
  enqueue: (start: () => void) => LoadHandle;
  /**
   * Starts nothing new for the next `ms` (each call restarts the wait), then catches up. Called while
   * the page scrolls: booting a story runs on the page's main thread (the frames are same-origin),
   * so loads wait until scrolling pauses and the scroll stays smooth. Running loads are not touched.
   */
  hold: (ms: number) => void;
  /** Counts, for tests and debugging. */
  stats: () => { active: number; queued: number };
}

const DEFAULT_CONCURRENCY = 3;
const DEFAULT_SETTLE_TIMEOUT = 1500;

interface Task {
  start: () => void;
  state: 'queued' | 'started' | 'released';
  deadline?: unknown;
}

export function createLoadQueue({
  concurrency = DEFAULT_CONCURRENCY,
  settleTimeout = DEFAULT_SETTLE_TIMEOUT,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}: LoadQueueOptions = {}): LoadQueue {
  let active = 0;
  const queue: Task[] = [];
  /** Set while `hold` is in effect: the timer that ends it. */
  let holdTimer: unknown;

  const startTask = (task: Task) => {
    task.state = 'started';
    active += 1;
    task.deadline = setTimer(() => release(task), settleTimeout);
    task.start();
  };

  const drain = () => {
    if (holdTimer !== undefined) return;
    while (active < concurrency && queue.length > 0) startTask(queue.shift()!);
  };

  const release = (task: Task) => {
    if (task.state === 'released') return;
    if (task.state === 'started') {
      clearTimer(task.deadline);
      active -= 1;
    } else {
      queue.splice(queue.indexOf(task), 1);
    }
    task.state = 'released';
    drain();
  };

  return {
    enqueue(start) {
      const task: Task = { start, state: 'queued' };
      queue.push(task);
      drain();
      return {
        prioritize: () => {
          if (task.state !== 'queued') return;
          queue.splice(queue.indexOf(task), 1);
          queue.unshift(task);
          drain();
        },
        forceStart: () => {
          if (task.state !== 'queued') return;
          queue.splice(queue.indexOf(task), 1);
          startTask(task);
        },
        release: () => release(task),
      };
    },
    hold(ms) {
      if (holdTimer !== undefined) clearTimer(holdTimer);
      holdTimer = setTimer(() => {
        holdTimer = undefined;
        drain();
      }, ms);
    },
    stats: () => ({ active, queued: queue.length }),
  };
}

/** The queue every story frame on the page shares. */
export const storyFrameQueue = createLoadQueue();
