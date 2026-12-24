import { createExecutionContext, env, SELF, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fieldOf } from "../src/account";
import { publicUrl } from "../src/config";
import { type Feature, features, registerFeatures } from "../src/features";
import worker from "../src/index";
import { signToken } from "../src/tokens";
import { vaultFor } from "../src/vault";
import { upstream } from "./helpers";

// The API of the app's 接続・連携 (src/web/settings-api.ts, docs/adr/0017).

const BASE = publicUrl(env);
const ORIGIN = new URL(BASE).origin;

let alice: string;
beforeEach(() => {
  alice = crypto.randomUUID();
});

async function cookie(userId: string) {
  const { token } = await signToken(env.SIGNING_KEY, BASE, "session", userId, { name: userId }, 60);
  return `__Host-gw-session=${token}`;
}

async function get<T = Record<string, unknown>>(path: string, userId = alice, on: Env = env): Promise<T> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${BASE}/ui/api/settings/${path}`, { headers: { cookie: await cookie(userId) } }) as Parameters<typeof worker.fetch>[0], on, ctx);
  await waitOnExecutionContext(ctx);
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
}

async function post(path: string, body: unknown = {}, userId = alice, headers: Record<string, string> = {}) {
  return SELF.fetch(`${BASE}/ui/api/settings/${path}`, {
    method: "POST",
    headers: { cookie: await cookie(userId), origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    redirect: "manual",
  });
}

interface Connections {
  connections: { id: string; service: string; name: string; account: string; signIn: boolean; usedAt: number | null; broken: boolean; extra: boolean }[];
  builtin: { service: string }[];
  available: { service: string; provider: string; signIn: boolean; fields: { name: string; label: string; secret: boolean }[] }[];
  features: { name: string; enabled: boolean }[];
}

const BOARD = { "x-api-key": "k", authorization: "t" };

describe("Who may call it", () => {
  it("only a signed-in user, and writes only from this origin and in JSON", async () => {
    const out = await SELF.fetch(`${BASE}/ui/api/settings/connections`);
    expect(out.status).toBe(401);
    expect(await out.json()).toEqual({ error: "signed_out" });
    expect((await post("connections", { service: "board", values: BOARD }, alice, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("connections", {}, alice, { "content-type": "text/plain" })).status).toBe(415);
    expect((await post("connections", {}, alice, { "x-user": "someone-else" })).status).toBe(409);
    expect((await post("nothing")).status).toBe(404);
    expect(await vaultFor(env, alice).list()).toEqual([]);
  });
});

describe("Connections", () => {
  it("lists what can be connected: what to type in, or that it takes a sign-in", async () => {
    const { available, builtin, connections } = await get<Connections>("connections");
    expect(connections).toEqual([]);
    const board = available.find((s) => s.service === "board")!;
    expect(board.signIn).toBe(false);
    expect(board.fields.map((f) => [f.name, f.secret])).toEqual([["x-api-key", true], ["authorization", true]]);
    expect(available.find((s) => s.service === "basic-free")!.fields.map((f) => [f.name, f.secret])).toEqual([["username", false], ["password", true]]);
    expect(available.find((s) => s.service === "git-host")!.fields.map((f) => f.name)).toEqual(["password"]);
    expect(available.find((s) => s.service === "docs")).toMatchObject({ provider: "Google", signIn: true, fields: [] });
    const providers = [...new Set(available.map((s) => s.provider))];
    expect(providers.slice(0, 3)).toEqual(["Google", "Microsoft", "freee"]);
    expect(providers.at(-1)).toBe("その他");
    // No client for it, and one that needs no connection.
    expect(available.some((s) => s.service === "unclient" || s.service === "topic-index")).toBe(false);
    expect(builtin.map((b) => b.service)).toContain("topic-index");
  });

  it("adds one with a key, once, says when it was used, and deletes it", async () => {
    const added = await post("connections", { service: "board", values: BOARD });
    expect(added.status).toBe(200);
    const { id } = (await added.json()) as { id: string };
    const again = await post("connections", { service: "board", values: BOARD });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "connected" });
    const { connections } = await get<Connections>("connections");
    expect(connections).toMatchObject([{ id, service: "board", account: "", signIn: false, usedAt: null, broken: false, extra: false }]);
    expect(JSON.stringify(connections)).not.toContain('"k"');

    const vault = vaultFor(env, alice);
    expect(await vault.headers(id, await upstream("board"))).toHaveProperty("headers");
    const used = (await get<Connections>("connections")).connections[0].usedAt!;
    expect(Date.now() - used).toBeLessThan(60_000);
    // Written once an hour, not with every request.
    await vault.headers(id, await upstream("board"));
    expect((await get<Connections>("connections")).connections[0].usedAt).toBe(used);

    // Another user's request deletes nothing.
    await post(`connections/${id}/delete`, {}, "someone-else");
    expect(await vault.list()).toHaveLength(1);
    expect((await post(`connections/${id}/delete`)).status).toBe(200);
    expect(await vault.list()).toEqual([]);
  });

  it("refuses a missing value, in words", async () => {
    const res = await post("connections", { service: "board", values: { "x-api-key": "k" } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "refused", message: expect.stringContaining("authorization") });
    expect((await post("connections", { service: "nothing" })).status).toBe(400);
  });

  async function signIn(tokens: Record<string, unknown>, credential?: string) {
    const started = await post("connections/start", { service: "freee", credential });
    expect(started.status).toBe(200);
    const url = new URL(((await started.json()) as { location: string }).location);
    const code = btoa(JSON.stringify({ challenge: url.searchParams.get("code_challenge"), tokens })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const back = await SELF.fetch(`${BASE}/connect/callback?code=${code}&state=${url.searchParams.get("state")}`, {
      headers: { cookie: `${await cookie(alice)}; ${started.headers.getSetCookie().find((c) => c.startsWith("__Host-gw-connect="))!.split(";")[0]}` },
      redirect: "manual",
    });
    return back.headers.get("location");
  }

  it("signs in at the service, comes back to the app, and names the account", async () => {
    expect(await signIn({ access_token: "as-hanako", refresh_token: "r", expires_in: 3600 })).toBe("/app/connections?added=freee");
    const [first] = (await get<Connections>("connections")).connections;
    expect(first).toMatchObject({ service: "freee", account: "hanako@example.com", signIn: true, usedAt: null });
    expect((await post("connections/start", { service: "freee" })).status).toBe(409);

    // Reconnecting with another account keeps the ID and shows the new account.
    expect(await signIn({ access_token: "as-taro", refresh_token: "r2", expires_in: 3600 }, first.id)).toBe("/app/connections?reconnected=freee");
    expect((await get<Connections>("connections")).connections).toMatchObject([{ id: first.id, account: "taro@example.com" }]);
    expect((await post("connections/start", { service: "freee", credential: crypto.randomUUID() })).status).toBe(400);
    expect((await post("connections/start", { service: "board" })).status).toBe(400);
  });

  it("learns the account of a connection from before accounts were kept, for the next time", async () => {
    await vaultFor(env, alice).addOAuth(await upstream("freee"), { access_token: "as-old", refresh_token: "r3" });
    expect((await get<Connections>("connections")).connections[0].account).toBe("");
    expect((await get<Connections>("connections")).connections[0]).toMatchObject({ account: "old@example.com", usedAt: null });
  });

  it("tells the user why connecting did not finish", async () => {
    const back = await SELF.fetch(`${BASE}/connect/callback?state=x`, { headers: { cookie: await cookie(alice) }, redirect: "manual" });
    expect(back.headers.get("location")).toBe("/app/connections?error=expired");
  });
});

describe("The account in a service's answer", () => {
  it("is a string at the path, or nothing", () => {
    expect(fieldOf({ user: { email: "a@example.com" } }, "user.email")).toBe("a@example.com");
    for (const answer of [null, [], "x", { user: null }, { user: { email: 1 } }]) expect(fieldOf(answer, "user.email")).toBe("");
    expect(fieldOf({}, "constructor.name")).toBe("");
  });
});

describe("Features", () => {
  const registered = features(env);
  afterEach(() => registerFeatures(() => registered));

  it("says which are on, and turns one off", async () => {
    const feature: Feature = { name: "one", displayName: "機能 1", consentText: "接続を読み取ります。", consentCallbackPath: "/callback", fetch: async () => new Response(null) };
    registerFeatures(() => [feature]);
    await vaultFor(env, alice).setConsent("one", true);
    expect((await get<Connections>("connections")).features).toEqual([{ name: "one", displayName: "機能 1", about: "接続を読み取ります。", enabled: true }]);
    const ctx = createExecutionContext();
    const off = await worker.fetch(
      new Request(`${BASE}/ui/api/settings/consents/one/disable`, { method: "POST", headers: { cookie: await cookie(alice), origin: ORIGIN, "content-type": "application/json" }, body: "{}" }) as Parameters<typeof worker.fetch>[0],
      env,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(off.status).toBe(200);
    expect(await vaultFor(env, alice).consented("one")).toBe(false);
    expect((await post("consents/other/disable")).status).toBe(404);
  });
});

describe("Apps, local services and the agent", () => {
  it("answers an empty list of apps, and ignores a grant that is not the user's", async () => {
    expect(await get("grants")).toEqual({ apps: [] });
    expect((await post("grants/abc/revoke")).status).toBe(200);
  });

  it("offers the callable services, and touches only the user's own local services", async () => {
    await post("connections", { service: "board", values: BOARD });
    const local = await get<{ pairing: boolean; callable: { service: string }[]; services: unknown[] }>("local-services");
    expect(local).toMatchObject({ pairing: true, services: [] });
    expect(local.callable.map((c) => c.service)).toContain("board");
    expect((await post(`local-services/${crypto.randomUUID()}`, { callback: ["board"] })).status).toBe(404);
    expect((await post(`local-services/${crypto.randomUUID()}`, { callback: "board" })).status).toBe(400);
    const off = { ...env, TUNNEL: undefined } as unknown as Env;
    expect(await get("local-services", alice, off)).toEqual({ pairing: false, callable: null, services: [] });
  });

  it("gives what an agent needs, and keeps the user's choice of skills", async () => {
    const agent = await get<{ url: string; name: string; command: string; plugins: { name: string }[]; marketplace: string[] }>("agent");
    expect(agent).toMatchObject({ url: `${BASE}/mcp`, name: "Acme Gateway" });
    expect(agent.command).toContain(`${BASE}/mcp`);
    expect(agent.plugins.map((p) => p.name)).toContain("heddleway");
    expect(agent.marketplace).toContain("/plugin install heddleway@heddleway");
    expect((await post("agent", { builtinSkills: "no" })).status).toBe(400);
  });
});
