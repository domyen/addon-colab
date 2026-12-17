/**
 * How a story frame looks, without any loading logic: a header (the story's title; a Live/Pause
 * action; a remove button), the item's note, and a body of a given size that holds the story's iframe
 * or a message. `StoryFrame` drives it; stories render it directly to show every state.
 *
 * The title opens the story in Storybook on a click. With `onSelect` (the canvas) a click on the title
 * selects the frame instead, and a double click or the header's Open button opens the story.
 *
 * With `controls="hover"` (the canvas) the header's controls are drawn only while the pointer is over
 * the frame, the frame is selected, focus is inside it, or one of its menus is open; they stay in the
 * tab order, so focusing one shows them. Anything marked `data-story-frame-hover-only` in the header
 * follows the same rule. On touch screens (no hover) they always show.
 */
import React, { type ReactNode } from 'react';

import { Button } from 'storybook/internal/components';
import { CloseIcon, ShareAltIcon, PlayIcon } from '@storybook/icons';
import { styled } from 'storybook/theming/emotion';

import type { FrameStatus } from './frame-status';
import { PauseIcon } from './PauseIcon';

interface StoryFrameViewProps {
  retaining?: boolean;
  storyId: string;
  /** Shown in the header, e.g. "Button / Primary". */
  title: string;
  /** For the tooltip and labels, e.g. "Example/Button › Primary". */
  fullTitle: string;
  /** Link to the story's page in Storybook. */
  href: string;
  width: number;
  /** Height of the body (the story, or the placeholder that stands in for it). */
  bodyHeight: number;
  note?: string;
  live: boolean;
  autoLive?: boolean;
  inspecting?: boolean;
  status: FrameStatus;
  onLiveChange?: (live: boolean) => void;
  onRemove?: () => void;
  onRetry?: () => void;
  onReloadLive?: () => void;
  /**
   * Opens the story: a plain click on the title instead of following the link or, with `onSelect`, a
   * double click on the title or the header's Open button.
   */
  onOpenStory?: (storyId: string) => void;
  /** Called for a plain click (or Enter) on the title, which then selects the frame instead of opening the story. */
  onSelect?: (storyId: string) => void;
  /** Draws the frame as selected. */
  selected?: boolean;
  /** `always` (default): the header's controls always show. `hover`: see the module comment. */
  controls?: 'always' | 'hover';
  /** The body is drawn at this scale (the story is laid out at `width` × `bodyHeight`). Defaults to 1. */
  scale?: number;
  /** Shown at the start of the header, before the title. */
  headerStart?: ReactNode;
  /**
   * `full` (default): the whole note. `line`: one line, cut with an ellipsis (the full note in its
   * tooltip), and the line is kept even without a note, so frames side by side line up (grid cards).
   */
  noteMode?: 'full' | 'line';
  /**
   * The body's size when the story (laid out at `width` × `bodyHeight`) is scaled to fit inside it,
   * centred horizontally; `scale` is then ignored.
   */
  fit?: { width: number; height: number };
  /** Shown in the header before the Live/Pause button. */
  headerActions?: ReactNode;
  /** Drawn over the body, above the story and its status messages. */
  overview?: boolean;
  /** A passive, exact-geometry fill while this canvas story has no usable pixels. */
  placeholder?: boolean;
  /** Collection metadata can show playback and Open before the preview is painted. */
  stableChrome?: boolean;
  overlay?: ReactNode;
  /** The iframe, while there is one. */
  children?: ReactNode;
}

/**
 * Each frame is a size container with this name (its width is always set), so what is in its title
 * bar can adapt to the frame's width.
 */
export const STORY_FRAME_CONTAINER = 'story-frame';

/**
 * A story narrower than this (px, its real width: in Grid, before it is scaled into its card) is a
 * narrow story; its frame has `data-story-frame-narrow`, and its viewport menu shows only its icon.
 */
export const NARROW_STORY_WIDTH = 400;

/** Header controls that hide until the frame is hovered, selected or focused (`controls="hover"`). */
const HOVER_ONLY = '[data-story-frame-hover-only]';

