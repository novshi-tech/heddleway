import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { learnAccount } from "../account";
import { organizationName, publicUrl, type ServiceConfig } from "../config";
import { feature, features } from "../features";
import { listPlugins } from "../plugins";
import { getDirectory } from "../services";
import { builtinSkillsOn, skillsMode } from "../skills";
import { callableServices, callbackAllowed, getOwned, listOwned, pairingAllowed, removeService, setCallback, tunnelEnabled } from "../tunnel";
import { vaultFor } from "../vault";
import { json, uiRequest } from "./app";
import { addable, beginConnect, displayName, OTHER_PROVIDER, PROVIDER_ORDER, storeCredential } from "./connections";
import { clientName, findGrant, listGrants, where, type GrantEnv } from "./grants";
import { marketplaceCommands, serverName } from "./agent";
import type { Session } from "./session";

// The API of 接続・連携 (docs/adr/0017, decision 3): the signed-in user's connections, features, allowed
// apps, local services, and what an agent needs to use the gateway. Everything here acts on the
// user's own; the app's types for it are in web/src/features/settings/api.ts.

type Handler = (request: { env: GrantEnv; user: Session; body: unknown; ctx: ExecutionContext }, params: string[]) => Promise<Response>;

const notFound = () => json({ error: "not_found" }, 404);
const invalid = () => json({ error: "invalid" }, 400);
const record = (body: unknown): Record<string, unknown> => (typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {});
const text = (value: unknown) => (typeof value === "string" ? value : "");

/** What the user types in to connect the service; nothing for one they sign in to. */
function fieldsOf(config: ServiceConfig): { name: string; label: string; secret: boolean }[] {
  const auth = config.auth;
  if (auth.type === "headers") return auth.headers.map((h) => ({ name: h.name.toLowerCase(), label: h.label, secret: true }));
  if (auth.type !== "basic") return [];
  return [
    ...(auth.username === undefined ? [{ name: "username", label: auth.username_label ?? "ユーザー名", secret: false }] : []),
    { name: "password", label: auth.password_label ?? "パスワード", secret: true },
  ];
}

const connections: Handler = async ({ env, user, ctx }) => {
  const [directory, credentials] = await Promise.all([getDirectory(env), vaultFor(env, user.sub).list()]);
  const services = directory.services;
  const kind = (service: string) => (Object.hasOwn(services, service) ? services[service].auth.type : undefined);
  // Connections from before accounts were kept: ready the next time the page is read.
  const unknown = credentials.filter((c) => c.account === undefined && !c.needsReconnect && Object.hasOwn(services, c.service) && services[c.service].account);
  if (unknown.length > 0) ctx.waitUntil(Promise.all(unknown.map((c) => learnAccount(env, user.sub, c))));
  const vault = vaultFor(env, user.sub);
  const rank = (p: string) => (PROVIDER_ORDER.includes(p) ? PROVIDER_ORDER.indexOf(p) : p === OTHER_PROVIDER ? Infinity : PROVIDER_ORDER.length);
  return json({
    connections: credentials.map((c) => ({
      id: c.id,
      service: c.service,
      name: displayName(services, c.service),
      // A name the user gave it, from before one account per service (docs/adr/0004).
      account: c.account || (c.label !== displayName(services, c.service) && c.label !== c.service ? c.label : ""),
      signIn: kind(c.service) === "oauth2",
      createdAt: c.createdAt,
      usedAt: c.usedAt ?? null,
      broken: !!c.needsReconnect,
      // From the same time: keeps working until the user deletes the extra ones.
      extra: credentials.some((d) => d !== c && d.service === c.service),
    })),
    // Reached as the signed-in user, with nothing to connect.
    builtin: Object.entries(services)
      .filter(([, c]) => c.auth.type === "identity")
      .map(([service, c]) => ({ service, name: c.display_name ?? service })),
    available: addable(directory)
      .map(([service, c]) => ({ service, name: c.display_name ?? service, provider: c.provider ?? OTHER_PROVIDER, signIn: c.auth.type === "oauth2", fields: fieldsOf(c) }))
      .sort((a, b) => rank(a.provider) - rank(b.provider) || a.provider.localeCompare(b.provider, "ja")),
    features: await Promise.all(features(env).map(async (f) => ({ name: f.name, displayName: f.displayName, about: f.consentText, enabled: await vault.consented(f.name, f.formerNames) }))),
  });
};

/** For a service with a key: the values the user typed. */
const addConnection: Handler = async ({ env, user, body }) => {
  const { service, values } = record(body);
  const secrets = Object.fromEntries(Object.entries(record(values)).filter((e): e is [string, string] => typeof e[1] === "string"));
  const result = await storeCredential(env, user.sub, text(service), secrets);
  if ("connected" in result) return json({ error: "connected", message: "このサービスは接続済みです。" }, 409);
  if ("message" in result) return json({ error: "refused", message: result.message }, 400);
  return json({ id: result.id });
};

/** For a service the user signs in to: where to send the browser. */
const startConnection: Handler = async ({ env, user, body }) => {
  const { service, credential } = record(body);
  const begun = await beginConnect(env, user.sub, text(service), text(credential) || undefined);
  if ("connected" in begun) return json({ error: "connected", message: "このサービスは接続済みです。" }, 409);
  // The app shows the words of a refusal; a missing client is the deployment's, not the request's.
  if ("message" in begun) return json({ error: "refused", message: begun.message }, 400);
  const response = json({ location: begun.location });
  response.headers.append("set-cookie", begun.cookie);
  return response;
};

const deleteConnection: Handler = async ({ env, user }, [id]) => {
  await vaultFor(env, user.sub).remove(id);
  return json({ ok: true });
};

