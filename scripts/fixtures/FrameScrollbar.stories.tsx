// The image-like block gets shorter if a classic scrollbar takes space during measurement.
import React from 'react';

export default { title: 'Checks/FrameScrollbar', parameters: { layout: 'fullscreen' } };

export const Responsive = () => (
  <div style={{ background: '#151b22', color: 'white' }}>
    <div style={{ aspectRatio: '2 / 1' }} />
    <div data-scroll-panel style={{ height: 60, overflowY: 'auto' }}>
      <div style={{ height: 240 }}>Scrollable panel</div>
    </div>
    <div data-bottom style={{ height: 40.125 }}>
      End
    </div>
  </div>
);

export const ReservedGutter = () => (
  <>
    <style>{'html { scrollbar-gutter: stable; }'}</style>
    <Responsive />
  </>
);
