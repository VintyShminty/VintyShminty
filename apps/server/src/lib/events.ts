import {
  feedHidden,
  feedSnapshots,
  listingColours,
  listings,
  messages,
  orderItems,
  userAffinities,
  userEvents,
  userSettings,
} from "@vinty/db";
import {
  type AffinityDelta,
  affinityDeltas,
  type CategoryNode,
  CORNER_HALF_LIFE_DAYS,
  CORNER_KEEP_PER_POINT,
  categoryTrail,
  EVENT_WEIGHTS,
  type FeedSurface,
  findCategory,
  HALF_LIFE_DAYS,
  type ItemFeatures,
  ONBOARDING_PICKS,
  priceBand,
  type ReferenceData,
  type UserEventType,
} from "@vinty/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { categorySubtreeIds } from "./discovery.js";

type App = Pick<FastifyInstance, "db" | "reference" | "log">;

/**
 * One thing that happened. A listing gives the server every feature of the item. Without a listing the caller may
 * name a category, a brand or a seller directly (a search, a category visit, "show less of this brand").
 */
export type EventInput = {
  type: UserEventType;
  listingId?: string | null | undefined;
  categoryId?: string | null | undefined;
  brandId?: string | null | undefined;
  sellerId?: string | null | undefined;
  clientEventId?: string | undefined;
  surface?: FeedSurface | undefined;
  position?: number | undefined;
  feedId?: string | undefined;
  occurredAt?: Date | undefined;
  data?: Record<string, unknown> | undefined;
};

export type RecordResult = { recorded: number; skipped: number };

/** Everything above a category in the tree, closest first (for example Clothing, then Women). */
export function parentCategoryIds(tree: readonly CategoryNode[], categoryId: string): string[] {
  return categoryTrail(tree, categoryId)
    .slice(0, -1)
    .map((n) => n.id)
    .reverse();
}

/**
 * What the feed needs from a person's settings: whether it may learn from what they do, and what they shop for
 * (Women, Men, Kids slugs, empty when not answered). A missing settings row means yes and not answered.
 */
export async function feedSettings(
  app: Pick<App, "db">,
  userId: string,
): Promise<{ on: boolean; shopsFor: string[] }> {
  const [row] = await app.db
    .select({ on: userSettings.personaliseFeed, shopsFor: userSettings.shopsFor })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);
  return row ? { on: row.on, shopsFor: row.shopsFor } : { on: true, shopsFor: [] };
}

/** Whether this person lets the feed learn from what they do. A missing settings row means yes. */
export async function personalisationOn(app: Pick<App, "db">, userId: string): Promise<boolean> {
  return (await feedSettings(app, userId)).on;
}

/** The shopping groups at the top of the tree (Women, Men, Kids), slug to category id. */
export function groupRootIds(tree: readonly CategoryNode[]): Map<string, string> {
  const slugs = new Set<string>(ONBOARDING_PICKS);
  return new Map(tree.filter((n) => slugs.has(n.slug)).map((n) => [n.slug, n.id]));
}

/**
 * Every category of the groups the person did not pick, the groups' own top categories included. Empty without an
 * answer: there are no "other groups" until the person says what they shop for.
 */
export function otherGroupCategoryIds(tree: readonly CategoryNode[], shopsFor: readonly string[]): string[] {
  if (shopsFor.length === 0) return [];
  const others = [...groupRootIds(tree)].flatMap(([slug, id]) => (shopsFor.includes(slug) ? [] : [id]));
  return [...new Set(others.flatMap((id) => categorySubtreeIds(tree, id)))];
}

/** The shopping group (its top category id) a category belongs to. Null outside Women, Men and Kids. */
export function groupOf(tree: readonly CategoryNode[], categoryId: string): string | null {
  const top = categoryTrail(tree, categoryId)[0];
  return top && (ONBOARDING_PICKS as readonly string[]).includes(top.slug) ? top.id : null;
}

/**
 * An action outside the person's groups opens only a small corner (plan section 11.3): it teaches the item's own
 * category and the one directly above it, never the group itself or anything else higher up.
 */
const cornerParents = (parents: readonly string[]): string[] =>
  parents.length > 1 && parents[0] ? [parents[0]] : [];

export type ListingFeatures = ItemFeatures & {
  categoryId: string | null;
  brandId: string | null;
  sellerId: string;
  sizeId: string | null;
  priceBandValue: number | null;
};

