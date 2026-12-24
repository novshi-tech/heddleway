import { createExecutionContext, env, SELF, waitOnExecutionContext } from "cloudflare:test";
import { SignJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import { publicUrl } from "../src/config";
import { type Feature, features, registerFeatures } from "../src/features";
import worker from "../src/index";
import { signToken } from "../src/tokens";
import { vaultFor } from "../src/vault";

// The single-page app's page and its first API (docs/adr/0017). The app itself is tested in web/.

const BASE = publicUrl(env);

async function cookie(userId: string) {
  const { token } = await signToken(env.SIGNING_KEY, BASE, "session", userId, { name: "山田 花子" }, 60);
  return `__Host-gw-session=${token}`;
}

/** A session issued long enough ago that opening a page extends it. */
async function agedCookie(userId: string) {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ name: "山田 花子", auth: now - 3 * 3600 })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(BASE)
    .setAudience(`${BASE}/session`)
    .setSubject(userId)
    .setIssuedAt(now - 2 * 3600)
    .setExpirationTime(now + 60)
    .sign(new TextEncoder().encode(env.SIGNING_KEY));
  return `__Host-gw-session=${token}`;
}

async function get(path: string, userId: string | null = "user-1") {
  return SELF.fetch(`${BASE}${path}`, { headers: userId ? { cookie: await cookie(userId) } : {}, redirect: "manual" });
}

describe("The app's page", () => {
  it("is served at /app and every path under it, under a CSP of this origin only", async () => {
    for (const path of ["/app", "/app/now", "/app/admin/services"]) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("cache-control")).toBe("no-store");
      const csp = res.headers.get("content-security-policy")!;
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toContain("unsafe");
      const body = await res.text();
      expect(body).toContain('<div id="root"></div>');
      expect(body).toContain('<meta name="user" content="user-1">');
    }
    expect((await get("/apps")).status).toBe(404);
  });

  it("sends a signed-out user to the sign-in and back to the same place", async () => {
    const res = await get("/app/lists?q=a", null);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe(`/login?next=${encodeURIComponent("/app/lists?q=a")}`);
  });

  it("loads its scripts and styles from the Worker, to be kept for good, and nobody's cookie with them", async () => {
    const body = await (await get("/app")).text();
    const files = [...body.matchAll(/(?:src|href)="(\/app-assets\/[^"]+)"/g)].map((m) => m[1]);
    expect(files.map((f) => f.split(".").at(-1)).sort()).toEqual(["css", "js"]);
    const old = await agedCookie("user-1");
    for (const path of files) {
      const res = await SELF.fetch(`${BASE}${path}`, { headers: { cookie: old } });
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type")).toBe(path.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8");
      expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(res.headers.get("set-cookie")).toBeNull();
      expect((await res.text()).length).toBeGreaterThan(1000);
    }
    for (const path of ["/app-assets/none.js", "/app-assets/constructor", "/app-assets/"]) expect((await get(path)).status, path).toBe(404);
  });
});

describe("The addresses from before the app", () => {
  it("lead to the app's screens, signed in or not", async () => {
    const moves: Record<string, string> = {
      "/": "/app",
      "/connections": "/app/connections",
      "/connections/abc/delete": "/app/connections",
      "/connections/new": "/app/connections?add=",
      "/connections/new/board": "/app/connections?add=board",
      "/setup": "/app/connections",
      "/grants/abc/revoke": "/app/connections",
      "/local-services/abc": "/app/connections",
      "/admin/services": "/app/admin/services",
      "/admin/services/new": "/app/admin/services",
      "/admin/clients/google": "/app/admin/services",
      "/admin/apps": "/app/admin/apps",
      "/admin/local-services": "/app/admin/local-services",
      "/admin/plugins": "/app/admin/plugins",
    };
    for (const [from, to] of Object.entries(moves)) {
      for (const user of ["user-1", null]) {
        const res = await get(from, user);
        expect([res.status, res.headers.get("location")], from).toEqual([303, to]);
      }
    }
    for (const path of ["/admin", "/admin/nothing", "/admin/constructor", "/connections/new/%2F%2Fevil.example", "/setups"]) expect((await get(path)).status, path).toBe(404);
  });
});

describe("/ui/api/me", () => {
  it("answers 401 in JSON when signed out", async () => {
    const res = await get("/ui/api/me", null);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "signed_out" });
  });

  it("names the user, the organization and whether they are an admin", async () => {
    const res = await get("/ui/api/me");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ user: { id: "user-1", name: "山田 花子" }, organization: "Acme", admin: false, tunnel: true, features: [] });
    expect(await (await get("/ui/api/me", "admin-user")).json()).toMatchObject({ admin: true });
  });

  it("refuses a page that was served for another user", async () => {
    const as = async (expected: string) => SELF.fetch(`${BASE}/ui/api/me`, { headers: { cookie: await cookie("user-1"), "x-user": expected } });
    expect((await as("user-1")).status).toBe(200);
    const other = await as("user-2");
    expect(other.status).toBe(409);
    expect(await other.json()).toEqual({ error: "user_changed" });
  });

  it("extends the session, as opening a page does", async () => {
    expect((await get("/ui/api/me")).headers.get("set-cookie")).toBeNull();
    const res = await SELF.fetch(`${BASE}/ui/api/me`, { headers: { cookie: await agedCookie("user-1") } });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("__Host-gw-session=");
  });

  describe("with features", () => {
    const registered = features(env);
    afterEach(() => registerFeatures(() => registered));
    const feature = (name: string, isHome?: (userId: string) => Promise<boolean>): Feature => ({
      name,
      displayName: `機能 ${name}`,
      consentText: "",
      consentCallbackPath: "/callback",
      isHome,
      fetch: async () => new Response(null),
    });

    it("tells which the user turned on and which is their home", async () => {
      const user = `user-${crypto.randomUUID()}`;
      registerFeatures(() => [feature("one", async (id) => id === user), feature("two"), feature("three", () => Promise.reject(new Error("down")))]);
      await vaultFor(env, user).setConsent("one", true);
      const ctx = createExecutionContext();
      const res = await worker.fetch(new Request(`${BASE}/ui/api/me`, { headers: { cookie: await cookie(user) } }) as Parameters<typeof worker.fetch>[0], env, ctx);
      await waitOnExecutionContext(ctx);
      expect(((await res.json()) as { features: unknown }).features).toEqual([
        { name: "one", displayName: "機能 one", enabled: true, home: true },
        { name: "two", displayName: "機能 two", enabled: false, home: false },
        { name: "three", displayName: "機能 three", enabled: false, home: false },
      ]);
    });
  });
});
