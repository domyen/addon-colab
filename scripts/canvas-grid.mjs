// One source for the real Storybook stories and the browser-rendered overview PNGs.
// Two 1200px footprints and three navigation footprints have no image tier.
export const grid = [
  [1200, 1800],
  [768, 960],
  [375, 1250],
  [1200, 73, 'real'],
  [1200, 1300, 'band'],
  [768, 1800],
  [375, 1100],
  [768, 210, 'real'],
  [1200, 960],
  [1200, 1440],
  [375, 1600],
  [1200, 920, 'real'],
  [768, 1300],
  [375, 180, 'real'],
  [768, 1180],
  [1200, 1260],
  [375, 1100, 'real'],
  [768, 1260],
  [1200, 1600],
].map(([width, height, kind = 'whole'], i) => ({
  id: 'tile-' + i,
  storyId: 'checks-grid--tile-' + i,
  width,
  height,
  kind,
  color: 'hsl(' + ((i * 47 + 188) % 360) + ' 75% 36%)',
  path:
    '/iframe.html?id=checks-grid--tile-' +
    i +
    '&viewMode=story&embed=true&freeze=finished&globals=viewport.value%3A' +
    width +
    '-100pct',
}));
export function markup(i) {
  const { height, color } = grid[i];
  const stripe =
    '<div style="display:flex;justify-content:space-between;background:#0002;padding:12px"><b>Left ' +
    i +
    '</b><span>Canvas detail • ' +
    i +
    '</span><b>Right ' +
    i +
    '</b></div>';
  return (
    '<main data-grid="' +
    i +
    '" style="height:' +
    height +
    'px;overflow:hidden;background:' +
    color +
    ';color:white;font:18px sans-serif">' +
    '<button style="margin:8px;padding:6px 16px">Open ' +
    i +
    '</button><strong>Review ' +
    i +
    '</strong>' +
    ('<div style="height:160px">' + stripe + '</div>').repeat(Math.ceil(height / 160)) +
    '</main>'
  );
}