// Turning a feature on takes its consent page (src/web/features.ts), where the agent sends the user.
const disableFeature: Handler = async ({ env, user }, [name]) => {
  const f = feature(env, name);
  if (!f) return notFound();
  await vaultFor(env, user.sub).setConsent(f.name, false, f.formerNames);
  console.log(JSON.stringify({ type: "feature_disabled", user: user.sub, feature: f.name }));
  return json({ ok: true });
};

const grants: Handler = async ({ env, user }) =>
  json({ apps: (await listGrants(env, user.sub)).map((g) => ({ id: g.id, name: clientName(g), host: where(g), createdAt: g.createdAt * 1000 })) });

const revokeGrant: Handler = async ({ env, user }, [id]) => {
  const grant = await findGrant(env, user, id);
  if (grant) {
    await env.OAUTH_PROVIDER.revokeGrant(grant.id, user.sub);
    console.log(JSON.stringify({ type: "grant_revoked", user: user.sub, client: grant.clientId }));
  }
  return json({ ok: true });
};

const localServices: Handler = async ({ env, user }) => {
  if (!tunnelEnabled(env)) return json({ pairing: false, callable: null, services: [] });
  const [owned, callable] = await Promise.all([listOwned(env, user.sub), callbackAllowed(env) ? callableServices(env, user.sub) : null]);
  return json({
    pairing: pairingAllowed(env),
    // What a local service may call back; null where the deployment stops it.
    callable: callable?.map(({ service, displayName: name }) => ({ service, name })) ?? null,
    services: owned.map(({ service, status }) => ({
      id: service.id,
      name: service.name,
      strict: service.mode === "strict",
      createdAt: service.createdAt,
      connected: status.connected,
      connectedAt: status.connectedAt ?? null,
      disconnectedAt: status.disconnectedAt ?? null,
      version: status.version ?? null,
      callback: service.callback ?? [],
    })),
  });
};

const setLocalService: Handler = async ({ env, user, body }, [id]) => {
  const { callback } = record(body);
  if (!Array.isArray(callback) || !callback.every((c) => typeof c === "string")) return invalid();
  if (!callbackAllowed(env)) return notFound();
  const saved = await setCallback(env, user.sub, id, callback);
  if (!saved) return notFound();
  console.log(JSON.stringify({ type: "tunnel_callback_set", user: user.sub, service: id, callback: saved.callback }));
  return json({ ok: true });
};

const deleteLocalService: Handler = async ({ env, user }, [id]) => {
  const service = await getOwned(env, user.sub, id);
  if (service) {
    await removeService(env, service.id);
    console.log(JSON.stringify({ type: "tunnel_removed", user: user.sub, owner: service.owner, service: service.id }));
  }
  return json({ ok: true });
};

const agent: Handler = async ({ env, user }) => {
  const [plugins, builtin] = await Promise.all([listPlugins(env), skillsMode(env) === "all" ? builtinSkillsOn(env, user.sub) : null]);
  return json({
    url: `${publicUrl(env)}/mcp`,
    host: new URL(publicUrl(env)).host,
    name: `${organizationName(env)} Gateway`,
    command: `claude mcp add --transport http ${serverName(env)} ${publicUrl(env)}/mcp`,
    marketplace: marketplaceCommands(plugins),
    plugins: plugins.map((p) => ({ name: p.name, version: p.version, description: p.description, dependencies: p.dependencies, uploaded: p.source === "uploaded" })),
    /** Skills over MCP (docs/adr/0013). `builtin`: the user's switch, null where the deployment has none. */
    skills: { uploaded: skillsMode(env) !== "off", builtin },
  });
};

const setAgent: Handler = async ({ env, user, body }) => {
  const { builtinSkills } = record(body);
  if (typeof builtinSkills !== "boolean") return invalid();
  if (skillsMode(env) !== "all") return notFound();
  await vaultFor(env, user.sub).setPreference("skills:builtin", builtinSkills);
  console.log(JSON.stringify({ type: "builtin_skills", user: user.sub, on: builtinSkills }));
  return json({ ok: true });
};

const HANDLERS: ["GET" | "POST", RegExp, Handler][] = [
  ["GET", /^connections$/, connections],
  ["POST", /^connections$/, addConnection],
  ["POST", /^connections\/start$/, startConnection],
  ["POST", /^connections\/([0-9a-f-]+)\/delete$/, deleteConnection],
  ["POST", /^consents\/([a-z0-9][a-z0-9-]*)\/disable$/, disableFeature],
  ["GET", /^grants$/, grants],
  ["POST", /^grants\/([A-Za-z0-9_-]+)\/revoke$/, revokeGrant],
  ["GET", /^local-services$/, localServices],
  ["POST", /^local-services\/([0-9a-f-]+)$/, setLocalService],
  ["POST", /^local-services\/([0-9a-f-]+)\/delete$/, deleteLocalService],
  ["GET", /^agent$/, agent],
  ["POST", /^agent$/, setAgent],
];

export const SETTINGS_API_PATH = /^\/ui\/api\/settings\/([A-Za-z0-9_\/-]+)$/;

export async function settingsApi(request: Request, env: Env & { OAUTH_PROVIDER: OAuthHelpers }, path: string, ctx: ExecutionContext): Promise<Response> {
  for (const [method, pattern, handle] of HANDLERS) {
    const match = method === request.method && pattern.exec(path);
    if (!match) continue;
    const asked = await uiRequest(request, env);
    return asked instanceof Response ? asked : handle({ env, ...asked, ctx }, match.slice(1));
  }
  return notFound();
}
