import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { openTour } from './session';

// Optional direct attachment for hosts that can launch an approved foreground
// stdio tool. No discovery endpoint, no registration, no port supplied by a call.
export async function runTourMcp(port: string, args: string[]) {
  const pins = [...(args[1]?.split(',') ?? []), ...(args[3]?.split(',') ?? [])];
  const server = new McpServer({ name: 'colab-tour', version: '1.0.0' });
  let reply: object | undefined;
  const resolutions = new Map<number, object>();
  const tour = openTour(port, args, (event) => {
    if ('resolution' in event && 'seq' in event && typeof event.seq === 'number') resolutions.set(event.seq, event);
    else reply = event;
  });
  let pending: Promise<void> | undefined;
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearTimeout(idle);
    clearTimeout(limit);
    try {
      await pending;
      await tour.close();
    } finally {
      await server.close();
    }
  };
  const expire = () => void stop();
  const idle = setTimeout(expire, 90000);
  const limit = setTimeout(expire, 600000);
  const response = (value: object) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    isError: 'error' in value,
  });
  const seq = z.number().int().min(1).max(100);
  const key = z.string().regex(/^[\w-]{1,100}$/);
  server.registerTool(
    'tour_turn',
    {
      description:
        'One ordered move. Start with show and pin, then next or previous with the last confirmed from ID. Only on next, include resolve equal to from when expressly approved. Use end to stop. Speak the confirmed position only, or a blocker. A queued resolution is not confirmation.',
      inputSchema: z.strictObject({
        seq,
        action: z.enum(['show', 'next', 'previous', 'end']),
        pin: key.optional(),
        from: key.optional(),
        resolve: key.optional(),
        handoffAt: z.number().int().positive().safe().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async (command) => {
      if (pending || stopping) return response({ error: 'busy' });
      idle.refresh();
      reply = undefined;
      pending = tour.step(command);
      try {
        await pending;
        const result: object = reply ?? { error: 'unconfirmed' };
        if ('confirmed' in result && result.confirmed === true && 'pin' in result && typeof result.pin === 'string') {
          const position = pins.indexOf(result.pin) + 1;
          if (position) return response({ ...result, position, total: pins.length });
        }
        return response(result);
      } finally {
        pending = undefined;
        if (tour.done) setImmediate(expire);
      }
    },
  );
  server.registerTool(
    'tour_resolution',
    {
      description: 'Check the result of an explicitly requested prior resolution by sequence in this session.',
      inputSchema: z.strictObject({ seq }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ seq }) => response(resolutions.get(seq) ?? { seq, resolution: 'unconfirmed' }),
  );
  const transport = new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 16384 });
  process.stdin.once('end', expire);
  server.server.onclose = expire;
  try {
    await server.connect(transport);
  } catch (error) {
    await stop();
    throw error;
  }
}
