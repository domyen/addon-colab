/** One shared boot slot. A frame releases it after React commits readiness,
 * cancellation or error (including StoryFrame's own load timeout). A wall-clock
 * deadline in this queue would start a second document while the first boots. */
interface LoadQueueOptions {
  concurrency?: number;
  /** Batch passive mounts so selection and visibility can settle first. */
  batch?: boolean;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export type LoadPriority = 'focus' | 'adjacent' | 'zoom' | 'visible';
const rank = { focus: 0, adjacent: 1, zoom: 2, visible: 3 };

export interface LoadHandle {
  prioritize: (priority: LoadPriority) => void;
  release: () => void;
}

export interface LoadQueue {
  enqueue: (start: () => void) => LoadHandle;
  hold: (ms: number) => void;
  stats: () => { active: number; queued: number };
}

interface Task {
  start: () => void;
  state: 'queued' | 'started' | 'released';
  priority: LoadPriority;
}

export function createLoadQueue({
  concurrency = 1,
  batch = false,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}: LoadQueueOptions = {}): LoadQueue {
  let active = 0;
  const queue: Task[] = [];
  let holdTimer: unknown;
  let pending: unknown;

  function drain() {
    while (active < concurrency && queue.length) {
      // FIFO within a priority, including tour leases issued in ring order.
      const next = queue.reduce((a, b) => (rank[a.priority] <= rank[b.priority] ? a : b));
      if (holdTimer !== undefined && next.priority !== 'focus') return;
      queue.splice(queue.indexOf(next), 1);
      next.state = 'started';
      active++;
      next.start();
    }
  }
  const schedule = () => {
    if (!queue.length || active >= concurrency) return;
    if (!batch) return drain();
    if (pending === undefined)
      pending = setTimer(() => {
        pending = undefined;
        drain();
      }, 0);
  };
  return {
    enqueue(start) {
      const task: Task = { start, state: 'queued', priority: 'visible' };
      queue.push(task);
      schedule();
      return {
        prioritize(priority) {
          if (task.state !== 'queued') return;
          task.priority = priority;
          schedule();
        },
        release() {
          if (task.state === 'released') return;
          if (task.state === 'started') active--;
          else queue.splice(queue.indexOf(task), 1);
          task.state = 'released';
          schedule();
        },
      };
    },
    hold(ms) {
      if (holdTimer !== undefined) clearTimer(holdTimer);
      holdTimer = setTimer(() => {
        holdTimer = undefined;
        drain();
      }, ms);
    },
    stats: () => ({ active: active, queued: queue.length }),
  };
}

export const storyFrameQueue = createLoadQueue({ batch: true });
