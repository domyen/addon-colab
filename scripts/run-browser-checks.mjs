// Runs the browser checks (scripts/check-*.mjs) against a throwaway Storybook.
//
//   pnpm check:browser                 # every check
//   pnpm check:browser threads views   # only checks whose file name contains one of the words
//
// It starts `storybook dev` with scripts/check-storybook (the addon loaded from src/, the example
// stories plus scripts/fixtures) on $PORT (default 6190), with collections in .sb-checks/collections, a
// git-ignored folder it empties before and deletes after the run ($CHECK_WORK_DIR to use another
// folder, e.g. when two runs share a checkout; give each its own $PORT too). It never reads or writes
// .storybook/collections. Needs an installed Google Chrome ($CHROME to override its path).
//
// Some checks delete a story file in scripts/fixtures and put it back. A check the runner kills
// (SIGKILL after 10 minutes, or $CHECK_TIMEOUT_MS) cannot do that, so the runner puts back any tracked fixture that is
// missing, from git, before the run and when it ends.
import { execFileSync, spawn } from 'node:child_process';
import { redact } from './canvas-evidence.mjs';
import { cases } from './canvas-cases.mjs';
import { appendFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const gate = process.argv[2] === '--canvas';
const run = gate && process.env.CANVAS_RUN;
if (gate && !run) throw Error('Run pnpm check:canvas');
const PORT = gate
  ? await new Promise((resolve, reject) => {
      const socket = createServer().once('error', reject);
      socket.listen(0, '127.0.0.1', () => {
        const port = socket.address().port;
        socket.close(() => resolve(port));
      });
    })
  : Number(process.env.PORT ?? 6190);
if (gate && PORT === 7166) throw Error('Reserved port');
const SB = `http://127.0.0.1:${PORT}`;
const WORK_DIR = gate
  ? mkdtempSync(join(tmpdir(), 'canvas-'))
  : process.env.CHECK_WORK_DIR
    ? resolve(process.env.CHECK_WORK_DIR)
    : join(ROOT, '.sb-checks');
const COLLECTION_DIR = join(WORK_DIR, 'collections');
const OUT = run || mkdtempSync(join(tmpdir(), 'colab-checks-'));
const filters = process.argv.slice(2);
/** A check still running after this long is killed (SIGKILL). */
const CHECK_TIMEOUT = Number(process.env.CHECK_TIMEOUT_MS ?? 10 * 60_000);

/** Restores tracked files in scripts/fixtures that are deleted (never touches edited ones). */
function restoreFixtures() {
  if (gate) return;
  const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  try {
    const missing = git('ls-files', '--deleted', '--', 'scripts/fixtures').split('\n').filter(Boolean);
    if (missing.length === 0) return;
    git('checkout', '--', ...missing);
    console.log(`Restored ${missing.join(', ')} from git`);
  } catch (error) {
    console.error(`Could not restore scripts/fixtures from git: ${error.message}`);
  }
}
restoreFixtures();

const checks = gate
  ? cases
  : readdirSync(join(ROOT, 'scripts'))
      .filter((name) => /^check-(collection-.+|story-frame)\.mjs$/.test(name))
      .filter((name) => filters.length === 0 || filters.some((word) => name.includes(word)))
      .sort()
      .map((name) => ({ name }));
if (checks.length === 0) {
  console.error(`No check matches ${filters.join(', ')}`);
  process.exit(1);
}

await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', () => reject(new Error(`Port ${PORT} is in use; set PORT to a free one`)));
  probe.listen(PORT, '127.0.0.1', () => probe.close(resolve));
});

if (!gate) rmSync(WORK_DIR, { recursive: true, force: true });
mkdirSync(COLLECTION_DIR, { recursive: true });

