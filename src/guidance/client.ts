import { connect } from 'node:net';

import { guidePath } from './path';

/** Use the existing project/owner-scoped broker; never grant a tool direct access to the manager. */
export async function requestGuide(
  port: string,
  args: readonly string[],
  onWrite?: (at: number) => void,
): Promise<string> {
  const client = connect(guidePath(port));
  client.setTimeout(13_000, () => client.destroy(new Error('Local guidance request timed out.')));
  onWrite?.(Date.now());
  client.write(JSON.stringify(args) + '\n');
  let response = '';
  for await (const chunk of client) {
    response += chunk;
    if (response.length > 4096) {
      client.destroy();
      throw new Error('Invalid local guidance response.');
    }
  }
  return response;
}
