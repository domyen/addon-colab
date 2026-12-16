import React, { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { styled } from 'storybook/theming/emotion';

import type { Anchor, Author, StoryItem, Thread } from '../../collection-file';
import { withLightAndDark } from '../../stories-support';
import { LONG_AGENT_REPLY, LONG_DRAFT, LONG_URL, LONG_USER_COMMENT, URL_COMMENT } from './long-comment-text';
import { ThreadSidebar, type ThreadSidebarProps } from './ThreadSidebar';

const items: StoryItem[] = [
  { id: 'item-button', storyId: 'example-button--primary' },
  { id: 'item-header', storyId: 'example-header--logged-in' },
  { id: 'item-page', storyId: 'example-page--logged-out' },
];

const NOW = Date.now();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function message(id: string, author: Author, body: string, minutesAgo: number) {
  return { id, author, body, createdAt: ago(minutesAgo) };
}

function thread(
  id: string,
  anchor: Anchor,
  author: Author,
  body: string,
  minutesAgo: number,
  replies: ReturnType<typeof message>[] = [],
  resolved = false,
): Thread {
  return {
    id,
    author,
    body,
    anchor,
    status: resolved ? 'resolved' : 'open',
    createdAt: ago(minutesAgo),
    ...(resolved ? { resolvedAt: ago(1) } : {}),
    replies,
  };
}

const logIn: Anchor = {
  type: 'element',
  itemId: 'item-header',
  target: {
    storyId: 'example-header--logged-in',
    title: 'Example/Header',
    importPath: './src/stories/Header.stories.ts',
    selector: 'button',
    html: '<button>Log out</button>',
    text: 'Log out',
    role: 'button',
    name: 'Log out',
  },
};

const populated: Thread[] = [
  thread(
    't-collection',
    { type: 'collection' },
    'agent',
    'I grouped the checkout stories here. Anything missing?',
    180,
  ),
  thread(
    't-button',
    { type: 'story', itemId: 'item-button', storyId: 'example-button--primary' },
    'user',
    'The primary button looks too saturated in dark mode.',
    120,
    [message('r1', 'agent', 'Toned it down to the 600 shade. Can you check again?', 30)],
  ),
  thread('t-logout', logIn, 'user', 'Log out should be a secondary button.', 90, [
    message('r2', 'agent', 'Done, it now uses the secondary variant.', 60),
    message('r3', 'user', 'Thanks! Also check the spacing next to the avatar.', 45),
  ]),
  thread(
    't-header',
    { type: 'story', itemId: 'item-header', storyId: 'example-header--logged-in' },
    'user',
    'Header height jumps between logged in and out.',
    300,
    [],
    true,
  ),
  thread(
    't-removed',
    { type: 'story', itemId: 'item-gone', storyId: 'example-page--logged-in' },
    'agent',
    'This story was removed from the collection; keeping the note for later.',
    600,
  ),
];

const long: Thread = thread(
  't-long',
  logIn,
  'user',
  'Message 1: the Log out button wraps at small widths.',
  200,
  Array.from({ length: 39 }, (_, index) =>
    message(
      `long-${index + 2}`,
      index % 2 === 0 ? 'agent' : 'user',
      `Message ${index + 2}: ${index % 2 === 0 ? 'Tried another fix; take a look.' : 'Still wraps on the tablet viewport, see the screenshot in the PR.'}`,
      199 - index * 4,
    ),
  ),
);

/** Threads whose messages are 3–4 paragraphs of review, from you and from the agent, and a long URL. */
const longThreads: Thread[] = [
  thread(
    't-long-user',
    { type: 'story', itemId: 'item-page', storyId: 'example-page--logged-out' },
    'user',
    LONG_USER_COMMENT,
    240,
    [message('long-r1', 'agent', LONG_AGENT_REPLY, 60)],
  ),
  thread('t-long-agent', logIn, 'agent', LONG_AGENT_REPLY, 200, [message('long-r2', 'user', LONG_DRAFT, 30)]),
  thread(
    't-long-url',
    { type: 'story', itemId: 'item-button', storyId: 'example-button--primary' },
    'user',
    LONG_URL,
    100,
    [message('long-r3', 'agent', URL_COMMENT, 20)],
  ),
];

const sidebars = (canvasElement: HTMLElement) => [
  ...canvasElement.querySelectorAll<HTMLElement>('[data-colab-thread-sidebar]'),
];

/** In each sidebar (light and dark): no message is wider than its box, and the reply box is in view. */
async function expectLongConversation(canvasElement: HTMLElement) {
  for (const sidebar of sidebars(canvasElement)) {
    const pane = sidebar.querySelector<HTMLElement>('[data-colab-thread-messages]')!;
    const box = sidebar.querySelector<HTMLElement>('[data-colab-reply-box]')!;
    await waitFor(() => expect(pane.scrollHeight).toBeGreaterThan(pane.clientHeight));
    for (const body of pane.querySelectorAll<HTMLElement>('[data-colab-message] p')) {
      await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
    }
    await expect(pane.scrollWidth).toBeLessThanOrEqual(pane.clientWidth);
    await expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(sidebar.getBoundingClientRect().bottom + 1);
    // The latest message is taller than the pane: it opens at its start, author and time in view.
    const latest = pane.querySelector<HTMLElement>('[data-colab-message]:last-child > div')!;
    const top = latest.getBoundingClientRect().top - pane.getBoundingClientRect().top;
    await expect(top).toBeGreaterThanOrEqual(0);
    await expect(top).toBeLessThan(40);
  }
}

const Frame = styled.div({ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'flex-end' });

/** The sidebar with its state (open thread, replies) kept in the story, as the page keeps it. */
function Stateful(props: ThreadSidebarProps) {
  const [threads, setThreads] = useState(props.threads);
  const [openId, setOpenId] = useState(props.openId);
  const update = (id: string, change: (thread: Thread) => Thread) =>
    setThreads((list) => list.map((entry) => (entry.id === id ? change(entry) : entry)));
  return (
    <Frame>
      <ThreadSidebar
        {...props}
        threads={threads}
        openId={openId}
        onJump={(id) => {
          props.onJump(id);
          setOpenId(id);
        }}
        onClose={() => {
          props.onClose();
          setOpenId(null);
        }}
        onReply={async (id, body) => {
          await props.onReply(id, body);
          update(id, (entry) => ({
            ...entry,
            replies: [...entry.replies, message(`new-${entry.replies.length}`, 'user', body, 0)],
          }));
          return true;
        }}
        onResolve={(id) => {
          void props.onResolve(id);
          update(id, (entry) => ({ ...entry, status: 'resolved', resolvedAt: ago(0) }));
        }}
        onReopen={(id) => {
          void props.onReopen(id);
          update(id, (entry) => {
            const reopened = { ...entry, status: 'open' as const };
            delete reopened.resolvedAt;
            return reopened;
          });
        }}
      />
    </Frame>
  );
}

const meta = {
  title: 'Addon/Thread sidebar',
  component: ThreadSidebar,
  decorators: [withLightAndDark],
  parameters: { layout: 'fullscreen', paneHeight: 520 },
  render: (args) => <Stateful {...args} />,
  args: {
    threads: populated,
    items,
    openId: null,
    zoom: 1,
    onJump: fn(),
    onClose: fn(),
    onReply: fn(async () => true),
    onResolve: fn(),
    onReopen: fn(),
    onCollapse: fn(),
  },
} satisfies Meta<typeof ThreadSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A collection without threads: how to start one. */
export const Empty: Story = {
  args: { threads: [] },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getAllByText('No threads yet')).toHaveLength(2);
  },
};