/** The features of listings, read from the database. Unknown ids are left out. */
export async function loadListingFeatures(
  app: Pick<App, "db" | "reference">,
  listingIds: string[],
): Promise<Map<string, ListingFeatures>> {
  const result = new Map<string, ListingFeatures>();
  if (listingIds.length === 0) return result;
  const reference = await app.reference.get();
  const [rows, colours] = await Promise.all([
    app.db
      .select({
        id: listings.id,
        sellerId: listings.sellerId,
        categoryId: listings.categoryId,
        brandId: listings.brandId,
        sizeId: listings.sizeId,
        conditionId: listings.conditionId,
        priceMinor: listings.priceMinor,
        styles: listings.styles,
      })
      .from(listings)
      .where(inArray(listings.id, listingIds)),
    app.db
      .select({ listingId: listingColours.listingId, colourId: listingColours.colourId })
      .from(listingColours)
      .where(inArray(listingColours.listingId, listingIds)),
  ]);
  const colourMap = new Map<string, string[]>();
  for (const c of colours) colourMap.set(c.listingId, [...(colourMap.get(c.listingId) ?? []), c.colourId]);
  for (const r of rows) {
    result.set(r.id, {
      categoryId: r.categoryId,
      parentCategoryIds: r.categoryId ? parentCategoryIds(reference.categories, r.categoryId) : [],
      brandId: r.brandId,
      sellerId: r.sellerId,
      sizeId: r.sizeId,
      priceMinor: r.priceMinor,
      priceBandValue: priceBand(r.priceMinor),
      colourIds: colourMap.get(r.id) ?? [],
      conditionId: r.conditionId,
      styles: r.styles,
    });
  }
  return result;
}

/**
 * A category named directly: a leaf counts as the item's own category, a branch (Women) counts as a parent. With
 * `corner` (outside the person's groups) only the category and the one above it learn, and a group itself learns nothing.
 */
function categoryDeltas(
  weight: number,
  reference: ReferenceData,
  categoryId: string,
  corner: boolean,
): AffinityDelta[] {
  const node = findCategory(reference.categories, categoryId);
  if (!node) return [];
  const all = parentCategoryIds(reference.categories, categoryId);
  if (node.isLeaf) {
    return affinityDeltas(weight, { categoryId, parentCategoryIds: corner ? cornerParents(all) : all });
  }
  if (corner && all.length === 0) return [];
  const parents = corner ? cornerParents(all) : all;
  return [
    { feature: "parent_category", key: categoryId, delta: weight },
    ...affinityDeltas(weight, { parentCategoryIds: parents }),
  ];
}

/** Adds the deltas to the person's taste sheet. Positive ones create or raise a line, negative ones only lower one. */
export async function applyAffinityDeltas(
  db: Pick<App["db"], "execute">,
  userId: string,
  deltas: AffinityDelta[],
  /** Category ids outside the person's groups: their lines fade at the quick corner speed (plan section 19). */
  cornerKeys: ReadonlySet<string> = new Set(),
): Promise<void> {
  const merged = new Map<string, AffinityDelta>();
  for (const d of deltas) {
    const id = `${d.feature}:${d.key}`;
    const found = merged.get(id);
    if (found) found.delta += d.delta;
    else merged.set(id, { ...d });
  }
  const list = [...merged.values()].filter((d) => d.delta !== 0);
  const rows = (items: AffinityDelta[]) =>
    sql.join(
      items.map((d) => sql`(${d.feature}::affinity_feature, ${d.key}::text, ${d.delta}::real)`),
      sql`, `,
    );
  // Only the lines written now matter, so only their keys are checked.
  const quick = [
    ...new Set(
      list
        .filter((d) => (d.feature === "category" || d.feature === "parent_category") && cornerKeys.has(d.key))
        .map((d) => d.key),
    ),
  ];
  const halfLife =
    quick.length > 0
      ? sql`(case when user_affinities.feature in ('category', 'parent_category') and user_affinities.feature_key in (${sql.join(
          quick.map((k) => sql`${k}`),
          sql`, `,
        )}) then ${sql.raw(String(CORNER_HALF_LIFE_DAYS))} else ${sql.raw(String(HALF_LIFE_DAYS))} end)`
      : sql`${HALF_LIFE_DAYS}`;
  const fade = sql`power(0.5, extract(epoch from now() - user_affinities.scored_at) / (${halfLife} * 86400))`;
  const up = list.filter((d) => d.delta > 0);
  const down = list.filter((d) => d.delta < 0);
  if (up.length > 0) {
    await db.execute(sql`
      insert into user_affinities (user_id, feature, feature_key, score, scored_at, event_count)
      select ${userId}::uuid, v.feature, v.key, v.delta, now(), 1
      from (values ${rows(up)}) as v(feature, key, delta)
      on conflict (user_id, feature, feature_key) do update set
        score = user_affinities.score * ${fade} + excluded.score,
        scored_at = now(),
        event_count = user_affinities.event_count + 1`);
  }
  if (down.length > 0) {
    await db.execute(sql`
      update user_affinities set
        score = greatest(user_affinities.score * ${fade} + v.delta, 0),
        scored_at = now(),
        event_count = user_affinities.event_count + 1
      from (values ${rows(down)}) as v(feature, key, delta)
      where user_affinities.user_id = ${userId}::uuid
        and user_affinities.feature = v.feature and user_affinities.feature_key = v.key`);
  }
}

