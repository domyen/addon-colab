// The browser check distinguishes a genuine native click from an authored
// Storybook play function. Merely panning into a story must not run the script.
import React, { useState } from 'react';
import type { StoryObj } from '@storybook/react-vite';

function Counter() {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount((n) => n + 1)}>Count: {count}</button>;
}
export default { title: 'Checks/Auto Live Counter', component: Counter };
const play: NonNullable<StoryObj<typeof Counter>['play']> = ({ canvasElement }) => {
  canvasElement.querySelector('button')?.click();
};
export const First = { play };
export const Second = { play };
