import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { z } from 'zod';
import { requestGuide } from './client';
import { guidePath } from './path';

const key = z.string().regex(/^[\w-]{1,100}$/);
const seq = z.number().int().min(1).max(100);
const handoffAt = z.number().int().positive().safe().optional();
const input = z.discriminatedUnion('action', [
  z.strictObject({ seq, handoffAt, action: z.literal('show'), pin: key }),
  z.strictObject({ seq, handoffAt, action: z.literal('next'), from: key, resolve: key.optional() }),
  z.strictObject({ seq, handoffAt, action: z.literal('previous'), from: key }),
  z.strictObject({ seq, action: z.literal('end') }),
]);
type Action = z.infer<typeof input>;
type Ack = {
  ok: boolean;
  visible?: boolean;
  collectionId?: string;
  stop?: { pinId: string; itemId: string };
  timing?: Record<string, number>;
  error?: string;
};

// Use the existing local MCP operation. No write method is added to the guide broker.
async function resolvePrior(port: string, collectionId: string, threadId: string) {
  const response = await fetch('http://127.0.0.1:' + port + '/colab/mcp', {
    redirect: 'error',
    method: 'POST',
    signal: AbortSignal.timeout(3000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'resolve_thread', arguments: { collectionId, threadId } },
    }),
  });
  if (!response.ok) return false;
  const { result } = await response.json();
  if (result?.isError) return false;
  const updated = JSON.parse(result.content[0].text);
  return updated.threadId === threadId && updated.status === 'resolved';
}

export function tourSession(
  collection: string,
  list: string,
  send: (args: string[]) => Promise<Ack>,
  resolve: (pin: string) => Promise<boolean>,
  output: (event: object) => void,
  timed = false,
  second?: { id: string; list: string },
) {
  const extra = second?.list.split(',') ?? [];
  const pins = [...list.split(','), ...extra];
  const owner = (pin: string) => (second && extra.includes(pin) ? second.id : collection);
  if (
    !key.safeParse(collection).success ||
    list.length + (second?.list.length ?? 0) > 650 ||
    (second && (!key.safeParse(second.id).success || second.id === collection)) ||
    pins.length > 20 ||
    new Set(pins).size !== pins.length ||
    !pins.every((p) => key.safeParse(p).success)
  )
    throw Error('Invalid tour');
  const session = randomUUID();
  const seen = new Map<number, string>();
  let current = '',
    done = false;
  let writes = Promise.resolve();
  const move = (action: string, pin: string) =>
    send(
      second
        ? ['route', collection, action, list, pin, session, current, second.id, second.list]
        : ['tour', collection, action, list, pin, session, current],
    );
  async function close() {
    if (done) return;
    done = true;
    const closed = current ? await move('end', '').catch(() => undefined) : undefined;
    await writes;
    output({
      ended: true,
      cleared:
        !current ||
        (closed?.ok === true &&
          closed.collectionId === owner(current) &&
          !!closed.stop &&
          pins.includes(closed.stop.pinId)),
      ...(closed?.error ? { error: closed.error } : {}),
    });
  }
  async function step(raw: unknown) {
    const inputAt = Date.now();
    const parsed = input.safeParse(raw);
    if (done || !parsed.success) return output({ error: 'invalid action' });
    const command: Action = parsed.data;
    const { seq, action } = command;
    const fingerprint = JSON.stringify(command, (k, v) => (k === 'handoffAt' ? undefined : v));
    if (seen.has(seq))
      return output(seen.get(seq) === fingerprint ? { seq, duplicate: true } : { seq, error: 'sequence conflict' });
    if (seq !== seen.size + 1) return output({ seq, error: 'out of order' });
    seen.set(seq, fingerprint);
    if (action === 'end') return close();
    const prior = current;
    const approved = action === 'next' ? command.resolve : undefined;
    if (
      action === 'show'
        ? !!prior || !pins.includes(command.pin)
        : !prior || command.from !== prior || (approved !== undefined && approved !== prior)
    )
      return output({ seq, error: 'invalid cursor' });
    if (action === 'previous') await writes;
    const writeAt = Date.now();
    let result: Ack;
    try {
      result = await move(action, action === 'show' ? command.pin : '');
    } catch {
      result = { ok: false };
    }
    const stop = result.stop;
    if (
      !result.ok ||
      !result.visible ||
      !stop ||
      result.collectionId !== owner(stop.pinId) ||
      !pins.includes(stop.pinId) ||
      !stop.itemId ||
      (action === 'show'
        ? stop.pinId !== command.pin
        : action === 'next'
          ? pins.indexOf(stop.pinId) <= pins.indexOf(prior)
          : pins.indexOf(stop.pinId) >= pins.indexOf(prior))
    ) {
      output({ seq, error: result.error ?? 'not confirmed' });
      return;
    }
    current = stop.pinId;
    const timing = timed
      ? { handoffAt: command.handoffAt, inputAt, writeAt, ...result.timing, ackAt: Date.now() }
      : undefined;
    output({
      seq,
      ...(timing ? { timing } : {}),
      confirmed: true,
      pin: current,
      ...(second ? { collectionId: owner(current) } : {}),
      item: stop.itemId,
      ...(approved ? { queued: approved } : {}),
    });
    if (approved)
      writes = writes.then(async () => {
        const resolutionStart = Date.now();
        const ok = await resolve(approved).catch(() => false);
        output({
          seq,
          ...(timed ? { resolutionStart, resolutionEnd: Date.now() } : {}),
          pin: approved,
          resolution: ok ? 'confirmed' : 'unconfirmed',
        });
      });
  }
  return {
    step,
    close,
    get done() {
      return done || seen.size >= 100;
    },
  };
}

