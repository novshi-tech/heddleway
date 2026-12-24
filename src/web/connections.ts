import { learnAccount } from "../account";
import { checkMailLogin } from "../mail/adapter";
import { dialSocket } from "../mail/socket";
import { publicUrl, type ServiceConfig, type Services } from "../config";
import { randomToken, s256 } from "../crypto";
import { getUpstream, type Directory } from "../services";
import { signToken, verifyToken } from "../tokens";
import { exchangeCode, upstreamAuthorizationUrl, UpstreamOAuthError } from "../upstream-oauth";
import { ALREADY_CONNECTED, vaultFor } from "../vault";
import { cookie, LOGIN_TTL_SECONDS, readCookie, redirect, session } from "./session";

export const CONNECT_CALLBACK_PATH = "/connect/callback";
const CONNECT_COOKIE = "__Host-gw-connect";

// Providers listed first on the service picker, in this order; the rest follow.
export const PROVIDER_ORDER = ["Google", "Microsoft", "freee"];
export const OTHER_PROVIDER = "その他";

export function displayName(services: Services, service: string): string {
  return (Object.hasOwn(services, service) && services[service].display_name) || service;
}

// Services a user can add: identity services need nothing, and an
// OAuth service is offered only once the gateway has its client.
export function addable(directory: Directory): [string, ServiceConfig][] {
  return Object.entries(directory.services).filter(([name, config]) => config.auth.type !== "identity" && directory.available(name));
}

// Checks and stores the values the user entered for a service. `message` is for the user.
export async function storeCredential(env: Env, userId: string, service: string, secrets: Record<string, string>): Promise<{ id: string } | { connected: true } | { message: string }> {
  const upstream = await getUpstream(env, service);
  if (!upstream) return { message: `不明なサービスです: ${service}` };
  // A mail account is checked by signing in once, so a mistyped app password shows up here (docs/adr/0016).
  if (upstream.config.mail && upstream.config.auth.type === "basic") {
    const username = upstream.config.auth.username ?? secrets.username?.trim() ?? "";
    const problem = await checkMailLogin(upstream.config.mail, dialSocket, username, secrets.password?.trim() ?? "");
    if (problem) return { message: problem };
  }
  const result = await vaultFor(env, userId).add(upstream, secrets);
  if ("error" in result) return result.error === ALREADY_CONNECTED ? { connected: true } : { message: result.error };
  return { id: result.id };
}

type PendingConnect = {
  verifier: string;
  user: string;
  service: string;
  credential?: string;
};

// Where to sign in to connect the service, and the cookie that ties the way back to this user. With
// `credential`, reconnects it in place.
export async function beginConnect(env: Env, userId: string, service: string, credential?: string): Promise<{ location: string; cookie: string } | { connected: true } | { message: string; status: number }> {
  const upstream = await getUpstream(env, service);
  const auth = upstream?.config.auth;
  if (!upstream || auth?.type !== "oauth2") return { message: `サインインで接続するサービスではありません: ${service}`, status: 400 };
  const { config, client } = upstream;
  if (!client) return { message: `${config.display_name ?? service} の OAuth クライアントが未設定です。管理者に連絡してください。`, status: 500 };
  const vault = vaultFor(env, userId);
  if (credential && (await vault.get(credential))?.service !== service) return { message: "再接続する接続が見つかりません。新しく追加してください。", status: 400 };
  if (!credential && (await vault.list()).some((c) => c.service === service)) return { connected: true };

  const state = randomToken();
  const verifier = randomToken();
  const pending: PendingConnect = { verifier, user: userId, service, credential };
  const { token } = await signToken(env.SIGNING_KEY, publicUrl(env), "connect", state, { ...pending }, LOGIN_TTL_SECONDS);
  const location = upstreamAuthorizationUrl(auth, client, {
    redirectUri: `${publicUrl(env)}${CONNECT_CALLBACK_PATH}`,
    state,
    codeChallenge: await s256(verifier),
  });
  return { location, cookie: cookie(CONNECT_COOKIE, token, LOGIN_TTL_SECONDS) };
}

// Why connecting did not finish. The app has the words for each (web/src/features/settings/connections.tsx).
type ConnectError = "expired" | "denied" | "unconfigured" | "connected" | "gone" | "failed";

export async function connectCallback(request: Request, env: Env): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const user = await session(request, env);
  const stored = readCookie(request, CONNECT_COOKIE);
  const pending = stored
    ? await verifyToken<PendingConnect>(env.SIGNING_KEY, publicUrl(env), "connect", stored)
    : null;
  const upstream = pending ? await getUpstream(env, pending.service) : null;
  const config = upstream?.config;
  const fail = (code: ConnectError) => {
    const headers = new Headers({ "set-cookie": cookie(CONNECT_COOKIE, "", 0) });
    return redirect(`/app/connections?${new URLSearchParams({ error: code, ...(pending ? { service: pending.service } : {}) })}`, headers);
  };
  if (!user || !pending || pending.sub !== params.get("state") || pending.user !== user.sub) return fail("expired");
  const code = params.get("code");
  if (!code) return fail("denied");
  const client = upstream?.client;
  if (!upstream || config?.auth.type !== "oauth2" || !client) return fail("unconfigured");

  try {
    const tokens = await exchangeCode(config.auth, client, {
      code,
      verifier: pending.verifier,
      redirectUri: `${publicUrl(env)}${CONNECT_CALLBACK_PATH}`,
    });
    const result = await vaultFor(env, user.sub).addOAuth(upstream, tokens, pending.credential);
    if ("error" in result) return fail(result.error === ALREADY_CONNECTED ? "connected" : "gone");
    // Before going back, so that the list already names the account.
    await learnAccount(env, user.sub, result, { authorization: `Bearer ${tokens.access_token}` });
    const headers = new Headers({ "set-cookie": cookie(CONNECT_COOKIE, "", 0) });
    const done = pending.credential ? "reconnected" : "added";
    return redirect(`/app/connections?${done}=${pending.service}`, headers);
  } catch (error) {
    if (!(error instanceof UpstreamOAuthError)) throw error;
    console.warn(JSON.stringify({ type: "connect_failed", service: pending.service, reason: error.message }));
    return fail("failed");
  }
}