/** Threads grouped by where they are, open first, with counts on the filters and groups. */
export const Populated: Story = {
  play: async ({ canvasElement, args }) => {
    const [light] = canvasElement.querySelectorAll<HTMLElement>('[data-colab-thread-sidebar]');
    const sidebar = within(light!);
    await expect(sidebar.getByRole('radio', { name: 'Open: 4' })).toHaveAttribute('aria-checked', 'true');
    const groups = [...light!.querySelectorAll('[data-colab-thread-group]')].map((group) =>
      group.getAttribute('data-colab-thread-group'),
    );
    await expect(groups).toEqual(['collection', 'item-button', 'item-header', 'removed']);
    await userEvent.click(sidebar.getByRole('radio', { name: 'Waiting on me: 3' }));
    await expect(light!.querySelectorAll('[data-colab-thread-row]')).toHaveLength(3);
    await userEvent.click(sidebar.getByRole('radio', { name: 'Resolved: 1' }));
    await expect(light!.querySelector('[data-colab-thread-row]')).toHaveAttribute('data-colab-thread-row', 't-header');
    await userEvent.click(sidebar.getByRole('radio', { name: 'Open: 4' }));
    await userEvent.click(light!.querySelector<HTMLElement>('[data-colab-thread-row="t-logout"]')!);
    await expect(args.onJump).toHaveBeenCalledWith('t-logout');
    await waitFor(() => expect(light!.querySelectorAll('[data-colab-message]')).toHaveLength(3));
    const row = light!.querySelector<HTMLElement>('[data-colab-thread-row="t-logout"]')!;
    await expect(row).toHaveFocus();
    await expect(row).toHaveAttribute('aria-expanded', 'true');
    await expect(light!.querySelectorAll('[data-colab-thread-row]')).toHaveLength(4);
    await userEvent.type(sidebar.getByRole('textbox'), 'Keep jk');
    await userEvent.click(sidebar.getByRole('button', { name: 'Next comment' }));
    const last = light!.querySelector('[data-colab-thread-row="t-removed"]');
    await expect(last).toHaveFocus();
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(sidebar.getByRole('textbox')).toHaveValue('');
    await userEvent.keyboard('j');
    await expect(last).toHaveFocus();
    await userEvent.keyboard('k');
    await expect(row).toHaveFocus();
    await expect(sidebar.getByRole('textbox')).toHaveValue('Keep jk');
    await userEvent.keyboard('{Escape}');
    await expect(row).toHaveFocus();
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    await expect(sidebar.getByRole('textbox')).toHaveValue('Keep jk');
    await userEvent.click(row);
    await expect(row).toHaveAttribute('aria-expanded', 'false');
    await expect(args.onReply).not.toHaveBeenCalled();
    await expect(args.onResolve).not.toHaveBeenCalled();
  },
};

