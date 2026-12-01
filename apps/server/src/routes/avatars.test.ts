import {
  AVATAR_PRESET_IDS,
  AVATAR_PRESETS_MEN,
  AVATAR_PRESETS_WOMEN,
  avatarPresetPath,
  presetAvatarKey,
  presetForUser,
  presetIdFromKey,
  presetIdFromUrl,
} from "@vinty/shared";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { parseEnv } from "../env.js";
import { avatarUrlFor } from "../lib/avatars.js";

const env = parseEnv({ NODE_ENV: "test", DATABASE_URL: "postgres://test:test@localhost:5432/test" });

let app: Awaited<ReturnType<typeof buildApp>> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /v1/avatars/:file", () => {
  it("serves every illustration as a cached PNG the website may show", async () => {
    app = await buildApp({ env, database: { ping: async () => {}, close: async () => {} } });
    for (const id of AVATAR_PRESET_IDS) {
      const res = await app.inject({ method: "GET", url: avatarPresetPath(id) });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toBe("image/png");
      expect(res.headers["cache-control"]).toContain("immutable");
      expect(res.headers["cross-origin-resource-policy"]).toBe("cross-origin");
      // The PNG signature.
      expect(res.rawPayload.subarray(0, 4).toString("hex")).toBe("89504e47");
    }
  });

  it("answers 404 for anything else", async () => {
    app = await buildApp({ env, database: { ping: async () => {}, close: async () => {} } });
    for (const url of ["/v1/avatars/p99.png", "/v1/avatars/p01.jpg", "/v1/avatars/..%2Fenv"]) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(404);
    }
  });
});

describe("avatar addresses", () => {
  const storage = { publicUrl: (key: string) => `https://photos.example/${key}` };

  it("keeps an uploaded photo, shows a chosen illustration, else the account's own one", () => {
    expect(avatarUrlFor(storage, "u1", "avatars/u1/a.jpg")).toBe("https://photos.example/avatars/u1/a.jpg");
    expect(avatarUrlFor(storage, "u1", presetAvatarKey("p07"))).toMatch(/\/v1\/avatars\/p07\.png$/);
    const auto = avatarUrlFor(storage, "u1", null);
    expect(presetIdFromUrl(auto)).toBe(presetForUser("u1"));
    // An unknown preset falls back to the account's own illustration instead of a broken picture.
    expect(presetIdFromUrl(avatarUrlFor(storage, "u1", "preset/zzz"))).toBe(presetForUser("u1"));
  });

  it("gives the same account the same illustration and spreads accounts over the set", () => {
    expect(presetForUser("abc")).toBe(presetForUser("abc"));
    const seen = new Set(Array.from({ length: 200 }, (_, i) => presetForUser(crypto.randomUUID() + i)));
    expect(seen.size).toBeGreaterThan(10);
  });

  it("matches a woman or a man to the Shopping preferences, and anyone else to the whole set", () => {
    const ids = Array.from({ length: 200 }, (_, i) => `${crypto.randomUUID()}-${i}`);
    for (const id of ids) {
      expect(AVATAR_PRESETS_WOMEN).toContain(presetForUser(id, ["women"]));
      expect(AVATAR_PRESETS_WOMEN).toContain(presetForUser(id, ["women", "kids"]));
      expect(AVATAR_PRESETS_MEN).toContain(presetForUser(id, ["men"]));
      expect(presetForUser(id, ["women", "men"])).toBe(presetForUser(id));
      expect(presetForUser(id, ["kids"])).toBe(presetForUser(id));
    }
    expect(new Set(ids.map((id) => presetForUser(id, ["women"]))).size).toBe(AVATAR_PRESETS_WOMEN.length);
    expect(presetIdFromUrl(avatarUrlFor(storage, "u1", null, ["men"]))).toBe(presetForUser("u1", ["men"]));
    // A chosen illustration stays, whatever the preferences.
    expect(avatarUrlFor(storage, "u1", presetAvatarKey("p01"), ["women"])).toMatch(
      /\/v1\/avatars\/p01\.png$/,
    );
  });

  it("reads keys and addresses", () => {
    expect(presetIdFromKey("preset/p03")).toBe("p03");
    expect(presetIdFromKey("avatars/u1/a.jpg")).toBeNull();
    expect(presetIdFromUrl("https://photos.example/avatars/u1/a.jpg")).toBeNull();
    expect(presetIdFromUrl(null)).toBeNull();
  });
});
