import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { applyD1Migrations, createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ConsentRequired, UpstreamRefused } from "../topic-index/src/ports/gateway";
import { GRAPH_SCOPE } from "../topic-index/src/connectors/graph/scope";
import { JIRA_SCOPE } from "../topic-index/src/connectors/jira/api";
import { GMAIL_SCOPE } from "../topic-index/src/connectors/gmail/scope";
import { GTASKS_SCOPE } from "../topic-index/src/connectors/gtasks/scope";
import { GOOGLE_CHAT_DM_SCOPE, GOOGLE_CHAT_SCOPE } from "../topic-index/src/connectors/google-chat/scope";
import { LINE_SCOPE } from "../topic-index/src/connectors/line/scope";
import { TEAMS_SCOPE } from "../topic-index/src/connectors/teams/scope";
import { TEAMS_CHAT_SCOPE } from "../topic-index/src/connectors/teams-chat/scope";
import { parsePollMinutes } from "../src/topic-index-feature";
import { publicUrl } from "../src/config";
import { featurePort } from "../src/feature-port";
import { features } from "../src/features";
import { appAllows, withCurrentNames, type AppDefinition } from "../src/apps";
import { buildServer } from "../src/mcp";
import worker from "../src/index";
import { signToken } from "../src/tokens";
import { vaultFor } from "../src/vault";
import { upstream } from "./helpers";

// The topic index as a feature of this Worker (docs/adr/0005, the topic index's 0023 step 3).

const BASE = publicUrl(env);
const testEnv = env as unknown as Env & { TEST_MURMUR_DB: D1Database; TEST_MURMUR_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] };
// The deployment's config with the topic index turned on.
const on = { ...env, MURMUR_DB: testEnv.TEST_MURMUR_DB, ANTHROPIC_API_KEY: "test-key", MURMUR_WEBHOOK_SECRET: "test-webhook-secret" } as unknown as Env;

let bob: string, mallory: string;
beforeAll(() => applyD1Migrations(testEnv.TEST_MURMUR_DB, testEnv.TEST_MURMUR_MIGRATIONS));
beforeEach(() => {
  [bob, mallory] = [crypto.randomUUID(), crypto.randomUUID()];
});

