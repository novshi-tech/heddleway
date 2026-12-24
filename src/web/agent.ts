import { publicUrl } from "../config";
import { PLUGIN_NAME, pluginZip, type Plugin } from "../plugins";
import { redirect, session } from "./session";

// What an agent needs to use the gateway: the connector's name, the plugins' commands and their zips.

// The name Claude Code knows the connector by: one per deployment, so gateways of
// several organizations can be added side by side (docs/adr/0004).
export function serverName(env: Env): string {
  const host = new URL(publicUrl(env)).hostname;
  return `gateway-${host.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase()}`;
}

/** What to type in Claude Code to get the plugins that are on a marketplace. */
export function marketplaceCommands(plugins: Plugin[]): string[] {
  const listed = plugins.filter((p) => p.marketplace);
  const markets = [...new Map(listed.map((p) => [p.marketplace!.repo, p.marketplace!])).values()];
  return [...markets.map((m) => `/plugin marketplace add ${m.repo}`), ...listed.map((p) => `/plugin install ${p.name}@${p.marketplace!.name}`)];
}

export async function downloadPlugin(request: Request, env: Env, name: string): Promise<Response> {
  const user = await session(request, env);
  if (!user) return redirect("/login");
  if (!PLUGIN_NAME.test(name)) return new Response("not found", { status: 404 });
  const zip = await pluginZip(env, name);
  if (!zip) return new Response("not found", { status: 404 });
  return new Response(zip.body, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${name}-${zip.version.replace(/[^A-Za-z0-9.+-]/g, "_")}.zip"`,
      "cache-control": "no-store",
    },
  });
}