const Root = styled.article(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  containerType: 'inline-size',
  containerName: STORY_FRAME_CONTAINER,
  boxSizing: 'border-box',
  borderRadius: theme.appBorderRadius,
  fontFamily: theme.typography.fonts.base,
  color: theme.color.defaultText,
  '&[data-story-frame-selected]': { outline: `2px solid ${theme.color.secondary}`, outlineOffset: 4 },
  '&[data-story-frame-selected] [data-story-frame-title]': { color: theme.color.secondary },
  '& [data-story-frame-live-toggle][aria-disabled="true"]': { opacity: 0.5 },
  // Hidden, not removed: still in the tab order, and focusing one shows them all.
  [`&[data-story-frame-controls="hover"] ${HOVER_ONLY}`]: { opacity: 0, transition: 'opacity 120ms ease-out' },
  [[
    '&[data-story-frame-controls="hover"]:hover',
    '&[data-story-frame-controls="hover"]:focus-within',
    '&[data-story-frame-controls="hover"][data-story-frame-selected]',
    '&[data-story-frame-controls="hover"]:has([aria-expanded="true"])',
  ]
    .map((frame) => `${frame} ${HOVER_ONLY}`)
    .join(', ')]: { opacity: 1 },
  '@media (hover: none)': { [`&[data-story-frame-controls="hover"] ${HOVER_ONLY}`]: { opacity: 1 } },
  // `collapse` ones (the Open button) take no room while hidden, so a narrow frame's title keeps it.
  // Focus reaches them anyway: the title comes first, and focusing it shows them.
  '@media (hover: hover)': {
    [`&[data-story-frame-controls="hover"]:not(:hover):not(:focus-within):not([data-story-frame-selected]):not(:has([aria-expanded="true"])) [data-story-frame-hover-only="collapse"]`]:
      { display: 'none' },
  },
  '@media (prefers-reduced-motion: reduce)': { [HOVER_ONLY]: { transition: 'none' } },
}));

const Header = styled.header({
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 28,
  minWidth: 0,
});

const TitleLink = styled.a(({ theme }) => ({
  flex: '0 1 auto',
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  padding: '2px 4px',
  marginLeft: -4,
  borderRadius: theme.appBorderRadius,
  fontSize: theme.typography.size.s2,
  fontWeight: theme.typography.weight.bold,
  lineHeight: '20px',
  color: theme.color.defaultText,
  textDecoration: 'none',
  '&:hover': { color: theme.color.secondary },
  '&:focus-visible': { outline: `2px solid ${theme.color.secondary}`, outlineOffset: -2 },
}));

/** Holds both action labels in one cell so the button is as wide as the longer one and never moves. */
const LiveLabel = styled.span({
  display: 'inline-grid',
  '& > span': { gridArea: '1 / 1', textAlign: 'center' },
  '& > [aria-hidden]': { visibility: 'hidden' },
});

const Actions = styled.div({ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 2, flex: 'none' });

