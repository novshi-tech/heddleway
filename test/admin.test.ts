import { env, SELF } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { publicUrl } from "../src/config";
import { forgetRegistry, getDirectory } from "../src/services";
import { signToken } from "../src/tokens";
import { vaultFor } from "../src/vault";
import { upstream } from "./helpers";

// What a service or an OAuth client that an admin registers does to the users' connections.
// The admin API itself is tested in admin-api.test.ts.

const BASE = publicUrl(env);
const ORIGIN = new URL(BASE).origin;

async function call(path: string, userId: string, body?: unknown) {
  const { token } = await signToken(env.SIGNING_KEY, BASE, "session", userId, { name: userId }, 60);
  const headers = { cookie: `__Host-gw-session=${token}`, origin: ORIGIN, "content-type": "application/json" };
  return SELF.fetch(`${BASE}/ui/api/${path}`, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) });
}

/** As an admin; the services are read afresh afterwards. */
async function admin(path: string, body: unknown = {}) {
  const res = await call(`admin/${path}`, "admin-user", body);
  forgetRegistry();
  return { status: res.status, message: ((await res.json()) as { message?: string }).message };
}

/** The services the user is offered to connect. */
async function offered(userId: string) {
  const { available } = (await (await call("settings/connections", userId)).json()) as { available: { service: string }[] };
  return available.map((s) => s.service);
}

async function connect(userId: string, service: string, secrets: Record<string, string>) {
  const cred = await vaultFor(env, userId).add(await upstream(service), secrets);
  if ("error" in cred) throw new Error(cred.error);
  const { token } = await signToken(env.SIGNING_KEY, BASE, "api", userId, { creds: { [service]: cred.id } }, 60);
  return { id: cred.id, fetch: (path: string, method = "GET") => SELF.fetch(`${BASE}/api/${service}${path}`, { method, headers: { authorization: `Bearer ${token}` } }) };
}

type Echo = { url: string; headers: Record<string, string> };

// Durable Object storage persists across tests, so each test names its own service.
const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

const withHeader = (base_url = "https://api.acme.example", name = "x-api-key") => ({ display_name: "Acme", provider: "自社", base_url, auth: { type: "headers", headers: [{ name, label: "Acme の API キー" }] } });

