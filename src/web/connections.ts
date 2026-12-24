import { learnAccount } from "../account";
import { checkMailLogin } from "../mail/adapter";
import { dialSocket } from "../mail/socket";
import { organizationName, publicUrl, type ServiceConfig, type Services } from "../config";
import { randomToken, s256 } from "../crypto";
import { getDirectory, getServices, getUpstream, type Directory } from "../services";
import { signToken, verifyToken } from "../tokens";
import { exchangeCode, upstreamAuthorizationUrl, UpstreamOAuthError } from "../upstream-oauth";
import { ALREADY_CONNECTED, vaultFor, type CredentialInfo } from "../vault";
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { features } from "../features";
import { featureRows } from "./features";
import { grantRows, listGrants } from "./grants";
import { tunnelEnabled } from "../tunnel";
import { tunnelSection } from "./tunnel";
import { Html, html } from "./html";
import { page } from "./layout";
import { hasApp } from "./app";
import { cookie, isAdmin, LOGIN_TTL_SECONDS, readCookie, redirect, sameOrigin, session, type Session } from "./session";

export const CONNECT_CALLBACK_PATH = "/connect/callback";
const CONNECT_COOKIE = "__Host-gw-connect";

// Providers listed first on the service picker, in this order; the rest follow.
export const PROVIDER_ORDER = ["Google", "Microsoft", "freee"];
export const OTHER_PROVIDER = "その他";

const addedOn = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" });

export function displayName(services: Services, service: string): string {
  return (Object.hasOwn(services, service) && services[service].display_name) || service;
}

function howToConnect(config: ServiceConfig): string {
  return config.auth.type === "oauth2" ? "アカウントでサインイン" : "API キーを入力";
}

// Services a user can add from the picker: identity services need nothing, and an
// OAuth service is offered only once the gateway has its client.
export function addable(directory: Directory): [string, ServiceConfig][] {
  return Object.entries(directory.services).filter(([name, config]) => config.auth.type !== "identity" && directory.available(name));
}

// The top bar: the home link and one menu (the user's name) with everything else, so the bar stays one short line on a phone.
export function masthead(env: Env, user: Session): Html {
  return html`<header class="masthead"><a class="home" href="/">Heddleway · ${organizationName(env)}</a>
<details class="menu"><summary>${user.name}</summary>
<nav class="menu-list"><a href="/connections">つないだサービス</a><a href="/setup">Claude につなぐ</a>${isAdmin(env, user) && html`<p class="menu-head">管理者</p><a href="/admin/services">接続先の管理</a><a href="/admin/apps">アプリの管理</a>${tunnelEnabled(env) && html`<a href="/admin/local-services">ローカルサービスの管理</a>`}<a href="/admin/plugins">プラグインの配布</a>`}<form method="post" action="/logout"><button>サインアウト</button></form></nav>
</details></header>`;
}

function notice(url: URL, credentials: CredentialInfo[], services: Services): Html | false {
  const find = (key: string) => {
    const id = url.searchParams.get(key);
    return id ? credentials.find((c) => c.id === id) : undefined;
  };
  const added = find("added");
  if (added) return html`<p class="notice" role="status">${displayName(services, added.service)} をつなぎました。</p>`;
  const reconnected = find("reconnected");
  if (reconnected) return html`<p class="notice" role="status">${displayName(services, reconnected.service)} をつなぎ直しました。</p>`;
  if (url.searchParams.has("deleted")) return html`<p class="notice" role="status">接続を削除しました。</p>`;
  if (url.searchParams.has("revoked")) return html`<p class="notice" role="status">アプリのアクセスを取り消しました。</p>`;
  if (url.searchParams.has("disabled")) return html`<p class="notice" role="status">機能を無効にしました。</p>`;
  if (url.searchParams.has("paired")) return html`<p class="notice" role="status">ローカルサービスをペアリングしました。サービスの側でつながるのを待ってください。</p>`;
  if (url.searchParams.has("pairing_denied")) return html`<p class="notice" role="status">ペアリングを断りました。</p>`;
  if (url.searchParams.has("local_removed")) return html`<p class="notice" role="status">ローカルサービスを削除しました。</p>`;
  return false;
}

