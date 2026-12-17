/** A single conversation owns the controlled draft in both the list and the pin card. */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpIcon, CheckIcon, CrossIcon, SparkleIcon } from '@storybook/icons';
import { styled } from 'storybook/theming/emotion';
import type { Author, Thread } from '../../collection-file';
import { newReplyId, type ReplyDrafts } from './reply-drafts';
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
  scrollMarginTop: 36,
  font: 'inherit',
  textAlign: 'left',
  cursor: 'pointer',
  '&:focus-visible': { outline: '2px solid #0069e0', outlineOffset: -2 },
  '&[data-status="resolved"]:not([aria-expanded="true"])': { opacity: 0.6 },
  '& > span': { gridColumn: 2, minWidth: 0, overflowWrap: 'anywhere' },
  '& > span:first-of-type': { gridColumn: 1 },
  '&[aria-expanded="true"] [data-colab-thread-about]:not([data-context])': { display: 'none' },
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
  '&[aria-expanded="true"] [data-colab-thread-excerpt]': { display: 'block', overflow: 'visible' },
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
  maxHeight: 'var(--discussion-height, min(560px, 100vh - 24px))',
  '& > *': { flexShrink: 0 },
  '@media (max-width: 640px)': { '& [data-discussion-header] button': { padding: '4px', fontSize: 11 } },
  '& [data-full-thread]': { display: 'none' },
  '&[data-preview] [data-full-thread]': { display: 'inline-flex' },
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

const History = styled.div(({ theme }) => ({
  overflowWrap: 'anywhere',
  lineHeight: '20px',
  '& time': { color: 'var(--muted)' },
  '& p': { margin: 0, whiteSpace: 'pre-wrap' },
  '& [data-author]': { padding: '0 12px 12px 40px' },
  '& > div:last-child': { paddingBottom: 16 },
  '&[data-colab-thread-messages]': {
    marginLeft: 16,
    borderLeft: '1px solid ' + theme.appBorderColor,
    '& [data-author]': { padding: '0 8px 8px 36px' },
    '& [data-author] > div': { height: '24px', paddingTop: 0 },
  },
  '&[data-pin-messages] p': {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 'var(--lines, 4)',
    overflow: 'clip',
  },
}));

const Earlier = styled(Action)(({ theme }) => ({
  margin: '0 0 6px 28px',
  color: theme.base === 'dark' ? '#91caff' : '#0062b8',
  scrollMarginTop: 36,
}));

const Byline = styled.div({
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  marginLeft: -28,
  paddingTop: 6,
  height: 28,
  boxSizing: 'content-box',
  '& b': { marginLeft: 6 },
});
const ReplyBox = styled.div(({ theme }) => ({
  '&[data-colab-reply-box]': {
    position: 'sticky',
    bottom: 0,
    background: theme.background.content,
    borderRadius: '0 0 6px 6px',
    padding: 8,
    boxShadow: '0 -5px 6px -3px ' + theme.background.content,
  },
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
    '& textarea': { flex: '0 0 100%' },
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
    maxHeight: 'min(120px, 18vh)',
  },
  '& textarea::placeholder': { color: 'var(--muted)', opacity: 1 },
  '& small': {
    flex: '1 1 100px',
    minWidth: 0,
    overflowWrap: 'anywhere',
    lineHeight: '16px',
    color: 'var(--muted)',
    '&[data-over]': { color: theme.base === 'dark' ? '#ffad9e' : '#b42318' },
  },
}));

function When({ iso }: { iso: string }) {
  return (
    <time title={new Date(iso).toLocaleString()} dateTime={iso}>
      {timeAgo(iso).replace(' min', 'm').replace(' h', 'h').replace(' d', 'd')}
    </time>
  );
}

const PREVIEW_REPLIES = 3;

function Message({ message, popup = false }: { message: Thread['replies'][number]; popup?: boolean }) {
  return (
    <div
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
  );
}

