import { defineToolset, registerToolset, type ToolsetCtx } from 'storybook/open-service';
import { z } from 'zod';

import { collectionStoryId } from '../collection-entry';
import { COLLECTION_ID_PATTERN, MAX_VIEWPORT_WIDTH, MIN_VIEWPORT_WIDTH } from '../collection-file';
import { requestGuide } from './client';

const key = z
  .string()
  .max(250)
  .regex(/^[\w-]+$/);
const width = z.number().int().min(MIN_VIEWPORT_WIDTH).max(MAX_VIEWPORT_WIDTH);
const heading = z
  .string()
  .max(160)
  .refine((s) => !!s.trim() && !/\p{Cc}/u.test(s));
const elementId = z
  .string()
  .max(100)
  .regex(/^[A-Za-z][\w-]*$/);
const anchorKind = z.enum(['heading', 'id']);
const anchor = z.union([z.tuple([z.literal('heading'), heading]), z.tuple([z.literal('id'), elementId])]);

const anchorOptions = {
  anchorKind: anchorKind.optional().describe('Use an exact heading name or stable HTML ID, not a selector.'),
  anchor: z.string().max(160).optional().describe('The exact heading text or HTML ID.'),
};
const output = z.strictObject({
  confirmed: z.boolean(),
  pinId: key.optional(),
  staged: z.boolean().optional(),
  storyId: key.optional(),
  collectionId: key.optional(),
  itemId: key.optional(),
  viewport: width.optional(),
  reason: z.string().optional(),
});
const ack = z.object({
  ok: z.literal(true),
  staged: z.literal(true).optional(),
  stop: z.strictObject({ pinId: key, itemId: key }).optional(),
  visible: z.literal(true),
  storyId: key,
  collectionId: key.optional(),
  frame: z.object({ itemId: key, width }).optional(),
  anchor: anchor.optional(),
});
const reasons = new Set([
  'no visible tab',
  'ambiguous tabs',
  'invalid target',
  'wrong viewport',
  'not found',
  'ambiguous',
  'busy',
  'tabs changed',
  'timeout',
  'expired',
  'frame unavailable',
  'stale tab',
  'navigation changed',
  'not visible',
  'not confirmed',
]);

function readAnchor(data: { anchorKind?: 'heading' | 'id'; anchor?: string }) {
  if (data.anchorKind === undefined && data.anchor === undefined) return undefined;
  return anchor.parse([data.anchorKind, data.anchor]);
}

function loopbackPort(ctx: Pick<ToolsetCtx, 'transport' | 'origin'>) {
  if (process.env.COLAB_GUIDANCE !== '1' || ctx.transport !== 'cli' || !ctx.origin) return undefined;
  // The exact origin comes from the attached Storybook instance, never from command arguments.
  // Disallow credentials, subpaths, alternate loopback aliases, and Storybooks bound remotely.
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/?$/.exec(ctx.origin)?.[1];
  return port && Number(port) <= 65535 ? port : undefined;
}

function failure(reason: string) {
  return {
    ok: false as const,
    data: { confirmed: false, reason },
    markdown: `Local Storybook guidance did not complete: ${reason}.`,
  };
}

type Expected = {
  storyId: string;
  collectionId?: string;
  itemId?: string;
  viewport?: number;
  anchor?: z.infer<typeof anchor>;
  pins?: string[];
  exact?: string;
  staged?: boolean;
};

