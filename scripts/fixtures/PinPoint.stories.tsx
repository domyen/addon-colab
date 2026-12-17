import React from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';

// A single large DOM target with recognizable coordinates and a real click side effect.
const chart = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
  <rect width="800" height="600" fill="#eaf2fa"/>
  <path d="M0 450H800M200 0V600" stroke="#7994ad" stroke-width="2"/>
  <circle cx="200" cy="450" r="36" fill="none" stroke="#0969da" stroke-width="3"/>
  <text x="232" y="495" font-family="sans-serif" font-size="22" fill="#164169">200, 450</text>
</svg>`;
const meta = { title: 'Checks/Pin point', parameters: { layout: 'fullscreen' } } satisfies Meta;
export default meta;
export const Image: StoryObj<typeof meta> = {
  render: () => (
    <div style={{ height: 600 }}>
      <img
        id="chart"
        alt="Review chart"
        width="800"
        height="600"
        style={{ display: 'block' }}
        src={'data:image/svg+xml,' + encodeURIComponent(chart)}
        onClick={(event) => (event.currentTarget.dataset.activated = 'true')}
      />
    </div>
  ),
};