function Replies({ thread, showAll, toggle }: { thread: Thread; showAll: boolean; toggle: () => void }) {
  const id = useId();
  const earlier = thread.replies.length - PREVIEW_REPLIES;
  if (!thread.replies.length) return null;
  return (
    <History data-colab-thread-messages="">
      {earlier > 0 && (
        <Earlier type="button" aria-expanded={showAll} aria-controls={id} onClick={toggle}>
          {showAll ? 'Show fewer replies' : 'Show ' + earlier + ' earlier ' + (earlier === 1 ? 'reply' : 'replies')}
        </Earlier>
      )}
      {earlier > 0 && (
        <div id={id} hidden={!showAll} style={{ padding: 0 }}>
          {showAll && thread.replies.slice(0, earlier).map((message) => <Message key={message.id} message={message} />)}
        </div>
      )}
      {thread.replies.slice(-PREVIEW_REPLIES).map((message) => (
        <Message key={message.id} message={message} />
      ))}
    </History>
  );
}

// The pin is a preview, not a second scrolling conversation. Budget the space left
// after the controls and draft, keeping the latest exchange in a short viewport.
function PinMessages({ thread }: { thread: Thread }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const history = ref.current!;
    const panel = history.parentElement!;
    const header = panel.firstElementChild!;
    const form = history.nextElementSibling;
    const positioner = panel.parentElement!;
    const fit = () => {
      const room = parseFloat(getComputedStyle(panel).maxHeight) - header.clientHeight - 1 - (form?.clientHeight ?? 0);
      const items = Array.from(history.children) as HTMLElement[];
      const bodies = items.map((item) => item.querySelector('p')!);
      for (const item of items) if (item.hidden) item.hidden = false;
      const heights = bodies.map((body) => body.scrollHeight);
      const spacing = items.map((item, i) => item.offsetHeight - bodies[i]!.offsetHeight);
      let start = 0;
      const height = (lines: number) =>
        heights.slice(start).reduce((h, v, i) => h + spacing[start + i]! + Math.min(v, 20 * lines), 0);
      while (start < items.length && height(1) > room) start++;
      let lines = 4;
      while (lines > 1 && height(lines) > room) lines--;
      items.forEach((item, i) => {
        item.hidden = i < start;
      });
      history.style.setProperty('--lines', String(lines));
      panel.toggleAttribute(
        'data-preview',
        start > 0 || thread.replies.length > PREVIEW_REPLIES || heights.some((v) => v > lines * 20),
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(panel);
    if (form) observer.observe(form);
    positioner.addEventListener('discussion-resize', fit);
    return () => {
      observer.disconnect();
      positioner.removeEventListener('discussion-resize', fit);
    };
  }, [thread]);
  return (
    <History ref={ref} data-pin-messages="" role="region" aria-label="Messages" tabIndex={-1}>
      {[thread, ...thread.replies.slice(-PREVIEW_REPLIES)].map((message) => (
        <Message key={message.id} message={message} popup />
      ))}
    </History>
  );
}

