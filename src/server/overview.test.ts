import { realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { afterEach, expect, it, vi } from 'vitest';
import { createOverview, enabled, projection, registerOverview, type OverviewProvider } from './overview';
import type { DevServerApp } from './mcp/dev-server';

const root = realpathSync(process.cwd());
const origin = 'http://127.0.0.1:6006';
const frame = {
  storyId: 'button--primary',
  width: 400,
  height: 200,
  viewport: '400-100pct',
  revision: 'initial',
  dependencies: ['src/preset.ts', 'package.json'],
  levels: [
    { zoom: 0.125, dx: 0, dy: 0 },
    { zoom: 0.25, dx: 0, dy: 0 },
  ],
};
const profile = (capture: OverviewProvider['capture']): OverviewProvider => ({
  agent: 'test',
  scheme: 'light',
  motion: false,
  dpr: 2,
  frames: [frame, { ...frame, storyId: 'card--default', dependencies: ['src/index.ts', 'package.json'] }],
  capture,
});
const settings = {
  host: '127.0.0.1',
  port: 6006,
  configType: 'DEVELOPMENT' as const,
  overview: profile(async () => undefined),
};
const keys = (service: ReturnType<typeof createOverview>): string[][] =>
  JSON.parse(service.manifest().toString()).rows.map((r: { levels: { key: string }[] }) => r.levels.map((l) => l.key));
// Only the transport signature and dimensions are checked here. The preview
// must also successfully decode each PNG before it can replace a real story.
const header = (w = 200, h = 100, size = 33) => {
  const png = Buffer.alloc(size);
  png.write('89504e470d0a1a0a', 0, 'hex');
  png.write('IHDR', 12);
  png.writeUInt32BE(w, 16);
  png.writeUInt32BE(h, 20);
  return png;
};

afterEach(() => vi.unstubAllEnvs());
it('requires a project provider, explicit opt in, development and literal loopback', () => {
  vi.stubEnv('COLAB_OVERVIEW', '');
  expect(enabled(settings)).toBe(false);
  vi.stubEnv('COLAB_OVERVIEW', '1');
  expect(enabled(settings)).toBe(true);
  for (const overrides of [
    { overview: undefined },
    { host: '0.0.0.0' },
    { host: 'localhost' },
    { port: 0 },
    { configType: 'PRODUCTION' as const },
  ])
    expect(enabled({ ...settings, ...overrides })).toBe(false);
});
it('only opts a trusted provider into the larger local decoded budget', () => {
  const normal = profile(async () => undefined);
  expect(JSON.parse(createOverview(normal, origin, root, vi.fn()).manifest().toString())).not.toHaveProperty(
    'largeDecodedCache',
  );
  const large = { ...normal, largeDecodedCache: true } as const;
  expect(JSON.parse(createOverview(large, origin, root, vi.fn()).manifest().toString())).toHaveProperty(
    'largeDecodedCache',
    true,
  );
});
it('uses physical pixels, includes fractional phase, and rejects unbounded rasters', () => {
  expect(projection(400, 200, 2, { zoom: 0.25, dx: 0, dy: 0.25 })).toMatchObject({ cols: 200, rows: 101 });
  expect(projection(375, 200, 2, { zoom: 0.1, dx: 0.4, dy: 0, bucket: 80 })).toMatchObject({ cols: 80, rows: 40 });
  expect(projection(375, 200, 2, { zoom: 0.1, dx: 0.4, dy: 0, bucket: 75 })).toBeUndefined();
  expect(projection(40000, 30000, 2, frame.levels[0]!)).toBeUndefined();
  expect(projection(400, 200, 2, { zoom: Infinity, dx: 0, dy: 0 })).toBeUndefined();
});
it('deduplicates reads, retires only proven dependencies and regenerates on demand', async () => {
  const capture = vi.fn(async () => header());
  const changed = vi.fn();
  const s = createOverview(profile(capture), origin, root, changed);
  const initial = keys(s),
    key = initial[0]![0]!;
  expect(await s.read('unlisted')).toBeUndefined();
  await Promise.all([s.read(key), s.read(key)]);
  expect(capture).toHaveBeenCalledOnce();
  expect(capture).toHaveBeenCalledWith(
    expect.objectContaining({
      url:
        origin +
        '/iframe.html?id=button--primary&viewMode=story&embed=true&freeze=finished&globals=viewport.value%3A400-100pct',
      cols: 200,
      rows: 100,
    }),
  );
  s.invalidate('src/preset.ts');
  expect(await s.read(key)).toBeUndefined();
  expect(keys(s)[1]).toEqual(initial[1]);
  expect(keys(s)[0]).not.toEqual(initial[0]);
  expect(capture).toHaveBeenCalledOnce();
  expect(changed).toHaveBeenCalledWith(expect.objectContaining({ [key]: keys(s)[0]![0] }));
  await s.read(keys(s)[0]![0]!);
  expect(capture).toHaveBeenCalledTimes(2);
  for (const file of ['package.json', 'unknown.css']) {
    const before = keys(s).flat();
    s.invalidate(file);
    expect(
      keys(s)
        .flat()
        .some((k) => before.includes(k)),
    ).toBe(false);
  }
  expect(s.manifest().toString()).not.toContain('src/preset.ts');
  s.close();
});
it('cannot cache an obsolete completion, oversized blob, or wrong-sized projection', async () => {
  let finish!: (p: Buffer) => void;
  let signal: AbortSignal | undefined;
  const provider = profile(async (input) => {
    signal = input.signal;
    return new Promise<Buffer>((done) => {
      finish = done;
    });
  });
  const s = createOverview(provider, origin, root, () => {});
  const request = s.read(keys(s)[0]![0]!);
  await Promise.resolve();
  s.invalidate();
  expect(signal?.aborted).toBe(true);
  finish(header());
  expect(await request).toBeUndefined();
  const key = keys(s)[0]![0]!;
  for (const bad of [header(199), header(200, 100, 8 * 1024 * 1024 + 1), Buffer.alloc(33)]) {
    provider.capture = async () => bad;
    expect(await s.read(key)).toBeUndefined();
  }
  provider.capture = async () => header();
  expect(await s.read(key)).toEqual(header());
  s.close();
  expect(await s.read(key)).toBeUndefined();
});
it('never accepts browser-selected URLs, credentials, cross-site requests or a stale revision', async () => {
  vi.stubEnv('COLAB_OVERVIEW', '1');
  const server = createServer();
  let handle!: Parameters<DevServerApp['all']>[1];
  const capture = vi.fn(async () => header());
  const s = registerOverview(
    {
      server,
      all: (_, fn) => {
        handle = fn;
      },
    },
    { ...settings, overview: profile(capture) },
    () => {},
  )!;
  const ask = async (headers: Record<string, string | undefined>, method = 'POST', url = '/__colab_fit') => {
    const req = {
      method,
      url,
      headers: {
        host: '127.0.0.1:6006',
        origin,
        'sec-fetch-site': 'same-origin',
        'sec-fetch-dest': 'empty',
        'x-colab-fit': keys(s)[0]![0],
        'x-colab-revision': s.sig,
        ...headers,
      },
    };
    const res = { statusCode: 200, setHeader: vi.fn(), end: vi.fn() };
    await handle(req as never, res as never);
    return res.statusCode;
  };
  for (const bad of [
    { host: 'another.test' },
    { origin: 'https://another.test' },
    { cookie: 'any' },
    { authorization: 'any' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-dest': 'image' },
    { 'x-colab-fit': 'https://another.test' },
    { 'x-colab-revision': 'old' },
  ])
    expect(await ask(bad)).toBe(404);
  expect(await ask({}, 'GET')).toBe(404);
  expect(await ask({}, 'POST', '/__colab_fit?url=anything')).toBe(404);
  expect(capture).not.toHaveBeenCalled();
  expect(await ask({})).toBe(200);
  expect(capture).toHaveBeenCalledOnce();
  server.emit('close');
});

it('retires a measured-only viewport with its dependency without exposing a capture key', async () => {
  const capture = vi.fn(async () => undefined);
  const provider = profile(capture);
  provider.frames.push({ ...frame, width: 375, viewport: '375-100pct', height: 40, levels: [] });
  const changed = vi.fn();
  const s = createOverview(provider, origin, root, changed);
  const row = JSON.parse(s.manifest().toString()).rows[2];
  expect(row).toMatchObject({ height: 40, width: 375, levels: [] });
  expect(await s.read(row.footprint)).toBeUndefined();
  s.invalidate('src/index.ts');
  expect(JSON.parse(s.manifest().toString()).rows[2]).toEqual(row);
  s.invalidate('src/preset.ts');
  expect(changed).toHaveBeenCalledWith(expect.objectContaining({ [row.footprint]: '' }));
  expect(keys(s)).toHaveLength(2);
  expect(capture).not.toHaveBeenCalled();
  s.close();
});

it('serves clipped native bands only from trusted signed strip keys and rotates them with their whole sibling', async () => {
  const captureStrip = vi.fn(async ({ strip }: { strip: { cols: number; rows: number } }) =>
    header(strip.cols, strip.rows),
  );
  const p = {
    ...profile(async () => undefined),
    frames: [{ ...frame, width: 1200, height: 9681, band: { zoom: 0.26, dx: 0, dy: 0 } }],
    captureStrip,
  };
  const service = createOverview(p, origin, root, vi.fn());
  const read = () => JSON.parse(service.manifest().toString()).rows[0];
  expect(read().band).toMatchObject({ cols: 624, rows: 5035 });
  const strips = read().band.strips;
  expect(strips).toHaveLength(10);
  expect(strips[0]).toMatchObject({ y: 0, height: 512, cropY: 0, cols: 624, rows: 514 });
  expect(strips[1]).toMatchObject({ y: 512, height: 512, cropY: 510, cols: 624, rows: 516 });
  expect(strips[9]).toMatchObject({ y: 4608, height: 427, cropY: 4606, cols: 624, rows: 429 });
  expect(await service.read('unknown.png')).toBeUndefined();
  expect(captureStrip).not.toHaveBeenCalled();
  expect(await service.read(strips[1].key)).toEqual(header(624, 516));
  expect(captureStrip).toHaveBeenCalledWith(
    expect.objectContaining({
      url: expect.stringContaining('freeze=finished'),
      cols: 624,
      rows: 5035,
      strip: { y: 512, height: 512, cropY: 510, cols: 624, rows: 516 },
    }),
  );
  service.invalidate('src/preset.ts');
  expect(await service.read(strips[1].key)).toBeUndefined();
  expect(read().band.strips[1].key).not.toBe(strips[1].key);
  captureStrip.mockResolvedValueOnce(header(624, 5035));
  expect(await service.read(read().band.strips[1].key)).toBeUndefined();
  service.close();
});

it('rejects unsafe bands and keeps total strip metadata bounded', () => {
  const p = profile(async () => undefined);
  const band = { zoom: 0.26, dx: 0, dy: 0 };
  const specimen = { ...frame, width: 1200, height: 9681, band };
  expect(() => createOverview({ ...p, frames: [specimen] }, origin, root, vi.fn())).toThrow(/Invalid banded/);
  expect(() =>
    createOverview(
      { ...p, captureStrip: p.capture, frames: [{ ...specimen, width: 3000, levels: [frame.levels[0]!] }] },
      origin,
      root,
      vi.fn(),
    ),
  ).toThrow(/Invalid banded/);
  expect(() =>
    createOverview({ ...p, captureStrip: p.capture, frames: [{ ...specimen, levels: [] }] }, origin, root, vi.fn()),
  ).toThrow(/Invalid banded/);
  const many = Array.from({ length: 13 }, (_, i) => ({ ...specimen, storyId: 'story--id-' + i }));
  expect(() => createOverview({ ...p, captureStrip: p.capture, frames: many }, origin, root, vi.fn())).toThrow(
    /Too many/,
  );
});

it('isolates alternate appearance keys, bytes and invalidation on the same loopback route', async () => {
  vi.stubEnv('COLAB_OVERVIEW', '1');
  const server = createServer();
  let handle!: Parameters<DevServerApp['all']>[1];
  const app = {
    server,
    all: (_: string, fn: typeof handle) => {
      handle = fn;
    },
  };
  const light = vi.fn(async () => header()),
    dark = vi.fn(async () => header());
  const primary = profile(light);
  expect(() =>
    registerOverview(app, { ...settings, overview: { ...primary, alternateScheme: primary } }, vi.fn()),
  ).toThrow(/alternate/);
  const alternateScheme = { ...profile(dark), scheme: 'dark' as const };
  const service = registerOverview(app, { ...settings, overview: { ...primary, alternateScheme } }, vi.fn())!;
  const ask = async (scheme: string, key = 'manifest', sig = '') => {
    const res = { statusCode: 200, setHeader: vi.fn(), end: vi.fn() };
    await handle(
      {
        method: 'POST',
        url: '/__colab_fit',
        headers: {
          host: '127.0.0.1:6006',
          origin,
          'sec-fetch-site': 'same-origin',
          'sec-fetch-dest': 'empty',
          'x-colab-fit': key,
          'x-colab-revision': sig,
          'x-colab-scheme': scheme,
        },
      } as never,
      res as never,
    );
    return res.statusCode === 200 ? (res.end.mock.calls[0]![0] as Buffer) : undefined;
  };
  const other = JSON.parse((await ask('dark'))!.toString());
  const key = other.rows[0].levels[0].key;
  expect(other.scheme).toBe('dark');
  expect(other.sig).not.toBe(service.sig);
  expect(await ask('light', key, other.sig)).toBeUndefined();
  expect(await ask('dark', key, service.sig)).toBeUndefined();
  expect(await ask('dark', key, other.sig)).toEqual(header());
  expect(dark).toHaveBeenCalledTimes(1);
  expect(light).not.toHaveBeenCalled();
  service.invalidate('src/preset.ts');
  expect(await ask('dark', key, other.sig)).toBeUndefined();
  server.emit('close');
});

it('signs a bounded upper crop independently of ordinary projections and retires its old revision', async () => {
  const captureStrip = vi.fn(async () => header(1260, 2560));
  const topDetail = { zoom: 0.525, dx: 0, dy: 0, rows: 2560 };
  const spec = { ...frame, width: 1200, height: 9681, topDetail };
  const provider: OverviewProvider = {
    ...profile(async () => undefined),
    frames: [spec],
    largeDecodedCache: true,
    regionalDetail: true,
    captureStrip,
  };
  const service = createOverview(provider, origin, root, vi.fn());
  const read = () => JSON.parse(service.manifest().toString()).rows[0].topDetail;
  const crop = read();
  expect(crop.strips).toEqual([expect.objectContaining({ y: 0, cropY: 0, cols: 1260, rows: 2560, height: 2560 })]);
  const key = crop.strips[0].key;
  expect(await service.read(key)).toEqual(header(1260, 2560));
  expect(captureStrip).toHaveBeenCalledTimes(1);
  service.invalidate('src/preset.ts');
  expect(await service.read(key)).toBeUndefined();
  expect(read().strips[0].key).not.toBe(key);
  captureStrip.mockResolvedValueOnce(header(1260, 2561));
  expect(await service.read(read().strips[0].key)).toBeUndefined();
  for (const changes of [
    { width: 1300 },
    { height: 2200 },
    { levels: [] },
    { topDetail: { ...topDetail, zoom: 0.2 } },
    { topDetail: { ...topDetail, rows: 2561 } },
    { topDetail: { ...topDetail, bucket: 1259 } },
  ]) {
    expect(() => createOverview({ ...provider, frames: [{ ...spec, ...changes }] }, origin, root, vi.fn())).toThrow(
      /Invalid/,
    );
  }
  expect(() => createOverview({ ...provider, regionalDetail: undefined }, origin, root, vi.fn())).toThrow(/Invalid/);
  service.close();
});
