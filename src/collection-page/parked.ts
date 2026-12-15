/** The preview has one keyboard and selection owner, including across addon module reloads. */
import { useSyncExternalStore } from 'react';

const KEY = Symbol.for('storybook-addon-colab/collection-parked-state');
interface ParkedState {
  key?: string;
  parked: boolean;
  shown: Set<() => void>;
  changed: Set<() => void>;
}
type Store = { [KEY]?: ParkedState };

function state(): ParkedState {
  const store = globalThis as Store;
  return (store[KEY] ??= { parked: false, shown: new Set(), changed: new Set() });
}

/** Event handlers check synchronously, even during React's commit. */
export function isCollectionParked(key?: string): boolean {
  const current = state();
  return current.parked || (key !== undefined && current.key !== undefined && key !== current.key);
}

export function setCollectionParked(parked: boolean, { key, notify = true }: { key?: string; notify?: boolean } = {}) {
  const current = state();
  if (current.parked === parked && current.key === key) return;
  current.parked = parked;
  current.key = key;
  for (const listener of [...current.changed]) listener();
  if (notify && !parked) for (const listener of [...current.shown]) listener();
}

function subscribe(listener: () => void) {
  const { changed } = state();
  changed.add(listener);
  return () => changed.delete(listener);
}

export function useParked(key: string) {
  return useSyncExternalStore(
    subscribe,
    () => isCollectionParked(key),
    () => false,
  );
}

export function onCollectionShown(listener: () => void): () => void {
  const { shown } = state();
  shown.add(listener);
  return () => shown.delete(listener);
}
