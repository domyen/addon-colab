import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
// The port and real working directory identify the preview. Directory permissions authorize the caller.
export function guidePath(port: string, create = false) {
  if (!process.getuid || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('Invalid port');
  const project = createHash('sha256').update(realpathSync(process.cwd())).digest('hex').slice(0, 16);
  const dir = `/tmp/colab-guide-${process.getuid()}-${project}`;
  if (create) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700)
    throw Error('Unsafe session directory');
  return dir + '/' + port + '.sock';
}
