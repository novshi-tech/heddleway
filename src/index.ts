import { OAuthProvider, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { authorizeCallback, authorizeGet, authorizePost, MCP_CALLBACK_PATH, MCP_SCOPE } from "./authorize";
import { publicUrl } from "./config";
import { features, namesOf, withPath } from "./features";
import { jwks, JWKS_PATH } from "./identity";
import { mcpHandler } from "./mcp";
import { API_PREFIX, handleProxy } from "./proxy";
import { challenge, CHALLENGE_PATH, CONNECT_PATH, OWNER_PAIR_PATH, PAIR_PATH, PAIR_STATUS_PATH, pairingStatus, tunnelConnect, startPairing } from "./tunnel";
import { downloadPlugin } from "./web/agent";
import { icon, ICON_PATH, manifest, MANIFEST_PATH, SW_PATH, swJs } from "./web/pwa";
import { CONNECT_CALLBACK_PATH, connectCallback } from "./web/connections";
import { APP_FILE_PATH, APP_PATH, appFile, appPage, featureApi, FEATURE_API_PATH, me, ME_PATH } from "./web/app";
import { ADMIN_API_PATH, adminApi } from "./web/admin-api";
import { SETTINGS_API_PATH, settingsApi } from "./web/settings-api";
import { consentPage, consentSubmit } from "./web/features";
import { moved, MOVED_PATH, movedFeature } from "./web/moved";
import { pairPage, pairSubmit } from "./web/pair";
import { login, LOGIN_CALLBACK_PATH, loginCallback, logout, redirect, renewedSessionCookie, SESSION_COOKIE } from "./web/session";

import "./topic-index-feature";

export { Background } from "./background";
export { Registry } from "./registry";
export { TunnelConnection } from "./tunnel-connection";
export { UserVault } from "./vault";

const DAY = 24 * 60 * 60;
// Must match the daily cron in the deployment's config (wrangler.example.jsonc).
const PURGE_CRON = "0 18 * * *";

type RouteEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };
type Route = [
  method: string,
  path: string | RegExp,
  handler: (request: Request, env: RouteEnv, params: string[], ctx: ExecutionContext) => Response | Promise<Response>,
];

// Everything but the MCP endpoint and the token proxy. A RegExp path passes its groups as params.
const ROUTES: Route[] = [
  ["GET", JWKS_PATH, (_, env) => jwks(env)],
  ["GET", "/authorize", authorizeGet],
  ["POST", "/authorize", authorizePost],
  ["GET", MCP_CALLBACK_PATH, authorizeCallback],
  ["GET", SW_PATH, () => swJs()],
  ["GET", MANIFEST_PATH, (_, env) => manifest(env)],
  ["GET", ICON_PATH, (_, __, [size]) => icon(size)],
  // The app decides which of its screens comes first, and sends signed-out users to the sign-in.
  ["GET", "/", () => redirect("/app")],
  // The single-page app (docs/adr/0017) and the API its pages call with the session cookie.
  ["GET", APP_PATH, appPage],
  ["GET", APP_FILE_PATH, (_, __, [name]) => appFile(name)],
  ["GET", ME_PATH, me],
  ["GET", FEATURE_API_PATH, (request, env, [name, path], ctx) => featureApi(request, env, name, path, ctx)],
  ["POST", FEATURE_API_PATH, (request, env, [name, path], ctx) => featureApi(request, env, name, path, ctx)],
  ["GET", ADMIN_API_PATH, (request, env, [path]) => adminApi(request, env, path)],
  ["POST", ADMIN_API_PATH, (request, env, [path]) => adminApi(request, env, path)],
  ["GET", SETTINGS_API_PATH, (request, env, [path], ctx) => settingsApi(request, env, path, ctx)],
  ["POST", SETTINGS_API_PATH, (request, env, [path], ctx) => settingsApi(request, env, path, ctx)],
  ["GET", /^\/plugins\/([a-z0-9][a-z0-9-]*)\.zip$/, (request, env, [name]) => downloadPlugin(request, env, name)],
  ["GET", "/login", login],
  ["GET", LOGIN_CALLBACK_PATH, loginCallback],
  ["POST", "/logout", logout],
  ["GET", CONNECT_CALLBACK_PATH, connectCallback],
  // Tunnel connections (src/tunnel.ts): the local service's endpoints, then the owner's approval.
  ["POST", PAIR_PATH, startPairing],
  ["POST", PAIR_STATUS_PATH, pairingStatus],
  ["POST", CHALLENGE_PATH, challenge],
  ["GET", CONNECT_PATH, tunnelConnect],
  ["GET", OWNER_PAIR_PATH, pairPage],
  ["POST", OWNER_PAIR_PATH, pairSubmit],
  ["GET", /^\/features\/([a-z0-9][a-z0-9-]*)\/consent$/, (request, env, [name]) => consentPage(request, env, name)],
  ["POST", /^\/features\/([a-z0-9][a-z0-9-]*)\/consent$/, (request, env, [name]) => consentSubmit(request, env, name)],
  // The pages from before the app. After the consent page: everything else under /features/<name> was the feature's.
  ["GET", /^\/features\/([a-z0-9][a-z0-9-]*)(?:\/([A-Za-z0-9_\/-]+))?$/, (_, env, [name, path]) => movedFeature(env, name, path ?? "")],
  ["GET", MOVED_PATH, (_, __, [path]) => moved(path)],
];

