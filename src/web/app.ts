import { organizationName } from "../config";
import { feature, features } from "../features";
import { tunnelEnabled } from "../tunnel";
import { vaultFor } from "../vault";
import { escape } from "./html";
import { isAdmin, redirect, sameOrigin, session, type Session } from "./session";

// The single-page app (docs/adr/0017). Its files are built from web/ and served as static assets
// without running the Worker; the Worker answers /app and everything under it with the app's page,
// and the API the pages call with the session cookie. The sign-in, the OAuth consent and the
// pairing approval stay server-rendered.

export const APP_PATH = /^\/app(?:\/.*)?$/;
export const ME_PATH = "/ui/api/me";
export const FEATURE_API_PATH = /^\/ui\/api\/features\/([a-z0-9][a-z0-9-]*)\/([A-Za-z0-9_\/-]+)$/;

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "img-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** Whether the deployment serves the app's files. One without `assets` in its configuration keeps the pages it has. */
export function hasApp(env: Env): boolean {
  return !!(env as { ASSETS?: Fetcher }).ASSETS;
}

export async function appPage(request: Request, env: Env): Promise<Response> {
  // A deployment whose config has no "assets" yet keeps working without the app.
  const assets = (env as { ASSETS?: Fetcher }).ASSETS;
  if (!assets) return new Response("not found", { status: 404 });
  const url = new URL(request.url);
  const user = await session(request, env);
  if (!user) return redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  const file = await assets.fetch(new URL("/app.html", url));
  if (!file.ok) return new Response("not found", { status: 404 });
  // Whose page this is, so that the app shows what it kept on this device only to the same user.
  const body = (await file.text()).replace("</head>", () => `<meta name="user" content="${escape(user.sub)}"></head>`);
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": CSP,
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      "cache-control": "no-store",
    },
  });
}

// The signed-in user, or the answer that sends the app back to the sign-in. The app names the user its page
// was served for (`x-user`): after someone else signs in from another tab, an old page neither shows nor
// changes the new user's data, and loads itself again.
async function appUser(request: Request, env: Env): Promise<Session | Response> {
  const user = await session(request, env);
  if (!user) return json({ error: "signed_out" }, 401);
  const expected = request.headers.get("x-user");
  if (expected !== null && expected !== encodeURIComponent(user.sub)) return json({ error: "user_changed" }, 409);
  return user;
}

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

// Who is signed in and what the menu offers. The app's type for it is `Me` in web/src/lib/api.ts.
export async function me(request: Request, env: Env): Promise<Response> {
  const user = await appUser(request, env);
  if (user instanceof Response) return user;
  const vault = vaultFor(env, user.sub);
  return json({
    user: { id: user.sub, name: user.name },
    organization: organizationName(env),
    admin: isAdmin(env, user),
    tunnel: tunnelEnabled(env),
    features: await Promise.all(
      features(env).map(async (f) => ({
        name: f.name,
        displayName: f.displayName,
        enabled: await vault.consented(f.name, f.formerNames),
        // As for `/` (docs/adr/0011): when the feature cannot tell, the user starts at the connections.
        home: (await f.userPage?.isHome?.(user.sub).catch(() => false)) ?? false,
      })),
    ),
  });
}

// What every path of the API checks: the session, and for a POST the origin and that the body is JSON.
export async function uiRequest(request: Request, env: Env): Promise<{ user: Session; body: unknown } | Response> {
  if (request.method === "POST" && !sameOrigin(request, env)) return json({ error: "forbidden" }, 403);
  const user = await appUser(request, env);
  if (user instanceof Response) return user;
  if (request.method !== "POST") return { user, body: undefined };
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return json({ error: "json_only" }, 415);
  try {
    return { user, body: await request.json() };
  } catch {
    return json({ error: "invalid" }, 400);
  }
}

// The API a feature offers to its screens (Feature.ui).
export async function featureApi(request: Request, env: Env, name: string, path: string, ctx: ExecutionContext): Promise<Response> {
  const f = feature(env, name);
  if (!f?.ui || name !== f.name) return json({ error: "not_found" }, 404);
  const asked = await uiRequest(request, env);
  if (asked instanceof Response) return asked;
  const method = request.method === "POST" ? "POST" : "GET";
  const result = await f.ui(asked.user.sub, { method, path, query: new URL(request.url).searchParams, body: asked.body }, ctx);
  return result ? json(result.body, result.status) : json({ error: "not_found" }, 404);
}