const Note = styled.p(({ theme }) => ({
  margin: '0 0 6px',
  fontSize: theme.typography.size.s2,
  lineHeight: '18px',
  color: theme.textMutedColor,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  '&[data-mode="line"]': { minHeight: 18, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
}));

const Body = styled.div(({ theme }) => ({
  position: 'relative',
  boxSizing: 'content-box',
  overflow: 'hidden',
  border: `1px solid ${theme.appBorderColor}`,
  borderRadius: theme.appBorderRadius,
  // Stories render on the preview's background (white unless a story sets one), as in Storybook's Canvas tab.
  background: theme.background.preview ?? '#ffffff',
  '&[data-status="idle"], &[data-status="queued"], &[data-fitted]': { background: theme.background.app },
  '&[data-placeholder]': { background: 'transparent', borderColor: 'transparent' },
  '&[data-status="loading"] iframe': { visibility: 'hidden' },
  '& iframe': { display: 'block', border: 0, width: '100%', height: '100%', background: 'transparent' },
}));

/** Holds the iframe at the story's own size, scaled to fit the body. */
const Stage = styled.div(({ theme }) => ({
  position: 'absolute',
  top: 0,
  left: 0,
  transformOrigin: '0 0',
  // Fitted into a larger body: the story's own area keeps the preview background, the rest is the app's.
  '&[data-fitted]': { background: theme.background.preview ?? '#ffffff' },
}));

const NeutralPlaceholder = styled.div(({ theme }) => ({
  position: 'absolute',
  inset: 0,
  background: theme.background.app,
  backgroundColor: `color-mix(in srgb, ${theme.background.app} 86%, ${theme.color.defaultText})`,
  pointerEvents: 'none',
}));

const Overlay = styled.div(({ theme }) => ({
  position: 'absolute',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'flex-start',
  gap: 4,
  padding: 12,
  boxSizing: 'border-box',
  overflow: 'auto',
  fontSize: theme.typography.size.s2,
  lineHeight: '20px',
  color: theme.color.defaultText,
  background: theme.background.content,
  '&[data-tone="quiet"]': {
    alignItems: 'center',
    justifyContent: 'center',
    // A full page can be thousands of pixels tall. A centered message is
    // invisible at the top of the canvas during a cold or invalidated load.
    '[data-colab-canvas] &': {
      justifyContent: 'flex-start',
      paddingBlock: 4,
      overflow: 'hidden',
      '& span': { transform: 'scale(clamp(1, var(--colab-unzoom, 1), 1.5))', transformOrigin: 'top center' },
    },
    color: theme.textMutedColor,
    background: theme.background.app,
  },
  // Same surface as the other messages, so its buttons and code read right in light and dark.
  '&[data-tone="negative"]': { boxShadow: `inset 3px 0 0 ${theme.color.negative}` },
  '& strong': { fontWeight: theme.typography.weight.bold },
  '&[data-tone="negative"] strong': { color: theme.color.negativeText },
  '& code, & pre': {
    margin: '0 0 8px',
    fontFamily: theme.typography.fonts.mono,
    fontSize: theme.typography.size.s1,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  '& code': { color: theme.textMutedColor },
}));

const RefreshNotice = styled.div(({ theme }) => ({
  position: 'absolute',
  top: 8,
  right: 8,
  maxWidth: 'calc(100% - 16px)',
  padding: '4px 8px',
  borderRadius: theme.appBorderRadius,
  background: theme.background.content,
  color: theme.color.defaultText,
  fontSize: theme.typography.size.s1,
}));

function StatusOverlay({
  status,
  storyId,
  onRemove,
  onRetry,
  retaining,
}: Pick<StoryFrameViewProps, 'status' | 'storyId' | 'onRemove' | 'onRetry' | 'retaining'>) {
  if (retaining) {
    const failed = status.kind === 'missing' || status.kind === 'error';
    return (
      <RefreshNotice role={failed ? 'alert' : 'status'} data-story-frame-refresh="">
        {failed ? 'Refresh failed. Showing last preview.' : 'Refreshing…'}
        {failed && onRetry && (
          <Button variant="ghost" size="small" ariaLabel={false} onClick={onRetry}>
            Retry
          </Button>
        )}
      </RefreshNotice>
    );
  }
  switch (status.kind) {
    case 'queued':
    case 'loading':
      return (
        <Overlay data-tone="quiet" aria-live="polite">
          <span>Loading story…</span>
        </Overlay>
      );
    case 'missing':
      return (
        <Overlay data-story-frame-missing="">
          <strong>This story no longer exists</strong>
          <code>{storyId}</code>
          {onRemove && (
            <Button variant="outline" size="small" ariaLabel={false} onClick={onRemove}>
              Remove
            </Button>
          )}
        </Overlay>
      );
    case 'error':
      return (
        <Overlay data-tone="negative" role="alert" data-story-frame-error="">
          <strong>{status.message}</strong>
          {status.detail && <pre>{status.detail}</pre>}
          {onRetry && (
            <Button variant="outline" size="small" ariaLabel={false} onClick={onRetry}>
              Retry
            </Button>
          )}
        </Overlay>
      );
    default:
      return null;
  }
}

export function StoryFrameView({
  storyId,
  title,
  fullTitle,
  href,
  width,
  bodyHeight,
  note,
  live,
  autoLive,
  inspecting,
  status,
  onLiveChange,
  onRemove,
  onRetry,
  onReloadLive,
  onOpenStory,
  onSelect,
  selected = false,
  controls = 'always',
  scale = 1,
  headerStart,
  noteMode = 'full',
  fit,
  headerActions,
  retaining,
  overview,
  placeholder,
  stableChrome,
  overlay,
  children,
}: StoryFrameViewProps) {
  // Fitted: the story is scaled down (never up) to the box and centred across it.
  const fitScale = fit ? Math.min(1, fit.width / width, fit.height / bodyHeight) : undefined;
  const drawScale = fitScale ?? scale;
  const bodyWidth = fit ? fit.width : Math.round(width * scale);
  const bodyBoxHeight = fit ? fit.height : Math.round(bodyHeight * scale);
  const stageLeft = fit ? Math.max(0, Math.round((fit.width - width * drawScale) / 2)) : 0;
  const liveAction = live ? 'Pause' : 'Live';
  const liveUnavailable =
    !!stableChrome &&
    !live &&
    (status.kind === 'error' || status.kind === 'missing' || (!overview && status.kind !== 'ready'));
  const liveHint = liveUnavailable
    ? 'Playback is unavailable until the preview is ready'
    : live
      ? 'Pause this preview'
      : 'Resume interactive playback';
  const liveStatus = live
    ? inspecting
      ? 'Preview is playing. Escape exits inspection.'
      : 'Preview is live and interactive.'
    : 'Preview is paused.';
  // Modified and middle clicks keep the link's own behaviour (a new tab or window).
  const plain = (event: React.MouseEvent) =>
    event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  const onTitleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!plain(event)) return;
    if (onSelect) {
      event.preventDefault();
      onSelect(storyId);
    } else if (onOpenStory) {
      event.preventDefault();
      onOpenStory(storyId);
    }
  };
  const onTitleDoubleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onSelect || !onOpenStory || !plain(event)) return;
    event.preventDefault();
    onOpenStory(storyId);
  };
  const titleHint = onSelect
    ? `${fullTitle}. Click to select, Shift-click to toggle, double-click to open in Storybook. Press I to play and inspect this preview`
    : `${fullTitle}. Open in Storybook`;
  // A control that only shows on hover, selection or focus.
  const hoverOnly = controls === 'hover' ? { 'data-story-frame-hover-only': '' } : {};

  return (
    <Root
      data-story-frame={storyId}
      data-story-frame-width={width}
      data-story-frame-status={status.kind}
      data-story-frame-live={live ? '' : undefined}
      data-colab-auto-live={autoLive ? '' : undefined}
      data-story-frame-narrow={width < NARROW_STORY_WIDTH ? '' : undefined}
      data-story-frame-selected={selected ? '' : undefined}
      data-story-frame-controls={controls}
      aria-label={fullTitle}
      style={{ width: bodyWidth + 2 }}
    >
      <Header>
        {headerStart}
        <TitleLink
          href={href}
          target="_top"
          title={titleHint}
          aria-current={selected ? 'true' : undefined}
          data-story-frame-title=""
          aria-keyshortcuts={onSelect ? 'I' : undefined}
          onClick={onTitleClick}
          onDoubleClick={onTitleDoubleClick}
        >
          {title}
        </TitleLink>
        <Actions>
          {headerActions}
          {onReloadLive && (
            <Button
              variant="outline"
              size="small"
              padding="small"
              data-colab-live-refresh=""
              ariaLabel="Update unconfirmed. Reload Live preview"
              tooltip="This Live preview may be out of date. Reloading resets the story’s local state."
              onClick={onReloadLive}
            >
              <span role="status">Update unconfirmed · Reload</span>
            </Button>
          )}
          {onLiveChange && (
            <Button
              variant="ghost"
              padding="small"
              size="small"
              ariaLabel={liveAction}
              ariaDescription={liveStatus}
              // Storybook 11 RC tooltips clear aria-describedby. Stable builds use the ID reference first.
              aria-description={liveStatus}
              tooltip={liveHint}
              data-story-frame-live-toggle=""
              // Keep Pause in reach whenever the preview is running.
              {...(live || stableChrome ? {} : hoverOnly)}
              aria-disabled={liveUnavailable || undefined}
              onClick={() => {
                if (!liveUnavailable) onLiveChange(!live);
              }}
            >
              {live ? <PauseIcon /> : <PlayIcon />}
              <LiveLabel>
                <span>{liveAction}</span>
                <span aria-hidden="true">{live ? 'Live' : 'Pause'}</span>
              </LiveLabel>
            </Button>
          )}
          {onSelect && onOpenStory && (
            <Button
              variant="ghost"
              padding="small"
              size="small"
              ariaLabel={`Open ${fullTitle} in Storybook`}
              tooltip="Open in Storybook"
              data-story-frame-open-button=""
              {...(controls === 'hover' && !stableChrome ? { 'data-story-frame-hover-only': 'collapse' } : {})}
              onClick={() => onOpenStory(storyId)}
            >
              <ShareAltIcon />
            </Button>
          )}
          {onRemove && (
            <Button variant="ghost" padding="small" size="small" ariaLabel="Remove" {...hoverOnly} onClick={onRemove}>
              <CloseIcon />
            </Button>
          )}
        </Actions>
      </Header>
      {noteMode === 'line' ? (
        <Note data-story-frame-note={note ? '' : undefined} data-mode="line" title={note}>
          {note}
        </Note>
      ) : (
        note && <Note data-story-frame-note="">{note}</Note>
      )}
      <Body
        data-status={status.kind}
        data-placeholder={placeholder ? '' : undefined}
        data-fitted={fit ? '' : undefined}
        style={{ width: bodyWidth, height: bodyBoxHeight }}
      >
        <Stage
          data-fitted={fit && status.kind !== 'idle' && status.kind !== 'queued' ? '' : undefined}
          style={{
            width,
            height: bodyHeight,
            left: stageLeft,
            transform: drawScale === 1 ? undefined : `scale(${drawScale})`,
          }}
        >
          {placeholder && <NeutralPlaceholder aria-hidden="true" data-colab-neutral-rectangle="" />}
          {children}
        </Stage>
        {(retaining ||
          (!overview && !placeholder && (!stableChrome || status.kind === 'error' || status.kind === 'missing'))) && (
          <StatusOverlay
            status={status}
            storyId={storyId}
            onRemove={onRemove}
            onRetry={onRetry}
            retaining={retaining}
          />
        )}
        {overlay}
      </Body>
    </Root>
  );
}