export function createGuideToolset(send: typeof requestGuide = requestGuide) {
  async function invoke(ctx: ToolsetCtx, args: string[], expected: Expected) {
    const port = loopbackPort(ctx);
    if (!port) return failure('requires an opted-in attached loopback CLI');
    let reply: unknown;
    try {
      reply = JSON.parse(await send(port, args));
    } catch {
      return failure('broker unavailable');
    }
    const parsed = ack.safeParse(reply);
    if (!parsed.success) {
      const parsedError = z.object({ ok: z.literal(false), error: z.string() }).safeParse(reply);
      return failure(
        parsedError.success && reasons.has(parsedError.data.error) ? parsedError.data.error : 'not confirmed',
      );
    }
    const data = parsed.data;
    if (
      data.storyId !== expected.storyId ||
      data.staged !== expected.staged ||
      (expected.pins
        ? !data.stop ||
          !expected.pins.includes(data.stop.pinId) ||
          (expected.exact && expected.exact !== data.stop.pinId)
        : !!data.stop) ||
      data.collectionId !== expected.collectionId ||
      data.frame?.itemId !== expected.itemId ||
      data.frame?.width !== expected.viewport ||
      data.anchor?.[0] !== expected.anchor?.[0] ||
      data.anchor?.[1] !== expected.anchor?.[1]
    )
      return failure('not confirmed');

    const { storyId, collectionId, itemId, viewport } = expected;
    if (data.stop)
      return {
        ok: true as const,
        data: { confirmed: true, storyId, collectionId, ...data.stop },
        markdown: 'Confirmed the visible pinned change.',
      };
    if (data.staged)
      return {
        ok: true as const,
        data: { confirmed: true, storyId, collectionId, itemId, viewport, staged: true },
        markdown: 'Draft ready for review. Nothing posted.',
      };
    return {
      ok: true as const,
      data: { confirmed: true, storyId, collectionId, itemId, viewport },
      markdown: 'Confirmed in the visible Storybook manager.',
    };
  }

  return defineToolset({
    id: 'colab-guide',
    description: 'Guide one visible local Storybook manager without stealing input focus.',
    methods: {
      tour: {
        title: 'Show an existing pinned change',
        description:
          'Use an ordered comma-separated list of element pin IDs. Relative moves skip resolved pins. Show a specific pin to start, then move next or previous in that same order.',
        requiresDevServer: true,
        input: z.strictObject({
          collectionId: z.string().max(100).regex(COLLECTION_ID_PATTERN),
          pinIds: z.string().min(1).max(650),
          action: z.enum(['show', 'next', 'previous']),
          pinId: key.max(100).optional(),
        }),
        output,
        handler({ collectionId, pinIds, action, pinId }, ctx) {
          const pins: string[] = pinIds.split(',');
          if (
            pins.length > 20 ||
            pins.some((id) => !key.max(100).safeParse(id).success) ||
            new Set(pins).size !== pins.length ||
            (action === 'show' ? !pinId || !pins.includes(pinId) : pinId !== undefined)
          )
            return failure('invalid target');
          return invoke(ctx, ['tour', collectionId, action, pinIds, pinId ?? ''], {
            storyId: collectionStoryId(collectionId),
            collectionId,
            pins,
            exact: pinId,
          });
        },
      },
      draftPin: {
        title: 'Prepare an agent pin for review',
        description: 'Stage one short, unsent note on a specific heading or HTML ID. Only a person can submit it.',
        requiresDevServer: true,
        input: z.strictObject({
          collectionId: z.string().max(100).regex(COLLECTION_ID_PATTERN),
          itemId: key,
          viewport: width,
          anchorKind,
          anchor: heading,
          caption: z
            .string()
            .trim()
            .min(1)
            .max(180)
            .refine((s) => !/[\p{Cc}]/u.test(s)),
        }),
        output,
        handler({ collectionId, itemId, viewport, anchorKind, anchor, caption }, ctx) {
          const a = readAnchor({ anchorKind, anchor })!;
          return invoke(ctx, ['draft', collectionId, itemId, String(viewport), ...a, caption], {
            collectionId,
            storyId: collectionStoryId(collectionId),
            itemId,
            viewport,
            anchor: a,
            staged: true,
          });
        },
      },
      showStory: {
        title: 'Show an indexed story',
        description: 'Open an exact story ID; optionally scroll to and briefly outline an exact heading or HTML ID.',
        requiresDevServer: true,
        input: z.strictObject({ storyId: key, ...anchorOptions }),
        output,
        handler(data, ctx) {
          const a = readAnchor(data);
          return invoke(ctx, ['story', data.storyId, ...(a ?? [])], { storyId: data.storyId, anchor: a });
        },
      },
      showCollection: {
        title: 'Show an indexed CoLab collection',
        description:
          'Open an exact collection ID; optionally scroll to and briefly outline an anchor in its exact frame.',
        requiresDevServer: true,
        input: z.strictObject({
          collectionId: z.string().max(100).regex(COLLECTION_ID_PATTERN),
          itemId: key.optional().describe('The exact frame item ID.'),
          viewport: width.optional().describe('The exact rendered frame width in CSS pixels.'),
          ...anchorOptions,
        }),
        output,
        handler(data, ctx) {
          const { collectionId, itemId, viewport } = data;
          const a = readAnchor(data);
          if ([itemId, viewport, a].some((x) => x !== undefined) && (!itemId || viewport === undefined || !a)) {
            return failure('a frame target requires itemId, viewport, anchorKind and anchor');
          }
          const target = a && itemId ? [itemId, String(viewport), ...a] : [];
          return invoke(ctx, ['collection', collectionId, ...target], {
            storyId: collectionStoryId(collectionId),
            collectionId,
            itemId,
            viewport,
            anchor: a,
          });
        },
      },
    },
  });
}

export function registerGuideToolset() {
  registerToolset(createGuideToolset());
}
