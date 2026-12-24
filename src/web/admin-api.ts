import { listApps, serviceNames, type AppDefinition } from "../apps";
import { publicUrl, type ServiceConfig } from "../config";
import { listPlugins } from "../plugins";
import { getDirectory } from "../services";
import { callbackAllowed, listOwned, pairingAllowed, removeService } from "../tunnel";
import { type Problem, removeRegistered, storeService } from "./admin";
import { approveApp, readApp, removeApp } from "./admin-apps";
import { removeClient, stateOf, storeClient } from "./admin-clients";
import { removePlugin, storePlugin } from "./admin-plugins";
import { json, uiRequest } from "./app";
import { CONNECT_CALLBACK_PATH } from "./connections";
import { isAdmin, type Session } from "./session";

// The API of the admin screens (docs/adr/0017, decision 3). Every request is checked for an admin here;
// to everyone else the paths do not exist. The app's types for it are in web/src/features/admin/api.ts.

type Handler = (env: Env, user: Session, body: Record<string, unknown>, name: string) => Promise<Response>;

const notFound = () => json({ error: "not_found" }, 404);
const ok = () => json({ ok: true });
const refused = ({ problem, status }: Problem) => json({ error: "refused", message: problem }, status);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Only what the form has: an admin cannot reach a Service Binding or act as the signed-in user from here. */
function configOf(raw: unknown): ServiceConfig | string {
  const { display_name, provider, base_url, auth: rawAuth } = record(raw);
  const auth = record(rawAuth);
  const base = { ...(text(display_name) ? { display_name: text(display_name) } : {}), ...(text(provider) ? { provider: text(provider) } : {}), base_url: text(base_url) };
  const some = (name: string) => (text(auth[name]) ? { [name]: text(auth[name]) } : {});
  switch (auth.type) {
    case "headers": {
      const headers = (Array.isArray(auth.headers) ? auth.headers : [])
        .map(record)
        .filter((h) => text(h.name))
        // The prefix keeps its trailing space ("Bearer ").
        .map((h) => ({ name: text(h.name), label: text(h.label) || text(h.name), ...(text(h.prefix) ? { prefix: String(h.prefix) } : {}) }));
      return headers.length > 0 ? { ...base, auth: { type: "headers", headers } } : "ヘッダー名を入力してください。";
    }
    case "basic":
      return { ...base, auth: { type: "basic", ...some("username"), ...(text(auth.username) ? {} : some("username_label")), ...some("password_label") } };
    case "oauth2": {
      const params = Object.fromEntries(Object.entries(record(auth.authorize_params)).filter((e): e is [string, string] => e[0] !== "" && typeof e[1] === "string"));
      return {
        ...base,
        auth: {
          type: "oauth2",
          authorization_url: text(auth.authorization_url),
          token_url: text(auth.token_url),
          ...some("scope"),
          ...(Object.keys(params).length > 0 ? { authorize_params: params } : {}),
          ...(auth.client_auth === "basic" ? { client_auth: "basic" as const } : {}),
        },
      };
    }
    case "client_credentials":
      return { ...base, auth: { type: "client_credentials", token_url: text(auth.token_url), ...some("scope") } };
    default:
      return "認証方式を選択してください。";
  }
}

const services: Handler = async (env) => {
  const directory = await getDirectory(env);
  const { registry, sources } = directory;
  return json({
    callbackUrl: `${publicUrl(env)}${CONNECT_CALLBACK_PATH}`,
    services: Object.entries(directory.services).map(([service, config]) => {
      const type = config.auth.type;
      const own = Object.hasOwn(registry.services, service) ? registry.services[service].config : null;
      return {
        service,
        name: config.display_name ?? service,
        provider: config.provider ?? "",
        baseUrl: config.mail ? `${config.mail.imap.host} / ${config.mail.smtp.host}` : config.base_url,
        auth: type,
        source: sources[service],
        ready: type === "client_credentials" ? directory.client(service) !== null : directory.available(service),
        // The shared client it uses, set apart from the service.
        client: (type === "oauth2" || type === "client_credentials") && sources[service] !== "admin" ? ((config.auth as { client?: string }).client ?? service) : null,
        // What an admin entered, even where the deployment's settings now win over it.
        entered: own && sources[service] !== "catalog" ? { config: own, clientId: registry.clients[service]?.id ?? "" } : null,
      };
    }),
    clients: Object.entries(directory.sharedClients()).map(([name, users]) => ({
      name,
      services: users,
      state: stateOf(directory, users),
      id: Object.hasOwn(registry.sharedClients, name) ? registry.sharedClients[name].id : "",
    })),
  });
};

const saveService =
  (creating: boolean): Handler =>
  async (env, user, body, path) => {
    const config = configOf(body.config);
    if (typeof config === "string") return refused({ problem: config, status: 400 });
    const name = creating ? text(body.service) : path;
    const problem = await storeService(env, user, name, creating, config, { id: text(body.clientId), secret: text(body.clientSecret) });
    return problem ? refused(problem) : json({ service: name });
  };

