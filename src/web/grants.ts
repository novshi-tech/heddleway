import type { GrantSummary, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Session } from "./session";

// The apps a user let into the gateway (Claude, the topic index, ...): each sign-in through
// /authorize is one grant. Revoking one cuts that app's access and refresh tokens.

export type GrantEnv = Env & { OAUTH_PROVIDER: OAuthHelpers };

// Set on the grant when it is created (authorize.ts), so listing needs no client lookup.
export interface GrantMetadata {
  name: string;
  client?: string;
  // The registered app the grant is for (docs/adr/0008); absent for a stand.
  app?: string;
}

export async function listGrants(env: GrantEnv, userId: string): Promise<GrantSummary[]> {
  const grants: GrantSummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await env.OAUTH_PROVIDER.listUserGrants(userId, { limit: 1000, cursor });
    grants.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return grants.sort((a, b) => b.createdAt - a.createdAt);
}

// A metadata-document client's ID is the URL of its document; a registered one's is random.
export function clientName(grant: GrantSummary): string {
  const named = (grant.metadata as Partial<GrantMetadata> | undefined)?.client;
  if (named) return named;
  return grant.clientId.startsWith("https://") ? new URL(grant.clientId).hostname : "名前のないアプリ";
}

export function where(grant: GrantSummary): string {
  return grant.redirectUri ? new URL(grant.redirectUri).hostname : "";
}

export async function findGrant(env: GrantEnv, user: Session, id: string): Promise<GrantSummary | undefined> {
  return (await listGrants(env, user.sub)).find((g) => g.id === id);
}
