import { expect, it } from 'vitest';
import { priority } from './priority';
const make = (collectionId: string, itemId: string) => ({ collectionId, itemId, storyId: 'demo--base', pinId: itemId });
const stops = 'abcdefg'.split('').map((id) => make('first', id));
it('orders by open-stop distance, forward first, and budgets five including the current document', () => {
  expect(priority(stops, 3, () => false).map((s) => s.pinId)).toEqual(['d', 'e', 'c', 'f', 'b']);
  expect(priority(stops, 3, (id) => id === 'e').map((s) => s.pinId)).toEqual(['d', 'f', 'c', 'g', 'b']);
});
it('reserves only the nearest other collection item, deduplicates frames and never wraps', () => {
  const route = [
    ...stops.slice(0, 3),
    { ...make('first', 'c'), pinId: 'other' },
    make('second', 'd'),
    make('second', 'e'),
  ];
  expect(priority(route, 2, () => false).map((s) => s.itemId)).toEqual(['c', 'b', 'd', 'a']);
  expect(priority(route, 5, () => false).map((s) => s.itemId)).toEqual(['e', 'd', 'c']);
});
