// No browser-supplied URLs, files or capture arguments. Each key selects a single
// projection of a public, project-approved frozen story. No disk or HTTP cache.
import { createHash, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import type { Options } from 'storybook/internal/types';
import type { DevServerApp } from './mcp/dev-server';
import { storyFrameUrl } from '../collection-page/frame/frame-url';

export type BandStrip = { y: number; height: number; cropY: number; rows: number; cols: number };
export type Projection = { zoom: number; dx: number; dy: number; bucket?: number };
export type OverviewFrame = {
  storyId: string;
  width: number;
  height: number;
  viewport?: string;
  globals?: string;
  revision: string;
  dependencies: string[];
  /** Empty for an exact CSS measurement with no approved pixels. */
  levels: Projection[];
  /** Optional native projection served only as bounded, overlapping strips. */
  band?: Projection;
  /** A separately approved native crop starting at the top of a tall page. */
  topDetail?: Projection & { rows: number };
};
export interface OverviewProvider {
  agent: string;
  motion: boolean;
  dpr: number;
  scheme: 'dark' | 'light';
  frames: OverviewFrame[];
  /** Explicit 96 MiB decoded budget for this trusted, development-only local profile. */
  largeDecodedCache?: true;
  /** Explicit opt-in to 160 MiB for bounded top-of-page captures. */
  regionalDetail?: true;
  /** Independently approved captures for the opposite OS color preference. */
  alternateScheme?: OverviewProvider;
  capture(input: Capture): Promise<Uint8Array | undefined>;
  captureStrip?(input: Capture & { strip: BandStrip }): Promise<Uint8Array | undefined>;
}
type Capture = {
  url: string;
  width: number;
  height: number;
  level: Projection;
  cols: number;
  rows: number;
  key: string;
  signal: AbortSignal;
};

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

// This is one actual raster, not a full-page capture with relaxed limits.
// The rest of the document still requires a full level or the real story.
function topProjection(width: number, height: number, dpr: number, crop: NonNullable<OverviewFrame['topDetail']>) {
  const { zoom, dx, dy, rows } = crop;
  const cols = Math.ceil(width * dpr * zoom + dx);
  if (
    !(dpr > 0 && dpr <= 4 && zoom > 0 && zoom <= 1 && dx >= 0 && dx < 1 && dy >= 0 && dy < 1) ||
    !positive(cols) ||
    cols > 1280 ||
    (crop.bucket !== undefined && crop.bucket !== cols) ||
    !positive(rows) ||
    rows > 2560 ||
    rows >= Math.ceil(height * dpr * zoom + dy)
  )
    return;
  return { zoom, dx, dy, cols, rows, bucket: cols };
}

const budget = 8 * 1024 * 1024;
const stripHeight = 512;
const stripGuard = 2;
const maxStrips = 128;
function nativeStrips(cols: number, rows: number): BandStrip[] {
  return Array.from({ length: Math.ceil(rows / stripHeight) }, (_, i) => {
    const y = i * stripHeight;
    const height = Math.min(rows - y, stripHeight);
    const cropY = Math.max(0, y - stripGuard);
    return { y, height, cropY, cols, rows: Math.min(rows, y + height + stripGuard) - cropY };
  });
}
export function createOverview(
  provider: OverviewProvider,
  origin: string,
  root: string,
  changed: (keys: Record<string, string>, reason?: 'style') => void,
) {
  const { agent, motion, scheme, dpr, frames } = provider;
  if (!agent || !frames.length || frames.length > 128) throw Error('Invalid overview configuration');
  const sig = hash([root, origin, agent, dpr, motion, scheme, randomUUID()]);
  let stripCount = 0;
  const entries = frames.map((frame) => {
    const { storyId, width, height, globals, viewport, levels, band, topDetail, dependencies, revision } = frame;
    if (
      !revision ||
      !dependencies.length ||
      !positive(width) ||
      !positive(height) ||
      width > 1_000_000 ||
      height > 1_000_000 ||
      levels.length > 8 ||
      !/^[\w-]+--[\w-]+$/.test(storyId)
    )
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
    const footprint = levels.length ? undefined : hash([sig, path, width, height, revision]);
    const bandSize = band && projection(width, height, dpr, band);
    if (
      band &&
      (!bandSize ||
        !projections.length ||
        !provider.captureStrip ||
        bandSize.zoom <= projections[0]!.zoom ||
        bandSize.rows <= stripHeight)
    )
      throw Error('Invalid banded projection');
    const strips =
      bandSize &&
      nativeStrips(bandSize.cols, bandSize.rows).map((rect) => ({
        ...rect,
        key: hash([sig, path, width, height, revision, bandSize, rect]) + '.png',
      }));
    const top = topDetail && topProjection(width, height, dpr, topDetail);
    if (
      topDetail &&
      (!top ||
        !provider.captureStrip ||
        !provider.largeDecodedCache ||
        !provider.regionalDetail ||
        !projections.length ||
        top.zoom <= (bandSize ?? projections[0]!).zoom)
    )
      throw Error('Invalid top detail');
    const crop = top && {
      ...top,
      strips: [
        {
          y: 0,
          cropY: 0,
          height: top.rows,
          cols: top.cols,
          rows: top.rows,
          key: hash([sig, path, width, height, revision, 'top', top]) + '.png',
        },
      ],
    };
    stripCount += (strips?.length ?? 0) + (crop ? 1 : 0);
    if (stripCount > maxStrips) throw Error('Too many native overview strips');
    return {
      files,
      row: {
        path,
        width,
        height,
        levels: projections,
        footprint,
        ...(crop ? { topDetail: crop } : {}),
        ...(bandSize && strips ? { band: { ...bandSize, strips } } : {}),
      },
    };
  });
  const cache = new Map<string, Buffer>();
  let bytes = 0,
    serial = 0,
    closed = false;
  let busy: { key: string; job: Promise<Buffer | undefined>; abort: AbortController } | undefined;
  function active(key: string) {
    for (const { row } of entries) {
      const level = row.levels.find((l) => l.key === key);
      if (level) return { row, level, strip: undefined };
      for (const band of [row.band, row.topDetail]) {
        const strip = band?.strips.find((s) => s.key === key);
        if (strip && band) return { row, level: band, strip };
      }
    }
  }
  function invalidate(file?: string) {
    if (closed) return;
    const affected = file ? entries.filter((e) => e.files.has(resolve(root, file))) : [];
    const retired: Record<string, string> = {};
    for (const { row } of affected.length ? affected : entries) {
      // A measurement without pixels cannot be regenerated by capture.
      // Drop it until a new project preflight supplies the correct height.
      if (row.footprint) {
        retired[row.footprint] = '';
        row.footprint = undefined;
      }
      for (const l of [...row.levels, ...(row.band?.strips ?? []), ...(row.topDetail?.strips ?? [])]) {
        const old = l.key;
        bytes -= cache.get(old)?.length ?? 0;
        cache.delete(old);
        l.key = hash([old, ++serial]) + '.png';
        retired[old] = l.key;
        if (busy?.key === old) busy.abort.abort();
      }
    }
    // Only a known stylesheet edit can retain an already presented
    // layer as visibly superseded. Unknown changes clear it immediately.
    if (affected.length && file?.endsWith('.css')) changed(retired, 'style');
    else changed(retired);
  }
  async function read(key: string): Promise<Buffer | undefined> {
    if (closed) return;
    const hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const entry = active(key);
    if (!entry) return;
    const { row, level, strip } = entry;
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
      .then(() => {
        const input = {
          url: origin + path,
          width,
          height,
          level: { zoom, dx, dy, bucket: cols },
          cols,
          rows,
          key,
          signal: abort.signal,
        };
        if (!strip) return provider.capture(input);
        const { y, height: visibleHeight, cropY, rows: stripRows } = strip;
        return provider.captureStrip?.({ ...input, strip: { y, height: visibleHeight, cropY, rows: stripRows, cols } });
      })
      .then((data) => {
        if (!data || closed || abort.signal.aborted || !active(key) || data.byteLength > budget || data.byteLength < 33)
          return;
        const png = Buffer.from(data);
        if (
          png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
          png.toString('ascii', 12, 16) !== 'IHDR' ||
          png.readUInt32BE(16) !== cols ||
          png.readUInt32BE(20) !== (strip?.rows ?? rows)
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
    manifest: () =>
      Buffer.from(
        JSON.stringify({
          sig,
          agent,
          motion,
          dpr,
          scheme,
          ...(provider.largeDecodedCache === true ? { largeDecodedCache: true } : {}),
          ...(provider.regionalDetail === true && entries.some((e) => e.row.topDetail) ? { regionalDetail: true } : {}),
          rows: entries.map((e) => e.row).filter((row) => row.levels.length || row.footprint),
        }),
      ),
    close() {
      closed = true;
      busy?.abort.abort();
      cache.clear();
    },
  };
}

const route = '/__colab_fit';
export function registerOverview(
  app: DevServerApp,
  o: Settings,
  changed: (keys: Record<string, string>, reason?: 'style') => void,
) {
  if (!enabled(o) || !app.server || !o.overview) return;
  const host = '127.0.0.1:' + o.port,
    origin = 'http://' + host;
  const primary = o.overview,
    other = primary.alternateScheme;
  if (
    other &&
    (other.scheme === primary.scheme ||
      other.agent !== primary.agent ||
      other.dpr !== primary.dpr ||
      other.motion !== primary.motion ||
      other.alternateScheme ||
      typeof other.capture !== 'function')
  )
    throw Error('Invalid alternate color profile');
  const root = realpathSync(process.cwd());
  const service = createOverview(primary, origin, root, changed);
  const alternate = other && createOverview(other, origin, root, changed);
  if (alternate) app.server.once('close', alternate.close);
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
      const selected = alternate && r['x-colab-scheme'] === other?.scheme ? alternate : service;
      const manifest = key === 'manifest';
      const body = manifest
        ? selected.manifest()
        : r['x-colab-revision'] === selected.sig
          ? await selected.read(key)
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
  return {
    ...service,
    invalidate(file?: string) {
      service.invalidate(file);
      alternate?.invalidate(file);
    },
    close() {
      service.close();
      alternate?.close();
    },
  };
}
