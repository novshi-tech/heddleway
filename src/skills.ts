import bundled from "../dist/plugins.js";
import { builtinNames, inflate, zipEntries } from "./plugins";
import { registryFor } from "./registry";
import { vaultFor } from "./vault";

// Skills over MCP (docs/adr/0012, the MCP extension io.modelcontextprotocol/skills, SEP-2640):
// the skills of the plugins this gateway hands out as zips (src/plugins.ts), served as
// skill://<plugin>/<skill>/<file> resources. The built-in skills are the same at every
// deployment, so a person who connects the gateways of several organizations would get
// each of them once per gateway; they turn them off at all gateways but one (UserVault
// "skills:builtin"). An organization's uploaded plugins are its own and always served.

export const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";

// The spec's per-skill limits: a larger skill is not guaranteed to load anywhere.
const MAX_FILES = 512;
const MAX_TOTAL_BYTES = 16 * 1024 * 1024;

export interface SkillFile {
  // Relative to the skill's directory, "/"-separated.
  path: string;
  bytes: Uint8Array;
  digest: string;
}

export interface Skill {
  plugin: string;
  source: "builtin" | "uploaded";
  name: string;
  frontmatter: Record<string, unknown>;
  files: SkillFile[];
}

// "off" (the default) serves none; "uploaded" serves the organization's uploaded plugins;
// "all" also the built-in ones, unless the user turned those off at this gateway.
export type SkillsMode = "off" | "uploaded" | "all";

export function skillsMode(env: Env): SkillsMode {
  const flag = (env as unknown as Record<string, unknown>).MCP_SKILLS;
  const value = typeof flag === "string" ? flag.trim().toLowerCase() : "";
  return value === "uploaded" || value === "all" ? value : "off";
}

export function skillUri(skill: Skill, path = "SKILL.md"): string {
  return `skill://${skill.plugin}/${skill.name}/${path}`;
}

// The entry of skills/list and skills/get.
export function skillEntry(skill: Skill) {
  return {
    uri: skillUri(skill),
    frontmatter: skill.frontmatter,
    resources: skill.files.map((f) => ({ uri: skillUri(skill, f.path), digest: f.digest, size: f.bytes.length })),
  };
}

// Whether this user gets the built-in skills from this gateway. On until they turn it off.
export async function builtinSkillsOn(env: Env, userId: string): Promise<boolean> {
  return (await vaultFor(env, userId).preference("skills:builtin")) !== false;
}

// The skills this gateway serves to the user, built-in first, each plugin's in name order.
export async function availableSkills(env: Env, userId: string): Promise<Skill[]> {
  const mode = skillsMode(env);
  if (mode === "off") return [];
  const out: Skill[] = [];
  if (mode === "all" && (await builtinSkillsOn(env, userId))) {
    for (const p of bundled.plugins) {
      out.push(...(await cached(`builtin:${p.name}@${p.version}`, () => pluginSkills(p.name, "builtin", Uint8Array.from(atob(p.zip), (c) => c.charCodeAt(0))))));
    }
  }
  const builtins = builtinNames();
  const registry = registryFor(env);
  const metas = (await registry.listPlugins()).filter((m) => !builtins.has(m.name)).sort((a, b) => a.name.localeCompare(b.name));
  for (const m of metas) {
    out.push(
      ...(await cached(`uploaded:${m.name}@${m.version}@${m.updatedAt}`, async () => {
        const stored = await registry.getPlugin(m.name);
        return stored ? pluginSkills(m.name, "uploaded", new Uint8Array(stored.zip)) : [];
      })),
    );
  }
  return out;
}

// Unzipping and hashing every plugin on each MCP request would cost CPU for nothing: the
// isolate keeps what it read, keyed so that a new version or upload is read afresh.
const cache = new Map<string, Promise<Skill[]>>();

function cached(key: string, load: () => Promise<Skill[]>): Promise<Skill[]> {
  let hit = cache.get(key);
  if (!hit) {
    hit = load().catch((e) => {
      cache.delete(key);
      throw e;
    });
    cache.set(key, hit);
  }
  return hit;
}

