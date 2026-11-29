import { readFileSync } from "node:fs";
import {
  blocks,
  favourites,
  follows,
  listings,
  listingViews,
  profiles,
  userAffinities,
  userSettings,
} from "@vinty/db";
import { type CategoryNode, CORNER_KEEP_PER_POINT, categoryTrail, type ReferenceData } from "@vinty/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordEvents } from "../lib/events.js";
import {
  bearer,
  buildTestApp,
  cleanupTestUsers,
  databaseUrl,
  signUpTestUser,
  type TestContext,
} from "../test-helpers.js";

// Runs only when DATABASE_URL points at a migrated and seeded local database (pnpm db:reset).
describe.skipIf(!databaseUrl)("discovery", () => {
  let ctx: TestContext;
  const createdIds: string[] = [];
  let reference: ReferenceData;
  let sized: CategoryNode;
  let brandId: string;
  let otherBrandId: string;
  const stamp = Date.now().toString(36);
  const word = `zqx${stamp}`;

  type Person = { token: string; id: string; username: string };
  let alice: Person;
  let bob: Person; // on holiday
  let carol: Person; // plain viewer
  let dave: Person; // blocks alice
  let erin: Person; // alice blocks her

  let dress: { id: string };
  let coat: { id: string };
  let bobItem: { id: string };
  let draft: { id: string };

  const leaves = (nodes: CategoryNode[]): CategoryNode[] =>
    nodes.flatMap((n) => (n.isLeaf ? [n] : leaves(n.children)));

  let photoCounter = 0;
  const photo = (userId: string) => {
    photoCounter += 1;
    return { key: `listings/${userId}/disc-${stamp}-${photoCounter}.jpg`, width: 900, height: 1200 };
  };

  async function publish(owner: Person, over: Record<string, unknown> = {}, publishNow = true) {
    const group = reference.sizeGroups.find((g) => sized.sizeGroupIds.includes(g.id));
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/listings",
      headers: bearer(owner.token),
      payload: {
        title: `${word} linen dress`,
        description: "Worn twice",
        categoryId: sized.id,
        brandId,
        sizeId: group?.sizes[0]?.id,
        conditionId: reference.conditions[0]?.id,
        colourIds: [reference.colours[0]?.id],
        priceMinor: 12000,
        parcelSizeId: reference.parcelSizes[0]?.id,
        photos: [photo(owner.id), photo(owner.id)],
        publish: publishNow,
        ...over,
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as { id: string };
  }

  const get = (url: string, token?: string) =>
    ctx.app.inject({ method: "GET", url, headers: token ? bearer(token) : {} });
  const ids = (res: { json: () => { items: { id: string }[] } }) => res.json().items.map((i) => i.id);

  beforeAll(async () => {
    ctx = await buildTestApp();
    reference = (await get("/v1/reference")).json();
    sized = leaves(reference.categories).find(
      (c) => c.rules.size === "required" && c.rules.brand !== "hidden" && c.sizeGroupIds.length > 0,
    ) as CategoryNode;
    const brandsRes = (await get("/v1/brands?limit=2")).json();
    brandId = brandsRes.items[0].id;
    otherBrandId = brandsRes.items[1].id;
    [alice, bob, carol, dave, erin] = (await Promise.all(
      ["alice", "bob", "carol", "dave", "erin"].map((n) => signUpTestUser(ctx, n, createdIds)),
    )) as Person[];

    dress = await publish(alice);
    coat = await publish(alice, { title: `${word} wool coat`, priceMinor: 30000, brandId: otherBrandId });
    draft = await publish(alice, { title: `${word} draft thing` }, false);
    bobItem = await publish(bob, { title: `${word} holiday jacket`, priceMinor: 5000 });
    await ctx.database.db
      .update(profiles)
      .set({ holidayModeEnabled: true })
      .where(eq(profiles.userId, bob.id));
    await ctx.database.db.insert(blocks).values([
      { blockerId: dave.id, blockedId: alice.id },
      { blockerId: alice.id, blockedId: erin.id },
    ]);
  });

  afterAll(async () => {
    await cleanupTestUsers(ctx.database, createdIds, { onlyIds: true });
    await ctx.close();
  });

  describe("search", () => {
    it("finds listings by word, hides drafts and holiday sellers, and counts them", async () => {
      const res = await get(`/v1/listings?q=${word}`);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.items.map((i: { id: string }) => i.id).sort()).toEqual([dress.id, coat.id].sort());
      expect(body.total).toBe(2);
      expect(body.totalCapped).toBe(false);
      expect(body.items[0].seller.username).toBe(alice.username);
      expect(body.items[0].isFavourited).toBeUndefined();
      expect(body.items[0].sizeLabel).toBeTruthy();
      expect(body.items[0].conditionSlug).toBeTruthy();
    });

    it("matches the start of a word and a piece in the middle", async () => {
      expect(ids(await get(`/v1/listings?q=${word}%20lin`))).toEqual([dress.id]);
      expect(ids(await get(`/v1/listings?q=${word}%20ool`))).toEqual([coat.id]);
    });

    it("finds items by the name of their category, in English and Hebrew", async () => {
      const longestWord = (name: string) =>
        name.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), "");
      for (const name of [sized.name.en, sized.name.he]) {
        const q = encodeURIComponent(`${word} ${longestWord(name)}`);
        expect(ids(await get(`/v1/listings?q=${q}`)).sort(), name).toEqual([dress.id, coat.id].sort());
      }
    });

    it("does not crash on Hebrew, punctuation or odd text", async () => {
      for (const q of ["שמלה", "שמלה כחולה!", "100%", "a & b | (c)", "'; drop table", "x:*", "\\"]) {
        const res = await get(`/v1/listings?q=${encodeURIComponent(q)}`);
        expect(res.statusCode, q).toBe(200);
      }
    });

    describe("joined words and brands", () => {
      const own = `qjv${stamp}`;
      let frank: Person;
      const find = async (q: string) => ids(await get(`/v1/listings?q=${encodeURIComponent(q)}`));
      let hm: { id: string };
      let tommy: { id: string };
      let levis: { id: string };
      let hebrew: { id: string };
      let plain: { id: string };
      let mangoName: string;

      const brandNamed = async (q: string) => {
        const item = (await get(`/v1/brands?q=${encodeURIComponent(q)}`)).json().items[0] as {
          id: string;
          name: string;
        };
        expect(item.name.toLowerCase(), q).toBe(q.toLowerCase());
        return item;
      };

      beforeAll(async () => {
        frank = (await signUpTestUser(ctx, "frank", createdIds)) as Person;
        const [hmBrand, tommyBrand, mango] = await Promise.all([
          brandNamed("H&M"),
          brandNamed("Tommy Hilfiger"),
          brandNamed("Mango"),
        ]);
        mangoName = mango.name;
        hm = await publish(frank, { title: `${own} H&M top`, brandId: hmBrand.id });
        tommy = await publish(frank, { title: `${own} Tommy Hilfiger shirt`, brandId: tommyBrand.id });
        levis = await publish(frank, { title: `${own} Levi's jeans` });
        hebrew = await publish(frank, { title: `${own} ג'ינס כחול` });
        plain = await publish(frank, { title: `${own} plain thing`, brandId: mango.id });
      });

      it("finds H&M however it is typed, and nothing else", async () => {
        for (const q of ["H&M", "HM", "h & m"]) {
          expect(await find(`${own} ${q}`), q).toEqual([hm.id]);
        }
      });

      it("finds Tommy without finding H&M", async () => {
        expect(await find(`${own} Tommy`)).toEqual([tommy.id]);
      });

      it("finds Levi's however it is typed", async () => {
        for (const q of ["levis", "Levi's", "levi"]) {
          expect(await find(`${own} ${q}`), q).toEqual([levis.id]);
        }
      });

      it("finds a Hebrew word with or without its geresh", async () => {
        for (const q of ["גינס", "ג'ינס"]) {
          expect(await find(`${own} ${q}`), q).toEqual([hebrew.id]);
        }
      });

      it("never matches a single letter against a piece of a word or a brand", async () => {
        expect(await find(`${own} m`)).toEqual([]);
      });

      it("does not turn a brand plus extra words into the brand alone", async () => {
        expect(await find(`${mangoName} ${own} xyzzy`)).toEqual([]);
        // Even a short extra word, which would fit inside the room a typo gets.
        expect(await find(`${mangoName} qz`)).toEqual([]);
        expect(await find(`qz ${mangoName}`)).toEqual([]);
      });

      it("still forgives a typo in a brand", async () => {
        const typo = `${mangoName.slice(0, 3)}${mangoName[2]}${mangoName.slice(3)}`;
        expect(await find(typo)).toContain(plain.id);
      });
    });

    it("sorts by price and newest, and pages with a cursor", async () => {
      const asc = await get(`/v1/listings?q=${word}&sort=price_asc`);
      expect(ids(asc)).toEqual([dress.id, coat.id]);
      const desc = await get(`/v1/listings?q=${word}&sort=price_desc`);
      expect(ids(desc)).toEqual([coat.id, dress.id]);
      const newest = await get(`/v1/listings?q=${word}&sort=newest`);
      expect(ids(newest)).toEqual([coat.id, dress.id]);

      for (const sort of ["price_asc", "price_desc", "newest", "relevance"]) {
        const first = (await get(`/v1/listings?q=${word}&sort=${sort}&limit=1`)).json();
        expect(first.items).toHaveLength(1);
        expect(first.nextCursor).toBeTruthy();
        expect(first.total).toBe(2);
        const second = (
          await get(`/v1/listings?q=${word}&sort=${sort}&limit=1&cursor=${first.nextCursor}`)
        ).json();
        expect(second.items).toHaveLength(1);
        expect(second.items[0].id).not.toBe(first.items[0].id);
        expect(second.nextCursor).toBeNull();
      }
    });

    it("ranks a title hit above a recency-only match", async () => {
      const res = await get(`/v1/listings?q=${word}%20coat&sort=relevance`);
      expect(ids(res)[0]).toBe(coat.id);
    });

    it("gives every tile's covers of one side in one cacheable answer", async () => {
      for (const side of ["all", "women", "men"]) {
        const res = await get(`/v1/browse/covers?side=${side}`);
        expect(res.statusCode).toBe(200);
        expect(res.headers["cache-control"]).toContain("s-maxage=300");
        const { covers } = res.json() as { covers: Record<string, string[]> };
        expect(Object.keys(covers).length).toBeGreaterThan(5);
        for (const urls of Object.values(covers)) expect(urls.length).toBeLessThanOrEqual(6);
      }
      expect((await get("/v1/browse/covers?side=kids")).statusCode).toBe(400);
    });

    it("applies the filters", async () => {
      const base = `/v1/listings?q=${word}`;
      expect(ids(await get(`${base}&priceMaxMinor=20000`))).toEqual([dress.id]);
      expect(ids(await get(`${base}&priceMinMinor=20000`))).toEqual([coat.id]);
      expect(ids(await get(`${base}&brandIds=${otherBrandId}`))).toEqual([coat.id]);
      expect(ids(await get(`${base}&brandIds=${brandId},${otherBrandId}`))).toHaveLength(2);
      expect(ids(await get(`${base}&brandIds=${brandId}&brandIds=${otherBrandId}`))).toHaveLength(2);
      const top = categoryTrail(reference.categories, sized.id)[0] as CategoryNode;
      expect(ids(await get(`${base}&categoryId=${top.id}`))).toHaveLength(2);
      expect(ids(await get(`${base}&categoryId=${sized.id}`))).toHaveLength(2);
      const colour = reference.colours[0]?.id;
      expect(ids(await get(`${base}&colourIds=${colour}`))).toHaveLength(2);
      const otherColour = reference.colours[1]?.id;
      expect(ids(await get(`${base}&colourIds=${otherColour}`))).toHaveLength(0);
      expect(ids(await get(`${base}&sellerId=${alice.id}`))).toHaveLength(2);
      expect(ids(await get(`${base}&sellerId=${carol.id}`))).toHaveLength(0);
      const detail = (await get(`/v1/listings/${dress.id}`)).json();
      expect(ids(await get(`${base}&sizeIds=${detail.size.id}`))).toContain(dress.id);
      expect(ids(await get(`${base}&conditionIds=${detail.condition.id}`))).toHaveLength(2);
    });

    it("searches several categories at once with categoryIds", async () => {
      const base = `/v1/listings?q=${word}`;
      const other = leaves(reference.categories).find((c) => c.id !== sized.id) as CategoryNode;
      expect(ids(await get(`${base}&categoryIds=${sized.id},${other.id}`))).toHaveLength(2);
      expect(ids(await get(`${base}&categoryIds=${sized.id}&categoryIds=${other.id}`))).toHaveLength(2);
      expect(ids(await get(`${base}&categoryIds=${other.id}`))).toHaveLength(0);
      const top = categoryTrail(reference.categories, sized.id)[0] as CategoryNode;
      expect(ids(await get(`${base}&categoryIds=${top.id}`))).toHaveLength(2);
      expect((await get(`${base}&categoryIds=nope`)).statusCode).toBe(400);
      const count = (await get(`/v1/listings/count?q=${word}&categoryIds=${sized.id}`)).json();
      expect(count.total).toBe(2);
    });

    it("rejects a bad filter with 400", async () => {
      expect((await get("/v1/listings?categoryId=nope")).statusCode).toBe(400);
      expect((await get("/v1/listings?sort=weird")).statusCode).toBe(400);
      expect((await get("/v1/listings?limit=500")).statusCode).toBe(400);
    });

    it("leaves out holiday sellers, but their profile page still lists them", async () => {
      expect(ids(await get(`/v1/listings?q=holiday&sellerId=${bob.id}`))).toEqual([]);
      const profile = (await get(`/v1/users/${bob.id}/listings`)).json();
      expect(profile.items.map((i: { id: string }) => i.id)).toEqual([bobItem.id]);
      const detail = await get(`/v1/listings/${bobItem.id}`);
      expect(detail.statusCode).toBe(200);
      expect(detail.json().sellerOnHoliday).toBe(true);
      expect(detail.json().viewer.canBuy).toBe(false);
    });

    it("leaves out blocked people in both directions", async () => {
      // dave blocked alice
      expect(ids(await get(`/v1/listings?q=${word}`, dave.token))).toEqual([]);
      // alice blocked erin
      expect(ids(await get(`/v1/listings?q=${word}`, erin.token))).toEqual([]);
      expect((await get(`/v1/listings/${dress.id}`, dave.token)).statusCode).toBe(404);
      expect((await get(`/v1/listings/${dress.id}`, erin.token)).statusCode).toBe(404);
      expect(ids(await get(`/v1/listings?q=${word}`, carol.token))).toHaveLength(2);
    });

    it("counts without loading cards", async () => {
      const res = await get(`/v1/listings/count?q=${word}&priceMaxMinor=20000`);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ total: 1, totalCapped: false });
    });

    it("marks hearted cards for a signed in viewer", async () => {
      await ctx.database.db.insert(favourites).values({ userId: carol.id, listingId: coat.id });
      const res = (await get(`/v1/listings?q=${word}&sort=price_desc`, carol.token)).json();
      expect(res.items.map((i: { isFavourited: boolean }) => i.isFavourited)).toEqual([true, false]);
      await ctx.database.db.delete(favourites).where(eq(favourites.userId, carol.id));
    });
  });

  describe("suggestions", () => {
    it("offers brands and categories that start with the typed text", async () => {
      const brandName = (await get("/v1/brands?limit=1")).json().items[0].name as string;
      const res = await get(`/v1/search/suggestions?q=${encodeURIComponent(brandName.slice(0, 3))}`);
      expect(res.statusCode).toBe(200);
      const { suggestions } = res.json();
      expect(suggestions.length).toBeLessThanOrEqual(10);
      expect(
        suggestions.some((s: { kind: string; text: string }) => s.kind === "brand" && s.text === brandName),
      ).toBe(true);

      const category = leaves(reference.categories)[0] as CategoryNode;
      const byCategory = (
        await get(`/v1/search/suggestions?q=${encodeURIComponent(category.name.en.slice(0, 4))}`)
      ).json();
      expect(byCategory.suggestions.some((s: { categoryId?: string }) => s.categoryId === category.id)).toBe(
        true,
      );
    });

    it("needs some text", async () => {
      expect((await get("/v1/search/suggestions?q=")).statusCode).toBe(400);
      expect((await get("/v1/search/suggestions?q=שמ")).statusCode).toBe(200);
    });
  });

  describe("item page", () => {
    it("opens for anyone with a viewer block, a leftover reserved item reads as for sale and sold stays open", async () => {
      const anon = await get(`/v1/listings/${coat.id}`);
      expect(anon.statusCode).toBe(200);
      expect(anon.json().viewer).toMatchObject({ isOwner: false, isFavourited: false, canBuy: true });
      expect(anon.json().sellerOnHoliday).toBe(false);
      const owner = await get(`/v1/listings/${coat.id}`, alice.token);
      expect(owner.json().viewer).toMatchObject({ isOwner: true, canBuy: false, canOffer: false });

      await ctx.database.db.update(listings).set({ status: "reserved" }).where(eq(listings.id, coat.id));
      const reserved = await get(`/v1/listings/${coat.id}`, carol.token);
      expect(reserved.statusCode).toBe(200);
      // Nothing is reserved any more (D-069). A row left from before is shown, and can be bought, as for sale.
      expect(reserved.json().status).toBe("active");
      expect(reserved.json().viewer.canBuy).toBe(true);
      await ctx.database.db.update(listings).set({ status: "sold" }).where(eq(listings.id, coat.id));
      expect((await get(`/v1/listings/${coat.id}`)).json().status).toBe("sold");
      await ctx.database.db.update(listings).set({ status: "active" }).where(eq(listings.id, coat.id));
    });

    it("keeps drafts and hidden listings for the owner and answers 404 to others", async () => {
      expect((await get(`/v1/listings/${draft.id}`)).statusCode).toBe(404);
      expect((await get(`/v1/listings/${draft.id}`, carol.token)).statusCode).toBe(404);
      const own = await get(`/v1/listings/${draft.id}`, alice.token);
      expect(own.statusCode).toBe(200);
      expect(own.json().status).toBe("draft");

      await ctx.database.db.update(listings).set({ status: "hidden" }).where(eq(listings.id, dress.id));
      expect((await get(`/v1/listings/${dress.id}`, carol.token)).statusCode).toBe(404);
      expect((await get(`/v1/listings/${dress.id}`, alice.token)).statusCode).toBe(200);
      await ctx.database.db.update(listings).set({ status: "removed" }).where(eq(listings.id, dress.id));
      expect((await get(`/v1/listings/${dress.id}`, alice.token)).statusCode).toBe(404);
      await ctx.database.db.update(listings).set({ status: "active" }).where(eq(listings.id, dress.id));
      expect((await get("/v1/listings/00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
      expect((await get("/v1/listings/not-an-id")).statusCode).toBe(400);
    });

    it("counts a view once per viewer per day and ignores the owner", async () => {
      const viewed = await publish(alice, { title: `${word} viewed once` });
      const read = async () =>
        (
          await ctx.database.db
            .select({ n: listings.viewCount, u: listings.updatedAt })
            .from(listings)
            .where(eq(listings.id, viewed.id))
        )[0] as { n: number; u: Date };
      const before = await read();
      await get(`/v1/listings/${viewed.id}`, alice.token);
      expect((await read()).n).toBe(before.n);

      const first = await get(`/v1/listings/${viewed.id}`, carol.token);
      expect(first.json().viewCount).toBe(before.n + 1);
      await get(`/v1/listings/${viewed.id}`, carol.token);
      const again = await get(`/v1/listings/${viewed.id}`, carol.token);
      expect(again.json().viewCount).toBe(before.n + 1);
      expect((await read()).n).toBe(before.n + 1);
      expect((await read()).u.getTime()).toBe(before.u.getTime());

      // A visitor counts once, and another day counts again.
      await get(`/v1/listings/${viewed.id}`);
      await get(`/v1/listings/${viewed.id}`);
      expect((await read()).n).toBe(before.n + 2);
      await ctx.database.db
        .update(listingViews)
        .set({ day: "2020-01-01" })
        .where(and(eq(listingViews.listingId, viewed.id), eq(listingViews.viewerKey, `u:${carol.id}`)));
      await get(`/v1/listings/${viewed.id}`, carol.token);
      expect((await read()).n).toBe(before.n + 3);
    });

    it("shows similar items without the item itself", async () => {
      const res = await get(`/v1/listings/${dress.id}/similar?limit=10`, carol.token);
      expect(res.statusCode).toBe(200);
      const found = ids(res);
      expect(found).not.toContain(dress.id);
      expect(found).toContain(coat.id);
      expect(found).not.toContain(bobItem.id);
      expect((await get(`/v1/listings/${draft.id}/similar`, carol.token)).statusCode).toBe(404);
    });
  });

  describe("members and profile listings", () => {
    it("finds people by the start of the username", async () => {
      const res = await get(`/v1/users?q=${alice.username.slice(0, 12).toUpperCase()}`);
      expect(res.statusCode).toBe(200);
      expect(ids(res)).toContain(alice.id);
      expect((await get(`/v1/users?q=${bob.username}`)).json().items[0].username).toBe(bob.username);
      expect(ids(await get(`/v1/users?q=${alice.username}`, dave.token))).not.toContain(alice.id);
      expect(ids(await get("/v1/users?q=no_such_member_zzz"))).toEqual([]);
      expect((await get("/v1/users")).statusCode).toBe(400);
    });

    it("lists a profile with the status chip and filters", async () => {
      const active = await get(`/v1/users/${alice.id}/listings?q=coat`);
      expect(ids(active)).toEqual([coat.id]);
      expect(active.json().items[0].sizeLabel).toBeTruthy();
      expect(ids(await get(`/v1/users/${alice.id}/listings?status=sold`))).toEqual([]);
      await ctx.database.db.update(listings).set({ status: "sold" }).where(eq(listings.id, coat.id));
      // Sold items are for their owner only: anyone else gets an empty page, not an error.
      expect(ids(await get(`/v1/users/${alice.id}/listings?status=sold`, alice.token))).toEqual([coat.id]);
      const asOther = await get(`/v1/users/${alice.id}/listings?status=sold`, carol.token);
      expect(asOther.statusCode).toBe(200);
      expect(ids(asOther)).toEqual([]);
      expect(ids(await get(`/v1/users/${alice.id}/listings?status=sold`))).toEqual([]);
      await ctx.database.db.update(listings).set({ status: "active" }).where(eq(listings.id, coat.id));
      const priciest = ids(await get(`/v1/users/${alice.id}/listings?sort=price_desc`));
      expect(priciest[0]).toBe(coat.id);
      expect(priciest).toContain(dress.id);
      const cheap = ids(await get(`/v1/users/${alice.id}/listings?priceMaxMinor=20000`));
      expect(cheap).toContain(dress.id);
      expect(cheap).not.toContain(coat.id);
    });
  });

  describe("feed", () => {
    it("puts new arrivals near the top for visitors and carries the chips", async () => {
      // A seller with nothing else listed: a page holds at most 2 items of one seller, and alice already has two,
      // so her third item could move to the next page. The order is not strictly newest first any more either.
      const newcomer = await signUpTestUser(ctx, "frank", createdIds);
      const fresh = await publish(newcomer, { title: `${word} fresh arrival` });
      const feed = await get("/v1/feed?limit=50");
      expect(feed.statusCode).toBe(200);
      expect(ids(feed)).toContain(fresh.id);
      expect(feed.json().feedId).toBeTruthy();
      expect(
        feed.json().items[0].reason === null || typeof feed.json().items[0].reason.kind === "string",
      ).toBe(true);
      expect(feed.json().items[0].isFavourited).toBeUndefined();
      expect(ids(feed)).not.toContain(bobItem.id);

      const chip = await get(
        `/v1/feed?categoryId=${categoryTrail(reference.categories, sized.id)[0]?.id}&limit=50`,
      );
      expect(ids(chip)).toContain(fresh.id);
      const trending = await get("/v1/feed?trending=true&limit=5");
      expect(trending.statusCode).toBe(200);
      expect(trending.json().items.length).toBeGreaterThan(0);

      const paged = (await get("/v1/feed?limit=3")).json();
      const next = (await get(`/v1/feed?limit=3&cursor=${paged.nextCursor}`)).json();
      const seen = new Set(paged.items.map((i: { id: string }) => i.id));
      for (const item of next.items) expect(seen.has(item.id)).toBe(false);
      await ctx.database.db.delete(listings).where(eq(listings.id, fresh.id));
    });

    describe("Men and Women pills", () => {
      it("keeps only items under that top category and rejects unknown groups", async () => {
        const mine = await publish(alice, { title: `${word} group piece` });
        const root = categoryTrail(reference.categories, sized.id)[0];
        for (const group of ["women", "men"]) {
          const res = await get(`/v1/feed?group=${group}&limit=50`);
          expect(res.statusCode).toBe(200);
          if (group === root?.slug) expect(ids(res)).toContain(mine.id);
          else expect(ids(res)).not.toContain(mine.id);
        }
        expect((await get("/v1/feed?group=kids")).statusCode).toBe(400);
        await ctx.database.db.delete(listings).where(eq(listings.id, mine.id));
      });
    });

    describe("Price chip", () => {
      const rows: { id: string; priceMinor: number }[] = [];
      beforeAll(async () => {
        for (const priceMinor of [3000, 7000, 15000]) {
          const l = await publish(alice, { title: `${word} price piece ${priceMinor}`, priceMinor });
          rows.push({ id: l.id, priceMinor });
        }
      });
      afterAll(async () => {
        for (const r of rows) await ctx.database.db.delete(listings).where(eq(listings.id, r.id));
      });
      const mine = (res: Awaited<ReturnType<typeof get>>) =>
        ids(res).filter((id) => rows.some((r) => r.id === id));
      const at = (priceMinor: number) => rows.find((r) => r.priceMinor === priceMinor)?.id;

      it("from only keeps items at or above it", async () => {
        const res = await get("/v1/feed?priceMinMinor=7000&limit=50");
        expect(mine(res).sort()).toEqual([at(7000), at(15000)].sort());
        for (const item of res.json().items) expect(item.priceMinor).toBeGreaterThanOrEqual(7000);
      });

      it("to only keeps items at or below it", async () => {
        const res = await get("/v1/feed?priceMaxMinor=7000&limit=50");
        expect(mine(res).sort()).toEqual([at(3000), at(7000)].sort());
        for (const item of res.json().items) expect(item.priceMinor).toBeLessThanOrEqual(7000);
      });

      it("both make an inclusive range", async () => {
        const res = await get("/v1/feed?priceMinMinor=3000&priceMaxMinor=7000&limit=50");
        expect(mine(res).sort()).toEqual([at(3000), at(7000)].sort());
      });

      it("swaps from and to when from is higher", async () => {
        const res = await get("/v1/feed?priceMinMinor=7000&priceMaxMinor=3000&limit=50");
        expect(res.statusCode).toBe(200);
        expect(mine(res).sort()).toEqual([at(3000), at(7000)].sort());
      });

      it("works with a group, a mood and trending, and rejects bad values", async () => {
        const root = categoryTrail(reference.categories, sized.id)[0];
        const other = root?.slug === "women" ? "men" : "women";
        const inGroup = await get(`/v1/feed?group=${root?.slug}&priceMaxMinor=7000&limit=50`);
        expect(mine(inGroup).sort()).toEqual([at(3000), at(7000)].sort());
        expect(mine(await get(`/v1/feed?group=${other}&priceMaxMinor=7000&limit=50`))).toEqual([]);
        const cheap = await get("/v1/feed?mood=under_50&priceMinMinor=1000&limit=50");
        expect(mine(cheap)).toEqual([at(3000)]);
        const trending = await get("/v1/feed?trending=true&priceMinMinor=7000&priceMaxMinor=7000&limit=50");
        expect(mine(trending)).toEqual([at(7000)]);
        expect((await get("/v1/feed?priceMinMinor=-5")).statusCode).toBe(400);
      });
    });

    describe("mood chips", () => {
      it("for_you is the normal feed", async () => {
        const plain = ids(await get("/v1/feed?limit=50"));
        expect(ids(await get("/v1/feed?mood=for_you&limit=50"))).toEqual(plain);
        expect((await get("/v1/feed?mood=weird")).statusCode).toBe(400);
      });

      it("new_today keeps only what was listed in the last 24 hours", async () => {
        const old = await publish(alice, { title: `${word} last week piece` });
        await ctx.database.db
          .update(listings)
          .set({ publishedAt: new Date(Date.now() - 48 * 3_600_000) })
          .where(eq(listings.id, old.id));
        const fresh = await publish(alice, { title: `${word} today piece` });
        const res = await get("/v1/feed?mood=new_today&limit=50");
        expect(ids(res)).toContain(fresh.id);
        expect(ids(res)).not.toContain(old.id);
        await ctx.database.db.delete(listings).where(eq(listings.id, old.id));
        await ctx.database.db.delete(listings).where(eq(listings.id, fresh.id));
      });

      it("under_50 means below 50.00 in shekels", async () => {
        const cheap = await publish(alice, { title: `${word} cheap piece`, priceMinor: 4900 });
        const edge = await publish(alice, { title: `${word} edge piece`, priceMinor: 5000 });
        const res = await get("/v1/feed?mood=under_50&limit=50");
        expect(ids(res)).toContain(cheap.id);
        expect(ids(res)).not.toContain(edge.id);
        for (const item of res.json().items) {
          expect(item.currency).toBe("ILS");
          expect(item.priceMinor).toBeLessThan(5000);
        }
        await ctx.database.db.delete(listings).where(eq(listings.id, cheap.id));
        await ctx.database.db.delete(listings).where(eq(listings.id, edge.id));
      });

      it("your_sizes uses the viewer's sizes and is empty without any", async () => {
        const detail = (await get(`/v1/listings/${dress.id}`)).json();
        expect((await get("/v1/feed?mood=your_sizes&limit=50")).json().items).toEqual([]);
        const none = await get("/v1/feed?mood=your_sizes&limit=50", carol.token);
        expect(none.json().items).toEqual([]);
        const put = await ctx.app.inject({
          method: "PUT",
          url: "/v1/me/personalisation/sizes",
          headers: bearer(carol.token),
          payload: { sizeIds: [detail.size.id] },
        });
        expect(put.statusCode, put.body).toBe(200);
        const res = await get("/v1/feed?mood=your_sizes&limit=50", carol.token);
        expect(ids(res)).toContain(dress.id);
        for (const item of res.json().items) expect(item.sizeLabel).toBe(detail.size.label);
        await ctx.app.inject({
          method: "PUT",
          url: "/v1/me/personalisation/sizes",
          headers: bearer(carol.token),
          payload: { sizeIds: [] },
        });
      });

      it("near_you matches the viewer's city and is empty without one", async () => {
        const db = ctx.database.db;
        await db.update(listings).set({ city: "Haifa" }).where(eq(listings.id, dress.id));
        await db.update(listings).set({ city: "Eilat" }).where(eq(listings.id, coat.id));
        expect((await get("/v1/feed?mood=near_you&limit=50")).json().items).toEqual([]);
        await db.update(profiles).set({ city: null }).where(eq(profiles.userId, carol.id));
        expect((await get("/v1/feed?mood=near_you&limit=50", carol.token)).json().items).toEqual([]);
        await db.update(profiles).set({ city: " haifa " }).where(eq(profiles.userId, carol.id));
        const res = await get("/v1/feed?mood=near_you&limit=50", carol.token);
        expect(ids(res)).toContain(dress.id);
        expect(ids(res)).not.toContain(coat.id);
        await db.update(profiles).set({ city: null }).where(eq(profiles.userId, carol.id));
      });
    });

    it("leaves out your own items for a signed in person", async () => {
      const feed = await get("/v1/feed?limit=50", alice.token);
      expect(ids(feed)).not.toContain(dress.id);
      expect(feed.json().items[0].isFavourited).toBe(false);
    });

    it("lifts sellers a person follows", async () => {
      const seller = await signUpTestUser(ctx, "followed", createdIds);
      const older = await publish(seller, { title: `${word} older follow item` });
      await ctx.database.db
        .update(listings)
        .set({ bumpedAt: new Date(Date.now() - 3 * 3_600_000) })
        .where(eq(listings.id, older.id));
      const other = await signUpTestUser(ctx, "unfollowed", createdIds);
      const newer = await publish(other, { title: `${word} newer other item` });

      await ctx.database.db.insert(follows).values({ followerId: carol.id, followeeId: seller.id });
      const mine = ids(await get("/v1/feed?limit=50", carol.token));
      expect(mine.indexOf(older.id)).toBeGreaterThanOrEqual(0);
      expect(mine.indexOf(older.id)).toBeLessThan(mine.indexOf(newer.id));
      await ctx.database.db.delete(follows).where(eq(follows.followerId, carol.id));
      await ctx.database.db.delete(listings).where(eq(listings.id, newer.id));
    });
  });

  describe("shopping groups", () => {
    let frank: Person; // shops for Men
    let mensItem: { id: string };
    let womensItem: { id: string };
    let womenId: string;
    const groupWord = `grp${stamp}`;

    /** A leaf under Women or Men that the default listing can be published in, with one of its sizes. */
    const leafIn = (slug: string) => {
      const root = reference.categories.find((c) => c.slug === slug) as CategoryNode;
      const leaf = leaves(root.children).find(
        (c) => c.rules.size === "required" && c.rules.brand !== "hidden" && c.sizeGroupIds.length > 0,
      ) as CategoryNode;
      const size = reference.sizeGroups.find((g) => leaf.sizeGroupIds.includes(g.id))?.sizes[0];
      return { root, leaf, sizeId: size?.id };
    };

    beforeAll(async () => {
      frank = await signUpTestUser(ctx, "frank", createdIds);
      const women = leafIn("women");
      const men = leafIn("men");
      womenId = women.root.id;
      // The same words and price, so only the group can decide the order. The women's one is newer.
      mensItem = await publish(alice, {
        title: `${groupWord} shoes`,
        categoryId: men.leaf.id,
        sizeId: men.sizeId,
        priceMinor: 9000,
      });
      womensItem = await publish(alice, {
        title: `${groupWord} shoes`,
        categoryId: women.leaf.id,
        sizeId: women.sizeId,
        priceMinor: 8000,
      });
      const res = await ctx.app.inject({
        method: "PUT",
        url: "/v1/me/personalisation/shops-for",
        headers: bearer(frank.token),
        payload: { shopsFor: ["men"] },
      });
      expect(res.statusCode, res.body).toBe(200);
    });

    it("keeps the answer as a setting", async () => {
      const res = await get("/v1/me/personalisation/shops-for", frank.token);
      expect(res.json()).toEqual({ shopsFor: ["men"] });
    });

    it("puts the person's own group first in a word search, and keeps every item", async () => {
      expect(ids(await get(`/v1/listings?q=${groupWord}`, frank.token))).toEqual([
        mensItem.id,
        womensItem.id,
      ]);
      // A visitor gets the usual order: the newer one first.
      expect(ids(await get(`/v1/listings?q=${groupWord}`))).toEqual([womensItem.id, mensItem.id]);
      // A picked sort stays exact.
      expect(ids(await get(`/v1/listings?q=${groupWord}&sort=price_asc`, frank.token))).toEqual([
        womensItem.id,
        mensItem.id,
      ]);
    });

    it("moves the other group a bit lower on Home without hiding it", async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 10 && !(seen.includes(mensItem.id) && seen.includes(womensItem.id)); page++) {
        const res = await get(`/v1/feed?limit=50${cursor ? `&cursor=${cursor}` : ""}`, frank.token);
        const body = res.json() as { items: { id: string }[]; nextCursor: string | null };
        seen.push(...body.items.map((i) => i.id));
        cursor = body.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toContain(womensItem.id);
      expect(seen.indexOf(mensItem.id)).toBeLessThan(seen.indexOf(womensItem.id));
    });

    it("considers an old item of the person's own group for Home, ahead of a new one of another group", async () => {
      // Three months old and nobody looked at it: no pile but the person's own group would bring it along.
      await ctx.database.db
        .update(listings)
        .set({ bumpedAt: new Date(Date.now() - 90 * 86_400_000) })
        .where(eq(listings.id, mensItem.id));
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 10 && !(seen.includes(mensItem.id) && seen.includes(womensItem.id)); page++) {
        const res = await get(`/v1/feed?limit=50${cursor ? `&cursor=${cursor}` : ""}`, frank.token);
        const body = res.json() as { items: { id: string }[]; nextCursor: string | null };
        seen.push(...body.items.map((i) => i.id));
        cursor = body.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toContain(womensItem.id);
      expect(seen.indexOf(mensItem.id)).toBeGreaterThanOrEqual(0);
      expect(seen.indexOf(mensItem.id)).toBeLessThan(seen.indexOf(womensItem.id));
    });

    it("forgets the category taste of the other groups on a first answer, and only then", async () => {
      const gili = await signUpTestUser(ctx, "gili", createdIds);
      const heart = () =>
        ctx.app.inject({
          method: "PUT",
          url: `/v1/listings/${womensItem.id}/favourite`,
          headers: bearer(gili.token),
        });
      const answer = (shopsFor: string[]) =>
        ctx.app.inject({
          method: "PUT",
          url: "/v1/me/personalisation/shops-for",
          headers: bearer(gili.token),
          payload: { shopsFor },
        });
      const lines = () =>
        ctx.database.db
          .select({ feature: userAffinities.feature, key: userAffinities.featureKey })
          .from(userAffinities)
          .where(eq(userAffinities.userId, gili.id));
      const inWomen = (l: { feature: string; key: string }) =>
        (l.feature === "category" || l.feature === "parent_category") &&
        (l.key === womenId || categoryTrail(reference.categories, l.key)[0]?.id === womenId);

      // No answer yet: a heart on a women's item teaches the category and the whole group.
      expect((await heart()).statusCode).toBeLessThan(300);
      expect((await lines()).some((l) => l.feature === "parent_category" && l.key === womenId)).toBe(true);

      // The first answer: what was learned about women's categories goes, the brand stays.
      expect((await answer(["men"])).statusCode).toBe(200);
      const after = await lines();
      expect(after.some(inWomen)).toBe(false);
      expect(after.some((l) => l.feature === "brand")).toBe(true);

      // A corner opened after answering survives a later change of the answer.
      await ctx.app.inject({
        method: "DELETE",
        url: `/v1/listings/${womensItem.id}/favourite`,
        headers: bearer(gili.token),
      });
      expect((await heart()).statusCode).toBeLessThan(300);
      expect((await lines()).some(inWomen)).toBe(true);
      expect((await answer(["men", "kids"])).statusCode).toBe(200);
      expect((await lines()).some(inWomen)).toBe(true);
    });

    it("forgets a group when it is switched off, whichever switch is tapped first", async () => {
      const hila = await signUpTestUser(ctx, "hila", createdIds);
      const answer = (shopsFor: string[]) =>
        ctx.app.inject({
          method: "PUT",
          url: "/v1/me/personalisation/shops-for",
          headers: bearer(hila.token),
          payload: { shopsFor },
        });
      const heart = (id: string) =>
        ctx.app.inject({ method: "PUT", url: `/v1/listings/${id}/favourite`, headers: bearer(hila.token) });
      const lines = () =>
        ctx.database.db
          .select({ feature: userAffinities.feature, key: userAffinities.featureKey })
          .from(userAffinities)
          .where(eq(userAffinities.userId, hila.id));
      const groupIdOf = (l: { feature: string; key: string }) =>
        l.feature === "category" || l.feature === "parent_category"
          ? (categoryTrail(reference.categories, l.key)[0]?.id ?? l.key)
          : null;
      const menId = reference.categories.find((c) => c.slug === "men")?.id;

      // She shops Women, builds women's taste, and knowingly opens one men's corner.
      expect((await answer(["women"])).statusCode).toBe(200);
      expect((await heart(womensItem.id)).statusCode).toBeLessThan(300);
      expect((await heart(mensItem.id)).statusCode).toBeLessThan(300);
      expect((await lines()).some((l) => groupIdOf(l) === womenId)).toBe(true);

      // Adding a group forgets nothing.
      expect((await answer(["women", "men"])).statusCode).toBe(200);
      expect((await lines()).some((l) => groupIdOf(l) === womenId)).toBe(true);

      // Men on first, Women off second: the women's taste goes, the men's stays, and so does the brand.
      expect((await answer(["men"])).statusCode).toBe(200);
      const after = await lines();
      expect(after.some((l) => groupIdOf(l) === womenId)).toBe(false);
      expect(after.some((l) => groupIdOf(l) === menId)).toBe(true);
      expect(after.some((l) => l.feature === "brand")).toBe(true);

      // Switching the last group off deletes nothing, so a slip of the finger can be undone.
      expect((await answer([])).statusCode).toBe(200);
      expect((await lines()).some((l) => groupIdOf(l) === menId)).toBe(true);
    });

    it("learns only the corner when the person hearts something outside their groups", async () => {
      const res = await ctx.app.inject({
        method: "PUT",
        url: `/v1/listings/${womensItem.id}/favourite`,
        headers: bearer(frank.token),
      });
      expect(res.statusCode, res.body).toBeLessThan(300);
      const lines = await ctx.database.db
        .select({ feature: userAffinities.feature, key: userAffinities.featureKey })
        .from(userAffinities)
        .where(eq(userAffinities.userId, frank.id));
      expect(lines.some((l) => l.feature === "category")).toBe(true);
      expect(lines.some((l) => l.feature === "parent_category" && l.key === womenId)).toBe(false);
    });

    it("lets that corner drift away when the person looks at their own group again", async () => {
      const corner = async () => {
        const rows = await ctx.database.db
          .select({ key: userAffinities.featureKey, score: userAffinities.score })
          .from(userAffinities)
          .where(and(eq(userAffinities.userId, frank.id), eq(userAffinities.feature, "category")));
        return rows.find((r) => categoryTrail(reference.categories, r.key)[0]?.id === womenId)?.score ?? 0;
      };
      const before = await corner();
      expect(before).toBeGreaterThan(0);
      // An open is worth 1 point: the corner keeps CORNER_KEEP_PER_POINT of what it was.
      await recordEvents(ctx.app, frank.id, [{ type: "listing_open", listingId: mensItem.id }]);
      expect(await corner()).toBeCloseTo(before * CORNER_KEEP_PER_POINT, 2);
      // Looking at the women's item again does not shrink it.
      await recordEvents(ctx.app, frank.id, [{ type: "listing_open", listingId: womensItem.id }]);
      expect(await corner()).toBeGreaterThan(before * CORNER_KEEP_PER_POINT);
    });

    it("fades that corner to half in 7 days and the person's own group in 30, when the next look is written", async () => {
      const read = async () => {
        const rows = await ctx.database.db
          .select({ key: userAffinities.featureKey, score: userAffinities.score })
          .from(userAffinities)
          .where(and(eq(userAffinities.userId, frank.id), eq(userAffinities.feature, "category")));
        const top = (key: string) => categoryTrail(reference.categories, key)[0]?.id;
        return {
          women: rows.find((r) => top(r.key) === womenId)?.score ?? 0,
          men: rows.find((r) => top(r.key) !== womenId)?.score ?? 0,
        };
      };
      const before = await read();
      expect(before.men).toBeGreaterThan(0);
      // Everything frank learned was a week ago.
      await ctx.database.db
        .update(userAffinities)
        .set({ scoredAt: new Date(Date.now() - 7 * 86_400_000) })
        .where(eq(userAffinities.userId, frank.id));
      // One more look at each, the women's one first so the men's look does not shrink what is being measured.
      await recordEvents(ctx.app, frank.id, [{ type: "listing_open", listingId: mensItem.id }]);
      const shrunk = before.women * CORNER_KEEP_PER_POINT;
      await recordEvents(ctx.app, frank.id, [{ type: "listing_open", listingId: womensItem.id }]);
      const after = await read();
      expect(after.women).toBeCloseTo(shrunk * 0.5 + 1, 1);
      expect(after.men).toBeCloseTo(before.men * 0.5 ** (7 / 30) + 1, 1);
    });

    it("the one-time cleanup forgets the other groups for people who answered before the rule, and nobody else", async () => {
      const cleanup = readFileSync(
        new URL("../../../../packages/db/drizzle/0018_forget_other_groups_once.sql", import.meta.url),
        "utf8",
      );
      const [early, both, silent] = (await Promise.all(
        ["early", "both", "silent"].map((n) => signUpTestUser(ctx, n, createdIds)),
      )) as Person[];
      // Everyone learns from a women's and a men's item before any answer.
      for (const p of [early, both, silent]) {
        await recordEvents(ctx.app, p.id, [
          { type: "favourite", listingId: womensItem.id },
          { type: "favourite", listingId: mensItem.id },
        ]);
      }
      // The answer saved the old way: nothing was forgotten.
      for (const [p, shopsFor] of [
        [early, ["men"]],
        [both, ["women", "men"]],
      ] as const) {
        await ctx.database.db
          .insert(userSettings)
          .values({ userId: p.id, shopsFor: [...shopsFor] })
          .onConflictDoUpdate({ target: userSettings.userId, set: { shopsFor: [...shopsFor] } });
      }

      const top = (key: string) => categoryTrail(reference.categories, key)[0]?.slug;
      class Undo extends Error {}
      const seen: Record<string, { women: number; men: number; brand: number }> = {};
      // Inside a transaction that is rolled back, so the other test files' people keep their taste.
      await ctx.database.db
        .transaction(async (tx) => {
          for (const when of ["before", "after"]) {
            if (when === "after") await tx.execute(sql.raw(cleanup));
            for (const [name, p] of Object.entries({ early, both, silent })) {
              const rows = await tx
                .select({ feature: userAffinities.feature, key: userAffinities.featureKey })
                .from(userAffinities)
                .where(eq(userAffinities.userId, p.id));
              const cats = rows.filter((r) => r.feature === "category" || r.feature === "parent_category");
              seen[`${name} ${when}`] = {
                women: cats.filter((r) => top(r.key) === "women").length,
                men: cats.filter((r) => top(r.key) === "men").length,
                brand: rows.filter((r) => r.feature === "brand").length,
              };
            }
          }
          throw new Undo();
        })
        .catch((e) => {
          if (!(e instanceof Undo)) throw e;
        });

      expect(seen["early before"]?.women).toBeGreaterThan(1);
      // Answered Men before the rule: the women's lines go, the men's lines and the brand stay.
      expect(seen["early after"]).toEqual({ ...seen["early before"], women: 0 });
      expect(seen["early after"]?.men).toBeGreaterThan(0);
      expect(seen["early after"]?.brand).toBeGreaterThan(0);
      // Picked both groups, or never answered: untouched.
      expect(seen["both after"]).toEqual(seen["both before"]);
      expect(seen["silent after"]).toEqual(seen["silent before"]);
    });
  });
});
