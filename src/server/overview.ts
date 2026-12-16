// No browser-supplied URLs, files or capture arguments. Each key selects a single
// projection of a public, project-approved frozen story. No disk or HTTP cache.
import { createHash, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Options } from 'storybook/internal/types';
import type { DevServerApp } from './mcp/dev-server';
import { storyFrameUrl } from '../collection-page/frame/frame-url';

export type Projection = { zoom: number; dx: number; dy: number; bucket?: number };
export type OverviewFrame = {
  storyId: string;
  width: number;
  height: number;
  viewport?: string;
  globals?: string;
  revision: string;
  dependencies: string[];
  levels: Projection[];
};
export interface OverviewProvider {
  agent: string;
  motion: boolean;
  dpr: number;
  scheme: 'dark' | 'light';
  frames: OverviewFrame[];
  capture(input: {
    url: string;
    width: number;
    height: number;
    level: Projection;
    cols: number;
    rows: number;
    key: string;
    signal: AbortSignal;
  }): Promise<Uint8Array | undefined>;
}

type Settings = Pick<Options, 'configType' | 'host' | 'port'> & { overview?: OverviewProvider };
export function enabled(o: Settings) {
  return (
    process.env.COLAB_OVERVIEW === '1' &&
    o.configType === 'DEVELOPMENT' &&
    o.host === '127.0.0.1' &&
    Number.isInteger(Number(o.port)) &&
    Number(o.port) > 0 &&
    Number(o.port) <= 65535 &&
    typeof o.overview?.capture === 'function'
  );
}
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const positive = (x: number) => Number.isSafeInteger(x) && x > 0;
export function projection(width: number, height: number, dpr: number, { zoom, dx, dy, bucket }: Projection) {
  if (
    !positive(width) ||
    !positive(height) ||
    !(dpr > 0 && dpr <= 4 && zoom > 0 && zoom <= 1 && dx >= 0 && dx < 1 && dy >= 0 && dy < 1)
  )
    return;
  const projected = Math.ceil(width * dpr * zoom + dx);
  const cols = bucket ?? projected,
    rows = Math.ceil(height * dpr * zoom + dy);
  if (
    !positive(cols) ||
    cols < projected ||
    cols > projected * 2 ||
    cols > 1024 ||
    rows > 8192 ||
    cols * rows > 4 * 1024 * 1024
  )
    return;
  return { cols, rows, zoom, dx, dy, bucket: cols };
}

