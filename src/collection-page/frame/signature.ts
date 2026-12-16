/** Exact request identity also covers args and all globals. Unknown extras are a miss. */
export function matchingFootprint<R extends { path: string; width: number; height: number; levels: unknown[] }>(
  rows: R[],
  origin: string,
  src: string,
  width: number,
  height?: number,
) {
  const u = new URL(src, origin);
  if (
    u.origin !== origin ||
    u.username ||
    u.password ||
    u.hash ||
    u.pathname !== '/iframe.html' ||
    u.searchParams.get('freeze') !== 'finished' ||
    u.searchParams.get('embed') !== 'true'
  )
    return;
  const matches = rows.filter(
    (r) =>
      Number.isSafeInteger(r.height) &&
      r.height > 0 &&
      r.path === u.pathname + u.search &&
      r.width === width &&
      (height === undefined || height === r.height),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function matchingRender<R extends { path: string; width: number; height: number; levels: unknown[] }>(
  rows: R[],
  origin: string,
  src: string,
  width: number,
  height?: number,
) {
  const row = matchingFootprint(rows, origin, src, width, height);
  return row?.levels.length ? row : undefined;
}
