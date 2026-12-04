import { consentCode } from "../feature-port";
import { feature, features, type Feature } from "../features";
import { vaultFor } from "../vault";
import { masthead } from "./connections";
import { html, Html } from "./html";
import { page } from "./layout";
import { redirect, sameOrigin, session } from "./session";

// Turning a feature of this Worker on and off (src/features.ts). A feature reads the user's
// connections only after the user turns it on here, signed in as themselves, and it stops
// the moment they turn it off. This page replaces the OAuth consent a separate app needed.

const STATE = /^[A-Za-z0-9_-]{16,128}$/;

function back(f: Feature, params: Record<string, string>): string {
  return `/${f.name}${f.consentCallbackPath}?${new URLSearchParams(params)}`;
}

export async function consentPage(request: Request, env: Env, name: string): Promise<Response> {
  const f = feature(env, name);
  if (!f) return new Response("not found", { status: 404 });
  const url = new URL(request.url);
  const user = await session(request, env);
  if (!user) return redirect(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
  const state = url.searchParams.get("state") ?? "";
  if (!STATE.test(state)) return new Response("bad request", { status: 400 });
  return page(
    `${f.displayName}を有効にする`,
    html`${masthead(env, user)}
<h1>${f.displayName}を有効にしますか?</h1>
<form method="post" action="/features/${f.name}/consent" class="card">
<input type="hidden" name="state" value="${state}">
<p>${f.consentText}</p>
<p class="hint">あとから「つないだサービス」の画面でいつでも無効にできます。</p>
<div class="actions"><button name="decision" value="allow">有効にする</button><button class="quiet" name="decision" value="deny">やめる</button></div>
</form>`,
  );
}

export async function consentSubmit(request: Request, env: Env, name: string): Promise<Response> {
  if (!sameOrigin(request, env)) return new Response("forbidden", { status: 403 });
  const f = feature(env, name);
  if (!f) return new Response("not found", { status: 404 });
  const user = await session(request, env);
  if (!user) return redirect("/login");
  const form = await request.formData();
  const state = String(form.get("state") ?? "");
  if (!STATE.test(state)) return new Response("bad request", { status: 400 });
  if (form.get("decision") !== "allow") return redirect(back(f, { state, error: "access_denied" }));
  await vaultFor(env, user.sub).setConsent(f.name, true, f.formerNames);
  console.log(JSON.stringify({ type: "feature_enabled", user: user.sub, feature: f.name }));
  return redirect(back(f, { state, code: await consentCode(env, f.name, user.sub) }));
}

export async function disableFeature(request: Request, env: Env, name: string): Promise<Response> {
  if (!sameOrigin(request, env)) return new Response("forbidden", { status: 403 });
  const f = feature(env, name);
  if (!f) return new Response("not found", { status: 404 });
  const user = await session(request, env);
  if (!user) return redirect("/login");
  await vaultFor(env, user.sub).setConsent(f.name, false, f.formerNames);
  console.log(JSON.stringify({ type: "feature_disabled", user: user.sub, feature: f.name }));
  return redirect("/connections?disabled=1");
}

// A feature's page for the signed-in user (Feature.userPage). The feature renders the body for
// the user the session names; turning the feature off does not hide it, since it reads only
// what the feature already holds (it calls no upstream), and the user may want to see it first.
// The path under the root (`sub`, '' for the root) is the feature's to interpret.
export async function userPage(request: Request, env: Env, name: string, sub: string, ctx: ExecutionContext): Promise<Response> {
  const f = feature(env, name);
  if (!f?.userPage) return new Response("not found", { status: 404 });
  // A link or bookmark under a former name (docs/adr/0009) moves to the current one.
  if (name !== f.name) {
    const url = new URL(request.url);
    return new Response(null, { status: 301, headers: { location: `/features/${f.name}${sub ? `/${sub}` : ""}${url.search}` } });
  }
  const user = await session(request, env);
  if (!user) return redirect(`/login?next=${encodeURIComponent(new URL(request.url).pathname)}`);
  // 同意の確かめ（Durable Object）と本文の材料（D1）は別々に待たずに並べる
  const [on, result] = await Promise.all([
    vaultFor(env, user.sub).consented(f.name, f.formerNames),
    f.userPage.render(user.sub, { path: sub, base: `/features/${f.name}` }, ctx),
  ]);
  if (!result) return new Response("not found", { status: 404 });
  return page(
    result.title === f.displayName ? f.displayName : `${result.title} - ${f.displayName}`,
    html`${masthead(env, user)}
${!on && html`<p class="notice" role="status">${f.displayName}は無効になっています。新しいやりとりは取り込まれません。エージェント(Claude など)に頼んでつなぐと、有効にする画面に案内されます。</p>`}
${new Html(result.body)}`,
  );
}

// A form posted from a feature's page (Feature.userPage.action). Same origin only, then the feature
// does the signed-in user's own operation and names the page to go back to (303, so a reload does not post again).
export async function userPageAction(request: Request, env: Env, name: string, sub: string, ctx: ExecutionContext): Promise<Response> {
  const f = feature(env, name);
  if (!f?.userPage?.action || name !== f.name) return new Response("not found", { status: 404 });
  if (!sameOrigin(request, env)) return new Response("forbidden", { status: 403 });
  // A form the page posts in place (pwa.js, docs/adr/0014) asks for JSON: the outcome, not the next page.
  const inPlace = (request.headers.get("accept") ?? "").includes("application/json");
  const user = await session(request, env);
  if (!user) return inPlace ? Response.json({ error: "signed_out" }, { status: 401 }) : redirect("/login");
  const base = `/features/${f.name}`;
  const result = await f.userPage.action(user.sub, { path: sub, base, form: await request.formData() }, ctx);
  if (!result) return new Response("not found", { status: 404 });
  // Only back to this feature's own pages.
  const location = result.location.startsWith(`${base}/`) || result.location === base || result.location.startsWith(`${base}?`) ? result.location : base;
  if (inPlace) return Response.json({ location }, { headers: { "cache-control": "no-store" } });
  return new Response(null, { status: 303, headers: { location } });
}

// The features section on the home page, or nothing when the deployment has none.
export async function featureRows(env: Env, userId: string): Promise<Html | false> {
  const own = features(env);
  if (own.length === 0) return false;
  const vault = vaultFor(env, userId);
  const rows = await Promise.all(
    own.map(async (f) => {
      const on = await vault.consented(f.name, f.formerNames);
      return html`<li>
<div class="row-main"><p class="row-title">${f.displayName}</p><p class="row-sub">${f.consentText}</p>${f.userPage && html`<p class="row-sub"><a href="/features/${f.name}">${f.userPage.linkText}</a></p>`}</div>
<div class="row-actions">${on
        ? html`<span class="badge">有効</span><form method="post" action="/features/${f.name}/disable"><button class="quiet">無効にする</button></form>`
        : html`<span class="badge">無効</span><span class="hint">Claude から使い始めると、ここで有効にするよう案内されます</span>`}</div>
</li>`;
    }),
  );
  return html`<h2>このゲートウェイの機能</h2>
<p>有効にした機能だけが、あなたの接続を読みます。書き込みはしません。</p>
<ul class="list">${rows}</ul>`;
}