const budget = 8 * 1024 * 1024;
export function createOverview(
  provider: OverviewProvider,
  origin: string,
  root: string,
  changed: (keys: Record<string, string>) => void,
) {
  const { agent, motion, scheme, dpr, frames } = provider;
  if (!agent || !frames.length || frames.length > 128) throw Error('Invalid overview configuration');
  const sig = hash([root, origin, agent, dpr, motion, scheme, randomUUID()]);
  const entries = frames.map(({ storyId, width, height, globals, viewport, levels, dependencies, revision }) => {
    if (!revision || !dependencies.length || !levels.length || levels.length > 8 || !/^[\w-]+--[\w-]+$/.test(storyId))
      throw Error('Invalid overview frame');
    const files = new Set(
      dependencies.map((name) => {
        const file = resolve(root, name);
        if (!file.startsWith(root + sep) || realpathSync(file) !== file)
          throw Error('Overview inputs must be local project files');
        return file;
      }),
    );
    const path = '/' + storyFrameUrl(storyId, { viewport, globals });
    const projections = levels
      .map((level) => {
        const size = projection(width, height, dpr, level);
        if (!size) throw Error('Invalid projection');
        return { ...size, key: hash([sig, path, width, height, revision, size]) + '.png' };
      })
      .sort((a, b) => b.zoom - a.zoom);
    return { files, row: { path, width, height, levels: projections } };
  });
  const cache = new Map<string, Buffer>();
  let bytes = 0,
    serial = 0,
    closed = false;
  let busy: { key: string; job: Promise<Buffer | undefined>; abort: AbortController } | undefined;
  const active = (key: string) => entries.find(({ row }) => row.levels.some((l) => l.key === key));
  function invalidate(file?: string) {
    if (closed) return;
    const affected = file ? entries.filter((e) => e.files.has(resolve(root, file))) : [];
    const retired: Record<string, string> = {};
    for (const { row } of affected.length ? affected : entries)
      for (const l of row.levels) {
        const old = l.key;
        bytes -= cache.get(old)?.length ?? 0;
        cache.delete(old);
        l.key = hash([old, ++serial]) + '.png';
        retired[old] = l.key;
        if (busy?.key === old) busy.abort.abort();
      }
    changed(retired);
  }
  async function read(key: string): Promise<Buffer | undefined> {
    if (closed) return;
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const row = active(key)?.row,
      level = row?.levels.find((l) => l.key === key);
    if (!row || !level) return;
    // One browser operation at a time. A provider that ignores abort retains
    // its slot until settlement. An obsolete completion cannot refill the cache.
    if (busy) {
      if (busy.key === key) return busy.job;
      await busy.job;
      return read(key);
    }
    const { width, height, path } = row;
    const { cols, rows, zoom, dx, dy } = level;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 8000);
    const job = Promise.resolve()
      .then(() =>
        provider.capture({
          url: origin + path,
          width,
          height,
          level: { zoom, dx, dy, bucket: cols },
          cols,
          rows,
          key,
          signal: abort.signal,
        }),
      )
      .then((data) => {
        if (!data || closed || abort.signal.aborted || !active(key) || data.byteLength > budget || data.byteLength < 33)
          return;
        const png = Buffer.from(data);
        if (
          png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
          png.toString('ascii', 12, 16) !== 'IHDR' ||
          png.readUInt32BE(16) !== cols ||
          png.readUInt32BE(20) !== rows
        )
          return;
        while (bytes + png.length > budget) {
          const oldest = cache.keys().next().value!;
          bytes -= cache.get(oldest)!.length;
          cache.delete(oldest);
        }
        cache.set(key, png);
        bytes += png.length;
        return png;
      })
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        busy = undefined;
      });
    busy = { key, job, abort };
    return job;
  }
  return {
    sig,
    read,
    invalidate,
    manifest: () => Buffer.from(JSON.stringify({ sig, agent, motion, dpr, scheme, rows: entries.map((e) => e.row) })),
    close() {
      closed = true;
      busy?.abort.abort();
      cache.clear();
    },
  };
}

const route = '/__colab_fit';
export function registerOverview(app: DevServerApp, o: Settings, changed: (keys: Record<string, string>) => void) {
  if (!enabled(o) || !app.server || !o.overview) return;
  const host = '127.0.0.1:' + o.port,
    origin = 'http://' + host;
  const service = createOverview(o.overview, origin, realpathSync(process.cwd()), changed);
  app.server.once('close', service.close);
  let waiting = 0;
  app.all(route, async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const r = req.headers,
      key = r['x-colab-fit'];
    if (
      req.url !== route ||
      req.method !== 'POST' ||
      r.host !== host ||
      r.origin !== origin ||
      r['sec-fetch-site'] !== 'same-origin' ||
      r['sec-fetch-dest'] !== 'empty' ||
      r.cookie ||
      r.authorization ||
      typeof key !== 'string' ||
      waiting >= 8
    ) {
      res.statusCode = 404;
      res.end();
      return;
    }
    waiting++;
    try {
      const manifest = key === 'manifest';
      const body = manifest
        ? service.manifest()
        : r['x-colab-revision'] === service.sig
          ? await service.read(key)
          : undefined;
      if (!body) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader('Content-Type', manifest ? 'application/json' : 'image/png');
      res.end(body);
    } finally {
      waiting--;
    }
  });
  return service;
}
