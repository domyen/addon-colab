import { z } from 'zod';
import { isBareTarget, isCollectionId } from '../collection-file';
import { collectionStoryId, INVALID_COLLECTION_TAG, isCollectionEntry } from '../collection-entry';
import type { CollectionStore } from '../server/collection-store';
import type { IndexEntry } from '../server/mcp/format';

const key = z
  .string()
  .max(250)
  .regex(/^[\w-]+$/);
const anchor = z.union([
  z.tuple([
    z.literal('heading'),
    z
      .string()
      .min(1)
      .max(160)
      .refine((s) => !!s.trim() && !/\p{Cc}/u.test(s)),
  ]),
  z.tuple([
    z.literal('id'),
    z
      .string()
      .max(100)
      .regex(/^[A-Za-z][\w-]*$/),
  ]),
]);

export type TourStop = { collectionId?: string; pinId: string; itemId: string; storyId: string };
export type Tour = {
  action: 'show' | 'next' | 'previous' | 'end';
  session?: string;
  from?: string;
  resolved?: string[];
  pinId?: string;
  stops: TourStop[];
  transfer?: { source: string; destination: string };
};
export type GuideTarget = {
  tour?: Tour;
  draft?: string;
  storyId: string;
  collectionId?: string;
  frame?: { itemId: string; storyId: string; width: number };
  anchor?: z.infer<typeof anchor>;
};

export async function resolveGuide(
  args: unknown,
  index: Record<string, IndexEntry>,
  store: Pick<CollectionStore, 'get'>,
): Promise<GuideTarget> {
  // Only a foreground session may declare a second collection. Recheck both
  // files on every turn so missing pins fail and resolved ones can be skipped.
  if (Array.isArray(args) && args[0] === 'route') {
    const [, first, action, a, pin, session, from, second, b] = z
      .tuple([
        z.literal('route'),
        key,
        z.enum(['show', 'next', 'previous', 'end']),
        z.string(),
        z.string(),
        z.string().uuid(),
        z.string(),
        key,
        z.string(),
      ])
      .parse(args);
    if (first === second || a.length + b.length > 650) throw Error('Invalid route');
    const sections = await Promise.all(
      [
        [first, a],
        [second, b],
      ].map(([cid, list]) => resolveGuide(['tour', cid, 'next', list, ''], index, store)),
    );
    const stops = sections.flatMap((section) =>
      section.tour!.stops.map((s) => ({ ...s, collectionId: section.collectionId! })),
    );
    const resolved = sections.flatMap((section) => section.tour!.resolved ?? []);
    const ids = stops.map((s) => s.pinId);
    if (stops.length > 20 || new Set(ids).size !== ids.length) throw Error('Invalid route');
    const source = ids.indexOf(from);
    if (action === 'show' ? !pin || from : pin || source < 0) throw Error('Invalid cursor');
    let at = action === 'show' ? ids.indexOf(pin) : source;
    if (action === 'next' || action === 'previous') {
      const direction = action === 'next' ? 1 : -1;
      do {
        at += direction;
      } while (stops[at] && resolved.includes(ids[at]!));
    }
    const dest = stops[at];
    if (!dest || (action !== 'end' && resolved.includes(dest.pinId))) throw Error('Invalid stop');
    const origin = stops[source]?.collectionId;
    const collectionId = dest.collectionId;
    return {
      storyId: collectionStoryId(collectionId),
      collectionId,
      tour: {
        session,
        action,
        from,
        pinId: pin || undefined,
        stops,
        resolved,
        ...(origin && origin !== collectionId ? { transfer: { source: origin, destination: dest.pinId } } : {}),
      },
    };
  }
  const [kind, id, ...rest] = z.array(z.string()).max(7).parse(args);
  function check(storyId: string, collection: boolean) {
    const entry = index[storyId];
    if (
      !Object.hasOwn(index, storyId) ||
      entry?.type !== 'story' ||
      isCollectionEntry(entry) !== collection ||
      entry.tags?.includes(INVALID_COLLECTION_TAG)
    )
      throw Error('Unknown entry');
  }
  if (kind === 'story') {
    const storyId = key.parse(id);
    check(storyId, false);
    return { storyId, anchor: rest.length ? anchor.parse(rest) : undefined };
  }
  if (!kind || !['collection', 'tour', 'draft'].includes(kind) || !id || !isCollectionId(id))
    throw Error('Invalid collection');
  const storyId = collectionStoryId(id);
  check(storyId, true);
  const target: GuideTarget = { storyId, collectionId: id };
  if (kind === 'tour') {
    const [action, list, pinId, session, from] = z
      .union([
        z.tuple([z.enum(['show', 'next', 'previous']), z.string().max(650), z.string().max(100)]),
        z.tuple([
          z.enum(['show', 'next', 'previous', 'end']),
          z.string().max(650),
          z.string().max(100),
          z.string().uuid(),
          z.string().max(100),
        ]),
      ])
      .parse(rest);
    const ids = z.array(key.max(100)).min(1).max(20).parse(list.split(','));
    if (new Set(ids).size !== ids.length || (action === 'show' ? !ids.includes(pinId) : !!pinId))
      throw Error('Invalid order');
    if (session && (action === 'show' ? !!from : !from || !ids.includes(from))) throw Error('Invalid cursor');
    const resolved: string[] = [];
    const file = await store.get({ id });
    const stops = ids.map((stopId) => {
      const matches = file.threads.filter((t) => t.id === stopId);
      const thread = matches[0];
      if (matches.length !== 1 || !thread || thread.anchor.type !== 'element') throw Error('Invalid stop');
      if (thread.status === 'resolved') {
        if (thread.id === pinId) throw Error('Resolved stop');
        resolved.push(thread.id);
      }
      const { itemId, target } = thread.anchor;
      if (thread.status === 'open' && isBareTarget(target)) throw Error('Unverified target');
      const frames = file.items.filter((i) => i.id === itemId);
      if (frames.length !== 1 || frames[0]?.storyId !== target.storyId) throw Error('Invalid frame');
      check(target.storyId, false);
      return { pinId: stopId, itemId, storyId: target.storyId };
    });
    return {
      ...target,
      tour: {
        action,
        stops,
        pinId: pinId || undefined,
        ...(resolved.length ? { resolved } : {}),
        ...(session ? { session, from } : {}),
      },
    };
  }
  if (kind === 'draft') {
    if (rest.length !== 5) throw Error('Incomplete draft');
    target.draft = z
      .string()
      .trim()
      .min(1)
      .max(180)
      .refine((s) => !/[\p{Cc}]/u.test(s))
      .parse(rest.pop());
  }
  if (!rest.length) return target;
  const [itemId, width] = z.tuple([key, z.string().regex(/^[1-9]\d{1,4}$/)]).parse(rest.slice(0, 2));
  const items = (await store.get({ id })).items.filter((item) => item.id === itemId);
  const item = items[0];
  if (!item || items.length !== 1) throw Error('Unknown item');
  check(item.storyId, false);
  return {
    ...target,
    frame: { itemId, storyId: item.storyId, width: Number(width) },
    anchor: anchor.parse(rest.slice(2)),
  };
}