/**
 * Writes actions to the diary and adds their weight to the person's taste. Called from the handlers that already see
 * the action. Nothing is written when the person switched personalisation off, and an action on the person's own
 * listing is skipped. A resent action (same `clientEventId`) is not counted twice.
 * It never throws: learning must not break a heart or an order.
 */
export async function recordEvents(app: App, userId: string, inputs: EventInput[]): Promise<RecordResult> {
  if (inputs.length === 0) return { recorded: 0, skipped: 0 };
  try {
    const settings = await feedSettings(app, userId);
    if (!settings.on) return { recorded: 0, skipped: inputs.length };
    const reference = await app.reference.get();
    const roots = groupRootIds(reference.categories);
    const mine = new Set(settings.shopsFor.flatMap((slug) => roots.get(slug) ?? []));
    // Only a liking opens a corner. "Show less of this" lowers what it names as usual.
    const outside = (weight: number, categoryId: string | null | undefined) => {
      if (weight <= 0 || mine.size === 0 || !categoryId) return false;
      const group = groupOf(reference.categories, categoryId);
      return group !== null && !mine.has(group);
    };
    const inside = (categoryId: string | null | undefined) => {
      if (mine.size === 0 || !categoryId) return false;
      const group = groupOf(reference.categories, categoryId);
      return group !== null && mine.has(group);
    };
    const cornerIds = otherGroupCategoryIds(reference.categories, settings.shopsFor);
    const features = await loadListingFeatures(app, [
      ...new Set(inputs.flatMap((i) => (i.listingId ? [i.listingId] : [])).filter(Boolean)),
    ]);

    type Prepared = {
      id: string;
      deltas: AffinityDelta[];
      /** Points of liking inside the person's own groups. */
      ownPoints: number;
      row: typeof userEvents.$inferInsert;
    };
    const prepared: Prepared[] = [];
    let skipped = 0;
    for (const input of inputs) {
      const weight = EVENT_WEIGHTS[input.type];
      let copied: Partial<typeof userEvents.$inferInsert>;
      let deltas: AffinityDelta[];
      if (input.listingId) {
        const f = features.get(input.listingId);
        if (!f || f.sellerId === userId) {
          skipped += 1;
          continue;
        }
        copied = {
          categoryId: f.categoryId,
          brandId: f.brandId,
          sizeId: f.sizeId,
          sellerId: f.sellerId,
          priceBand: f.priceBandValue,
        };
        deltas = affinityDeltas(
          weight,
          outside(weight, f.categoryId)
            ? { ...f, parentCategoryIds: cornerParents(f.parentCategoryIds ?? []) }
            : f,
        );
      } else {
        copied = {
          categoryId: input.categoryId ?? null,
          brandId: input.brandId ?? null,
          sellerId: input.sellerId ?? null,
        };
        deltas = [
          ...(input.categoryId
            ? categoryDeltas(weight, reference, input.categoryId, outside(weight, input.categoryId))
            : []),
          ...affinityDeltas(weight, { brandId: input.brandId, sellerId: input.sellerId }),
        ];
      }
      const id = crypto.randomUUID();
      prepared.push({
        id,
        deltas,
        ownPoints: weight > 0 && inside(copied.categoryId) ? weight : 0,
        row: {
          id,
          userId,
          type: input.type,
          clientEventId: input.clientEventId ?? null,
          listingId: input.listingId ?? null,
          surface: input.surface ?? null,
          position: input.position ?? null,
          feedId: input.feedId ?? null,
          data: input.data ?? {},
          ...(input.occurredAt ? { occurredAt: input.occurredAt } : {}),
          ...copied,
        },
      });
    }
    if (prepared.length === 0) return { recorded: 0, skipped };

    // One transaction: the diary line and the taste it teaches are saved together or not at all. Saved apart, a
    // failure in between would keep the diary line, and the resend would be skipped as a repeat, so the taste would
    // never learn it.
    const { recorded, repeats } = await app.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(userEvents)
        .values(prepared.map((p) => p.row))
        .onConflictDoNothing()
        .returning({ id: userEvents.id });
      const insertedIds = new Set(inserted.map((r) => r.id));
      const repeats = prepared.length - insertedIds.size;
      const counted = prepared.filter((p) => insertedIds.has(p.id));
      // Looking at your own groups lets the corners outside them drift away (plan section 19). It comes before the
      // new points, so a look at a corner in the same batch counts in full.
      const ownPoints = counted.reduce((n, p) => n + p.ownPoints, 0);
      if (ownPoints > 0 && cornerIds.length > 0) {
        await tx
          .update(userAffinities)
          .set({ score: sql`${userAffinities.score} * ${CORNER_KEEP_PER_POINT ** ownPoints}::real` })
          .where(
            and(
              eq(userAffinities.userId, userId),
              inArray(userAffinities.feature, ["category", "parent_category"]),
              inArray(userAffinities.featureKey, cornerIds),
            ),
          );
      }
      const deltas = counted.flatMap((p) => p.deltas);
      if (deltas.length > 0) await applyAffinityDeltas(tx, userId, deltas, new Set(cornerIds));
      return { recorded: insertedIds.size, repeats };
    });
    return { recorded, skipped: skipped + repeats };
  } catch (err) {
    app.log.error({ err }, "could not record events");
    return { recorded: 0, skipped: inputs.length };
  }
}

