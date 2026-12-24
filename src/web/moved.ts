import { feature } from "../features";
import { redirect } from "./session";

// Where the pages from before the app went (docs/adr/0017): bookmarks, links in messages, and the
// addresses that tools and plugins gave out keep leading somewhere. The app asks for the sign-in itself.

export const MOVED_PATH = /^\/((?:connections|setup|grants|local-services|admin)(?:\/[A-Za-z0-9_\/-]*)?)$/;

const CONNECTIONS = "/app/connections";
const ADMIN: Record<string, string> = { services: "services", clients: "services", apps: "apps", "local-services": "local-services", plugins: "plugins" };

export function moved(path: string): Response {
  const [first, second, third] = path.split("/");
  if (first === "admin") {
    return second && Object.hasOwn(ADMIN, second) ? redirect(`/app/admin/${ADMIN[second]}`) : new Response("not found", { status: 404 });
  }
  if (first === "connections" && second === "new") return redirect(`${CONNECTIONS}?add=${encodeURIComponent(third ?? "")}`);
  return redirect(CONNECTIONS);
}

/** What was a feature's own page. */
export function movedFeature(env: Env, name: string, path: string): Response {
  const to = feature(env, name)?.appPath?.(path);
  return to ? redirect(`/app${to}`) : new Response("not found", { status: 404 });
}
