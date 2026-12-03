import { Client, InMemoryTransport, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { createExecutionContext, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { publicUrl } from "../src/config";
import { buildServer, mcpHandler } from "../src/mcp";
import { registryFor } from "../src/registry";
import { parseFrontmatter, pluginSkills } from "../src/skills";
import { signToken } from "../src/tokens";
import { vaultFor } from "../src/vault";
import { saveSkillsSetting, setup } from "../src/web/setup";
import { makeZip } from "./helpers";

const BASE = publicUrl(env);
const unique = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
const withMode = (mode: string) => ({ ...env, MCP_SKILLS: mode }) as Env;

const Entry = z.object({
  uri: z.string(),
  frontmatter: z.record(z.string(), z.unknown()),
  resources: z.array(z.object({ uri: z.string(), digest: z.string(), size: z.number() })),
});
const ListResult = z.object({ skills: z.array(Entry) }).passthrough();
const GetResult = z.object({ skill: Entry }).passthrough();

async function connect(e: Env, userId: string, app?: string) {
  const server = buildServer(e, { userId, name: userId, ...(app ? { app } : {}) }, createExecutionContext());
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientTransport);
  return client;
}

const list = async (client: Client) => (await client.request({ method: "skills/list", params: {} }, ListResult)).skills;

async function sha256(text: string) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return `sha256:${[...hash].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function uploadPlugin(name: string, files: Record<string, string>) {
  const zip = await makeZip({ [`${name}/.claude-plugin/plugin.json`]: JSON.stringify({ name, version: "1.0.0" }), ...files });
  await registryFor(env).putPlugin({ name, version: "1.0.0", description: "", dependencies: [], size: zip.length, updatedBy: "admin-user" }, zip.buffer as ArrayBuffer);
}

describe("frontmatter", () => {
  it("reads the YAML skills are written in", () => {
    expect(parseFrontmatter("---\nname: gmail\ndescription: Gmail を操作する。「送って」などで使う。\n---\n# body")).toEqual({
      name: "gmail",
      description: "Gmail を操作する。「送って」などで使う。",
    });
    expect(
      parseFrontmatter('---\nname: a\ndescription: >\n  one\n  two\n\n  three\nlicense: "MIT"\nmetadata:\n  version: 2.1.0\n  internal: true\ntags:\n  - x\n  - \'y\'\n---\n'),
    ).toEqual({ name: "a", description: "one two\nthree\n", license: "MIT", metadata: { version: "2.1.0", internal: true }, tags: ["x", "y"] });
    expect(parseFrontmatter("---\nname: a\ndescription: |-\n  line 1\n  line 2\n---\n")).toEqual({ name: "a", description: "line 1\nline 2" });
    // As YAML reads it, " #" starts a comment.
    expect(parseFrontmatter("---\nname: a\ndescription: see #general # note\n---\n")).toEqual({ name: "a", description: "see" });
  });

  it("gives up on what it does not read, rather than guess", () => {
    expect(parseFrontmatter("no frontmatter")).toBeNull();
    expect(parseFrontmatter("---\nname: a\ntags: [x, y]\n---\n")).toBeNull();
    expect(parseFrontmatter("---\nname: &anchor a\n---\n")).toBeNull();
  });
});

describe("skills over MCP", () => {
  it("serves nothing unless the deployment turns it on", async () => {
    const client = await connect(env, unique("user"));
    expect(client.getServerCapabilities()?.extensions).toBeUndefined();
    await expect(list(client)).rejects.toThrow(/Method not found/);
  });

  it("lists the built-in skills with digests that match what resources/read returns", async () => {
    const client = await connect(withMode("all"), unique("user"));
    expect(client.getServerCapabilities()?.extensions).toEqual({ "io.modelcontextprotocol/skills": {} });
    const skills = await list(client);
    // Every built-in skill is served (none skipped for its frontmatter).
    expect(skills.map((s) => s.uri)).toEqual(expect.arrayContaining(["skill://heddleway/heddleway/SKILL.md", "skill://heddleway-slack/slack/SKILL.md", "skill://heddleway-microsoft/microsoft-graph/SKILL.md"]));
    expect(skills).toHaveLength(19);
    const gmail = skills.find((s) => s.uri === "skill://heddleway-google/gmail/SKILL.md")!;
    expect(gmail.frontmatter.name).toBe("gmail");
    expect(gmail.resources[0].uri).toBe("skill://heddleway-google/gmail/SKILL.md");
    for (const r of gmail.resources) {
      const read = await client.readResource({ uri: r.uri });
      const content = read.contents[0] as { text: string };
      expect(await sha256(content.text)).toBe(r.digest);
      expect(new TextEncoder().encode(content.text).length).toBe(r.size);
    }
    const { skill } = await client.request({ method: "skills/get", params: { uri: gmail.uri } }, GetResult);
    expect(skill).toEqual(gmail);
    await expect(client.request({ method: "skills/get", params: { uri: gmail.resources.at(-1)!.uri.replace("SKILL.md", "nope.md") } }, GetResult)).rejects.toThrow();
    await expect(client.readResource({ uri: "skill://heddleway-google/gmail/../../etc" })).rejects.toThrow();
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri)).toEqual(skills.map((s) => s.uri));
  });

  it("serves an organization's uploaded skills, also to a user who turned the built-in ones off", async () => {
    const name = unique("acme-ops");
    await uploadPlugin(name, {
      [`${name}/skills/close/SKILL.md`]: "---\nname: close\ndescription: 月次の締め\n---\n手順",
      [`${name}/skills/close/references/steps.md`]: "1. 締める",
      [`${name}/skills/broken/SKILL.md`]: "---\nname: other\ndescription: x\n---\n",
    });
    const user = unique("user");
    let uris = (await list(await connect(withMode("all"), user))).map((s) => s.uri);
    expect(uris).toContain(`skill://${name}/close/SKILL.md`);
    expect(uris).toContain("skill://heddleway/heddleway/SKILL.md");
    expect(uris).not.toContain(`skill://${name}/broken/SKILL.md`);

    await vaultFor(env, user).setPreference("skills:builtin", false);
    uris = (await list(await connect(withMode("all"), user))).map((s) => s.uri);
    expect(uris).toContain(`skill://${name}/close/SKILL.md`);
    expect(uris.filter((u) => u.startsWith("skill://heddleway"))).toEqual([]);
    // Another user still gets them.
    expect((await list(await connect(withMode("all"), unique("user")))).some((s) => s.uri === "skill://heddleway/heddleway/SKILL.md")).toBe(true);

    // "uploaded" serves the organization's own only.
    uris = (await list(await connect(withMode("uploaded"), unique("user")))).map((s) => s.uri);
    expect(uris).toContain(`skill://${name}/close/SKILL.md`);
    expect(uris.filter((u) => u.startsWith("skill://heddleway"))).toEqual([]);
    await registryFor(env).removePlugin(name);
  });

  it("serves a client on the 2026-07-28 revision over HTTP, and its skills pass the SDK's verification", async () => {
    const ctx = Object.assign(createExecutionContext(), { props: { userId: unique("user"), name: "u" } });
    const e = withMode("all");
    const fetchMcp = (input: string | URL | Request, init?: RequestInit) => mcpHandler.fetch!(new Request(input, init) as never, e, ctx);
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { fetch: fetchMcp as typeof fetch }));
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    expect(client.getServerCapabilities()?.extensions).toHaveProperty(["io.modelcontextprotocol/skills"]);
    const skills = new SkillsClient(client);
    expect(skills.supported).toBe(true);
    const { skills: entries } = await skills.list();
    const gmail = entries.find((s) => s.uri === "skill://heddleway-google/gmail/SKILL.md")!;
    // Checks the size, the digest and that the frontmatter equals the entry's.
    const file = await skills.read(gmail);
    expect(file.body).toContain("Gmail");
    for (const r of gmail.resources as { uri: string }[]) await skills.read(gmail, r.uri);
    expect((await client.listTools()).tools.map((t) => t.name)).toContain("api_get");
  });

  it("serves no skills to an app's grant", async () => {
    const client = await connect(withMode("all"), unique("user"), "some-app");
    expect(client.getServerCapabilities()?.extensions).toBeUndefined();
  });

  it("reads plugin zips laid out at the top or one directory down", async () => {
    const top = await makeZip({ ".claude-plugin/plugin.json": "{}", "skills/x/SKILL.md": "---\nname: x\ndescription: d\n---\n" });
    expect((await pluginSkills("p", "uploaded", top)).map((s) => s.name)).toEqual(["x"]);
  });
});

