/** Exact request identity also covers args and all globals. Unknown extras are a miss. */
export function matchingRender<R extends { path: string; width: number; height: number; levels: unknown[] }>(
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
      r.levels.length &&
      r.path === u.pathname + u.search &&
      r.width === width &&
      (height === undefined || height === r.height),
  );
  return matches.length === 1 ? matches[0] : undefined;
}
