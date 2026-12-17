// Each disposable page records a timestamped input/error trace and bounded contact sheet.
// Write during the run so a hung or abruptly terminated child still leaves evidence.
import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';

export function redact(value) {
  return value.replaceAll(process.cwd(), '<checkout>').replaceAll(tmpdir(), '<temp>').replaceAll(homedir(), '<home>');
}

let next = 0;
export async function recordPage(page) {
  const folder = process.env.CANVAS_CAPTURE;
  if (!folder) return;
  const dir = join(folder, 'page-' + ++next);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const trace = (kind, data) =>
    appendFileSync(join(dir, 'actions.ndjson'), redact(JSON.stringify({ at: Date.now(), kind, data })) + '\n');
  page.on('pageerror', (error) => trace('pageerror', error.message));
  page.on('response', (r) => {
    if (r.status() >= 400) trace('http', [r.status(), r.url()]);
  });
  page.on('requestfailed', (r) => trace('network', [r.url(), r.failure()?.errorText]));
  page.on('framenavigated', (frame) => trace('navigation', frame.url()));
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.text().startsWith('[canvas-input]')) trace(msg.type(), msg.text());
  });
  await page.addInitScript(() => {
    for (const kind of ['pointerdown', 'pointerup', 'wheel', 'keydown', 'click'])
      window.addEventListener(
        kind,
        (e) => {
          console.debug(
            '[canvas-input]' +
              JSON.stringify([
                performance.now(),
                kind,
                e.clientX,
                e.clientY,
                e.deltaX,
                e.deltaY,
                e.ctrlKey,
                e.key?.length === 1 ? 'character' : e.key,
                e.target.tagName,
              ]),
          );
        },
        { capture: true, passive: true },
      );
  });
  const client = await page.context().newCDPSession(page);
  let i = 0;
  client.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    void client.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    const file = (i++ % 48) + '.jpg';
    writeFileSync(join(dir, file), Buffer.from(data, 'base64'));
    trace('frame', [file, metadata.timestamp]);
  });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 65, maxWidth: 1000, everyNthFrame: 3 });
}
