/** A single conversation owns the controlled draft in both the list and the pin card. */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpIcon, CheckIcon, CrossIcon, SparkleIcon } from '@storybook/icons';
import { styled } from 'storybook/theming/emotion';
import type { Author, Thread } from '../../collection-file';
import { NonModalPopover } from './NonModalPopover';
import { describeTarget, timeAgo } from './comment-pins';
import { repliesLabel, spokenExcerpt, waitingBadge } from './thread-list';
import { authorLabel, lengthHint } from './thread-ui';

const Card = styled.li(({ theme }) => ({
  position: 'relative',
  margin: '2px 0 6px',
  borderRadius: 6,
  color: theme.base === 'dark' ? theme.color.defaultText : '#2e3338',
  '--muted': theme.base === 'dark' ? theme.textMutedColor : 'hsl(212 10% 40%)',
  fontSize: 14,
  lineHeight: '18px',
  fontWeight: 400,
  transition: 'box-shadow 150ms ease-out',
  '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
  '&:hover, &:focus-within, &[data-colab-thread]': {
    background: theme.background.content,
    boxShadow: theme.base === 'dark' ? '0 0 0 1px ' + theme.appBorderColor : '0 3px 10px rgba(0,0,0,.08)',
  },
  '& [data-colab-thread-status-toggle]': { position: 'absolute', top: 4, right: 4, opacity: 0, pointerEvents: 'none' },
  '&:hover [data-colab-thread-status-toggle], &:focus-within [data-colab-thread-status-toggle]': {
    opacity: 1,
    pointerEvents: 'auto',
  },
  '@media (hover: none), (any-pointer: coarse)': {
    '& [data-colab-thread-status-toggle]': { opacity: 1, pointerEvents: 'auto' },
  },
}));

const Row = styled.button({
  display: 'grid',
  gridTemplateColumns: '20px minmax(0,1fr)',
  gap: '2px 8px',
  alignItems: 'start',
  width: '100%',
  padding: '8px 8px 10px',
  border: 0,
  margin: 0,
  background: 'transparent',
  color: 'inherit',
  borderRadius: 6,
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  '&:focus-visible': { outline: '2px solid #0069e0', outlineOffset: -2 },
  '&[data-status="resolved"]:not([aria-expanded="true"])': { opacity: 0.6 },
  '& > span': { gridColumn: 2, minWidth: 0, overflowWrap: 'anywhere' },
  '& > span:first-of-type': { gridColumn: 1 },
  '& [data-colab-thread-about]': { minWidth: 0, whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' },
  '& time': { marginLeft: 8, color: 'var(--muted)' },
  '& [data-colab-thread-excerpt]': {
    lineHeight: 1.45,
    whiteSpace: 'pre-wrap',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
  },
  '&[aria-expanded="true"] [data-colab-thread-excerpt]': { display: 'block', maxHeight: 100, overflowY: 'auto' },
});

const Face = styled.span({
  display: 'inline-grid',
  placeItems: 'center',
  flex: 'none',
  width: 16,
  height: 16,
  borderRadius: '50%',
  background: '#dcd0fc',
  color: '#482984',
  fontSize: 9,
  fontWeight: 700,
  lineHeight: 1,
  '&[data-avatar="agent"]': { background: '#f5f0fa', color: '#723aa6' },
});
export function Avatar({ author, large = false }: { author: Author; large?: boolean }) {
  return (
    <Face data-avatar={author} aria-hidden style={large ? { width: 18, height: 18 } : undefined}>
      {author === 'agent' ? <SparkleIcon size={10} /> : 'Y'}
    </Face>
  );
}

const Action = styled.button(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  minWidth: 28,
  minHeight: 28,
  padding: '6px 7px',
  borderRadius: 4,
  border: 0,
  background: 'transparent',
  color: 'var(--muted)',
  font: 'inherit',
  fontSize: 12,
  fontWeight: 700,
  lineHeight: '16px',
  cursor: 'pointer',
  '&:hover:not(:disabled)': { background: theme.base === 'dark' ? theme.background.hoverable : 'hsl(212 30% 95%)' },
  '&:focus-visible': { outline: '2px solid #0069e0', outlineOffset: -2 },
  '&:disabled, &[aria-disabled="true"]': { opacity: 0.5, cursor: 'default' },
  '&[aria-pressed="true"]': { color: theme.base === 'dark' ? '#99d689' : '#448028' },
}));

