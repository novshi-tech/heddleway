import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { publicUrl } from "../src/config";
import { registryFor } from "../src/registry";
import { forgetRegistry, getDirectory } from "../src/services";
import { signToken } from "../src/tokens";
import type { TunnelService } from "../src/tunnel";
import { makeZip } from "./helpers";

// The API of the admin screens (src/web/admin-api.ts, docs/adr/0017).

const BASE = publicUrl(env);
const ORIGIN = new URL(BASE).origin;
const ADMIN = "admin-user";

async function cookie(userId: string) {
  const { token } = await signToken(env.SIGNING_KEY, BASE, "session", userId, { name: userId }, 60);
  return `__Host-gw-session=${token}`;
}

async function get<T>(path: string): Promise<T> {
  const res = await SELF.fetch(`${BASE}/ui/api/admin/${path}`, { headers: { cookie: await cookie(ADMIN) } });
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
}

async function send(path: string, body: unknown = {}, userId = ADMIN, headers: Record<string, string> = {}) {
  return SELF.fetch(`${BASE}/ui/api/admin/${path}`, {
    method: "POST",
    headers: { cookie: await cookie(userId), origin: ORIGIN, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
/** The status, and what the admin is told. */
async function post(path: string, body: unknown = {}) {
  const res = await send(path, body);
  return { status: res.status, body: (await res.json()) as { message?: string } & Record<string, unknown> };
}

// Durable Object storage persists across tests, so each test names its own.
const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

interface Services {
  callbackUrl: string;
  services: { service: string; name: string; auth: string; source: string; ready: boolean; client: string | null; entered: { config: Record<string, unknown>; clientId: string } | null }[];
  clients: { name: string; services: string[]; state: string; id: string }[];
}
const serviceOf = async (name: string) => (await get<Services>("services")).services.find((s) => s.service === name);

const headers = { type: "headers", headers: [{ name: "x-api-key", label: "", prefix: "Bearer " }, { name: "", label: "unused" }] };
const oauth = { type: "oauth2", authorization_url: "https://login.example/a", token_url: "https://login.example/t", scope: "read", authorize_params: { prompt: "consent" }, client_auth: "basic" };

describe("Who may call it", () => {
  it("an admin only: to anyone else nothing is there", async () => {
    expect((await SELF.fetch(`${BASE}/ui/api/admin/services`)).status).toBe(401);
    for (const path of ["services", "apps", "plugins", "local-services", "nothing"]) {
      const res = await SELF.fetch(`${BASE}/ui/api/admin/${path}`, { headers: { cookie: await cookie("someone") } });
      expect(res.status, path).toBe(404);
      expect(await res.json()).toEqual({ error: "not_found" });
    }
    const name = unique("x");
    const body = { service: name, config: { base_url: "https://api.example.com", auth: headers } };
    expect((await send("services", body, "someone")).status).toBe(404);
    expect((await send("services", body, ADMIN, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send("services", body, ADMIN, { "content-type": "text/plain" })).status).toBe(415);
    expect(await serviceOf(name)).toBeUndefined();
  });
});

describe("Services", () => {
  it("says where each comes from, how it signs in, and whether users see it", async () => {
    const { services, clients, callbackUrl } = await get<Services>("services");
    const of = (name: string) => services.find((s) => s.service === name);
    expect(callbackUrl).toBe(`${BASE}/connect/callback`);
    expect(of("board")).toMatchObject({ source: "catalog", auth: "headers", ready: true, client: null, entered: null });
    expect(of("freee")).toMatchObject({ source: "catalog", auth: "oauth2", ready: true, client: "freee" });
    expect(of("unclient")).toMatchObject({ source: "config", ready: false, client: "unclient" });
    expect(of("topic-index")).toMatchObject({ auth: "identity", ready: true, client: null });
    expect(clients.find((c) => c.name === "freee")).toMatchObject({ services: ["freee"], state: "secret", id: "" });
  });

  it("adds one, changes it, and deletes it", async () => {
    const name = unique("acme");
    const config = { display_name: "Acme", provider: "", base_url: " https://api.acme.example ", auth: headers };
    expect((await post("services", { service: name, config })).status).toBe(200);
    expect(await serviceOf(name)).toMatchObject({
      name: "Acme", source: "admin", ready: true,
      entered: { config: { display_name: "Acme", base_url: "https://api.acme.example", auth: { type: "headers", headers: [{ name: "x-api-key", label: "x-api-key", prefix: "Bearer " }] } }, clientId: "" },
    });
    expect((await post("services", { service: name, config })).body.message).toContain("登録済み");
    expect((await post(`services/${name}`, { config: { ...config, display_name: "Acme 2" } })).status).toBe(200);
    expect((await serviceOf(name))?.name).toBe("Acme 2");
    expect((await post(`services/${name}/delete`)).status).toBe(200);
    expect(await serviceOf(name)).toBeUndefined();
    expect((await post(`services/${name}/delete`)).status).toBe(404);
    expect((await post(`services/${name}`, { config })).status).toBe(404);
  });

  it("keeps the client's secret to itself, and asks for it again with another client", async () => {
    const name = unique("oauth");
    const config = { base_url: "https://api.acme.example", auth: oauth };
    expect((await post("services", { service: name, config, clientId: "cid" })).body.message).toContain("クライアントシークレット");
    expect((await post("services", { service: name, config, clientId: "cid", clientSecret: "hush" })).status).toBe(200);
    const shown = await serviceOf(name);
    expect(shown?.entered).toMatchObject({ clientId: "cid", config: { auth: { ...oauth } } });
    expect(JSON.stringify(await get("services"))).not.toContain("hush");
    expect((await post(`services/${name}`, { config, clientId: "cid" })).status).toBe(200);
    forgetRegistry();
    expect((await getDirectory(env)).client(name)).toEqual({ id: "cid", secret: "hush" });
    expect((await post(`services/${name}`, { config, clientId: "cid-2" })).status).toBe(400);
  });

  it("refuses what the form cannot mean, and never takes what only the deployment's settings may set", async () => {
    const auth = headers;
    const message = async (service: string, config: unknown) => (await post("services", { service, config })).body.message;
    expect(await message("gmail", { base_url: "https://a.example", auth })).toContain("組み込みのサービスと同じ識別子");
    expect(await message(unique("x"), { base_url: "http://a.example", auth })).toContain("保存できませんでした");
    expect(await message("Bad Name", { base_url: "https://a.example", auth })).toContain("保存できませんでした");
    expect(await message(unique("x"), { base_url: "https://a.example", auth: { type: "headers", headers: [] } })).toContain("ヘッダー名");
    expect(await message(unique("x"), { base_url: "https://a.example", auth: { type: "identity", audience: "a" } })).toContain("認証方式");
    expect(await message(unique("x"), null)).toContain("認証方式");
    const name = unique("sly");
    await post("services", { service: name, config: { base_url: "https://a.example", binding: "DB", mail: {}, auth: { ...auth, client: "freee" } } });
    expect((await serviceOf(name))?.entered?.config).toEqual({ base_url: "https://a.example", auth: { type: "headers", headers: [{ name: "x-api-key", label: "x-api-key", prefix: "Bearer " }] } });
  });

  it("sets the client that built-in services share, and takes it away", async () => {
    await post("clients/shared-oauth/delete");
    expect(await serviceOf("shared-a")).toMatchObject({ ready: false, client: "shared-oauth" });
    expect((await post("clients/shared-oauth", { clientId: "cid" })).status).toBe(400);
    expect((await post("clients/shared-oauth", { clientId: "cid", clientSecret: "hush" })).status).toBe(200);
    expect((await serviceOf("shared-b"))?.ready).toBe(true);
    const shared = (await get<Services>("services")).clients.find((c) => c.name === "shared-oauth");
    expect(shared).toEqual({ name: "shared-oauth", services: ["shared-a", "shared-b"], state: "admin", id: "cid" });
    expect((await post("clients/shared-oauth/delete")).status).toBe(200);
    expect((await serviceOf("shared-a"))?.ready).toBe(false);
    // One from the deployment's secrets stays as it is.
    expect((await post("clients/freee", { clientId: "a", clientSecret: "b" })).status).toBe(409);
    expect((await post("clients/nothing", { clientId: "a", clientSecret: "b" })).status).toBe(404);
  });
});

describe("Apps", () => {
  const serve = (name: string, variant: string) => fetch(`https://apps.example/_set/${name}/${variant}`, { method: "POST" });
  const url = (name: string) => `https://apps.example/live/${name}.json`;
  type Preview = { definition: { ports: { serviceName: string }[] }; existing: { ports: unknown[] } | null; examples: { expected: boolean; actual: boolean }[]; approval: string | null };

  it("shows the definition, registers what was shown, and compares a later one with it", async () => {
    const name = unique("watch");
    await serve(name, "plain");
    const first = (await post("app-preview", { clientId: url(name) })).body as unknown as Preview;
    expect(first.existing).toBeNull();
    expect(first.definition.ports[0]!.serviceName).not.toBe("");
    // The document changes before the approval: what was read is what is registered.
    await serve(name, "wide");
    expect((await post("apps", { approval: first.approval })).body).toEqual({ name: `App ${name}` });
    const listed = (await get<{ apps: { name: string; ports: unknown[] }[] }>("apps")).apps.find((a) => a.name === name);
    expect(listed?.ports).toHaveLength(1);
    const second = (await post("app-preview", { clientId: url(name) })).body as unknown as Preview;
    expect(second.existing?.ports).toHaveLength(1);
    expect(second.definition.ports).toHaveLength(2);
    expect((await post(`apps/${name}/delete`)).status).toBe(200);
    expect((await post(`apps/${name}/delete`)).status).toBe(404);
  });

  it("offers no approval for a failing example, and refuses one that is made up", async () => {
    const name = unique("wrong");
    await serve(name, "wrong-example");
    const read = (await post("app-preview", { clientId: url(name) })).body as unknown as Preview;
    expect(read.approval).toBeNull();
    expect(read.examples.some((e) => e.expected !== e.actual)).toBe(true);
    expect((await post("apps", { approval: "made-up" })).status).toBe(400);
    await serve(name, "missing");
    expect((await post("app-preview", { clientId: url(name) })).body.message).toContain("heddleway_app");
    expect((await post("app-preview", { clientId: "nonsense" })).status).toBe(400);
  });
});

describe("Plugins", () => {
  const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
  const zip = (name: string) => makeZip({ [`${name}/.claude-plugin/plugin.json`]: JSON.stringify({ name, version: "1.0.0", description: "d" }) });

  it("adds one for everyone, and deletes it", async () => {
    const name = unique("skills");
    expect((await post("plugins", { zip: base64(await zip(name)) })).body).toEqual({ name });
    const { plugins } = await get<{ plugins: { name: string; uploaded: { size: number } | null }[] }>("plugins");
    expect(plugins.find((p) => p.name === name)?.uploaded?.size).toBeGreaterThan(0);
    expect(plugins.find((p) => p.name === "heddleway")?.uploaded).toBeNull();
    expect((await SELF.fetch(`${BASE}/plugins/${name}.zip`, { headers: { cookie: await cookie("someone") } })).status).toBe(200);
    expect((await post(`plugins/${name}/delete`)).status).toBe(200);
    expect((await post(`plugins/${name}/delete`)).status).toBe(404);
  });

  it("refuses what is not a plugin, a built-in name, and one that is too large", async () => {
    const message = async (body: unknown) => (await post("plugins", body)).body.message;
    expect((await post("plugins", { zip: "%%%" })).status).toBe(400);
    expect(await message({})).toContain("選択してください");
    expect(await message({ zip: btoa("not a zip") })).toContain("読めませんでした");
    expect(await message({ zip: base64(await zip("heddleway")) })).toContain("組み込みのプラグインと同じ名前");
    expect(await message({ zip: btoa("x".repeat(2_000_001)) })).toContain("上限");
  });
});

describe("Local services", () => {
  it("lists everyone's with the owner, and removes one", async () => {
    const id = crypto.randomUUID();
    const service = { id, name: "dev-pc", owner: "someone", ownerName: "山田 花子", thumbprint: "t", createdAt: Date.now() } as TunnelService;
    // As approving a pairing stores it (test/tunnel.test.ts).
    await registryFor(env).createPairing({ codeHash: id, pollHash: id, name: "dev-pc", publicKey: {} as never, thumbprint: "t", mode: "standard", createdAt: Date.now(), expiresAt: Date.now() + 60_000, status: "pending" }, 1000, 1000);
    expect((await registryFor(env).decidePairing(id, service, 60_000)).status).toBe("ok");
    const before = await get<{ pairing: boolean; services: { id: string; owner: string }[] }>("local-services");
    expect(before.pairing).toBe(true);
    expect(before.services.find((s) => s.id === id)).toMatchObject({ name: "dev-pc", owner: "山田 花子", connected: false });
    expect((await post(`local-services/${id}/delete`)).status).toBe(200);
    expect((await post(`local-services/${id}/delete`)).status).toBe(404);
  });
});
