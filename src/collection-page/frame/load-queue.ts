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
  prioritize: (priority: LoadPriority, live?: boolean) => void;
  release: () => void;
}

export interface LoadQueue {
  enqueue: (start: () => void, yieldPassive?: () => void) => LoadHandle;
  hold: (ms: number, onSettled?: () => void) => void;
  cancelSettled: (callback: () => void) => void;
  stats: () => { active: number; queued: number };
}

interface Task {
  start: () => void;
  yieldPassive?: () => void;
  state: 'queued' | 'started' | 'released';
  priority: LoadPriority;
}

export function createLoadQueue({
  concurrency = 1,
  batch = false,
  setTimer = (callback, ms) => setTimeout(callback, ms),
  clearTimer = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}: LoadQueueOptions = {}): LoadQueue {
  const active = new Set<Task>();
  const queue: Task[] = [];
  let holdTimer: unknown;
  const settling = new Set<() => void>();
  let pending: unknown;

  function drain() {
    while (active.size < concurrency && queue.length) {
      // FIFO within a priority, including tour leases issued in ring order.
      const next = queue.reduce((a, b) => (rank[a.priority] <= rank[b.priority] ? a : b));
      if (holdTimer !== undefined && next.priority !== 'focus') return;
      queue.splice(queue.indexOf(next), 1);
      next.state = 'started';
      active.add(next);
      next.start();
    }
  }
  const schedule = () => {
    if (!queue.length || active.size >= concurrency) return;
    if (!batch) return drain();
    if (pending === undefined)
      pending = setTimer(() => {
        pending = undefined;
        drain();
      }, 0);
  };
  return {
    enqueue(start, yieldPassive) {
      const task: Task = { start, yieldPassive, state: 'queued', priority: 'visible' };
      queue.push(task);
      schedule();
      return {
        prioritize(priority, live) {
          task.priority = priority;
          if (task.state !== 'queued') return;
          if (live && priority === 'focus' && active.size === concurrency) {
            for (const running of active) {
              if (running.priority !== 'visible' || !running.yieldPassive) continue;
              running.yieldPassive();
              break;
            }
          }
          schedule();
        },
        release() {
          if (task.state === 'released') return;
          if (task.state === 'started') active.delete(task);
          else queue.splice(queue.indexOf(task), 1);
          task.state = 'released';
          schedule();
        },
      };
    },
    hold(ms, onSettled) {
      if (onSettled) settling.add(onSettled);
      if (holdTimer !== undefined) clearTimer(holdTimer);
      holdTimer = setTimer(() => {
        holdTimer = undefined;
        const callbacks = [...settling];
        settling.clear();
        for (const settle of callbacks) settle();
        drain();
      }, ms);
    },
    cancelSettled: (callback) => void settling.delete(callback),
    stats: () => ({ active: active.size, queued: queue.length }),
  };
}

export const storyFrameQueue = createLoadQueue({ batch: true });