describe("the switch for the built-in skills", () => {
  async function cookie(userId: string) {
    const { token } = await signToken(env.SIGNING_KEY, BASE, "session", userId, { name: userId }, 60);
    return `__Host-gw-session=${token}`;
  }

  it("is on the setup page and turns the built-in skills off for this user only", async () => {
    const e = withMode("all");
    const user = unique("user");
    const page = await (await setup(new Request(`${BASE}/setup`, { headers: { cookie: await cookie(user) } }), e)).text();
    expect(page).toContain("このゲートウェイから届けています。");
    expect(page).toContain('name="builtin" value="off"');

    const post = (origin: string) =>
      saveSkillsSetting(
        new Request(`${BASE}/setup/skills`, { method: "POST", headers: { cookie: "", origin }, body: new URLSearchParams({ builtin: "off" }) }),
        e,
      );
    expect((await post("https://evil.example")).status).toBe(403);
    const res = await saveSkillsSetting(
      new Request(`${BASE}/setup/skills`, { method: "POST", headers: { cookie: await cookie(user), origin: new URL(BASE).origin }, body: new URLSearchParams({ builtin: "off" }) }),
      e,
    );
    expect(res.status).toBe(303);
    expect(await vaultFor(env, user).preference("skills:builtin")).toBe(false);
    const after = await (await setup(new Request(`${BASE}/setup`, { headers: { cookie: await cookie(user) } }), e)).text();
    expect(after).toContain("このゲートウェイからは届けていません。");
  });

  it("is not shown when the deployment serves no skills", async () => {
    const page = await (await setup(new Request(`${BASE}/setup`, { headers: { cookie: await cookie(unique("user")) } }), env)).text();
    expect(page).not.toContain("共通スキル");
  });
});
