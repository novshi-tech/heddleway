import { consentCode } from "../feature-port";
import { feature, type Feature } from "../features";
import { vaultFor } from "../vault";
import { html } from "./html";
import { masthead, page } from "./layout";
import { redirect, sameOrigin, session } from "./session";

// Turning a feature of this Worker on (src/features.ts). A feature reads the user's
// connections only after the user turns it on here, signed in as themselves, and it stops
// the moment they turn it off (in the app). This page replaces the OAuth consent a separate app needed.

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
    html`${masthead(env)}
<h1>${f.displayName}を有効にしますか?</h1>
<form method="post" action="/features/${f.name}/consent" class="card">
<input type="hidden" name="state" value="${state}">
<p>${f.consentText}</p>
<p class="hint">「接続・連携」の画面でいつでも無効にできます。</p>
<div class="actions"><button name="decision" value="allow">有効にする</button><button class="quiet" name="decision" value="deny">キャンセル</button></div>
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