export const InlineThreads: Story = {};
export const ReadOnly: Story = { args: { readOnly: true, openId: 't-logout' } };

/** A conversation open, with Resolve, the agent's messages set apart, and the reply box. */
export const Conversation: Story = { args: { openId: 't-logout' } };

/**
 * A 40-message thread: the messages scroll between the header and the reply box, which stays in
 * view; the latest message is shown first, and a new one scrolls into view.
 */
export const LongThread: Story = {
  args: { threads: [long, ...populated], openId: 't-long' },
  play: async ({ canvasElement }) => {
    const [light] = canvasElement.querySelectorAll<HTMLElement>('[data-colab-thread-sidebar]');
    const pane = light!.querySelector<HTMLElement>('[data-colab-thread-messages]')!;
    const box = light!.querySelector<HTMLElement>('[data-colab-reply-box]')!;
    await expect(light!.querySelectorAll('[data-colab-message]')).toHaveLength(40);
    await expect(pane.scrollHeight).toBeGreaterThan(pane.clientHeight);
    await waitFor(() => expect(pane.scrollTop + pane.clientHeight).toBeGreaterThanOrEqual(pane.scrollHeight - 1));
    const sidebarRect = light!.getBoundingClientRect();
    await expect(box.getBoundingClientRect().bottom).toBeLessThanOrEqual(sidebarRect.bottom + 1);
    await userEvent.type(within(box).getByRole('textbox'), 'Message 41: fixed now.');
    await userEvent.click(within(box).getByRole('button', { name: 'Reply' }));
    await waitFor(() => expect(light!.querySelectorAll('[data-colab-message]')).toHaveLength(41));
    await waitFor(() => expect(pane.scrollTop + pane.clientHeight).toBeGreaterThanOrEqual(pane.scrollHeight - 1));
  },
};

/** Threads whose first message is 3–4 paragraphs or one long URL: each row shows two lines of it. */
export const LongFirstComments: Story = {
  args: { threads: longThreads },
  parameters: { paneHeight: 600 },
  play: async ({ canvasElement }) => {
    for (const sidebar of sidebars(canvasElement)) {
      for (const id of ['t-long-user', 't-long-agent', 't-long-url']) {
        const row = sidebar.querySelector<HTMLElement>(`[data-colab-thread-row="${id}"]`)!;
        const excerpt = row.querySelector<HTMLElement>('[data-colab-thread-excerpt]')!;
        const lineHeight = parseFloat(getComputedStyle(excerpt).lineHeight);
        await expect(Math.round(excerpt.getBoundingClientRect().height / lineHeight)).toBe(2);
        await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
        await expect(row.getAttribute('aria-label')!.length).toBeLessThan(300);
      }
    }
  },
};

/** Your long review comment and the agent's long answer: they scroll between the header and the reply box. */
export const LongConversation: Story = {
  args: { threads: longThreads, openId: 't-long-user' },
  play: async ({ canvasElement }) => expectLongConversation(canvasElement),
};

/** The agent's long question and your long answer. */
export const LongConversationFromAgent: Story = {
  args: { threads: longThreads, openId: 't-long-agent' },
  play: async ({ canvasElement }) => expectLongConversation(canvasElement),
};

/** A 500-character URL with no break in it, as the first message and inside a reply: it wraps. */
export const LongUrl: Story = {
  args: { threads: longThreads, openId: 't-long-url' },
  play: async ({ canvasElement }) => {
    for (const sidebar of sidebars(canvasElement)) {
      const pane = sidebar.querySelector<HTMLElement>('[data-colab-thread-messages]')!;
      for (const body of pane.querySelectorAll<HTMLElement>('[data-colab-message] p')) {
        await expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth);
      }
      await expect(sidebar.scrollWidth).toBeLessThanOrEqual(sidebar.clientWidth);
    }
  },
};

/**
 * The reply box holding a three-paragraph answer to the agent: it grows to six lines, then scrolls;
 * Reply stays in view.
 */
export const LongReplyDraft: Story = {
  args: { threads: longThreads, openId: 't-long-user' },
  play: async ({ canvasElement }) => {
    for (const sidebar of sidebars(canvasElement)) {
      const box = sidebar.querySelector<HTMLElement>('[data-colab-reply-box]')!;
      const field = within(box).getByRole('textbox');
      await userEvent.click(field);
      await userEvent.paste(LONG_DRAFT);
      await waitFor(() => expect(field.scrollHeight).toBeGreaterThan(field.clientHeight));
      const button = within(box).getByRole('button', { name: 'Reply' });
      await expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(sidebar.getBoundingClientRect().bottom);
      field.scrollTop = 0;
      field.blur();
    }
  },
};