const Panel = styled.div(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  width: 320,
  maxWidth: 'var(--discussion-width, calc(100vw - 24px))',
  maxHeight: 'calc(100vh - 24px)',
  fontFamily: theme.typography.fonts.base,
  fontSize: 14,
  fontWeight: 400,
  lineHeight: '20px',
  color: theme.base === 'dark' ? theme.color.defaultText : '#2e3338',
  '--muted': theme.base === 'dark' ? theme.textMutedColor : '#5c6570',
  background: theme.background.content,
  borderRadius: 6,
  boxShadow: '0 0 3px rgba(0,0,0,.1), 0 5px 5px rgba(0,0,0,.05)',
  '& > [data-discussion-header]': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
    padding: '0 6px',
    borderBottom: '1px solid ' + theme.appBorderColor,
  },
}));

const History = styled.div({
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  maxHeight: 320,
  '&[data-colab-thread-messages]': { maxHeight: 'clamp(104px,100cqh - 250px,320px)' },
  'li:has([data-colab-reply-box][data-expanded]) &[data-colab-thread-messages]': {
    maxHeight: 'clamp(104px,100cqh - 370px,320px)',
  },
  overflowWrap: 'anywhere',
  lineHeight: '20px',
  '&:focus-visible': { outline: '2px solid #0069e0', outlineOffset: -2 },
  '& time': { color: 'var(--muted)' },
  '& p': { margin: 0, padding: '0 12px 12px 40px', whiteSpace: 'pre-wrap' },
  '& > :last-child p': { paddingBottom: 16 },
});
const Byline = styled.div({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 6px 0 12px',
  height: 28,
  boxSizing: 'content-box',
  '& b': { marginLeft: 6 },
});
const ReplyBox = styled.div(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '4px 6px 6px 12px',
  '&[data-expanded]': { alignItems: 'flex-start', '& > span': { marginTop: 12 } },
  '& > div': {
    display: 'flex',
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    borderRadius: 6,
    border: '1px solid transparent',
    padding: '1px 5px 1px 11px',
    background: theme.base === 'dark' ? theme.background.hoverable : 'hsl(210 50% 98%)',
  },
  '&[data-expanded] > div': {
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    padding: '10px 6px 0 12px',
    background: theme.background.content,
    '& button': { margin: '6px 0' },
  },
  '& > div:focus-within': { borderColor: '#0069e0', background: theme.background.content },
  '& textarea': {
    boxSizing: 'border-box',
    minWidth: 0,
    width: '100%',
    background: 'transparent',
    padding: 0,
    border: 0,
    resize: 'none',
    outline: 'none',
    font: 'inherit',
    lineHeight: '20px',
    color: 'inherit',
    minHeight: 22,
    maxHeight: 120,
  },
  '& small': { flex: 1, color: 'var(--muted)' },
}));

function When({ iso }: { iso: string }) {
  return (
    <time title={new Date(iso).toLocaleString()} dateTime={iso}>
      {timeAgo(iso).replace(' min', 'm').replace(' h', 'h').replace(' d', 'd')}
    </time>
  );
}

