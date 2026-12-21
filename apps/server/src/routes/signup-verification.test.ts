import { users } from "@vinty/db";
import { createAuthClient } from "better-auth/client";
import { emailOTPClient } from "better-auth/client/plugins";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildTestApp,
  cleanupTestUsers,
  databaseUrl,
  latestCode,
  newPerson,
  type TestContext,
} from "../test-helpers.js";

describe.skipIf(!databaseUrl)("mandatory email verification and Gmail aliases", () => {
  let ctx: TestContext;
  const createdIds: string[] = [];

  beforeAll(async () => {
    ctx = await buildTestApp({ AUTH_REQUIRE_EMAIL_VERIFICATION: "true" });
  });
  afterAll(async () => {
    await cleanupTestUsers(ctx.database, createdIds, { onlyIds: true });
    await ctx.close();
  });

  const signUp = async (email: string, password: string) => {
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/sign-up/email",
      payload: { email, password },
    });
    if (res.statusCode === 200) createdIds.push(res.json().user.id);
    return res;
  };

  const login = (email: string, password: string) =>
    ctx.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      payload: { email, password },
    });

  const verify = (email: string, otp: string, password: string) =>
    ctx.app.inject({
      method: "POST",
      url: "/api/auth/email-otp/verify-email",
      payload: { email, otp, password },
    });

  it("creates no session before confirmation and lets a real user finish signup and login", async () => {
    const { email, password } = newPerson("required");
    const created = await signUp(email, password);
    expect(created.statusCode).toBe(200);
    expect(created.json().token).toBeNull();
    expect(created.json().user.signupIpHash).toBeUndefined();
    expect(created.headers["set-auth-token"]).toBeUndefined();
    expect((await ctx.app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);

    await latestCode(ctx.mailer, email);
    expect(ctx.mailer.outbox.find((mail) => mail.to === email)?.text).toContain(
      "http://localhost:3001/en/log-in",
    );
    const usernameLogin = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/username",
      payload: { username: created.json().user.username, password },
    });
    expect(usernameLogin.statusCode).toBe(403);
    expect(usernameLogin.headers["set-auth-token"]).toBeUndefined();
    await latestCode(ctx.mailer, email, 1);
    const blocked = await login(email, password);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe("EMAIL_NOT_VERIFIED");
    expect(blocked.headers["set-auth-token"]).toBeUndefined();
    const code = await latestCode(ctx.mailer, email, 2);
    expect((await verify(email, code, "wrong-password")).statusCode).toBe(401);
    const bypass = await ctx.app.inject({
      method: "POST",
      url: "/api/auth/email-otp/verify-email/",
      payload: { email, otp: code },
    });
    expect(bypass.statusCode).toBeGreaterThanOrEqual(400);
    expect(
      (await verify(email, code === "000000" ? "111111" : "000000", password)).statusCode,
    ).toBeGreaterThanOrEqual(400);
    // Exercise the same Better Auth client call as mobile and web, including the additional password field.
    const client = createAuthClient({
      baseURL: "http://localhost:3000",
      plugins: [emailOTPClient()],
      fetchOptions: {
        customFetchImpl: async (input, init) => {
          const request = new Request(input, init);
          const url = new URL(request.url);
          const response = await ctx.app.inject({
            method: request.method as "GET" | "POST",
            url: url.pathname + url.search,
            headers: Object.fromEntries(request.headers),
            ...(request.method === "POST" ? { payload: await request.text() } : {}),
          });
          return new Response(response.body, {
            status: response.statusCode,
            headers: { "content-type": "application/json" },
          });
        },
      },
    });
    const confirmed = await client.emailOtp.verifyEmail({ email, otp: code, ...{ password } });
    expect(confirmed.error).toBeNull();
    expect(confirmed.data?.user.emailVerified).toBe(true);
    expect(confirmed.data?.token).toBeNull();
    const signedIn = await login(email, password);
    expect(signedIn.statusCode).toBe(200);
    const token = signedIn.headers["set-auth-token"];
    expect(token).toBeTruthy();
    const me = await ctx.app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().emailVerified).toBe(true);
  });

  it("keeps an existing session usable and lets account settings verify with only the emailed code", async () => {
    const legacy = await buildTestApp();
    const person = newPerson("existing");
    try {
      const created = await legacy.app.inject({
        method: "POST",
        url: "/api/auth/sign-up/email",
        payload: person,
      });
      expect(created.statusCode).toBe(200);
      createdIds.push(created.json().user.id);
      const token = created.headers["set-auth-token"];
      const headers = { authorization: `Bearer ${token}` };
      const code = await latestCode(legacy.mailer, person.email);
      expect((await ctx.app.inject({ method: "GET", url: "/v1/me", headers })).statusCode).toBe(200);
      const confirmed = await ctx.app.inject({
        method: "POST",
        url: "/api/auth/email-otp/verify-email",
        headers,
        payload: { email: person.email, otp: code },
      });
      expect(confirmed.statusCode).toBe(200);
      expect((await login(person.email, person.password)).statusCode).toBe(200);
    } finally {
      await legacy.close();
    }
  });

  it("blocks concurrent Gmail aliases but permits dots in addresses on other domains", async () => {
    const stamp = Date.now().toString(36);
    const password = "correct-horse-battery";
    const first = await signUp(`vt.${stamp}@gmail.com`, password);
    expect(first.statusCode).toBe(200);
    // Both aliases reach the same mailbox as the first address.
    const aliases = await Promise.all([
      signUp(`vt${stamp}@googlemail.com`, password),
      signUp(`v.t${stamp}+second@gmail.com`, password),
    ]);
    expect(aliases.every((res) => res.statusCode >= 400 && res.statusCode < 500)).toBe(true);
    expect(aliases.map((res) => res.json().code)).toEqual([
      "GMAIL_MAILBOX_ALREADY_EXISTS",
      "GMAIL_MAILBOX_ALREADY_EXISTS",
    ]);
    const race = await Promise.all([
      signUp(`race.${stamp}@gmail.com`, password),
      signUp(`rac.e${stamp}@gmail.com`, password),
    ]);
    expect(race.filter((res) => res.statusCode === 200)).toHaveLength(1);
    expect((await signUp(`vt.${stamp}@example.test`, password)).statusCode).toBe(200);
    expect((await signUp(`vt${stamp}@example.test`, password)).statusCode).toBe(200);
    // The database independently refuses an equivalent address (including other account creation paths).
    await expect(
      ctx.database.db.insert(users).values({ name: "Duplicate", email: `v.t.${stamp}@gmail.com` }),
    ).rejects.toThrow();
    const [saved] = await ctx.database.db
      .select()
      .from(users)
      .where(eq(users.email, `vt.${stamp}@gmail.com`));
    expect(saved?.id).toBe(first.json().user.id);
  });
});
