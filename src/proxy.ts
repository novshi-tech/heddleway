import { appAllows, getApp, withCurrentNames } from "./apps";
import { publicUrl, type ServiceConfig } from "./config";
import { currentName, feature, namesOf, withPath } from "./features";
import { IDENTITY_CREDENTIAL, signIdentity } from "./identity";
import { relayToLocal, serviceIdOfTunnelCredential } from "./tunnel";
import { mailFetcher } from "./mail/adapter";
import { dialSocket } from "./mail/socket";
import { getUpstream } from "./services";
import { bearer, verifyToken, type GatewayClaims } from "./tokens";
import { vaultFor } from "./vault";

export const API_PREFIX = "/api/";

// Headers never forwarded upstream: hop-by-hop, the caller's own credentials,
// and anything Cloudflare or a client proxy adds about the caller.
const DROP_REQUEST_HEADERS = new Set([
  "authorization",
  "cookie",
  "host",
  "connection",
  "keep-alive",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
  "forwarded",
  "x-real-ip",
]);

export const DROP_RESPONSE_HEADERS = new Set(["set-cookie", "connection", "keep-alive", "transfer-encoding", "trailer", "upgrade"]);

export function denied(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

export function forwardHeaders(incoming: Headers, injected: Record<string, string>): Headers {
  const headers = new Headers();
  for (const [name, value] of incoming) {
    if (DROP_REQUEST_HEADERS.has(name) || name.startsWith("cf-") || name.startsWith("x-forwarded-")) continue;
    headers.set(name, value);
  }
  for (const [name, value] of Object.entries(injected)) headers.set(name, value);
  return headers;
}

// `via` names the entrance in the audit log: the REST endpoint, a local service calling back over
// its tunnel connection (src/tunnel.ts), or the MCP tools (src/mcp.ts),
// which build the same request with a gateway token of their own.
export async function handleProxy(request: Request, env: Env, ctx: ExecutionContext, via: "rest" | "mcp" | "tunnel" = "rest"): Promise<Response> {
  const url = new URL(request.url);
  const rest = url.pathname.slice(API_PREFIX.length);
  const slash = rest.indexOf("/");
  // A feature's former name (docs/adr/0009) reaches the feature under its name.
  const service = currentName(env, slash === -1 ? rest : rest.slice(0, slash));
  const upstreamPath = slash === -1 ? "" : rest.slice(slash);

  const token = bearer(request);
  if (!token) return denied(401, "missing gateway token");
  const claims = await verifyToken<GatewayClaims>(env.SIGNING_KEY, publicUrl(env), "api", token);
  if (!claims) return denied(401, "invalid or expired gateway token");

  // A token issued to an app (docs/adr/0008) reaches only the app's ports, checked against the
  // registration as it is now, before anything else (features included) sees the request.
  if (claims.app !== undefined) {
    const entry = await getApp(env, claims.app);
    const refuse = (reason: string, status: number, message: string) => {
      console.warn(JSON.stringify({ type: "app_refused", app: claims.app, user: claims.sub, service, method: request.method, path: upstreamPath || "/", reason, via }));
      return denied(status, message);
    };
    if (!entry) return refuse("unregistered", 403, `the app "${claims.app}" is no longer registered at this gateway`);
    if (!appAllows(withCurrentNames(env, entry.definition), service, request.method, upstreamPath)) {
      return refuse("outside_ports", 403, `not allowed for the app "${claims.app}": ${request.method} ${service} ${upstreamPath || "/"}`);
    }
  }

  // A local service on a tunnel connection (src/tunnel.ts, docs/adr/0003): the credential
  // names it, and only its owner reaches it.
  const tunnel = claims.creds?.[service];
  if (tunnel !== undefined && serviceIdOfTunnelCredential(tunnel) !== null) {
    return relayToLocal(request, env, { user: claims.sub, credential: tunnel, service, via, ...(claims.app !== undefined ? { app: claims.app } : {}) }, upstreamPath);
  }

  // A feature of this Worker (src/features.ts) takes its name over a configured service. The
  // request keeps the gateway token: the feature checks it again through the gateway's port.
  const f = feature(env, service);
  if (f) {
    if (!namesOf(f).some((name) => claims.creds?.[name] === IDENTITY_CREDENTIAL)) return denied(403, `token does not cover service: ${service}`);
    return f.fetch(withPath(request, `/api${upstreamPath}`), ctx);
  }

  const target = await getUpstream(env, service);
  // client_credentials services belong to the deployment and are reached only through the Background entrypoint.
  if (!target || target.config.auth.type === "client_credentials") return denied(404, `unknown service: ${service}`);
  const config = target.config;
  const credentialId = claims.creds?.[service];
  if (!credentialId) return denied(403, `token does not cover service: ${service}`);

  const result =
    config.auth.type === "identity"
      ? await identityHeaders(env, claims.sub, credentialId, config.auth.audience)
      : await vaultFor(env, claims.sub).headers(credentialId, target);
  if ("error" in result) {
    if (result.error === "forbidden") return denied(403, `token does not cover service: ${service}`);
    if (result.error === "unconfigured") return denied(502, "the gateway has no identity signing key");
    if (result.error === "missing") return denied(403, "credential no longer exists");
    if (result.error === "no_value") {
      return denied(
        502,
        `credential has no value for ${result.field}: the service's definition changed. ` +
          `An admin can restore the definition, or the user can delete the credential and add it again at ${publicUrl(env)}/app/connections`,
      );
    }
    if (result.error === "reconnect") {
      return denied(403, `credential must be reconnected by the user at ${publicUrl(env)}/app/connections`);
    }
    return denied(502, "could not refresh the upstream access token; try again later");
  }

  return forward(request, config, upstreamFetcher(env, config), upstreamPath, result.headers, {
    user: claims.sub,
    credential: credentialId,
    service,
    via,
    ...(claims.app !== undefined ? { app: claims.app } : {}),
    ...(claims.tunnel !== undefined ? { tunnel: claims.tunnel } : {}),
  });
}

// Sends the caller's request upstream with the injected headers, logs it, and returns
// the response without hop-by-hop headers and cookies. Shared with the Background entrypoint.
export async function forward(
  request: Request,
  config: ServiceConfig,
  fetcher: typeof fetch,
  upstreamPath: string,
  injected: Record<string, string>,
  who: Record<string, string>,
): Promise<Response> {
  const url = new URL(request.url);
  const upstreamUrl = `${config.base_url}${upstreamPath}${url.search}`;
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstream = await fetcher(upstreamUrl, {
    method: request.method,
    headers: forwardHeaders(request.headers, injected),
    body: hasBody ? request.body : undefined,
    // Redirects go back to the caller; a signed download URL needs no credentials.
    redirect: "manual",
  });

  console.log(
    JSON.stringify({
      type: "audit",
      ...who,
      method: request.method,
      path: upstreamPath || "/",
      status: upstream.status,
    }),
  );

  const headers = new Headers();
  for (const [name, value] of upstream.headers) {
    if (!DROP_RESPONSE_HEADERS.has(name)) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
}

async function identityHeaders(
  env: Env,
  userId: string,
  credentialId: string,
  audience: string,
): Promise<{ headers: Record<string, string> } | { error: "forbidden" | "unconfigured" }> {
  if (credentialId !== IDENTITY_CREDENTIAL) return { error: "forbidden" };
  const token = await signIdentity(env, publicUrl(env), userId, audience);
  return token ? { headers: { authorization: `Bearer ${token}` } } : { error: "unconfigured" };
}

// A Service Binding reaches a Worker that has no public route.
// A mail service (docs/adr/0016) is answered by the gateway's own adapter.
export function upstreamFetcher(env: Env, config: ServiceConfig): typeof fetch {
  if (config.mail) return mailFetcher(config.mail, dialSocket);
  if (!config.binding) return fetch;
  const binding = (env as unknown as Record<string, Fetcher | undefined>)[config.binding];
  if (!binding) throw new Error(`missing service binding: ${config.binding}`);
  return ((input: RequestInfo | URL, init?: RequestInit) => binding.fetch(input, init)) as typeof fetch;
}
