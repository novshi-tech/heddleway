import { upstreamFetcher } from "./proxy";
import { getUpstream } from "./services";
import { vaultFor } from "./vault";

// Which account a connection is at its service, so that the connections page can tell a personal
// sign-in from the work one (docs/adr/0017). Asked once per connection, at the endpoint its
// definition names; the answer is kept with the credential.

const TIMEOUT_MS = 3000;
const MAX_LENGTH = 200;

export function fieldOf(answer: unknown, field: string): string {
  let value = answer;
  for (const key of field.split(".")) value = typeof value === "object" && value !== null && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
  return typeof value === "string" ? value.slice(0, MAX_LENGTH) : "";
}

/**
 * Never fails: a connection works without it. An upstream that is down is asked again next time.
 * `headers`: what authorizes the request, when the caller just received it; otherwise from the vault.
 */
export async function learnAccount(env: Env, userId: string, credential: { id: string; service: string }, headers?: Record<string, string>): Promise<void> {
  try {
    const upstream = await getUpstream(env, credential.service);
    const where = upstream?.config.account;
    if (!upstream || !where) return;
    const vault = vaultFor(env, userId);
    const own = headers ? { headers } : await vault.ownHeaders(credential.id, upstream);
    if ("error" in own) return;
    const response = await upstreamFetcher(env, upstream.config)(`${upstream.config.base_url}${where.path}`, {
      headers: { ...own.headers, accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status >= 500 || response.status === 429) return;
    await vault.setAccount(credential.id, response.ok ? fieldOf(await response.json(), where.field) : "");
  } catch (error) {
    console.warn(JSON.stringify({ type: "account_unknown", service: credential.service, reason: error instanceof Error ? error.message : "unknown" }));
  }
}