const saveClient: Handler = async (env, user, body, name) => {
  const problem = await storeClient(env, user, name, { id: text(body.clientId), secret: text(body.clientSecret) });
  return problem ? refused(problem) : ok();
};

/** The app's ports with the names people know the services by. */
async function described(env: Env, d: AppDefinition) {
  const names = await serviceNames(env, d.ports.map((p) => p.service));
  return { name: d.name, displayName: d.displayName, clientId: d.clientId, description: d.description, ports: d.ports.map((p, i) => ({ ...p, serviceName: names[i] })) };
}

const apps: Handler = async (env) =>
  json({ apps: await Promise.all((await listApps(env)).map(async (a) => ({ ...(await described(env, a.definition)), approvedAt: a.approvedAt }))) });

const previewApp: Handler = async (env, user, body) => {
  const read = await readApp(env, user, text(body.clientId));
  if ("problem" in read) return refused(read);
  const { definition, existing, conflict, examples, approval } = read;
  return json({ definition: await described(env, definition), existing: existing && (await described(env, existing)), conflict, examples, approval });
};

const saveApp: Handler = async (env, user, body) => {
  const done = await approveApp(env, user, text(body.approval));
  return "problem" in done ? refused(done) : json({ name: done.definition.displayName });
};

const plugins: Handler = async (env) =>
  json({
    plugins: (await listPlugins(env)).map((p) => ({
      name: p.name,
      version: p.version,
      description: p.description,
      dependencies: p.dependencies,
      uploaded: p.source === "uploaded" ? { at: p.uploaded!.at, size: p.uploaded!.size } : null,
    })),
  });

const uploadPlugin: Handler = async (env, user, body) => {
  let zip: Uint8Array;
  try {
    zip = Uint8Array.from(atob(text(body.zip)), (c) => c.charCodeAt(0));
  } catch {
    return json({ error: "invalid" }, 400);
  }
  const stored = await storePlugin(env, user, zip.buffer as ArrayBuffer);
  return "problem" in stored ? refused(stored) : json(stored);
};

const localServices: Handler = async (env) =>
  json({
    pairing: pairingAllowed(env),
    callback: callbackAllowed(env),
    services: (await listOwned(env)).map(({ service, status }) => ({
      id: service.id,
      name: service.name,
      owner: service.ownerName,
      createdAt: service.createdAt,
      connected: status.connected,
      connectedAt: status.connectedAt ?? null,
      disconnectedAt: status.disconnectedAt ?? null,
    })),
  });

const removeLocalService: Handler = async (env, user, _body, id) => {
  const service = (await listOwned(env)).find((s) => s.service.id === id)?.service;
  if (!service) return notFound();
  await removeService(env, id);
  console.log(JSON.stringify({ type: "tunnel_removed", user: user.sub, owner: service.owner, service: id }));
  return ok();
};

const removing =
  (remove: (env: Env, user: Session, name: string) => Promise<boolean>): Handler =>
  async (env, user, _body, name) => ((await remove(env, user, name)) ? ok() : notFound());

const NAME = "([a-z0-9][a-z0-9-]*)";
const HANDLERS: ["GET" | "POST", RegExp, Handler][] = [
  ["GET", /^services$/, services],
  ["POST", /^services$/, saveService(true)],
  ["POST", new RegExp(`^services/${NAME}$`), saveService(false)],
  ["POST", new RegExp(`^services/${NAME}/delete$`), removing(removeRegistered)],
  ["POST", new RegExp(`^clients/${NAME}$`), saveClient],
  ["POST", new RegExp(`^clients/${NAME}/delete$`), removing(removeClient)],
  ["GET", /^apps$/, apps],
  ["POST", /^apps$/, saveApp],
  ["POST", /^app-preview$/, previewApp],
  ["POST", new RegExp(`^apps/${NAME}/delete$`), removing(removeApp)],
  ["GET", /^plugins$/, plugins],
  ["POST", /^plugins$/, uploadPlugin],
  ["POST", new RegExp(`^plugins/${NAME}/delete$`), removing(removePlugin)],
  ["GET", /^local-services$/, localServices],
  ["POST", /^local-services\/([0-9a-f-]+)\/delete$/, removeLocalService],
];

export const ADMIN_API_PATH = /^\/ui\/api\/admin\/([a-z0-9\/-]+)$/;

export async function adminApi(request: Request, env: Env, path: string): Promise<Response> {
  const asked = await uiRequest(request, env);
  if (asked instanceof Response) return asked;
  if (!isAdmin(env, asked.user)) return notFound();
  for (const [method, pattern, handle] of HANDLERS) {
    const match = method === request.method && pattern.exec(path);
    if (match) return handle(env, asked.user, record(asked.body), match[1] ?? "");
  }
  return notFound();
}