describe("Services that admins register", () => {
  it("can be connected and called", async () => {
    const service = unique("acme");
    expect((await admin("services", { service, config: withHeader() })).status).toBe(200);
    expect(await offered("user-1")).toContain(service);
    const echoed = (await (await (await connect("user-1", service, { "x-api-key": "k" })).fetch("/v1/things")).json()) as Echo;
    expect(echoed.url).toBe("https://api.acme.example/v1/things");
    expect(echoed.headers["x-api-key"]).toBe("k");

    expect((await admin(`services/${service}/delete`)).status).toBe(200);
    expect(await offered("user-1")).not.toContain(service);
  });

  it("with Basic authentication, stop connections without a user name when the fixed one is removed", async () => {
    const service = unique("git");
    const config = (username: string) => ({ display_name: "Git", base_url: "https://git.acme.example", auth: { type: "basic", username, password_label: "アクセストークン" } });
    expect((await admin("services", { service, config: config("x-token-auth") })).status).toBe(200);
    expect((await upstream(service)).config.auth).toEqual({ type: "basic", username: "x-token-auth", password_label: "アクセストークン" });

    const connection = await connect("user-6", service, { password: "t" });
    const call = () => connection.fetch("/owner/repo.git/info/refs");
    expect(((await (await call()).json()) as Echo).headers.authorization).toBe(`Basic ${btoa("x-token-auth:t")}`);

    await admin(`services/${service}`, { config: config("") });
    const refused = await call();
    expect(refused.status).toBe(502);
    expect(((await refused.json()) as { error: string }).error).toContain("no value for username");
  });

  it("stop existing connections when an edit moves the service to another host", async () => {
    const service = unique("moving");
    await admin("services", { service, config: withHeader() });
    const { id } = await connect("user-2", service, { "x-api-key": "k" });
    expect((await admin(`services/${service}`, { config: withHeader("https://other.example") })).status).toBe(200);
    expect(await vaultFor(env, "user-2").headers(id, await upstream(service))).toEqual({ error: "reconnect" });
  });

  it("are not called without a key when an edit renames the header", async () => {
    const service = unique("renamed");
    await admin("services", { service, config: withHeader() });
    const { id, fetch } = await connect("user-5", service, { "x-api-key": "k" });

    await admin(`services/${service}`, { config: withHeader(undefined, "x-api-token") });
    const refused = await fetch("/graphql", "POST");
    expect(refused.status).toBe(502);
    expect(((await refused.json()) as { error: string }).error).toContain("no value for header x-api-token");

    await admin(`services/${service}`, { config: withHeader() });
    expect(((await (await fetch("/graphql", "POST")).json()) as Echo).headers["x-api-key"]).toBe("k");
    expect(await vaultFor(env, "user-5").get(id)).not.toHaveProperty("needsReconnect");
  });

  it("with OAuth, are offered to users and take the edited scope and client authentication", async () => {
    const service = unique("oauth");
    const config = (auth: object) => ({ base_url: "https://api.oauth.example", auth: { type: "oauth2", authorization_url: "https://auth.oauth.example/authorize", token_url: "https://auth.oauth.example/token", authorize_params: { access_type: "offline" }, ...auth } });
    await admin("services", { service, config: config({ scope: "read" }), clientId: "cid", clientSecret: "s1" });
    expect((await admin(`services/${service}`, { config: config({ scope: "read write" }), clientId: "cid" })).status).toBe(200);
    const kept = await upstream(service);
    expect(kept.client).toEqual({ id: "cid", secret: "s1" });
    expect(kept.config.auth).toMatchObject({ scope: "read write", authorize_params: { access_type: "offline" } });
    expect(kept.config.auth).not.toHaveProperty("client_auth");

    await admin(`services/${service}`, { config: config({ client_auth: "basic" }), clientId: "cid" });
    expect((await upstream(service)).config.auth).toMatchObject({ client_auth: "basic" });
    expect(await offered("user-3")).toContain(service);
  });

  it("with client credentials, are used by the Background entrypoint only", async () => {
    const service = unique("graph-app");
    const config = { display_name: "共有の箱", base_url: "https://graph.microsoft.com", auth: { type: "client_credentials", token_url: "https://login.app.example/token", scope: "https://graph.microsoft.com/.default" } };
    expect((await admin("services", { service, config, clientId: "topic-index-app-client" })).message).toContain("クライアントシークレットを入力してください");
    expect((await admin("services", { service, config, clientId: "topic-index-app-client", clientSecret: "topic-index-app-secret" })).status).toBe(200);
    expect((await admin(`services/${service}`, { config, clientId: "topic-index-app-client" })).status).toBe(200);
    expect((await upstream(service)).client).toEqual({ id: "topic-index-app-client", secret: "topic-index-app-secret" });

    expect(await offered("user-6")).not.toContain(service);
    expect((await call("settings/connections/start", "user-6", { service })).status).toBe(400);
    const background = (exports as unknown as { Background: Fetcher }).Background;
    const res = await background.fetch(`https://gateway/${service}/v1.0/users`);
    expect(((await res.json()) as Echo).headers.authorization).toMatch(/^Bearer app-token-/);
  });

  it("give way to a definition of the same name in SERVICES", async () => {
    await admin("services", { service: "topic-index", config: withHeader("https://elsewhere.example") });
    expect((await upstream("topic-index")).config.auth.type).toBe("identity");
    const { services } = (await (await call("admin/services", "admin-user")).json()) as { services: { service: string; source: string; entered: unknown }[] };
    const shown = services.find((s) => s.service === "topic-index");
    // The app says that the settings win by the two together.
    expect(shown?.source).not.toBe("admin");
    expect(shown?.entered).not.toBeNull();
  });
});

describe("OAuth clients of built-in and SERVICES services", () => {
  it("offer their services once an admin sets one, keep the secret, and stop when it is removed", async () => {
    expect(await offered("user-c1")).not.toContain("shared-a");
    expect((await admin("clients/shared-oauth", { clientId: "cid", clientSecret: "s1" })).status).toBe(200);
    const directory = await getDirectory(env);
    expect(directory.client("shared-a")).toEqual({ id: "cid", secret: "s1" });
    expect(directory.client("shared-b")).toEqual({ id: "cid", secret: "s1" });
    expect(directory.clientSource("shared-a")).toBe("admin");
    expect(await offered("user-c1")).toEqual(expect.arrayContaining(["shared-a", "shared-b"]));

    // An empty secret keeps the stored one for the same ID, but not for a new ID.
    expect((await admin("clients/shared-oauth", { clientId: "cid" })).status).toBe(200);
    expect((await getDirectory(env)).client("shared-a")).toEqual({ id: "cid", secret: "s1" });
    expect((await admin("clients/shared-oauth", { clientId: "cid-2" })).message).toContain("クライアントシークレットを入力してください");
    expect(await (await call("admin/services", "admin-user")).text()).not.toContain('"s1"');

    expect((await admin("clients/shared-oauth/delete")).status).toBe(200);
    expect((await getDirectory(env)).client("shared-a")).toBeNull();
    expect(await offered("user-c1")).not.toContain("shared-a");
  });

  it("stay as they are when set by a deployment secret", async () => {
    expect((await admin("clients/freee", { clientId: "other", clientSecret: "other" })).status).toBe(409);
    expect((await getDirectory(env)).clientSource("freee")).toBe("secret");
  });
});
