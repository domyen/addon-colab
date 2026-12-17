/**
 * Vitest global setup for the browser projects: serves the built Storybook (storybook-static, from
 * `pnpm build-storybook`) on STORYBOOK_STATIC_PORT, so story frames can load its preview through the
 * proxy in vitest.config.ts. Does nothing when STORYBOOK_STATIC_URL points at a Storybook already.
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

export const STORYBOOK_STATIC_PORT = Number(process.env.STORYBOOK_STATIC_PORT ?? 6007);

/** One server for every project that uses it in this run: each project's global setup shares it. */
const shared = globalThis as { colabStorybookStatic?: { users: number; ready: Promise<() => Promise<void>> } };

export default async function serveStorybookStatic() {
  if (process.env.STORYBOOK_STATIC_URL) return;
  shared.colabStorybookStatic ??= { users: 0, ready: start() };
  const state = shared.colabStorybookStatic;
  state.users += 1;
  const close = await state.ready;
  return async () => {
    state.users -= 1;
    if (state.users > 0) return;
    shared.colabStorybookStatic = undefined;
    await close();
  };
}

async function start() {
  const root = resolve('storybook-static');
  if (!existsSync(join(root, 'iframe.html'))) {
    throw new Error('storybook-static/iframe.html is missing: run `pnpm build && pnpm build-storybook` first');
  }
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname));
    const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(response);
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(STORYBOOK_STATIC_PORT, '127.0.0.1', done);
  });
  return () => new Promise<void>((done) => server.close(() => done()));
}