function Messages({ thread, popup }: { thread: Thread; popup: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const pane = ref.current;
    const last = pane?.lastElementChild;
    if (!pane || !last) return;
    const rect = pane.getBoundingClientRect();
    const scale = rect.height / pane.offsetHeight || 1;
    pane.scrollTop += Math.min(pane.scrollHeight, (last.getBoundingClientRect().top - rect.top) / scale);
  }, [thread.replies.length]);
  const messages = popup ? [thread, ...thread.replies] : thread.replies;
  if (!messages.length) return null;
  return (
    <History
      ref={ref}
      tabIndex={0}
      role="region"
      aria-label="Messages"
      data-colab-thread-messages={popup ? undefined : ''}
    >
      {messages.map((message) => (
        <div
          key={message.id}
          data-colab-message={popup ? undefined : ''}
          data-colab-reply={popup ? undefined : message.id}
          data-author={message.author}
        >
          <Byline>
            <Avatar author={message.author} />
            <b>{authorLabel(message.author)}</b>
            <When iso={message.createdAt} />
          </Byline>
          <p>{message.body}</p>
        </div>
      ))}
    </History>
  );
}

interface ReplyProps {
  text: string;
  busy: boolean;
  onChange: (text: string) => void;
  onSend: () => void;
}
function Reply({ text, busy, onChange, onSend, popup = false }: ReplyProps & { popup?: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const hint = lengthHint(text);
  const hintId = useId();
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
    // Grow within the list. Never scroll the page or the canvas while editing.
    const list = el.closest<HTMLElement>('[data-colab-thread-list]');
    const box = el.closest('[data-colab-reply-box]');
    if (list && box && el.ownerDocument.activeElement === el) {
      const view = list.getBoundingClientRect();
      const delta = box.getBoundingClientRect().bottom - view.bottom;
      if (delta > 0) list.scrollTop += Math.ceil((delta * list.offsetHeight) / view.height);
    }
  }, [text]);
  const disabled = busy || !text.trim() || !!hint?.over;
  const name = popup ? 'pin-reply' : 'reply';
  return (
    <ReplyBox data-colab-reply-box={popup ? undefined : ''} data-expanded={text ? '' : undefined}>
      <Avatar author="user" />
      <div>
        <textarea
          ref={field}
          rows={1}
          readOnly={busy}
          value={text}
          placeholder="Reply"
          aria-label="Reply"
          aria-describedby={hint ? hintId : undefined}
          aria-invalid={hint?.over}
          data-colab-composer={name}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) return;
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!disabled) onSend();
            }
          }}
        />
        {hint && (
          <small id={hintId} data-colab-length={name} data-over={hint.over ? '' : undefined} aria-live="polite">
            {hint.message}
          </small>
        )}
        <Action
          type="button"
          aria-label="Reply"
          title="Reply (Enter)"
          data-colab-submit={name}
          disabled={disabled}
          onClick={onSend}
        >
          <ArrowUpIcon
            size={14}
            style={{ border: '1px solid currentColor', borderRadius: '50%', boxSizing: 'border-box', padding: 2 }}
          />
        </Action>
      </div>
    </ReplyBox>
  );
}

// One transient buffer per thread, shared by both composers. Only its own row rerenders on input.
// A pending send survives changing filters or hiding and reopening the sidebar.
export type ReplyDrafts = Map<string, { text: string; pending?: Promise<void> }>;
function useReply(id: string, drafts: ReplyDrafts, onReply: RowProps['onReply']): ReplyProps {
  const [, refresh] = React.useReducer((n) => n + 1, 0);
  const draft = drafts.get(id);
  const pending = draft?.pending;
  React.useEffect(() => {
    if (pending) void pending.then(refresh);
  }, [pending]);
  return {
    text: draft?.text ?? '',
    busy: !!pending,
    onChange(text) {
      if (text) drafts.set(id, { text });
      else drafts.delete(id);
      refresh();
    },
    onSend() {
      if (!draft || draft.pending || !draft.text.trim()) return;
      draft.pending = onReply(id, draft.text)
        .then((ok) => {
          if (ok && drafts.get(id) === draft) drafts.delete(id);
        })
        .finally(() => {
          delete draft.pending;
        });
      refresh();
    },
  };
}