function route(method: string, pathname: string): { route: Route; params: string[] } | null {
  for (const r of ROUTES) {
    if (r[0] !== method) continue;
    if (typeof r[1] === "string") {
      if (r[1] === pathname) return { route: r, params: [] };
    } else {
      const match = pathname.match(r[1]);
      if (match) return { route: r, params: match.slice(1) };
    }
  }
  return null;
}

// A feature's public routes (webhooks, its own pages) live under `/<name>/`; its API only
// behind the token proxy (`/api/<name>/...`), so `/<name>/api/` is not routed.
function featureRoute(env: Env, pathname: string) {
  // Former names too (docs/adr/0009): webhooks registered upstream keep their URL until renewed.
  for (const f of features(env)) {
    for (const name of namesOf(f)) {
      const prefix = `/${name}`;
      if (!pathname.startsWith(`${prefix}/`)) continue;
      const rest = pathname.slice(prefix.length);
      return rest === "/api" || rest.startsWith("/api/") ? null : { feature: f, path: rest };
    }
  }
  return null;
}

const defaultHandler: ExportedHandler<Env> = {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(API_PREFIX)) return handleProxy(request, env, ctx);
    const own = featureRoute(env, pathname);
    if (own) return own.feature.fetch(withPath(request, own.path), ctx);
    const found = route(request.method, pathname);
    if (!found) return new Response("not found", { status: 404 });
    const response = await found.route[2](request, env as RouteEnv, found.params, ctx);
    return request.method === "GET" ? withRenewedSession(request, env, response) : response;
  },
};

// Opening a page extends the session (src/web/session.ts), so an installed app that is used
// every few days does not keep going back to the sign-in.
async function withRenewedSession(request: Request, env: Env, response: Response): Promise<Response> {
  if (response.status === 101 || response.webSocket) return response;
  // Nobody's cookie belongs on a file that caches may share.
  if (response.headers.get("cache-control")?.startsWith("public")) return response;
  if (response.headers.get("set-cookie")?.includes(`${SESSION_COOKIE}=`)) return response;
  const renewed = await renewedSessionCookie(request, env);
  if (!renewed) return response;
  const copy = new Response(response.body, response);
  copy.headers.append("set-cookie", renewed);
  return copy;
}

// The provider's options depend on PUBLIC_URL, which is only known per request.
let cached: { url: string; provider: OAuthProvider<Env> } | undefined;

function provider(env: Env): OAuthProvider<Env> {
  const url = publicUrl(env);
  if (cached?.url !== url) {
    cached = {
      url,
      provider: new OAuthProvider<Env>({
        apiRoute: "/mcp",
        apiHandler: mcpHandler as never,
        defaultHandler,
        authorizeEndpoint: "/authorize",
        tokenEndpoint: "/oauth/token",
        clientRegistrationEndpoint: "/oauth/register",
        clientIdMetadataDocumentEnabled: true,
        scopesSupported: [MCP_SCOPE],
        accessTokenTTL: 60 * 60,
        refreshTokenIdleTTL: 30 * DAY,
        resourceMetadata: {
          resource: `${url}/mcp`,
          authorization_servers: [url],
          scopes_supported: [MCP_SCOPE],
          resource_name: "Heddleway",
        },
      }),
    };
  }
  return cached.provider;
}

export default {
  fetch(request, env, ctx) {
    return provider(env).fetch(request, env, ctx);
  },
  // The daily cron purges expired grants; any other cron is for the features (the topic index's tick).
  async scheduled(controller, env, ctx) {
    if (controller.cron === PURGE_CRON) {
      await provider(env).purgeExpiredData(env);
      return;
    }
    for (const f of features(env)) await f.scheduled?.(controller, ctx);
  },
  // Queues belong to the features (the topic index's sync queue).
  async queue(batch, env, ctx) {
    const own = features(env).filter((f) => f.queue);
    if (own.length === 0) {
      batch.ackAll();
      return;
    }
    for (const f of own) await f.queue!(batch, ctx);
  },
} satisfies ExportedHandler<Env>;
