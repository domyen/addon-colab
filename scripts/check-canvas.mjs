import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { accessSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { cases } from './canvas-cases.mjs';

assert.equal(process.argv.length, 2, 'check:canvas always runs the full suite');
const base = resolve('output/playwright/canvas');
mkdirSync(base, { recursive: true });
const dir = mkdtempSync(join(base, 'run-'));
console.log('Evidence:', dir);
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const report = {
  sha,
  extraPressure: process.env.CANVAS_EXTRA_PRESSURE === '1',
  platform: process.platform,
  node: process.version,
  cases,
  manualSignOff: 'required',
};
writeFileSync(join(dir, 'plan.json'), JSON.stringify(report, null, 2));
for (const { name } of cases) accessSync(join('scripts', name));
for (const name of ['Grid', 'CommentTargets', 'FrameScrollbar', 'LookAlikes', 'PinPoint', 'Viewports'])
  accessSync('scripts/fixtures/' + name + '.stories.tsx');
const ids = cases.map((c) => c.id + '-' + c.name);
assert.equal(new Set(ids).size, cases.length);
const checklist = readFileSync('docs/qa/canvas-regression-checklist.md', 'utf8');
const reports = [...checklist.matchAll(/^- \[[ xX]\] \*\*([A-Z]+-\d+)/gm)].map((m) => m[1]);
assert(new Set(reports).size >= 27, 'Missing checklist rows');
for (const id of reports)
  assert(
    cases.some((entry) => entry.id.split('_').some((tag) => tag === id || tag.startsWith(id + '-'))),
    'Unmapped ' + id,
  );
const env = {
  ...process.env,
  COLAB_GUIDANCE: '1',
  COLAB_PARK_LIVE: '1',
  STORYBOOK_DISABLE_TELEMETRY: '1',
  CANVAS_RUN: dir,
};
delete env.COLAB_TOUR_BENCH;
delete env.CHROME;
delete env.CHECK_TIMEOUT_MS;
execFileSync('pnpm', ['build'], { env, stdio: 'inherit' });
accessSync('dist/guide.js');
execFileSync(process.execPath, ['scripts/run-browser-checks.mjs', '--canvas'], { env, stdio: 'inherit' });
assert.equal(readdirSync(dir).filter((f) => ids.includes(f)).length, ids.length);
const results = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8'));
assert.equal(results.length, cases.length);
assert(results.every((r) => r.ok));
console.log('Canvas automation passed. Review the footage and complete manual sign-off separately.');