console.log(`Starting Storybook on ${SB} (collections in ${COLLECTION_DIR})…`);
const server = spawn(
  join(ROOT, 'node_modules/.bin/storybook'),
  [
    'dev',
    '-p',
    String(PORT),
    '--host',
    '127.0.0.1',
    '-c',
    'scripts/check-storybook',
    '--ci',
    '--quiet',
    '--exact-port',
  ],
  {
    cwd: ROOT,
    detached: true,
    env: { ...process.env, COLAB_CHECK_COLLECTION_DIR: COLLECTION_DIR },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let serverLog = '';
server.stdout.on('data', (chunk) => (serverLog += chunk));
server.stderr.on('data', (chunk) => (serverLog += chunk));

let stopped = false,
  running;
function stopChild() {
  if (!running) return;
  try {
    process.kill(-running.pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}
function stopServer() {
  if (stopped) return;
  stopped = true;
  stopChild();
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    // already gone
  }
  if (gate && server.exitCode === null && server.signalCode === null) {
    const timer = setTimeout(() => {
      try {
        process.kill(-server.pid, 'SIGKILL');
      } catch {
        /* exited */
      }
    }, 5000);
    timer.unref();
    server.once('close', () => clearTimeout(timer));
  }
  rmSync(WORK_DIR, { recursive: true, force: true });
}
process.on('exit', () => {
  stopServer();
  restoreFixtures();
});
for (const [signal, number] of [
  ['SIGINT', 2],
  ['SIGTERM', 15],
  ['SIGHUP', 1],
]) {
  process.on(signal, () => process.exit(128 + number));
}

const results = [];
try {
  const deadline = Date.now() + 180_000;
  for (;;) {
    if (server.exitCode !== null) throw new Error(`Storybook exited early:\n${serverLog}`);
    try {
      if ((await fetch(`${SB}/index.json`, { signal: AbortSignal.timeout(5000) })).ok) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) throw new Error(`Storybook did not start within 3 minutes:\n${serverLog}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  for (const { name, id, args } of checks) {
    const out = gate ? join(OUT, id + '-' + name) : OUT;
    if (gate) mkdirSync(out);
    const options = args ? [String(PORT), ...args] : [];
    console.log(`\n=== ${id ?? ''} ${name}`);
    const started = Date.now();
    const code = await new Promise((resolve) => {
      let completed = false,
        skipped = false;
      const child = spawn(process.execPath, [join('scripts', name), ...options], {
        cwd: ROOT,
        env: {
          ...process.env,
          SB,
          COLLECTION_DIR,
          OUT: out,
          EVIDENCE: args ? join(out, 'film') : undefined,
          CANVAS_CAPTURE: gate
            ? join(out, 'trace')
            : process.env.CANVAS_CAPTURE
              ? join(process.env.CANVAS_CAPTURE, name)
              : undefined,
        },
        detached: gate,
        stdio: gate ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      });
      if (gate) {
        running = child;
        for (const stream of [child.stdout, child.stderr])
          stream.on('data', (chunk) => {
            if (chunk.toString().includes('CANVAS_GUIDE_COMPLETE')) completed = true;
            if (/\bSkipping\b/i.test(chunk.toString())) skipped = true;
            process.stdout.write(chunk);
            appendFileSync(join(out, 'log.txt'), redact(chunk.toString()));
          });
      }
      const timer = setTimeout(() => (gate ? stopChild() : child.kill('SIGKILL')), CHECK_TIMEOUT);
      child.on('close', (exitCode) => {
        running = undefined;
        clearTimeout(timer);
        restoreFixtures();
        const guide = name === 'check-collection-tour.mjs' || name === 'check-collection-guidance.mjs';
        if (gate && (skipped || (guide && !completed))) console.error('Skipped check or missing guide receipt', name);
        resolve(gate && (skipped || (guide && !completed)) ? 1 : (exitCode ?? 1));
      });
    });
    results.push({ id, name, ok: code === 0, seconds: Math.round((Date.now() - started) / 1000) });
    if (gate) writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  }
} finally {
  stopServer();
}

console.log('\n=== Summary');
for (const { id, name, ok, seconds } of results)
  console.log(`  ${ok ? 'pass' : 'FAIL'}  ${id ?? ''} ${name} (${seconds}s)`);
console.log(`Screenshots and other output: ${OUT}`);
const failed = results.filter((result) => !result.ok).length;
console.log(failed ? `\n${failed} of ${results.length} checks failed` : `\nall ${results.length} checks passed`);
process.exitCode = failed ? 1 : 0;
