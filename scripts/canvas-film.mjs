// Observe output independently of DOM readiness. The common focal crop contains
// the saturated body in every destination, including the Live document.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
export const out = process.env.OUT ?? '.';
export async function film(page, name, clip) {
  const client = await page.context().newCDPSession(page),
    frames = [];
  client.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    void client.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    frames.push({ data, time: metadata.timestamp });
  });
  await page.screenshot({ clip, path: join(out, name + '-before.png') });
  await client.send('Page.startScreencast', {
    format: 'jpeg',
    quality: 85,
    maxWidth: 1344,
    maxHeight: 824,
    everyNthFrame: 1,
  });
  await page.waitForTimeout(100);
  return async () => {
    await page.screenshot({ clip, path: join(out, name + '-after.png') });
    await client.send('Page.stopScreencast');
    await client.detach();
    const metrics = [];
    for (const { data, time } of frames) {
      const stats = await page.evaluate(
        async ({ data, clip }) => {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
          const ctx = new OffscreenCanvas(48, 24).getContext('2d');
          const k = bitmap.width / innerWidth;
          ctx.drawImage(bitmap, clip.x * k, clip.y * k, clip.width * k, clip.height * k, 0, 0, 48, 24);
          bitmap.close();
          const d = ctx.getImageData(0, 0, 48, 24).data;
          let color = 0,
            white = 0;
          for (let i = 0; i < d.length; i += 4) {
            const rgb = [d[i], d[i + 1], d[i + 2]];
            if (Math.max(...rgb) - Math.min(...rgb) > 55) color++;
            if (Math.min(...rgb) > 232) white++;
          }
          return { color: color / 1152, white: white / 1152 };
        },
        { data, clip },
      );
      const file = name + '-' + metrics.length + '.jpg';
      writeFileSync(join(out, file), Buffer.from(data, 'base64'));
      metrics.push({ file, time, ...stats });
    }
    writeFileSync(join(out, name + '.json'), JSON.stringify({ clip, metrics }));
    const failures = metrics.filter((s) => s.color < 0.55 || s.white > 0.25);
    console.log(name, metrics.length, 'output samples, flat or white', failures.slice(0, 3));
    assert(metrics.length >= 2, 'missing transition samples');
    assert.equal(failures.length, 0, name + ' lost body pixels');
  };
}
