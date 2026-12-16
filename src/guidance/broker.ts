import { randomUUID } from 'node:crypto';
import { lstatSync, unlinkSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { guidePath } from './path';
import type { GuideTarget } from './target';

// One fresh, unanimous census per request. A missing response is never treated as a hidden tab.
export function startGuide(server: Server, port: number, resolve: (args: unknown) => Promise<GuideTarget>) {
  const host = '127.0.0.1:' + port;
  const peers = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  let pending: { finish: (error?: string) => void; receive: (peer: WebSocket, message: string) => void } | undefined;
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/__colab-guide') return;
    if (
      req.socket.remoteAddress !== '127.0.0.1' ||
      req.headers.host !== host ||
      req.headers.origin !== 'http://' + host
    ) {
      socket.destroy();
      return;
    }
    peers.handleUpgrade(req, socket, head, (peer) => {
      pending?.finish('tabs changed');
      peer.on('close', () => pending?.finish('tabs changed'));
      peer.on('error', () => peer.terminate());
      peer.on('message', (raw) => {
        try {
          const message = raw.toString();
          if (message === 'changed') pending?.finish('tabs changed');
          else pending?.receive(peer, message);
        } catch {
          peer.terminate();
        }
      });
    });
  });

  const commands = createServer((client) => {
    client.on('error', () => client.destroy());
    client.setTimeout(12000, () => client.destroy());
    let input = '';
    client.setEncoding('utf8');
    client.on('data', async (data) => {
      input += data;
      if (input.length > 1024) return client.destroy();
      if (!input.includes('\n')) return;
      client.pause();
      const fail = (error: string) => client.end(JSON.stringify({ ok: false, error }));
      if (pending) return fail('busy');
      const id = randomUUID();
      const received = Date.now();
      const expires = received + 10000;
      let timing: Record<string, number> | undefined;
      let deadline = setTimeout(() => finish('timeout'), 10000);
      let target: GuideTarget;
      let chosen: WebSocket | undefined;
      const waiting = new Set(peers.clients);
      let stop: { pinId: string; itemId: string } | undefined;
      function finish(error?: string) {
        if (pending?.finish !== finish) return;
        clearTimeout(deadline);
        pending = undefined;
        if (error) {
          chosen?.send(JSON.stringify({ cancel: id }));
          fail(error);
        } else
          client.end(
            JSON.stringify({
              ok: true,
              storyId: target.storyId,
              collectionId: target.collectionId,
              frame: target.frame,
              anchor: target.anchor,
              stop,
              timing,
              staged: target.draft ? true : undefined,
              visible: true,
            }),
          );
      }
      function receive(peer: WebSocket, message: string) {
        const reply = JSON.parse(message);
        if (reply.id !== id || !target) return;
        if (Date.now() >= expires) return finish('expired');
        if (waiting.size) {
          if (!waiting.delete(peer) || typeof reply.visible !== 'boolean') return finish('invalid response');
          if (reply.visible) {
            if (chosen) return finish('ambiguous tabs');
            chosen = peer;
          }
          if (waiting.size) return;
          if (!chosen) return finish('no visible tab');
          clearTimeout(deadline);
          deadline = setTimeout(() => finish('timeout'), expires - Date.now());
          chosen.send(JSON.stringify({ id, expires, target }));
          return;
        }
        if (peer !== chosen) return;
        if (target.tour && reply.ok) {
          const found = target.tour.stops.find((s) => s.pinId === reply.pinId && s.itemId === reply.itemId);
          if (
            !found ||
            (found.collectionId && found.collectionId !== target.collectionId) ||
            (target.tour.transfer && found.pinId !== target.tour.transfer.destination) ||
            (target.tour.pinId && target.tour.pinId !== found.pinId)
          )
            return finish('not confirmed');
          stop = { pinId: found.pinId, itemId: found.itemId };
          if (target.tour.session && reply.timing) {
            const { managerReceived, frameReady, firstVisible, settled } = reply.timing;
            const stamps = [received, managerReceived, frameReady, firstVisible, settled, Date.now()];
            if (stamps.every((stamp, i) => Number.isSafeInteger(stamp) && (!i || stamp >= stamps[i - 1]))) {
              timing = { received, managerReceived, frameReady, firstVisible, settled };
              for (const name of ['route', 'selected', 'render', 'canvas']) {
                const value = reply.timing[name];
                if (Number.isSafeInteger(value) && value >= managerReceived && value <= settled) timing[name] = value;
              }
            }
          }
        }
        if (
          reply.ok === true &&
          reply.visible === true &&
          reply.storyId === target.storyId &&
          reply.itemId === (stop?.itemId ?? target.frame?.itemId) &&
          !!reply.staged === !!target.draft &&
          reply.width === target.frame?.width &&
          JSON.stringify(reply.anchor) === JSON.stringify(target.anchor)
        )
          return finish();
        const known = [
          'not found',
          'ambiguous',
          'wrong viewport',
          'not visible',
          'navigation changed',
          'frame unavailable',
          'expired',
        ];
        finish(known.includes(reply.error) ? reply.error : 'not confirmed');
      }
      pending = { finish, receive };
      client.once('close', () => finish('cancelled'));
      try {
        target = await resolve(JSON.parse(input));
        if (pending?.finish !== finish) return;
        if (!waiting.size) return finish('no visible tab');
        clearTimeout(deadline);
        deadline = setTimeout(() => finish('stale tab'), Math.min(1500, expires - Date.now()));
        for (const peer of waiting) peer.send(JSON.stringify({ probe: id }));
      } catch {
        finish('invalid target');
      }
    });
  });

  // Only claim the command socket after this exact Storybook has successfully bound its port.
  const unavailable = () => console.warn('[addon-colab] Local guidance socket unavailable');
  commands.on('error', unavailable);
  const listen = () => {
    const address = server.address();
    if (!address || typeof address === 'string' || address.address !== '127.0.0.1' || address.port !== port) return;
    try {
      const path = guidePath(String(port), true);
      if (lstatSync(path, { throwIfNoEntry: false })?.isSocket()) unlinkSync(path);
      commands.listen(path);
    } catch {
      unavailable();
    }
  };
  if (server.listening) listen();
  else server.once('listening', listen);
  server.once('close', () => {
    commands.close();
    for (const peer of peers.clients) peer.terminate();
  });
}
