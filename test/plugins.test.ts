import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { publicUrl } from "../src/config";
import { readManifest } from "../src/plugins";
import { signToken } from "../src/tokens";
import { makeZip } from "./helpers";

const BASE = publicUrl(env);
const ORIGIN = new URL(BASE).origin;
const ADMIN = "admin-user";

async function cookie(userId: string) {
  const { token } = await signToken(env.SIGNING_KEY, BASE, "session", userId, { name: userId }, 60);
  return `__Host-gw-session=${token}`;
}

async function get(path: string, userId: string | null = "user-1") {
  const headers = userId ? { cookie: await cookie(userId) } : undefined;
  return SELF.fetch(`${BASE}${path}`, { headers, redirect: "manual" });
}

/** As an admin. */
async function admin(path: string, body: unknown = {}) {
  const headers = { cookie: await cookie(ADMIN), origin: ORIGIN, "content-type": "application/json" };
  return SELF.fetch(`${BASE}/ui/api/admin/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}
const upload = async (zip: Promise<Uint8Array>) => admin("plugins", { zip: btoa(String.fromCharCode(...(await zip))) });

const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

function pluginZip(name: string, version = "1.0.0", extra: Record<string, unknown> = {}) {
  return makeZip({
    [`${name}/.claude-plugin/plugin.json`]: JSON.stringify({ name, version, description: `${name} のスキル`, ...extra }),
    [`${name}/skills/x/SKILL.md`]: "---\nname: x\n---\n",
  });
}

describe("The zips of plugins", () => {
  it("are built in, named with the version, and handed only to signed-in users", async () => {
    const res = await get("/plugins/heddleway.zip");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="heddleway-\d+\.\d+\.\d+\.zip"$/);
    expect(await readManifest(new Uint8Array(await res.arrayBuffer()))).toMatchObject({ name: "heddleway" });
    expect((await get("/plugins/heddleway.zip", null)).headers.get("location")).toBe("/login");
    expect((await get("/plugins/no-such.zip")).status).toBe(404);
  });

  it("are the ones an admin adds, until a new version replaces them or they are deleted", async () => {
    const name = unique("acme-skills");
    expect((await upload(pluginZip(name))).status).toBe(200);
    const zip = await get(`/plugins/${name}.zip`);
    expect(zip.headers.get("content-disposition")).toBe(`attachment; filename="${name}-1.0.0.zip"`);
    expect(await readManifest(new Uint8Array(await zip.arrayBuffer()))).toMatchObject({ name, version: "1.0.0" });
    const agent = await (await get("/ui/api/settings/agent")).json();
    expect((agent as { plugins: unknown[] }).plugins).toContainEqual({ name, version: "1.0.0", description: `${name} のスキル`, dependencies: [], uploaded: true });

    expect((await upload(pluginZip(name, "1.1.0"))).status).toBe(200);
    expect((await get(`/plugins/${name}.zip`)).headers.get("content-disposition")).toBe(`attachment; filename="${name}-1.1.0.zip"`);
    expect((await admin(`plugins/${name}/delete`)).status).toBe(200);
    expect((await get(`/plugins/${name}.zip`)).status).toBe(404);
  });

  it("need a plugin.json with a proper name", async () => {
    const message = async (zip: Promise<Uint8Array>) => ((await (await upload(zip)).json()) as { message: string }).message;
    expect(await message(makeZip({ "README.md": "hi" }))).toContain("plugin.json がありません");
    expect(await message(pluginZip("Bad_Name"))).toContain("英小文字・数字・ハイフン");
  });

  it("reads plugin.json at the top of the zip, stored or deflated", async () => {
    const top = await makeZip({ ".claude-plugin/plugin.json": JSON.stringify({ name: "top", version: "0.1.0", dependencies: ["heddleway"] }) }, false);
    expect(await readManifest(top)).toEqual({ name: "top", version: "0.1.0", description: "", dependencies: ["heddleway"] });
  });
});