// `duplicated`: the user connected this service more than once before one account per
// service (docs/adr/0004); they keep working until the user deletes the extra ones.
function connectionRow(c: CredentialInfo, services: Services, duplicated = false): Html {
  // An OAuth connection is reconnected in place; one with an API key is deleted and added again.
  const oauth = Object.hasOwn(services, c.service) && services[c.service].auth.type === "oauth2";
  // An OAuth connection can always be reconnected in place (same credential ID), e.g. after the
  // gateway asks for more permissions: deleting and adding it again would change the ID that
  // other apps (the topic index's data sources) hold.
  const reconnect = (label: string, quiet: boolean) =>
    html`<form method="post" action="/connect"><input type="hidden" name="service" value="${c.service}"><input type="hidden" name="credential" value="${c.id}"><button${quiet ? new Html(' class="quiet"') : ''}>${label}</button></form>`;
  const status = c.needsReconnect
    ? oauth
      ? html`<span class="badge broken">再接続が必要</span>${reconnect("つなぎ直す", false)}`
      : html`<span class="badge broken">使えなくなりました。削除して追加し直してください</span>`
    : oauth && reconnect("つなぎ直す", true);
  const extra = duplicated && html`<span class="badge broken">1 つのサービスにつなげるのは 1 つだけになりました。使わないほうを削除してください</span>`;
  return html`<li id="c-${c.id}">
<div class="row-main"><p class="row-title">${displayName(services, c.service)}</p><p class="row-sub">${c.label !== displayName(services, c.service) && html`${c.label} · `}${addedOn.format(c.createdAt)}に追加</p></div>
<div class="row-actions">${status}${extra}<a class="button quiet" href="/connections/${c.id}/delete">削除</a></div>
</li>`;
}

function identityRow(config: ServiceConfig): Html {
  return html`<li>
<div class="row-main"><p class="row-title">${config.display_name}</p><p class="row-sub">サインイン中のあなたとしてつながります</p></div>
<div class="row-actions"><span class="badge">登録不要</span></div>
</li>`;
}

// The home page: a feature page the user lives in (the topic index's "now", docs/adr/0011), otherwise the connections.
export async function home(request: Request, env: Env & { OAUTH_PROVIDER: OAuthHelpers }): Promise<Response> {
  const user = await session(request, env);
  if (!user) return redirect("/login");
  for (const f of features(env)) {
    // The app decides which of its screens comes first (docs/adr/0017). Without its files, the feature's own page.
    if (f.userPage?.isHome && (await f.userPage.isHome(user.sub).catch(() => false))) return redirect(hasApp(env) ? "/app" : `/features/${f.name}`);
  }
  return connections(request, env);
}

