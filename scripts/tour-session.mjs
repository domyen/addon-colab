// Disposable collection only. Measure stdin write to native manager acknowledgement.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { SB, readCollection } from './collection-lib.mjs';

export async function verifySession({ active, preview, guide, before }) {
  if (process.env.COLAB_TOUR_BENCH === '1') {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const baseline = [];
    for (let i = 0; i < 11; i++) {
      const id = i % 2 ? 'b' : 'a';
      const start = performance.now();
      const { stdout } = await promisify(execFile)(
        'node_modules/.bin/storybook',
        [
          'tools',
          '--attach',
          '--port',
          new URL(SB).port,
          '--json',
          'colab-guide',
          'tour',
          '--collectionId',
          'collection',
          '--pinIds',
          'pin-a,pin-b',
          '--action',
          i === 0 ? 'show' : i % 2 ? 'next' : 'previous',
          ...(i === 0 ? ['--pinId', 'pin-a'] : []),
        ],
        { timeout: 20000, env: { ...process.env, COLAB_CHECK_COLLECTION_DIR: process.env.COLLECTION_DIR } },
      );
      const time = Math.round(performance.now() - start);
      assert.match(stdout, /"confirmed"\s*:\s*true/);
      await active(id);
      if (i) baseline.push(time);
    }
    console.log('attached CLI cross-frame milliseconds', JSON.stringify(baseline));
  }
  const started = performance.now();
  const child = spawn(
    process.execPath,
    ['dist/guide.js', new URL(SB).port, 'tour-session', 'collection', 'pin-a,pin-b'],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  const exit = once(child, 'exit');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function read() {
    const line = await lines.next();
    assert.ok(!line.done, 'session closed early');
    return JSON.parse(line.value);
  }
  const times = [];
  const move = async (command, expected) => {
    const start = performance.now();
    child.stdin.write(JSON.stringify(command) + '\n');
    const ack = await read();
    const duration = performance.now() - start;
    assert.equal(ack.confirmed, true, JSON.stringify(ack));
    assert.equal(ack.item, expected);
    await active(expected);
    times.push(Math.round(duration));
    return ack;
  };
  try {
    assert.equal((await read()).ready, true);
    console.log('session ready ms', Math.round(performance.now() - started));
    let seq = 1;
    await move({ seq, action: 'show', pin: 'pin-a' }, 'a');
    await verifyGeometry(preview, 'a');
    const count = process.env.COLAB_TOUR_BENCH === '1' ? 20 : 2;
    for (let i = 0; i < count; i++) {
      await move({ seq: ++seq, action: 'next', from: 'pin-a' }, 'b');
      await move({ seq: ++seq, action: 'previous', from: 'pin-b' }, 'a');
    }
    assert.deepEqual(readCollection(), before);
    const resolve = { seq: ++seq, action: 'next', from: 'pin-a', resolve: 'pin-a' };
    const ack = await move(resolve, 'b');
    assert.equal(ack.queued, 'pin-a');
    assert.deepEqual(await read(), { seq, pin: 'pin-a', resolution: 'confirmed' });
    child.stdin.write(JSON.stringify(resolve) + '\n');
    assert.deepEqual(await read(), { seq, duplicate: true });
    await active('b');
    await verifyGeometry(preview, 'b');
    const after = readCollection();
    assert.equal(after.threads[0].status, 'resolved');
    assert.deepEqual(after.threads[1], before.threads[1]);
    assert.deepEqual(after.items, before.items);
    child.stdin.write(JSON.stringify({ seq: ++seq, action: 'end' }) + '\n');
    const final = await read();
    console.log('end', final);
    assert.deepEqual(final, { ended: true, cleared: true });
    assert.equal((await exit)[0], 0);
    assert.equal(await preview.locator('[data-colab-tour-active]').count(), 0);
    const sorted = times.slice(1).sort((a, b) => a - b);
    console.log(
      'native cross-frame milliseconds',
      JSON.stringify({
        first: times[0],
        n: sorted.length,
        p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
        p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
        times,
      }),
    );
    const result = await guide('tour', 'collection', 'show', 'pin-a,pin-b', 'pin-b');
    assert.equal(result.ok, true, JSON.stringify(result));
    await active('b');
    await checkDirectAttachment(active, preview);
    const { writeCommentCollection } = await import('./comments-lib.mjs');
    await writeCommentCollection({
      ...before,
      threads: [before.threads[0], { ...after.threads[0], id: 'pin-c' }, before.threads[1]],
    });
    const go = (action, pin = '') => guide('tour', 'collection', action, 'pin-a,pin-c,pin-b', pin);
    assert.equal((await go('show', 'pin-c')).ok, false);
    assert.equal((await go('show', 'pin-a')).ok, true);
    assert.equal((await go('next')).stop.pinId, 'pin-b');
    await active('b');
    assert.equal((await go('previous')).stop.pinId, 'pin-a');
    await active('a');
    const updated = readCollection();
    updated.threads[0] = after.threads[0];
    await writeCommentCollection(updated);
    const advanced = await go('next');
    assert.equal(advanced.stop?.pinId, 'pin-b', JSON.stringify(advanced));
    await active('b');
  } finally {
    child.stdin.end();
    if (child.exitCode === null) child.kill();
  }
}

async function verifyGeometry(preview, id) {
  const read = () =>
    preview.locator('[data-colab-tour-target="pin-' + id + '"]').evaluate((outline, id) => {
      const f = outline.closest('[data-story-frame]').querySelector('iframe[data-story-frame-iframe]');
      const target = f.contentDocument.querySelector(id === 'a' ? '#storybook-root button' : 'li:nth-child(27) button');
      const box = target.getBoundingClientRect(),
        frame = f.getBoundingClientRect(),
        scale = frame.width / f.offsetWidth;
      const actual = outline.getBoundingClientRect();
      return {
        position: [actual.left, actual.top, actual.width, actual.height],
        expected: [frame.left + box.left * scale, frame.top + box.top * scale, box.width * scale, box.height * scale],
      };
    }, id);
  const start = await read();
  await new Promise((done) => setTimeout(done, 450));
  const end = await read();
  assert.deepEqual(start.position, end.position);
  assert.ok(
    end.position.every((v, i) => Math.abs(v - end.expected[i]) < 1),
    JSON.stringify(end),
  );
}

async function checkDirectAttachment(active, preview) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({ name: 'collection-tour-check', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['dist/guide.js', new URL(SB).port, 'tour-mcp', 'collection', 'pin-a,pin-b'],
    env: { COLAB_GUIDANCE: '1', COLAB_TOUR_TIMING: '1' },
  });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ['tour_turn', 'tour_resolution'],
    );
    const call = (args) => client.callTool({ name: 'tour_turn', arguments: args });
    const first = { seq: 1, action: 'show', pin: 'pin-b' };
    assert.equal((await call({ ...first, url: 'https://invalid.example' })).isError, true);
    const ack = JSON.parse((await call(first)).content[0].text);
    assert.equal(ack.position, 2);
    assert.equal(ack.confirmed, true);
    const { writeAt, received, managerReceived, frameReady, firstVisible, settled, ackAt } = ack.timing;
    const times = [writeAt, received, managerReceived, frameReady, firstVisible, settled, ackAt];
    assert.ok(times.every(Number.isSafeInteger));
    assert.deepEqual(
      times,
      [...times].sort((a, b) => a - b),
    );
    await active('b');
    assert.equal(JSON.parse((await call(first)).content[0].text).duplicate, true);
    assert.equal(JSON.parse((await call({ seq: 2, action: 'end' })).content[0].text).cleared, true);
    assert.equal(await preview.locator('[data-colab-tour-active]').count(), 0);
  } finally {
    await client.close();
  }
}