interface RowProps {
  thread: Thread;
  about: string;
  expanded: boolean;
  pin?: HTMLElement | null;
  readOnly: boolean;
  onToggle: () => void;
  onStatus: () => Promise<boolean> | void;
  drafts: ReplyDrafts;
  onReply: (id: string, text: string) => Promise<boolean>;
}
export function ThreadRow({ thread, about, expanded, pin, readOnly, onToggle, onStatus, drafts, onReply }: RowProps) {
  const reply = useReply(thread.id, drafts, onReply);
  const [saving, setSaving] = useState(false);
  const resolved = thread.status === 'resolved';
  const count = thread.replies.length;
  const label = resolved ? 'Reopen' : 'Resolve';
  const badge = waitingBadge(thread);
  const region = useId();
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pin && expanded && pin.ownerDocument.activeElement === pin) {
      panel.current?.querySelector<HTMLElement>('[role="region"]')?.focus({ preventScroll: true });
    }
  }, [pin, expanded]);
  const status = !readOnly && (
    <Action
      type="button"
      aria-pressed={resolved}
      aria-label={label}
      title={label}
      aria-disabled={saving}
      data-colab-thread-status-toggle={resolved ? 'reopen' : 'resolve'}
      onClick={async () => {
        if (saving) return;
        setSaving(true);
        try {
          await onStatus();
        } finally {
          setSaving(false);
        }
      }}
    >
      <CheckIcon size={14} />
      {resolved ? 'Resolved' : 'Resolve'}
    </Action>
  );
  const close = () => {
    onToggle();
    pin?.focus({ preventScroll: true });
  };
  return (
    <Card data-thread-id={thread.id} data-colab-thread={expanded ? thread.id : undefined}>
      <Row
        type="button"
        data-colab-thread-row={thread.id}
        data-status={thread.status}
        data-waiting={badge ? '' : undefined}
        aria-expanded={expanded}
        aria-controls={expanded ? region : undefined}
        aria-label={
          authorLabel(thread.author) +
          ': ' +
          spokenExcerpt(thread.body) +
          '. ' +
          about +
          '. ' +
          (count ? repliesLabel(count) : 'No replies') +
          (badge ? ', waiting on you' : '') +
          (resolved ? ', resolved' : '')
        }
        onClick={onToggle}
      >
        <Avatar author={thread.author} large />
        <span style={{ paddingRight: readOnly ? 0 : 76 }}>
          <b>{authorLabel(thread.author)}</b>
          <When iso={thread.createdAt} />
        </span>
        <span data-colab-thread-excerpt="" data-colab-message={expanded ? '' : undefined} data-author={thread.author}>
          {thread.body}
        </span>
        <span
          style={{ fontSize: 12, lineHeight: '16px', color: 'var(--muted)', marginTop: 2 }}
          data-colab-thread-about=""
          title={about}
        >
          {[
            count && !expanded ? repliesLabel(count) : null,
            badge,
            thread.anchor.type === 'element' ? describeTarget(thread.anchor.target) : null,
            resolved ? 'Resolved' : null,
          ]
            .filter(Boolean)
            .join(' · ') || about}
        </span>
      </Row>
      {status}
      {expanded && (
        <div id={region}>
          <Messages thread={thread} popup={false} />
          {!readOnly && <Reply {...reply} />}
          {pin && (
            <NonModalPopover
              anchor={pin}
              clip={pin.closest('[data-colab-collection-scroller]')}
              ariaLabel={'Discussion on ' + about}
              discussion
              onClose={(reason, target) => {
                if (reason === 'outside' && target?.closest('[data-colab-thread-sidebar]')) return;
                onToggle();
              }}
            >
              <Panel ref={panel} data-colab-discussion={thread.id}>
                <div data-discussion-header="">
                  {status}
                  <Action type="button" style={{ marginLeft: 'auto' }} aria-label="Close thread" onClick={close}>
                    <CrossIcon size={14} />
                  </Action>
                </div>
                <Messages thread={thread} popup />
                {!readOnly && <Reply {...reply} popup />}
              </Panel>
            </NonModalPopover>
          )}
        </div>
      )}
    </Card>
  );
}