// The connections the user registered, the features and the apps they allowed. Also the home page for users no feature claims.
export async function connections(request: Request, env: Env & { OAUTH_PROVIDER: OAuthHelpers }): Promise<Response> {
  const user = await session(request, env);
  if (!user) return redirect("/login");
  const services = await getServices(env);
  const credentials = await vaultFor(env, user.sub).list();
  const identity = Object.values(services).filter((config) => config.auth.type === "identity");
  const duplicated = new Set(credentials.filter((c, i) => credentials.findIndex((d) => d.service === c.service) !== i).map((c) => c.service));
  const rows = [...credentials.map((c) => connectionRow(c, services, duplicated.has(c.service))), ...identity.map(identityRow)];
  const grants = await listGrants(env, user.sub);
  const featureSection = await featureRows(env, user.sub);
  const localSection = await tunnelSection(env, user);
  return page(
    `Heddleway · ${organizationName(env)}`,
    html`${masthead(env, user)}
${notice(new URL(request.url), credentials, services)}
${grants.length === 0 && html`<div class="card start"><p><strong>はじめに、Claude にこのゲートウェイをつなぎます。</strong>コネクタの URL と、スキル(プラグイン)のダウンロードは「Claude につなぐ」にあります。</p><a class="button" href="/setup">Claude につなぐ</a></div>`}
<div class="section-head"><h1>つないだサービス</h1><a class="button" href="/connections/new">接続を追加</a></div>
<p>Claude が仕事で使うサービスの接続を、ここで管理します。パスワードやキーは暗号化して保管され、Claude には渡りません。</p>
${rows.length > 0
  ? html`<ul class="list">${rows}</ul>`
  : html`<p class="empty">つながっているサービスはまだありません。<a href="/connections/new">接続を追加</a>から始めてください。</p>`}
${localSection}
${featureSection}
<h2>アクセスを許可したアプリ</h2>
<p>Claude やトピック索引など、あなたがサインインして許可したアプリです。取り消すと、そのアプリはここでつないだサービスを使えなくなります。</p>
${grantRows(grants)}
<details class="account"><summary>アカウントの情報</summary><p>ユーザー ID: <code>${user.sub}</code></p><p>管理者を設定するときに使います。</p></details>`,
  );
}

export async function chooseService(request: Request, env: Env): Promise<Response> {
  const user = await session(request, env);
  if (!user) return redirect("/login");
  const directory = await getDirectory(env);
  const services = directory.services;
  const credentials = await vaultFor(env, user.sub).list();
  const groups = new Map<string, [string, ServiceConfig][]>();
  for (const entry of addable(directory)) {
    const provider = entry[1].provider ?? OTHER_PROVIDER;
    groups.set(provider, [...(groups.get(provider) ?? []), entry]);
  }
  const rank = (p: string) => (PROVIDER_ORDER.includes(p) ? PROVIDER_ORDER.indexOf(p) : p === OTHER_PROVIDER ? Infinity : PROVIDER_ORDER.length);
  const ordered = [...groups].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b, "ja"));
  const sections = ordered.map(([provider, entries]) => {
    const items = entries.map(([name, config]) => {
      const connected = credentials.some((c) => c.service === name);
      const search = [name, config.display_name, provider].join(" ").toLowerCase();
      return html`<li data-search="${search}"><a href="/connections/new/${name}">
<span class="row-main"><span class="row-title">${config.display_name}</span><span class="row-sub">${howToConnect(config)}${connected ? " · つないでいます" : ""}</span></span>
<span class="chevron" aria-hidden="true">›</span></a></li>`;
    });
    return html`<section class="group"><h2>${provider}</h2><ul class="list choices">${items}</ul></section>`;
  });
  return page(
    "接続を追加",
    html`${masthead(env, user)}
<a class="back" href="/connections">‹ つないだサービスに戻る</a>
<h1>接続を追加</h1>
<p>つなぐサービスを選んでください。1 つのサービスにつなげるアカウントは 1 つです。別の組織のアカウントは、その組織のゲートウェイでつなぎます。</p>
<label class="filter" hidden>サービスを絞り込む<input type="search" id="filter" autocomplete="off" placeholder="例: Gmail、freee"></label>
${sections.length > 0 ? sections : html`<p class="empty">追加できるサービスがありません。管理者に連絡してください。</p>`}
<p class="empty" id="no-match" hidden>一致するサービスがありません。</p>
<script src="/assets/app.js" defer></script>`,
  );
}