// A single foreground process, bound to the invoking project, its server and one immutable route of one or two collections.
export function openTour(port: string, args: string[], output: (event: object) => void) {
  if (process.env.COLAB_GUIDANCE !== '1' || (args.length !== 2 && args.length !== 4))
    throw Error('Local guidance required');
  const path = guidePath(port);
  const initial = statSync(path, { bigint: true });
  const check = () => {
    const now = statSync(guidePath(port), { bigint: true });
    if (!now.isSocket() || now.ino !== initial.ino || now.birthtimeNs !== initial.birthtimeNs)
      throw Error('Server changed');
  };
  check();
  const collection = args[0]!;
  const second = args.length === 4 ? { id: args[2]!, list: args[3]! } : undefined;
  return tourSession(
    collection,
    args[1]!,
    async (command) => {
      check();
      let writeAt = 0;
      const response: Ack = JSON.parse(
        await requestGuide(port, command, (at) => {
          writeAt = at;
        }),
      );
      if (response.timing) response.timing.writeAt = writeAt;
      return response;
    },
    async (pin) => {
      check();
      return resolvePrior(port, second?.list.split(',').includes(pin) ? second.id : collection, pin);
    },
    output,
    process.env.COLAB_TOUR_TIMING === '1',
    second,
  );
}
export async function runSession(port: string, args: string[]) {
  const tour = openTour(port, args, (event) => console.log(JSON.stringify(event)));
  const expire = () => process.stdin.destroy();
  const idle = setTimeout(expire, 90000);
  const limit = setTimeout(expire, 600000);
  let buffer = '';
  process.stdin.setEncoding('utf8');
  console.log(JSON.stringify({ ready: true }));
  try {
    outer: for await (const chunk of process.stdin) {
      buffer += chunk;
      if (buffer.length > 4096) break;
      while (buffer.includes('\n')) {
        const line = buffer.slice(0, buffer.indexOf('\n'));
        buffer = buffer.slice(line.length + 1);
        if (line.length > 512) break outer;
        idle.refresh();
        await tour.step(JSON.parse(line));
        if (tour.done || process.stdin.destroyed) break outer;
      }
    }
  } finally {
    clearTimeout(idle);
    clearTimeout(limit);
    await tour.close();
  }
}
