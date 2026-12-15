import React, { useState } from 'react';

import type { Decorator, Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { styled } from 'storybook/theming/emotion';

import { withLightAndDark } from '../../stories-support';
import { StorybookThemeProvider } from '../../ui-theme';
import { StoryFrame } from './StoryFrame';
import { StoryFrameView } from './StoryFrameView';

const Stack = styled.div({ display: 'flex', flexDirection: 'column', gap: 24, padding: 16 });

const meta = {
  title: 'Addon/Story frame',
  component: StoryFrame,
  args: { storyId: 'example-button--primary', width: 320 },
} satisfies Meta<typeof StoryFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

const padded: Decorator = (Story) => (
  <div style={{ padding: 16 }}>
    <Story />
  </div>
);

/** Light and dark side by side, with room around the frame. */
const themed: Decorator[] = [padded, withLightAndDark];

/** Waits until every frame in the story has reached `status`. */
const waitForStatus = async (canvasElement: HTMLElement, status: string) =>
  waitFor(
    () => {
      const frames = [...canvasElement.querySelectorAll('[data-story-frame]')];
      expect(frames.length).toBeGreaterThan(0);
      for (const frame of frames) expect(frame.getAttribute('data-story-frame-status')).toBe(status);
    },
    { timeout: 10000 },
  );

/** The text the header's Live/Pause button shows, for each frame in the story. */
const liveLabels = (canvasElement: HTMLElement) =>
  [...canvasElement.querySelectorAll('[data-story-frame-live-toggle] span > span:not([aria-hidden])')].map(
    (label) => label.textContent,
  );

/** Paused (the default): animations finished and paused, no interaction. */
export const Paused: Story = {
  decorators: themed,
  args: { onRemove: () => {} },
  play: async ({ canvasElement }) => {
    await waitForStatus(canvasElement, 'ready');
    await expect(liveLabels(canvasElement)).toEqual(['Live', 'Live']);
  },
};

/** Live: interactive and hot-reloads. */
export const Live: Story = {
  decorators: themed,
  args: { live: true, onRemove: () => {} },
  play: async ({ canvasElement }) => {
    await waitForStatus(canvasElement, 'ready');
    await expect(canvasElement.querySelector('[data-story-frame-live]')).not.toBeNull();
    await expect(liveLabels(canvasElement)).toEqual(['Pause', 'Pause']);
  },
};

/** The item's note shows under the header. */
export const WithNote: Story = {
  decorators: themed,
  args: {
    storyId: 'example-header--logged-in',
    // Narrow enough that the header (and its Live/Pause button) fits each light/dark pane.
    width: 420,
    note: 'Check the avatar spacing against the new header spec.',
    onRemove: () => {},
  },
};

/** A given height: the story scrolls inside the frame. */
export const FixedHeight: Story = {
  decorators: themed,
  args: { storyId: 'example-page--logged-out', width: 420, height: 200 },
};

/** A paused animation: the spinner stops on its last frame. */
export const PausedAnimation: Story = {
  decorators: themed,
  args: { storyId: 'addon-story-frame-animated-target--spinning' },
};

/** Height of the content of `FullPageTarget.stories.tsx`. */
const FULL_PAGE_CONTENT_HEIGHT = 120;

/** The body's height, for each frame in the story. */
const bodyHeights = (canvasElement: HTMLElement) =>
  [...canvasElement.querySelectorAll<HTMLElement>('[data-story-frame-iframe]')].map(
    (iframe) => iframe.getBoundingClientRect().height,
  );

/**
 * Stories that fill the viewport (`min-height: 100vh`) measure to their content, padded (plus
 * Storybook's 1rem padding) or fullscreen, and stay that height instead of growing with the frame.
 */
export const FillsViewport: Story = {
  decorators: [
    padded,
    (Story) => (
      <StorybookThemeProvider theme="light">
        <Story />
      </StorybookThemeProvider>
    ),
  ],
  render: (args) => (
    <Stack>
      <StoryFrame {...args} storyId="addon-story-frame-full-page-target--padded" />
      <StoryFrame {...args} storyId="addon-story-frame-full-page-target--fullscreen" />
    </Stack>
  ),
  play: async ({ canvasElement }) => {
    await waitForStatus(canvasElement, 'ready');
    const expected = [FULL_PAGE_CONTENT_HEIGHT + 32, FULL_PAGE_CONTENT_HEIGHT];
    await waitFor(() => expect(bodyHeights(canvasElement)).toEqual(expected), { timeout: 5000 });
    // Still that height a little later: no feedback loop with the frame's own height.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await expect(bodyHeights(canvasElement)).toEqual(expected);
  },
};

/** The story id is not in this Storybook. */
export const Missing: Story = {
  decorators: themed,
  args: { storyId: 'example-gone--no-longer-here', onRemove: () => {} },
  play: async ({ canvasElement }) => {
    await waitForStatus(canvasElement, 'missing');
    await expect(within(canvasElement).getAllByText('This story no longer exists')).toHaveLength(2);
  },
};

/** Laid out at a desktop width and drawn at a quarter of the size, as a grid card does. */
export const Scaled: Story = {
  decorators: themed,
  args: { storyId: 'example-page--logged-out', width: 1280, height: 800, scale: 0.25, onRemove: () => {} },
};

/** The states below are drawn by the view directly, so they hold still for screenshots. */
const view = {
  storyId: 'example-button--primary',
  title: 'Button / Primary',
  fullTitle: 'Example/Button › Primary',
  href: '#',
  width: 320,
  bodyHeight: 120,
  live: false,
  onLiveChange: () => {},
  onRemove: () => {},
  onRetry: () => {},
};

export const Loading: Story = {
  decorators: themed,
  render: () => <StoryFrameView {...view} status={{ kind: 'loading' }} />,
};

/** Far from the viewport: a placeholder of the same size, no iframe. */
export const Placeholder: Story = {
  decorators: themed,
  render: () => <StoryFrameView {...view} status={{ kind: 'idle' }} />,
};

export const MissingState: Story = {
  name: 'Missing (view)',
  decorators: themed,
  render: () => <StoryFrameView {...view} storyId="example-gone--no-longer-here" status={{ kind: 'missing' }} />,
};

export const ErrorState: Story = {
  name: 'Error',
  decorators: themed,
  render: () => (
    <StoryFrameView
      {...view}
      bodyHeight={160}
      status={{
        kind: 'error',
        message: 'Cannot read properties of undefined (reading "label")',
        detail: 'TypeError: Cannot read properties of undefined (reading "label")\n    at Button (Button.tsx:12:20)',
      }}
    />
  ),
};

const EXAMPLES = [
  'addon-story-frame-animated-target--spinning',
  'example-button--primary',
  'example-button--secondary',
  'example-header--logged-in',
  'example-button--large',
  'example-header--logged-out',
  'example-button--small',
];

function ManyFrames({ count }: { count: number }) {
  const [live, setLive] = useState<Record<number, boolean>>({});
  return (
    <Stack data-story-frame-list="">
      {Array.from({ length: count }, (_, index) => (
        <StoryFrame
          key={index}
          storyId={EXAMPLES[index % EXAMPLES.length]!}
          width={480}
          note={index === 0 ? 'Paused by default: this spinner should not move.' : undefined}
          live={live[index] ?? false}
          onLiveChange={(next) => setLive((current) => ({ ...current, [index]: next }))}
        />
      ))}
    </Stack>
  );
}

/**
 * Twenty frames down the page: only the frames near the viewport have an iframe; the rest are
 * same-size placeholders until scrolled to. Used by scripts/check-story-frame.mjs.
 */
export const Many: Story = {
  decorators: [
    (Story) => (
      <StorybookThemeProvider theme="light">
        <Story />
      </StorybookThemeProvider>
    ),
  ],
  parameters: { layout: 'fullscreen', chromatic: { disableSnapshot: true } },
  render: () => <ManyFrames count={20} />,
};