export async function connectForm(request: Request, env: Env, service: string): Promise<Response> {
  const user = await session(request, env);
  if (!user) return redirect("/login");
  const directory = await getDirectory(env);
  const services = directory.services;
  const entry = addable(directory).find(([name]) => name === service);
  if (!entry) return errorPage("サービスが見つかりません", `「${service}」はつなげるサービスの一覧にありません。`, 404, ["/connections/new", "サービスの選択に戻る"]);
  const [, config] = entry;
  const name = config.display_name ?? service;
  const existing = (await vaultFor(env, user.sub).list()).find((c) => c.service === service);
  if (existing) return alreadyConnectedPage(env, user, services, existing);
  const label = html`<input type="hidden" name="service" value="${service}">
<p class="hint">${organizationName(env)} のアカウントをつなぎます。別の組織のアカウントは、その組織のゲートウェイでつなぎます。</p>`;
  const auth = config.auth;
  const form =
    auth.type === "oauth2"
      ? html`<form method="post" action="/connect" class="card">
<p class="hint">${name} のサインイン画面に移ります。許可すると、ここに戻ってきます。</p>
${label}
<button>${name} にサインインしてつなぐ</button>
</form>`
      : auth.type === "headers"
        ? html`<form method="post" action="/credentials" class="card">
<p class="hint">${name} の管理画面で発行した値を入力します。</p>
${label}
${auth.headers.map((h) => html`<label>${h.label}<input type="password" name="h:${h.name.toLowerCase()}" required autocomplete="off"></label>`)}
<button>保存してつなぐ</button>
</form>`
        : auth.type === "basic"
          ? html`<form method="post" action="/credentials" class="card">
<p class="hint">${name} の管理画面で発行した値を入力します。</p>
${label}
${auth.username === undefined && html`<label>${auth.username_label ?? "ユーザー名"}<input type="text" name="h:username" required autocomplete="off"></label>`}
<label>${auth.password_label ?? "パスワード"}<input type="password" name="h:password" required autocomplete="off"></label>
<button>保存してつなぐ</button>
</form>`
          : false;
  return page(
    `${name} をつなぐ`,
    html`${masthead(env, user)}
<a class="back" href="/connections/new">‹ サービスの選択に戻る</a>
<h1>${name} をつなぐ</h1>
${form}`,
  );
}

// Shown instead of the form when the service is already connected: one account per service.
function alreadyConnectedPage(env: Env, user: Session, services: Services, credential: CredentialInfo): Response {
  const name = displayName(services, credential.service);
  const oauth = Object.hasOwn(services, credential.service) && services[credential.service].auth.type === "oauth2";
  const action = oauth
    ? html`<form method="post" action="/connect"><input type="hidden" name="service" value="${credential.service}"><input type="hidden" name="credential" value="${credential.id}"><button>つなぎ直す</button></form>`
    : html`<a class="button" href="/connections/${credential.id}/delete">削除する</a>`;
  return page(
    `${name} をつなぐ`,
    html`${masthead(env, user)}
<a class="back" href="/connections/new">‹ サービスの選択に戻る</a>
<h1>${name} はつないでいます</h1>
<div class="card">
<p>1 つのサービスにつなげるアカウントは 1 つです。${oauth ? "別のアカウントに替えるときは、つなぎ直して、そのアカウントで許可してください。" : "別のキーに替えるときは、いまの接続を削除してから追加してください。"}</p>
<p>別の組織のアカウントは、その組織のゲートウェイでつなぎます。</p>
<div class="actions">${action}<a class="button quiet" href="/connections">つないだサービスに戻る</a></div>
</div>`,
  );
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

export async function addCredential(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request, env)) return new Response("forbidden", { status: 403 });
  const user = await session(request, env);
  if (!user) return redirect("/login");
  const form = await request.formData();
  const secrets: Record<string, string> = {};
  for (const [key, value] of form) {
    if (key.startsWith("h:") && typeof value === "string") secrets[key.slice(2)] = value;
  }
  const service = String(form.get("service") ?? "");
  const result = await storeCredential(env, user.sub, service, secrets);
  if ("connected" in result) return redirect(`/connections/new/${service}`);
  if ("message" in result) return errorPage("保存できませんでした", result.message, 400, [`/connections/new/${service}`, "入力に戻る"]);
  return redirect(`/connections?added=${result.id}`);
}