// The skills in a plugin zip: each skills/<name>/ with a SKILL.md, the plugin's root being
// the directory of .claude-plugin/plugin.json (the top, or one directory down).
export async function pluginSkills(plugin: string, source: Skill["source"], zip: Uint8Array): Promise<Skill[]> {
  const entries = zipEntries(zip).filter((e) => !e.name.endsWith("/"));
  const manifest = entries.map((e) => e.name.match(/^((?:[^/]+\/)?)\.claude-plugin\/plugin\.json$/)).find((m) => m);
  const root = manifest ? manifest[1] : "";
  const byName = new Map<string, typeof entries>();
  for (const e of entries) {
    const m = e.name.slice(root.length).match(/^skills\/([^/]+)\/(.+)$/);
    if (!e.name.startsWith(root) || !m) continue;
    if (!byName.has(m[1])) byName.set(m[1], []);
    byName.get(m[1])!.push(e);
  }
  const skills: Skill[] = [];
  for (const [dir, files] of [...byName].sort(([a], [b]) => a.localeCompare(b))) {
    const prefix = `${root}skills/${dir}/`;
    if (!files.some((e) => e.name === `${prefix}SKILL.md`)) continue;
    const read: SkillFile[] = [];
    // SKILL.md first, then the rest by path.
    const order = (e: { name: string }) => (e.name === `${prefix}SKILL.md` ? "" : e.name);
    for (const e of files.sort((a, b) => order(a).localeCompare(order(b)))) {
      const path = e.name.slice(prefix.length);
      if (path.split("/").some((s) => s === "" || s === "." || s === ".." || s === "__pycache__")) continue;
      const bytes = await inflate(zip, e);
      read.push({ path, bytes, digest: await sha256(bytes) });
    }
    const skillMd = new TextDecoder().decode(read.find((f) => f.path === "SKILL.md")!.bytes);
    const frontmatter = parseFrontmatter(skillMd);
    const problem = !frontmatter
      ? "frontmatter it cannot read"
      : frontmatter.name !== dir
        ? "a name other than its directory"
        : typeof frontmatter.description !== "string"
          ? "no description"
          : read.length > MAX_FILES || read.reduce((n, f) => n + f.bytes.length, 0) > MAX_TOTAL_BYTES
            ? "too many or too large files"
            : null;
    if (problem) {
      console.warn(JSON.stringify({ type: "skill_skipped", plugin, skill: dir, reason: problem }));
      continue;
    }
    skills.push({ plugin, source, name: dir, frontmatter: frontmatter!, files: read });
  }
  return skills;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `sha256:${[...hash].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

// The YAML frontmatter of a SKILL.md as JSON. The spec has hosts compare it field by field with
// the file, so this reads the YAML that skills are written in (scalars, quoted strings, block
// scalars, a nested map or list one level down) and gives up (null) on anything else rather
// than guess.
export function parseFrontmatter(text: string): Record<string, unknown> | null {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end < 0) return null;
  return parseMap(lines.slice(1, end), 0);
}

function parseMap(lines: string[], indent: number): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  let i = 0;
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const blank = (line: string) => line.trim() === "" || line.trimStart().startsWith("#");
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) {
      i++;
      continue;
    }
    if (indentOf(line) !== indent) return null;
    const m = line.slice(indent).match(/^([A-Za-z0-9_.-]+):(?:\s+(.*))?$/);
    if (!m) return null;
    const key = m[1];
    const rest = (m[2] ?? "").trim();
    i++;
    // The lines indented under this key.
    const start = i;
    while (i < lines.length && (lines[i].trim() === "" || indentOf(lines[i]) > indent)) i++;
    const block = lines.slice(start, i);
    while (block.length > 0 && block[block.length - 1].trim() === "") block.pop();
    const header = rest.match(/^([|>])([+-]?)$/);
    if (header) {
      out[key] = blockScalar(block, header[1] as "|" | ">", header[2]);
      continue;
    }
    if (rest === "") {
      const body = block.filter((l) => !blank(l));
      if (body.length === 0) {
        out[key] = null;
        continue;
      }
      const inner = indentOf(body[0]);
      if (body.every((l) => l.slice(inner).startsWith("- ") || l.slice(inner) === "-")) {
        if (body.some((l) => indentOf(l) !== inner)) return null;
        const items = body.map((l) => scalar(l.slice(inner + 1).trim()));
        if (items.some((v) => v === undefined)) return null;
        out[key] = items;
        continue;
      }
      const nested = parseMap(block, inner);
      if (!nested) return null;
      out[key] = nested;
      continue;
    }
    // A plain scalar may continue on more indented lines, folded with spaces.
    const continued = rest.startsWith('"') || rest.startsWith("'") ? [] : block.map((l) => l.trim()).filter((l) => l !== "");
    if (block.some((l) => l.trim() !== "") && continued.length === 0) return null;
    const value = scalar([rest, ...continued].join(" "));
    if (value === undefined) return null;
    out[key] = value;
  }
  return out;
}

function blockScalar(block: string[], style: "|" | ">", chomp: string): string {
  const content = block.filter((l) => l.trim() !== "");
  const indent = content.length > 0 ? Math.min(...content.map((l) => l.length - l.trimStart().length)) : 0;
  const rows = block.map((l) => (l.trim() === "" ? "" : l.slice(indent)));
  let text: string;
  if (style === "|") text = rows.join("\n");
  else {
    // Folded: lines join with a space, and each empty line stands for one line break.
    text = "";
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row === "") text += "\n";
      else if (i > 0 && rows[i - 1] !== "") text += ` ${row}`;
      else text += row;
    }
  }
  if (chomp === "-") return text;
  return text === "" ? "" : `${text}\n`;
}

// A flow scalar: quoted strings, and plain ones as YAML 1.2 types them. undefined when it is
// something this reader does not take on (flow collections, anchors, tags).
function scalar(raw: string): unknown {
  if (raw.startsWith('"')) {
    if (!raw.endsWith('"') || raw.length < 2) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (raw.startsWith("'")) {
    if (!raw.endsWith("'") || raw.length < 2) return undefined;
    const inner = raw.slice(1, -1);
    if (/(^|[^'])'($|[^'])/.test(inner.replace(/''/g, ""))) return undefined;
    return inner.replace(/''/g, "'");
  }
  // " #" starts a comment, which ends a plain scalar.
  const comment = raw.search(/\s#/);
  if (comment >= 0) raw = raw.slice(0, comment).trimEnd();
  if (/^[[{&*!|>%@`#]/.test(raw)) return undefined;
  if (raw === "" || raw === "~" || raw === "null") return null;
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (/^-?(0|[1-9][0-9]*)$/.test(raw)) return Number(raw);
  if (/^-?(0|[1-9][0-9]*)\.[0-9]+$/.test(raw)) return Number(raw);
  return raw;
}