interface ReplyProps {
  text: string;
  busy: boolean;
  error?: string;
  onChange: (text: string) => void;
  onSend: () => void;
}
function Reply({ text, busy, error, onChange, onSend, popup = false }: ReplyProps & { popup?: boolean }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const hint = lengthHint(text);
  const message = error ? 'Reply not confirmed. Try again.' : hint?.message;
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
          aria-describedby={message ? hintId : undefined}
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
        {message && (
          <small
            id={hintId}
            data-colab-length={name}
            title={error}
            data-over={hint?.over || error ? '' : undefined}
            aria-live="polite"
          >
            {message}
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
            size={18}
            style={{ border: '1px solid currentColor', borderRadius: '50%', boxSizing: 'border-box', padding: 2 }}
          />
        </Action>
      </div>
    </ReplyBox>
  );
}

// One transient buffer per thread, shared by both composers. Only its own row rerenders on input.
function useReply(thread: Thread, drafts: ReplyDrafts, onReply: RowProps['onReply']): ReplyProps {
  const [, refresh] = React.useReducer((n) => n + 1, 0);
  const saved = drafts.get(thread);
  // An echo can precede the response, arrive after a timeout, or be in the first
  // snapshot on return. Identical text alone never identifies a submitted reply.
  const confirmed =
    saved?.replyId &&
    thread.replies.some((r) => r.id === saved.replyId && r.author === 'user' && r.body === saved.text.trim());
  const draft = confirmed ? undefined : saved;
  useLayoutEffect(() => {
    if (confirmed && drafts.get(thread) === saved) drafts.delete(thread);
  }, [drafts, thread, confirmed, saved]);
  const pending = draft?.pending;
  React.useEffect(() => {
    if (pending) void pending.then(refresh);
  }, [pending]);
  return {
    text: draft?.text ?? '',
    busy: !!pending,
    error: draft?.error,
    onChange(text) {
      if (text) drafts.set(thread, { text });
      else drafts.delete(thread);
      refresh();
    },
    onSend() {
      if (!draft || draft.pending || !draft.text.trim()) return;
      delete draft.error;
      draft.replyId ??= newReplyId();
      draft.pending = onReply(thread.id, draft.text, draft.replyId)
        .then((ok) => {
          if (ok && drafts.get(thread) === draft) drafts.delete(thread);
          else if (!ok) draft.error = 'Reply not saved';
        })
        .catch((error: unknown) => {
          // This feedback belongs to the submitted buffer, even after leaving the page.
          draft.error = error instanceof Error ? error.message : 'Reply not saved';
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
  onReply: (id: string, text: string, replyId: string) => Promise<boolean>;
}
export function ThreadRow({ thread, about, expanded, pin, readOnly, onToggle, onStatus, drafts, onReply }: RowProps) {
  const reply = useReply(thread, drafts, onReply);
  const [saving, setSaving] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!expanded && showAll) setShowAll(false);
  }, [expanded, showAll]);
  const fullThread = () => {
    setShowAll(true);
    const target = row.current;
    target?.focus({ preventScroll: true });
    const list = target?.closest('[data-colab-thread-list]');
    if (target && list)
      list.scrollTop +=
        ((target.getBoundingClientRect().top - list.getBoundingClientRect().top - 36) * list.clientHeight) /
        list.getBoundingClientRect().height;
  };
  const resolved = thread.status === 'resolved';
  const count = thread.replies.length;
  const label = resolved ? 'Reopen' : 'Resolve';
  const badge = waitingBadge(thread);
  const region = useId();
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
        ref={row}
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
          data-context={resolved || thread.anchor.type === 'element' ? '' : undefined}
          title={about}
        >
          {[
            count && !expanded ? repliesLabel(count) : null,
            expanded ? null : badge,
            thread.anchor.type === 'element' ? describeTarget(thread.anchor.target) : null,
            resolved ? 'Resolved' : null,
          ]
            .filter(Boolean)
            .join(' · ') || about}
        </span>
      </Row>
      {status}
      {expanded && (
        <div id={region} style={{ display: 'contents' }}>
          <Replies thread={thread} showAll={showAll} toggle={() => setShowAll((v) => !v)} />
          {!readOnly && <Reply {...reply} />}
          {pin && (
            <NonModalPopover
              anchor={pin}
              clip={pin.closest('[data-colab-collection-scroller]')}
              ariaLabel={'Discussion on ' + about}
              discussionRow={row}
              onClose={(reason, target) => {
                if (reason === 'outside' && target?.closest('[data-colab-thread-sidebar]')) return;
                onToggle();
              }}
            >
              <Panel data-colab-discussion={thread.id}>
                <div data-discussion-header="">
                  {status}
                  <Action type="button" data-full-thread="" onClick={fullThread}>
                    {count > PREVIEW_REPLIES ? 'View all ' + repliesLabel(count) : 'View full thread'}
                  </Action>
                  <Action type="button" style={{ marginLeft: 'auto' }} aria-label="Close thread" onClick={close}>
                    <CrossIcon size={14} />
                  </Action>
                </div>
                <PinMessages thread={thread} />
                {!readOnly && <Reply {...reply} popup />}
              </Panel>
            </NonModalPopover>
          )}
        </div>
      )}
    </Card>
  );
}