export async function confirmDelete(request: Request, env: Env, id: string): Promise<Response> {
  const user = await session(request, env);
  if (!user) return redirect("/login");
  const credential = await vaultFor(env, user.sub).get(id);
  if (!credential) return redirect("/connections");
  const services = await getServices(env);
  return page(
    "接続の削除",
    html`${masthead(env, user)}
<a class="back" href="/connections">‹ つないだサービスに戻る</a>
<h1>「${credential.label}」を削除しますか?</h1>
<form method="post" action="/credentials/${credential.id}/delete" class="card">
<p>${displayName(services, credential.service)} の接続です。削除すると、Claude からこの接続を使えなくなります。使うときは、もう一度つなぎ直してください。</p>
<div class="actions"><button class="danger">削除する</button><a class="button quiet" href="/connections">やめる</a></div>
</form>`,
  );
}

export async function deleteCredential(request: Request, env: Env, id: string): Promise<Response> {
  if (!sameOrigin(request, env)) return new Response("forbidden", { status: 403 });
  const user = await session(request, env);
  if (!user) return redirect("/login");
  await vaultFor(env, user.sub).remove(id);
  return redirect("/connections?deleted=1");
}

function errorPage(title: string, message: string, status: number, [href, text] = ["/", "つないだサービスに戻る"]): Response {
  return page(title, html`<div class="card"><h1>${title}</h1><p>${message}</p><p><a href="${href}">${text}</a></p></div>`, undefined, status);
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

export async function connectStart(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request, env)) return new Response("forbidden", { status: 403 });
  const user = await session(request, env);
  if (!user) return redirect("/login");
  const form = await request.formData();
  const service = String(form.get("service") ?? "");
  const begun = await beginConnect(env, user.sub, service, String(form.get("credential") ?? "") || undefined);
  if ("connected" in begun) return redirect(`/connections/new/${service}`);
  if ("message" in begun) return errorPage("接続できませんでした", begun.message, begun.status);
  return redirect(begun.location, new Headers({ "set-cookie": begun.cookie }));
}

// Why connecting did not finish. The app has its own words for each (web/src/features/settings/).
const CONNECT_ERRORS = {
  expired: { status: 400, text: () => "有効期限が切れたか、別のタブで操作した可能性があります。もう一度接続してください。" },
  denied: { status: 400, text: (name: string) => `${name} で許可されませんでした。接続するには、もう一度操作して許可してください。` },
  unconfigured: { status: 500, text: (name: string) => `${name} の設定が変更されました。管理者に連絡してください。` },
  connected: { status: 409, text: (name: string) => `${name} は接続済みです。1 つのサービスに接続できるアカウントは 1 つです。` },
  gone: { status: 400, text: () => "再接続する接続が見つかりません。新しく追加してください。" },
  failed: { status: 502, text: (name: string) => `${name} との接続を完了できませんでした。時間をおいて再度操作し、解決しない場合は管理者に連絡してください。` },
} as const;
export type ConnectError = keyof typeof CONNECT_ERRORS;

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
    if (hasApp(env)) return redirect(`/app/connections?${new URLSearchParams({ error: code, ...(pending ? { service: pending.service } : {}) })}`, headers);
    const { status, text } = CONNECT_ERRORS[code];
    return errorPage("接続できませんでした", text(config?.display_name ?? pending?.service ?? ""), status);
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
    return redirect(hasApp(env) ? `/app/connections?${done}=${pending.service}` : `/connections?${done}=${result.id}`, headers);
  } catch (error) {
    if (!(error instanceof UpstreamOAuthError)) throw error;
    console.warn(JSON.stringify({ type: "connect_failed", service: pending.service, reason: error.message }));
    return fail("failed");
  }
}
