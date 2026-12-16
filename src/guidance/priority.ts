import type { TourStop } from './target';

// Outward from the displayed stop. One off-canvas collection slot and
// five total frame leases, including the current one. Never wrap the route.
export function priority(stops: TourStop[], index: number, resolved: (id: string) => boolean | undefined) {
  const origin = stops[index]?.collectionId;
  const result: TourStop[] = [];
  const known = new Set<string>();
  let remote = false;
  const open = stops.filter((s, i) => i === index || !resolved(s.pinId));
  const center = open.indexOf(stops[index]!);
  for (let delta = 0; delta < open.length && result.length < 5; delta++) {
    for (const at of delta ? [center + delta, center - delta] : [center]) {
      const s = open[at];
      if (!s || result.length === 5) continue;
      const key = JSON.stringify([s.collectionId, s.itemId]);
      if (known.has(key)) continue;
      if (s.collectionId !== origin) {
        if (remote) continue;
        remote = true;
      }
      known.add(key);
      result.push(s);
    }
  }
  return result;
}