/**
 * A buyer's first text or photo in a chat about a listing: "message a seller". Later messages and the seller's replies
 * say nothing new about the buyer's taste.
 */
export async function recordFirstMessage(
  app: App,
  conversation: { id: string; listingId: string; buyerId: string },
  senderId: string,
): Promise<void> {
  if (conversation.buyerId !== senderId) return;
  const [row] = await app.db
    .select({ n: sql<number>`count(*)::int` })
    .from(messages)
    .where(
      sql`${messages.conversationId} = ${conversation.id} and ${messages.senderId} = ${senderId} and ${messages.kind} in ('text', 'photo')`,
    );
  if (row?.n !== 1) return;
  await recordEvents(app, senderId, [{ type: "message_seller", listingId: conversation.listingId }]);
}

/** The items of a paid order: "buy", the strongest sign of taste. */
export async function recordPurchase(app: App, buyerId: string, orderId: string): Promise<void> {
  const items = await app.db
    .select({ listingId: orderItems.listingId })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
  await recordEvents(
    app,
    buyerId,
    items.flatMap((i) => (i.listingId ? [{ type: "purchase" as const, listingId: i.listingId }] : [])),
  );
}

type Tx = Pick<App["db"], "delete">;

/** Clears what the feed learned about a person: the diary, the taste sheet and the saved lists. Hearts, sizes, follows and hides stay. */
export async function resetLearnedTaste(db: Tx, userId: string): Promise<void> {
  await db.delete(userEvents).where(eq(userEvents.userId, userId));
  await db.delete(userAffinities).where(eq(userAffinities.userId, userId));
  await db.delete(feedSnapshots).where(eq(feedSnapshots.userId, userId));
}

/**
 * A first answer to "What do you shop for?" forgets the category taste learned in the other groups (plan section 18.3).
 * Before the answer every tap taught as usual, and with a shop that is mostly one group that taste kept the whole
 * group on top after the person said it is not theirs. Brands, sellers, sizes and the rest stay. A corner the person
 * opens after answering is learned as before.
 */
export async function forgetOtherGroups(
  db: Tx,
  userId: string,
  tree: readonly CategoryNode[],
  shopsFor: readonly string[],
): Promise<void> {
  const ids = otherGroupCategoryIds(tree, shopsFor);
  if (ids.length === 0) return;
  await db
    .delete(userAffinities)
    .where(
      and(
        eq(userAffinities.userId, userId),
        inArray(userAffinities.feature, ["category", "parent_category"]),
        inArray(userAffinities.featureKey, ids),
      ),
    );
}

/** Everything the feed keeps about a person, hides included. Used when an account is closed. */
export async function deleteAllFeedData(db: Tx, userId: string): Promise<void> {
  await resetLearnedTaste(db, userId);
  await db.delete(feedHidden).where(eq(feedHidden.userId, userId));
}
