import React from 'react';
import { markup } from '../canvas-grid.mjs';

export default { title: 'Checks/Grid', parameters: { layout: 'fullscreen' } };
function tile(index: number) {
  return {
    render: () => (
      <div
        onClick={(e) => {
          if (e.target instanceof HTMLButtonElement) e.target.textContent = 'Opened ' + index;
        }}
        dangerouslySetInnerHTML={{ __html: markup(index) }}
      />
    ),
  };
}
export const Tile_0 = tile(0);
export const Tile_1 = tile(1);
export const Tile_2 = tile(2);
export const Tile_3 = tile(3);
export const Tile_4 = tile(4);
export const Tile_5 = tile(5);
export const Tile_6 = tile(6);
export const Tile_7 = tile(7);
export const Tile_8 = tile(8);
export const Tile_9 = tile(9);
export const Tile_10 = tile(10);
export const Tile_11 = tile(11);
export const Tile_12 = tile(12);
export const Tile_13 = tile(13);
export const Tile_14 = tile(14);
export const Tile_15 = tile(15);
export const Tile_16 = tile(16);
export const Tile_17 = tile(17);
export const Tile_18 = tile(18);
