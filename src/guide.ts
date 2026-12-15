import { requestGuide } from './guidance/client';

const [port, ...args] = process.argv.slice(2);
try {
  if (args[0] === 'tour-mcp') {
    const { runTourMcp } = await import('./guidance/session-mcp');
    await runTourMcp(port ?? '', args.slice(1));
  } else if (args[0] === 'tour-session') {
    const { runSession } = await import('./guidance/session');
    await runSession(port ?? '', args.slice(1));
  } else {
    const response = await requestGuide(port ?? '', args);
    const result = JSON.parse(response);
    console.log(response);
    if (!result.ok) process.exitCode = 1;
  }
} catch (error) {
  console.error(
    (error as NodeJS.ErrnoException).code === 'EPERM'
      ? 'Local socket access denied.'
      : 'No acknowledgement. Check the preview directory, COLAB_GUIDANCE and port.',
  );
  process.exitCode = 1;
}