async function call(target: Env, path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext();
  const request = new Request(`${BASE}${path}`, { redirect: "manual", ...init }) as Parameters<typeof worker.fetch>[0];
  const res = await worker.fetch(request, target, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function apiToken(userId: string, creds: Record<string, string>) {
  return (await signToken(env.SIGNING_KEY, BASE, "api", userId, { creds }, 60)).token;
}

async function sessionCookie(userId: string) {
  const { token } = await signToken(env.SIGNING_KEY, BASE, "session", userId, { name: userId }, 60);
  return `__Host-gw-session=${token}`;
}

const origin = new URL(BASE).origin;

describe("The topic index off (no MURMUR_DB)", () => {
  it("adds no feature, no routes and no home section", async () => {
    expect(features(env)).toEqual([]);
    expect((await call(env, "/topic-index/timeline.html")).status).toBe(404);
    expect((await call(env, "/features/topic-index/consent?state=aaaaaaaaaaaaaaaaaaaa", { headers: { cookie: await sessionCookie(bob) } })).status).toBe(404);
    expect((await call(env, "/features/topic-index", { headers: { cookie: await sessionCookie(bob) } })).status).toBe(404);
    const home = await (await call(env, "/", { headers: { cookie: await sessionCookie(bob) } })).text();
    expect(home).not.toContain("このゲートウェイの機能");
  });
});

describe("The topic index without an Anthropic key (the topic index's 0050)", () => {
  const noKey = { ...env, MURMUR_DB: testEnv.TEST_MURMUR_DB, MURMUR_WEBHOOK_SECRET: "test-webhook-secret" } as unknown as Env;

  it("stays off when the deployment sets neither the key nor MURMUR_THREADING=source", () => {
    expect(features(noKey)).toEqual([]);
  });

  it("turns on with MURMUR_THREADING=source, and refuses lists that cannot be threaded by the source", async () => {
    const source = { ...noKey, MURMUR_THREADING: "source" } as unknown as Env;
    expect(features(source).map((f) => f.name)).toEqual(["topic-index"]);
    const token = await apiToken(bob, { "topic-index": "identity" });
    expect((await call(source, "/api/topic-index/me", { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
    for (const kind of ["teams-chat", "google-chat-dm", "line"]) {
      const res = await call(source, `/api/topic-index/connections/${kind}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" });
      expect(res.status, kind).toBe(409);
      expect(JSON.stringify(await res.json()), kind).toContain("requires_ai");
    }
  });
});

describe("The topic index on", () => {
  it("serves the topic index's API behind the token proxy, for a token that covers identity:topic-index", async () => {
    const res = await call(on, "/api/topic-index/me", { headers: { authorization: `Bearer ${await apiToken(bob, { "topic-index": "identity" })}` } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ user: { id: bob } });

    // A token for other services does not reach the topic index, and the topic index checks the token itself too.
    expect((await call(on, "/api/topic-index/me", { headers: { authorization: `Bearer ${await apiToken(bob, { board: "x" })}` } })).status).toBe(403);
    expect((await call(on, "/api/topic-index/me")).status).toBe(401);
  });

  it("routes the topic index's public pages under /topic-index, but not its API", async () => {
    expect((await call(on, "/topic-index/api/me", { headers: { authorization: `Bearer ${await apiToken(bob, { "topic-index": "identity" })}` } })).status).toBe(404);
    // TIMELINE_TOKEN is not set: The topic index's operator pages answer 404 themselves.
    expect((await call(on, "/topic-index/timeline.html")).status).toBe(404);
    // Graph's subscription validation reaches the topic index's webhook.
    const v = await call(on, "/topic-index/webhooks/graph?validationToken=hello", { method: "POST" });
    expect(v.status).toBe(200);
    expect(await v.text()).toBe("hello");
  });

  it("shows the signed-in user what to do now and the lists they are a member of, under /features/topic-index (the topic index's 0048, 0051)", async () => {
    // Not signed in: sign in first, then come back here.
    const anon = await call(on, "/features/topic-index");
    expect(anon.headers.get("location")).toBe(`/login?next=${encodeURIComponent("/features/topic-index")}`);
    const anonThread = await call(on, "/features/topic-index/threads/thr_1");
    expect(anonThread.headers.get("location")).toBe(`/login?next=${encodeURIComponent("/features/topic-index/threads/thr_1")}`);

    const cookie = await sessionCookie(bob);
    const home = await (await call(on, "/", { headers: { cookie } })).text();
    expect(home).toContain('<a href="/features/topic-index">今やること・参加中のリストを見る</a>');
    // Not a member of any list: the home page stays the connections, which also live at /connections (docs/adr/0011).
    expect(home).toContain("<h1>つないだサービス</h1>");
    const connections = await (await call(on, "/connections", { headers: { cookie } })).text();
    expect(connections).toContain('<a href="/features/topic-index">今やること・参加中のリストを見る</a>');
    expect(connections).toContain('<a href="/connections">つないだサービス</a>');

    const off = await (await call(on, "/features/topic-index", { headers: { cookie } })).text();
    expect(off).toContain("<title>今やること - トピック索引</title>");
    expect(off).toContain("<h1 class=\"sr-only\">今やること</h1>");
    expect(off).toContain("まだどのリストのメンバーにもなっていません");
    expect(off).toContain("トピック索引は無効になっています");

    const lists = await (await call(on, "/features/topic-index/lists", { headers: { cookie } })).text();
    expect(lists).toContain("<h1 class=\"sr-only\">参加中のリスト</h1>");
    expect(lists).toContain('<a class="tab" href="/features/topic-index/lists" aria-current="page">参加中のリスト</a>');
    expect(lists).toContain("まだどの共有リストのメンバーにもなっていません");

    await vaultFor(env, bob).setConsent("topic-index", true);
    const on_ = await (await call(on, "/features/topic-index", { headers: { cookie } })).text();
    expect(on_).not.toContain("トピック索引は無効になっています");
    // A topic the user cannot see, and paths the feature has no page for, are not found.
    expect((await call(on, "/features/topic-index/threads/thr_nope", { headers: { cookie } })).status).toBe(404);
    expect((await call(on, "/features/topic-index/elsewhere", { headers: { cookie } })).status).toBe(404);
    // Only features with a page have one.
    expect((await call(on, "/features/nothing", { headers: { cookie } })).status).toBe(404);
  });

  it("installs as an app that opens on the start page, and keeps only feature pages (docs/adr/0010)", async () => {
    const manifest = (await (await call(on, "/manifest.webmanifest")).json()) as { start_url: string; scope: string; display: string; icons: { src: string }[] };
    expect(manifest).toMatchObject({ id: "/features/topic-index", start_url: "/", scope: "/", display: "standalone" });
    // On a deployment without the app's files, on the topic index's page.
    const bare = (await (await call({ ...on, ASSETS: undefined } as unknown as typeof on, "/manifest.webmanifest")).json()) as { start_url: string };
    expect(bare.start_url).toBe("/features/topic-index");
    for (const { src } of manifest.icons) {
      const icon = await call(on, src);
      expect(icon.headers.get("content-type")).toBe("image/png");
      expect(new Uint8Array(await icon.arrayBuffer()).slice(1, 4)).toEqual(new TextEncoder().encode("PNG"));
    }
    // Without the topic index the app opens on the home page.
    expect(((await (await call(env, "/manifest.webmanifest")).json()) as { start_url: string }).start_url).toBe("/");

    const sw = await call(on, "/sw.js");
    expect(sw.headers.get("content-type")).toContain("text/javascript");
    expect(sw.headers.get("cache-control")).toBe("no-cache");
    const code = await sw.text();
    expect(code).toContain('redirect: "manual"');
    // Every page links the manifest and registers the worker, and the page's policy lets them load.
    const page = await call(on, "/features/topic-index", { headers: { cookie: await sessionCookie(bob) } });
    const text = await page.text();
    expect(text).toContain('<link rel="manifest" href="/manifest.webmanifest">');
    expect(text).toContain('<script src="/assets/pwa.js" defer></script>');
    expect(page.headers.get("content-security-policy")).toContain("manifest-src 'self'; worker-src 'self'");
    // Forms marked data-async post in place with fetch (docs/adr/0014), so the policy lets the page call its own origin.
    expect(page.headers.get("content-security-policy")).toContain("connect-src 'self'");
    const pwa = await (await call(on, "/assets/pwa.js")).text();
    expect(pwa).toContain('register("/sw.js", { scope: "/" })');
    expect(pwa).toContain('form.hasAttribute("data-async")');
    expect(pwa).toContain('headers: { accept: "application/json" }');
  });

  it("asks the user to turn the topic index on at the gateway, and returns to the topic index with a code for that user", async () => {
    const token = await apiToken(bob, { "topic-index": "identity" });
    const asked = await call(on, "/api/topic-index/connections/outlook", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" });
    const body = (await asked.json()) as { status: string; authorize_url: string };
    expect(body.status).toBe("authorize");
    const consentUrl = new URL(body.authorize_url);
    expect(consentUrl.origin + consentUrl.pathname).toBe(`${BASE}/features/topic-index/consent`);
    const state = consentUrl.searchParams.get("state")!;

    // Not signed in: sign in first, then come back here.
    const anon = await call(on, `/features/topic-index/consent?state=${state}`);
    expect(anon.headers.get("location")).toBe(`/login?next=${encodeURIComponent(`/features/topic-index/consent?state=${state}`)}`);

    const cookie = await sessionCookie(bob);
    expect(await (await call(on, `/features/topic-index/consent?state=${state}`, { headers: { cookie } })).text()).toContain("トピック索引を有効にしますか");
    const allowed = await call(on, "/features/topic-index/consent", {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ state, decision: "allow" }),
    });
    expect(allowed.status).toBe(303);
    const back = new URL(allowed.headers.get("location")!, BASE);
    expect(back.pathname).toBe("/topic-index/oauth/callback");
    expect(await vaultFor(env, bob).consented("topic-index")).toBe(true);

    // Bob has no mail connection yet: The topic index says so, and keeps the consent.
    const callback = await call(on, back.pathname + back.search);
    expect(callback.status).toBe(400);
    expect(await callback.text()).toContain("Microsoft Graph の接続がありません");
    expect(await vaultFor(env, bob).consented("topic-index")).toBe(true);
  });

  it("does not accept another user's consent code", async () => {
    const port = featurePort(on, { feature: "topic-index", kinds: { graph: { service: "board", scope: GRAPH_SCOPE }, jira: { service: "jira", scope: JIRA_SCOPE }, teams: { service: "board", scope: TEAMS_SCOPE }, "teams-chat": { service: "board", scope: TEAMS_CHAT_SCOPE }, gmail: { service: "gmail", scope: GMAIL_SCOPE }, gtasks: { service: "tasks", scope: GTASKS_SCOPE }, "google-chat": { service: "chat", scope: GOOGLE_CHAT_SCOPE }, "google-chat-dm": { service: "chat", scope: GOOGLE_CHAT_DM_SCOPE }, line: { service: "bm-next", scope: LINE_SCOPE } } });
    await vaultFor(env, mallory).setConsent("topic-index", true);
    const code = (await signToken(env.SIGNING_KEY, BASE, "consent", mallory, { feature: "topic-index" }, 60)).token;
    expect(await port.consent.complete({ userId: bob, code, secret: "", kind: "graph" })).toBe("wrong_user");
  });

  it("lists identity:topic-index once (the feature takes the name over the configured identity service) and issues tokens for it", async () => {
    const server = buildServer(on, { userId: bob, name: bob }, createExecutionContext());
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(clientTransport);
    const text = (r: unknown) => JSON.parse((r as { content: { text: string }[] }).content[0].text);
    const listed = text(await client.callTool({ name: "list_credentials", arguments: {} })) as { credentials: { id: string; label: string }[] };
    expect(listed.credentials.filter((c) => c.id === "identity:topic-index")).toEqual([{ id: "identity:topic-index", service: "topic-index", label: "トピック索引(サインイン中のユーザー)" }]);
    const issued = text(await client.callTool({ name: "issue_token", arguments: { credential_ids: ["identity:topic-index"] } })) as { token: string };
    expect((await call(on, "/api/topic-index/me", { headers: { authorization: `Bearer ${issued.token}` } })).status).toBe(200);
    // The MCP tools reach the feature too, through the same check of the gateway token.
    const got = text(await client.callTool({ name: "api_get", arguments: { credential_id: "identity:topic-index", path: "/me" } })) as { status: number; service: string };
    expect(got).toMatchObject({ status: 200, service: "topic-index" });
  });

  it("offers the suggestions as an MCP Apps view: one read-only tool linked to a ui:// resource, reading GET /suggestions (docs/adr/0012, the topic index's 0056)", async () => {
    const server = buildServer(on, { userId: bob, name: bob }, createExecutionContext());
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(clientTransport);
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "topic_index_suggestions");
    const uri = "ui://heddleway/topic-index/topic_index_suggestions.html";
    expect(client.getServerCapabilities()?.extensions).toEqual({ "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } });
    expect(tool?._meta).toEqual({ ui: { resourceUri: uri }, "ui/resourceUri": uri });
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true });
    expect(tool?.description).toContain(`"Acme"`);
    const read = await client.readResource({ uri });
    expect(read.contents[0]).toMatchObject({ uri, mimeType: "text/html;profile=mcp-app" });
    const html = (read.contents[0] as { text: string }).text;
    expect(html).toContain("ui/initialize");
    expect(html).toContain('"identity:topic-index"');
    expect(html).not.toMatch(/<script[^>]+src=/);
    await vaultFor(env, bob).setConsent("topic-index", true);
    const got = JSON.parse((await client.callTool({ name: "topic_index_suggestions", arguments: {} }) as { content: { text: string }[] }).content[0].text);
    expect(got).toMatchObject({ status: 200, service: "topic-index", body: [] });
  });

  it("passes forms posted from the user's pages to the feature, same origin and signed in only, and answers 303 to the feature's page (the topic index's 0056)", async () => {
    const cookie = await sessionCookie(bob);
    const post = (path: string, headers: Record<string, string>) =>
      call(on, path, { method: "POST", headers: { ...headers, "content-type": "application/x-www-form-urlencoded" }, body: "decision=accepted&item=thr_1%7Csug_1" });
    expect((await post("/features/topic-index/suggestions", { cookie })).status).toBe(403);
    expect((await post("/features/topic-index/suggestions", { cookie, origin: "https://evil.example" })).status).toBe(403);
    expect((await post("/features/topic-index/suggestions", { origin })).headers.get("location")).toBe("/login");
    const ok = await post("/features/topic-index/suggestions", { cookie, origin });
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe("/features/topic-index/suggestions");
    // A form the page posts in place (docs/adr/0014) gets the outcome as JSON instead of the redirect.
    const inPlace = await post("/features/topic-index/suggestions", { cookie, origin, accept: "application/json" });
    expect(inPlace.status).toBe(200);
    expect(await inPlace.json()).toEqual({ location: "/features/topic-index/suggestions" });
    const signedOut = await post("/features/topic-index/suggestions", { origin, accept: "application/json" });
    expect(signedOut.status).toBe(401);
    expect(await signedOut.json()).toEqual({ error: "signed_out" });
    const op = await post("/features/topic-index/threads/thr_nope", { cookie, origin });
    expect(op.status).toBe(303);
    expect(op.headers.get("location")).toBe("/features/topic-index/threads/thr_nope");
    // Paths the feature has no action for, and features without a page, are not found; consent and disable keep their own routes.
    expect((await post("/features/topic-index/lists", { cookie, origin })).status).toBe(404);
    expect((await post("/features/nothing/x", { cookie, origin })).status).toBe(404);
  });

  it("answers the app's JSON to the signed-in user, and takes writes as JSON from the same origin only (docs/adr/0017)", async () => {
    const cookie = await sessionCookie(bob);
    const api = "/ui/api/features/topic-index";
    const now = await call(on, `${api}/now`, { headers: { cookie } });
    expect(now.status).toBe(200);
    expect(now.headers.get("cache-control")).toBe("no-store");
    expect(await now.json()).toMatchObject({ lists: [], suggestions: 0, sections: { mine: [], attention: [], awaiting: [], triage: [] } });
    const anon = await call(on, `${api}/now`);
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ error: "signed_out" });

    const post = (headers: Record<string, string>, body = JSON.stringify({ op: "claim" }), path = `${api}/threads/thr_nope`) => call(on, path, { method: "POST", headers, body });
    const type = { "content-type": "application/json" };
    expect((await post({ cookie, ...type })).status).toBe(403);
    expect((await post({ cookie, ...type, origin: "https://evil.example" })).status).toBe(403);
    expect((await post({ ...type, origin })).status).toBe(401);
    expect((await post({ cookie, origin, "content-type": "text/plain" })).status).toBe(415);
    expect((await post({ cookie, origin, ...type }, "{")).status).toBe(400);
    expect((await post({ cookie, origin, ...type })).status).toBe(404);
    expect((await post({ cookie, origin, ...type }, "{}", `${api}/elsewhere`)).status).toBe(404);
    expect((await call(on, `${api}/threads/thr_nope`, { headers: { cookie } })).status).toBe(404);
    expect((await call(on, "/ui/api/features/murmur/now", { headers: { cookie } })).status).toBe(404);
    expect((await call(env, `${api}/now`, { headers: { cookie } })).status).toBe(404);
  });

  it("can be turned off from the home page", async () => {
    await vaultFor(env, bob).setConsent("topic-index", true);
    const cookie = await sessionCookie(bob);
    expect(await (await call(on, "/", { headers: { cookie } })).text()).toContain("このゲートウェイの機能");
    const res = await call(on, "/features/topic-index/disable", { method: "POST", headers: { cookie, origin } });
    expect(res.headers.get("location")).toBe("/connections?disabled=1");
    expect(await vaultFor(env, bob).consented("topic-index")).toBe(false);
  });
});

describe("the former name murmur (docs/adr/0009)", () => {
  it("moves the user's pages under /features/murmur to /features/topic-index, keeping the path and the query", async () => {
    const cookie = await sessionCookie(bob);
    const root = await call(on, "/features/murmur", { headers: { cookie } });
    expect(root.status).toBe(301);
    expect(root.headers.get("location")).toBe("/features/topic-index");
    const thread = await call(on, "/features/murmur/threads/thr_1?since=x", { headers: { cookie } });
    expect(thread.headers.get("location")).toBe("/features/topic-index/threads/thr_1?since=x");
    const consent = await call(on, "/features/murmur/consent?state=aaaaaaaaaaaaaaaaaaaa", { headers: { cookie } });
    expect(await consent.text()).toContain('action="/features/topic-index/consent"');
  });

  it("serves the API under /api/murmur and accepts tokens issued for identity:murmur", async () => {
    const old = await apiToken(bob, { murmur: "identity" });
    expect((await call(on, "/api/murmur/me", { headers: { authorization: `Bearer ${old}` } })).status).toBe(200);
    expect((await call(on, "/api/topic-index/me", { headers: { authorization: `Bearer ${old}` } })).status).toBe(200);
    const now = await apiToken(bob, { "topic-index": "identity" });
    expect((await call(on, "/api/murmur/me", { headers: { authorization: `Bearer ${now}` } })).status).toBe(200);
  });

  it("keeps serving webhooks registered upstream under /murmur, but not the API", async () => {
    const v = await call(on, "/murmur/webhooks/graph?validationToken=hello", { method: "POST" });
    expect(v.status).toBe(200);
    expect(await v.text()).toBe("hello");
    expect((await call(on, "/murmur/api/me", { headers: { authorization: `Bearer ${await apiToken(bob, { murmur: "identity" })}` } })).status).toBe(404);
  });

  it("counts a consent recorded under murmur, and turning off removes it", async () => {
    await vaultFor(env, bob).setConsent("murmur", true);
    const cookie = await sessionCookie(bob);
    expect(await (await call(on, "/", { headers: { cookie } })).text()).toContain('<span class="badge">有効</span>');
    expect(await (await call(on, "/features/topic-index", { headers: { cookie } })).text()).not.toContain("トピック索引は無効になっています");
    await call(on, "/features/topic-index/disable", { method: "POST", headers: { cookie, origin } });
    expect(await vaultFor(env, bob).consented("topic-index", ["murmur"])).toBe(false);
  });

  it("issues identity:murmur as identity:topic-index and lists only the new name", async () => {
    const server = buildServer(on, { userId: bob, name: bob }, createExecutionContext());
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "0" });
    await client.connect(clientTransport);
    const text = (r: unknown) => JSON.parse((r as { content: { text: string }[] }).content[0].text);
    const listed = text(await client.callTool({ name: "list_credentials", arguments: {} })) as { credentials: { id: string }[] };
    expect(listed.credentials.map((c) => c.id)).not.toContain("identity:murmur");
    const issued = text(await client.callTool({ name: "issue_token", arguments: { credential_ids: ["identity:murmur"] } })) as { services: Record<string, string> };
    expect(issued.services).toEqual({ "topic-index": `${BASE}/api/topic-index` });
    const got = text(await client.callTool({ name: "api_get", arguments: { credential_id: "identity:murmur", path: "/me" } })) as { status: number; service: string };
    expect(got).toMatchObject({ status: 200, service: "topic-index" });
  });

  it("lets an app whose ports name murmur reach the topic index", () => {
    const app: AppDefinition = { name: "x", displayName: "x", clientId: "https://x.example/c.json", description: "d", ports: [{ service: "murmur", method: "GET", path: "^/threads$" }], examples: { allow: [], deny: [] } };
    expect(appAllows(withCurrentNames(on, app), "topic-index", "GET", "/threads")).toBe(true);
    expect(appAllows(withCurrentNames(on, app), "topic-index", "POST", "/threads")).toBe(false);
  });
});

describe("the gateway's port for the topic index", () => {
  // `board` stands in for Graph here: an API key service, so no OAuth flow is needed.
  const port = () => featurePort(on, { feature: "topic-index", kinds: { graph: { service: "board", scope: GRAPH_SCOPE }, jira: { service: "jira", scope: JIRA_SCOPE }, teams: { service: "board", scope: TEAMS_SCOPE }, "teams-chat": { service: "board", scope: TEAMS_CHAT_SCOPE }, gmail: { service: "gmail", scope: GMAIL_SCOPE }, gtasks: { service: "tasks", scope: GTASKS_SCOPE }, "google-chat": { service: "chat", scope: GOOGLE_CHAT_SCOPE }, "google-chat-dm": { service: "chat", scope: GOOGLE_CHAT_DM_SCOPE }, line: { service: "bm-next", scope: LINE_SCOPE } } });

  async function addBoard(userId: string) {
    const result = await vaultFor(env, userId).add(await upstream("board"), { "x-api-key": "the-key", authorization: "board-token" });
    if ("error" in result) throw new Error(result.error);
    return result;
  }

  it("needs the user's consent", async () => {
    const cred = await addBoard(bob);
    await expect(port().credentials(bob, "graph")).rejects.toBeInstanceOf(ConsentRequired);
    await expect(port().upstream(bob, cred.id, "graph")).rejects.toBeInstanceOf(ConsentRequired);
  });

  it("reads with the user's own credential and keeps it inside the gateway", async () => {
    const cred = await addBoard(bob);
    await vaultFor(env, bob).setConsent("topic-index", true);
    expect(await port().credentials(bob, "graph")).toEqual([{ id: cred.id, service: "board", label: "board" }]);
    const read = await port().upstream(bob, cred.id, "graph");
    const res = await read("GET", "/v1.0/me?$select=id", { headers: { prefer: "x" } });
    const echoed = (await res.json()) as { method: string; url: string; headers: Record<string, string> };
    expect(echoed.method).toBe("GET");
    expect(echoed.url).toBe("https://api.the-board.jp/v1.0/me?$select=id");
    expect(echoed.headers["x-api-key"]).toBe("the-key");
    expect(echoed.headers.prefer).toBe("x");
  });

  it("matches the read scope on the path only, so Jira's searches with a query go through", async () => {
    const jiraCred = await vaultFor(env, bob).add(await upstream("board"), { "x-api-key": "k", authorization: "t" });
    if ("error" in jiraCred) throw new Error(jiraCred.error);
    await vaultFor(env, bob).setConsent("topic-index", true);
    // `board` stands in for Jira here (the scope is Jira's).
    const p = featurePort(on, { feature: "topic-index", kinds: { graph: { service: "board", scope: GRAPH_SCOPE }, jira: { service: "board", scope: JIRA_SCOPE }, teams: { service: "board", scope: TEAMS_SCOPE }, "teams-chat": { service: "board", scope: TEAMS_CHAT_SCOPE }, gmail: { service: "gmail", scope: GMAIL_SCOPE }, gtasks: { service: "tasks", scope: GTASKS_SCOPE }, "google-chat": { service: "chat", scope: GOOGLE_CHAT_SCOPE }, "google-chat-dm": { service: "chat", scope: GOOGLE_CHAT_DM_SCOPE }, line: { service: "bm-next", scope: LINE_SCOPE } } });
    const read = await p.upstream(bob, jiraCred.id, "jira");
    const res = await read("GET", "/ex/jira/cloud-1/rest/api/3/search/jql?jql=project%20%3D%20SPW&fields=summary");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { url: string }).url).toBe("https://api.the-board.jp/ex/jira/cloud-1/rest/api/3/search/jql?jql=project%20%3D%20SPW&fields=summary");
    await expect(read("POST", "/ex/jira/cloud-1/rest/api/3/issue?x=1", { body: {} })).rejects.toBeInstanceOf(UpstreamRefused);
  });

  it("refuses calls outside the read scope before sending them", async () => {
    const cred = await addBoard(bob);
    await vaultFor(env, bob).setConsent("topic-index", true);
    const read = await port().upstream(bob, cred.id, "graph");
    await expect(read("POST", "/v1.0/me/sendMail", { body: {} })).rejects.toBeInstanceOf(UpstreamRefused);
    await expect(read("DELETE", "/v1.0/me/messages/1")).rejects.toBeInstanceOf(UpstreamRefused);
  });

  it("refuses paths that would be sent as a different path (traversal, backslash, encoded dots) and sends the checked path", async () => {
    const cred = await addBoard(bob);
    await vaultFor(env, bob).setConsent("topic-index", true);
    const gmail = featurePort(on, { feature: "topic-index", kinds: { graph: { service: "board", scope: GRAPH_SCOPE }, jira: { service: "jira", scope: JIRA_SCOPE }, teams: { service: "board", scope: TEAMS_SCOPE }, "teams-chat": { service: "board", scope: TEAMS_CHAT_SCOPE }, gmail: { service: "board", scope: GMAIL_SCOPE }, gtasks: { service: "tasks", scope: GTASKS_SCOPE }, "google-chat": { service: "chat", scope: GOOGLE_CHAT_SCOPE }, "google-chat-dm": { service: "chat", scope: GOOGLE_CHAT_DM_SCOPE }, line: { service: "bm-next", scope: LINE_SCOPE } } });
    const read = await gmail.upstream(bob, cred.id, "gmail");
    for (const path of [
      "/gmail/v1/users/me/messages/..\\..\\..\\..\\..\\gmail\\v1\\users\\me\\drafts",
      "/gmail/v1/users/me/messages/%2e%2e",
      "/gmail/v1/users/me/messages/%2E%2E",
      "/gmail/v1/users/me/messages/a%2Fb",
      "/gmail/v1/users/me/messages/x#/../../drafts",
    ]) await expect(read("GET", path), path).rejects.toBeInstanceOf(UpstreamRefused);
    const ok = (await (await read("GET", "/gmail/v1/users/me/messages/18c0ffee?x=1")).json()) as { url: string };
    expect(ok.url).toBe("https://api.the-board.jp/gmail/v1/users/me/messages/18c0ffee?x=1");
  });

  it("does not forward method override headers", async () => {
    const cred = await addBoard(bob);
    await vaultFor(env, bob).setConsent("topic-index", true);
    const read = await port().upstream(bob, cred.id, "graph");
    const res = await read("GET", "/v1.0/me", { headers: { "X-HTTP-Method-Override": "DELETE", "x-http-method": "DELETE", "X-Method-Override": "DELETE", prefer: "x" } });
    const echoed = (await res.json()) as { method: string; headers: Record<string, string> };
    expect(echoed.method).toBe("GET");
    expect(echoed.headers["x-http-method-override"]).toBeUndefined();
    expect(echoed.headers["x-http-method"]).toBeUndefined();
    expect(echoed.headers["x-method-override"]).toBeUndefined();
    expect(echoed.headers.prefer).toBe("x");
  });

  it("reads Teams with the Graph credential through the narrower Teams scope (no mail)", async () => {
    const cred = await addBoard(bob);
    await vaultFor(env, bob).setConsent("topic-index", true);
    const read = await port().upstream(bob, cred.id, "teams");
    expect((await read("GET", "/v1.0/teams/t1/channels/19:c@thread.skype/messages?$top=50&$expand=replies")).status).toBe(200);
    await expect(read("GET", "/v1.0/me/messages")).rejects.toBeInstanceOf(UpstreamRefused);
    await expect(read("POST", "/v1.0/teams/t1/channels/19:c@thread.skype/messages", { body: {} })).rejects.toBeInstanceOf(UpstreamRefused);
  });

  it("does not use another user's credential", async () => {
    const cred = await addBoard(mallory);
    await vaultFor(env, bob).setConsent("topic-index", true);
    await expect(port().upstream(bob, cred.id, "graph")).rejects.toThrow(/unknown credential/);
  });

  it("tells the topic index who the gateway's admins are (ADMINS)", async () => {
    const p = featurePort({ ...on, ADMINS: `x,${bob}` } as unknown as Env, { feature: "topic-index", kinds: { graph: { service: "board", scope: GRAPH_SCOPE }, jira: { service: "jira", scope: JIRA_SCOPE }, teams: { service: "board", scope: TEAMS_SCOPE }, "teams-chat": { service: "board", scope: TEAMS_CHAT_SCOPE }, gmail: { service: "gmail", scope: GMAIL_SCOPE }, gtasks: { service: "tasks", scope: GTASKS_SCOPE }, "google-chat": { service: "chat", scope: GOOGLE_CHAT_SCOPE }, "google-chat-dm": { service: "chat", scope: GOOGLE_CHAT_DM_SCOPE }, line: { service: "bm-next", scope: LINE_SCOPE } } });
    expect(await p.isAdmin(bob)).toBe(true);
    expect(await p.isAdmin(mallory)).toBe(false);
  });

  it("authenticates only gateway tokens that cover identity:topic-index", async () => {
    expect(await port().authenticate(await apiToken(bob, { "topic-index": "identity" }))).toBe(bob);
    expect(await port().authenticate(await apiToken(bob, { board: "x" }))).toBeNull();
    expect(await port().authenticate("not-a-token")).toBeNull();
  });
});

describe("MURMUR_TASKS_POLL_MINUTES", () => {
  it("reads a positive integer; unset or invalid means every tick", () => {
    expect(parsePollMinutes("15")).toBe(15);
    expect(parsePollMinutes(" 30 ")).toBe(30);
    for (const bad of [undefined, "", "0", "-5", "1.5", "abc", "10m", "1e3", "Infinity"]) expect(parsePollMinutes(bad), String(bad)).toBeUndefined();
  });
});
