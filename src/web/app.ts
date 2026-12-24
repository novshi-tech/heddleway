import { organizationName } from "../config";
import { features } from "../features";
import { tunnelEnabled } from "../tunnel";
import { vaultFor } from "../vault";
import { isAdmin, redirect, session } from "./session";

// The single-page app (docs/adr/0017). Its files are built from web/ and served as static assets
// without running the Worker; the Worker answers /app and everything under it with the app's page,
// and the API the pages call with the session cookie. The sign-in, the OAuth consent and the
// pairing approval stay server-rendered.

export const APP_PATH = /^\/app(?:\/.*)?$/;
export const ME_PATH = "/ui/api/me";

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

export async function appPage(request: Request, env: Env): Promise<Response> {
  // A deployment whose config has no "assets" yet keeps working without the app.
  const assets = (env as { ASSETS?: Fetcher }).ASSETS;
  if (!assets) return new Response("not found", { status: 404 });
  const url = new URL(request.url);
  if (!(await session(request, env))) return redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  const file = await assets.fetch(new URL("/app.html", url));
  if (!file.ok) return new Response("not found", { status: 404 });
  return new Response(file.body, {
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

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

// Who is signed in and what the menu offers. The app's type for it is `Me` in web/src/lib/api.ts.
export async function me(request: Request, env: Env): Promise<Response> {
  const user = await session(request, env);
  if (!user) return json({ error: "signed_out" }, 401);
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
