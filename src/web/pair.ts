import { organizationName } from "../config";
import { registryFor } from "../registry";
import {
  callableServices,
  callbackAllowed,
  hashCode,
  nameInUse,
  OWNER_PAIR_PATH,
  pairingAllowed,
  POLL_TTL_MS,
  validName,
  type Pairing,
  type TunnelService,
} from "../tunnel";
import { connectionFor } from "../tunnel-connection";
import { Html, html } from "./html";
import { masthead, page } from "./layout";
import { redirect, sameOrigin, session, type Session } from "./session";

// Approving a local service's pairing (docs/adr/0003, decision 3): entering the code it shows, and
// approving it as one's own. The app lists and removes what is paired (settings-api.ts, admin-api.ts).

const at = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

// Checkboxes for the services a local service may call back as its owner; none checked at first.
async function callbackFieldset(env: Env, owner: string, chosen: string[]): Promise<Html | false> {
  if (!callbackAllowed(env)) return false;
  const callable = await callableServices(env, owner);
  return html`<fieldset><legend>呼び出しを許可するサービス</legend>
<p class="hint">選択したサービスに限り、このローカルサービスからあなたのアカウントでの呼び出しを許可します。不要な場合は選択しません。鍵はローカルサービスのプロセスだけが保持し、エージェントには開示しないでください。</p>
${callable.length > 0
  ? callable.map((c) => html`<label class="choice"><input type="checkbox" name="callback" value="${c.service}"${chosen.includes(c.service) ? new Html(" checked") : ""}> ${c.displayName} <code>${c.service}</code></label>`)
  : html`<p class="hint">選択できるサービスがありません。</p>`}
</fieldset>`;
}

function codeForm(env: Env, code = "", error?: string, status = 200): Response {
  return page(
    "ローカルサービスのペアリング",
    html`${masthead(env)}
<a class="back" href="/app/connections">‹ 接続・連携</a>
<h1>ローカルサービスのペアリング</h1>
${error && html`<p class="error" role="alert">${error}</p>`}
<form method="get" action="${OWNER_PAIR_PATH}" class="card">
<p>ローカルサービスが表示したコード(<code>XXXX-XXXX</code>)を入力してください。コードの有効期限は 5 分で、1 回だけ使用できます。</p>
<label>ペアリングコード<input type="text" name="code" value="${code}" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>
<div class="actions"><button>次へ</button></div>
</form>`,
    undefined,
    status,
  );
}

// The owner's service of this name, which approving would replace (pairing again after a
// restart in strict mode, a new machine, a lost key).
async function ownedByName(env: Env, owner: string, name: string): Promise<TunnelService | undefined> {
  return (await registryFor(env).listTunnel()).find((s) => s.owner === owner && s.name === name);
}

async function confirmPage(env: Env, user: Session, code: string, pairing: Pairing, name: string, error?: string, status = 200, chosen?: string[]): Promise<Response> {
  const existing = await ownedByName(env, user.sub, name);
  // Replacing starts with nothing chosen, like a new pairing: the code may come from someone
  // else, and the owner picks again what the new key may call.
  const fieldset = await callbackFieldset(env, user.sub, chosen ?? []);
  return page(
    "ローカルサービスのペアリング",
    html`${masthead(env)}
<a class="back" href="${OWNER_PAIR_PATH}">‹ コードの入力に戻る</a>
<h1>このサービスを、あなたのローカルサービスとして登録しますか?</h1>
${error && html`<p class="error" role="alert">${error}</p>`}
<form method="post" action="${OWNER_PAIR_PATH}" class="card">
<input type="hidden" name="code" value="${code}">
${pairing.description && html`<p class="hint">サービスからの説明(サービスが送信した内容です):</p><p>${pairing.description}</p>`}
<p class="hint">鍵の指紋: <code>${pairing.thumbprint}</code>。サービスが表示した指紋と一致することを確認してください。</p>
${pairing.mode === "strict" && html`<p class="hint">厳格モードです。サービスは鍵をディスクに保存しません。再起動後や長時間の切断後は、再度ペアリングします。</p>`}
<label>サービス名(API のパス <code>/api/&lt;サービス名&gt;/</code> に使用します)<input type="text" name="name" value="${name}" pattern="[a-z0-9][a-z0-9\\-]*" maxlength="40" required></label>
<p>承認すると、${organizationName(env)} のゲートウェイを経由して、エージェントからこのサービスの API を呼び出せるようになります。呼び出せるのはあなただけです。${fieldset ? "このサービスからは、次で選択したサービスだけを、あなたのアカウントで呼び出せます。" : "このサービスから、あなたの接続サービスを利用することはできません。"}</p>
${fieldset}
${existing && html`<fieldset><p>あなたのローカルサービス「${existing.name}」(${at.format(existing.createdAt)}にペアリング)は登録済みです。承認すると、このサービスで置き換えます。以前の鍵は無効になり、現在の接続は切断されます。接続の ID は変わりません。</p>
<p class="hint">現在の鍵の指紋: <code>${existing.thumbprint}</code><br>新しい鍵の指紋: <code>${pairing.thumbprint}</code></p>
<label class="choice"><input type="checkbox" name="replace" value="${existing.id}"> 「${existing.name}」を置き換える(自分で再インストールした場合など)</label></fieldset>`}
<p class="hint">自分で起動したサービスのコードだけを承認してください。心当たりのないコードは拒否してください。</p>
<div class="actions"><button name="decision" value="approve">承認</button><button class="quiet" name="decision" value="deny">拒否</button></div>
</form>`,
    undefined,
    status,
  );
}

function closedPage(env: Env): Response {
  return page(
    "ローカルサービスのペアリング",
    html`${masthead(env)}<div class="card"><h1>ペアリングできません</h1><p>管理者がローカルサービスのペアリングを停止しています。</p><p><a href="/app/connections">接続・連携に戻る</a></p></div>`,
    undefined,
    403,
  );
}

// GET /pair[?code=...]
export async function pairPage(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const user = await session(request, env);
  if (!user) return redirect(`/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`);
  if (!pairingAllowed(env)) return closedPage(env);
  const code = (url.searchParams.get("code") ?? "").trim();
  if (!code) return codeForm(env);
  const pairing = await registryFor(env).getPairing(await hashCode(code));
  if (!pairing) return codeForm(env, code, "コードが無効か、有効期限が切れています。ローカルサービスで再度ペアリングを開始してください。", 404);
  return confirmPage(env, user, code, pairing, pairing.name);
}

// POST /pair: approve or deny the code.
export async function pairSubmit(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request, env)) return new Response("forbidden", { status: 403 });
  const user = await session(request, env);
  if (!user) return redirect("/login");
  if (!pairingAllowed(env)) return closedPage(env);
  const form = await request.formData();
  const code = String(form.get("code") ?? "").trim();
  const codeHash = await hashCode(code);
  const registry = registryFor(env);
  const pairing = await registry.getPairing(codeHash);
  if (!pairing) return codeForm(env, code, "コードが無効か、有効期限が切れています。ローカルサービスで再度ペアリングを開始してください。", 404);

  if (form.get("decision") !== "approve") {
    await registry.decidePairing(codeHash, "deny", POLL_TTL_MS);
    console.log(JSON.stringify({ type: "tunnel_pairing_denied", user: user.sub }));
    return redirect("/app/connections?pairing=denied");
  }
  const name = String(form.get("name") ?? "").trim();
  const wanted = form.getAll("callback").map(String);
  if (!validName(name)) return confirmPage(env, user, code, pairing, name, "サービス名は、英小文字・数字・ハイフンで 40 文字以内にしてください。", 400, wanted);
  if (await nameInUse(env, name)) return confirmPage(env, user, code, pairing, name, `「${name}」はゲートウェイのサービスで使用している名前です。別の名前を指定してください。`, 409, wanted);
  const callable = new Set(callbackAllowed(env) ? (await callableServices(env, user.sub)).map((c) => c.service) : []);
  const callback = [...new Set(wanted)].filter((w) => callable.has(w)).sort();
  // Replacing the owner's service of the same name takes an explicit tick.
  const existing = await ownedByName(env, user.sub, name);
  const replaces = String(form.get("replace") ?? "") || undefined;
  if (existing && replaces !== existing.id) return confirmPage(env, user, code, pairing, name, `「${name}」は登録済みです。置き換える場合はチェックボックスを選択し、別のサービスの場合は別の名前を指定してください。`, 409, wanted);
  const decision: TunnelService = {
    id: crypto.randomUUID(),
    name,
    owner: user.sub,
    ownerName: user.name,
    publicKey: pairing.publicKey,
    thumbprint: pairing.thumbprint,
    ...(pairing.description ? { pairingDescription: pairing.description } : {}),
    callback,
    mode: pairing.mode ?? "standard",
    createdAt: Date.now(),
  };
  const result = await registry.decidePairing(codeHash, decision, POLL_TTL_MS, replaces);
  if (result.status === "name_taken") return confirmPage(env, user, code, pairing, name, `「${name}」は登録済みです。再度操作してください。`, 409, wanted);
  if (result.status !== "ok" || !result.service) return codeForm(env, code, "コードの有効期限が切れました。ローカルサービスで再度ペアリングを開始してください。", 404);
  const service = result.service;
  // The old key's connection and resume tokens go; the registration already names the new key,
  // so the old one is refused even before this.
  if (result.replaced) await connectionFor(env, service.id).reset(service.thumbprint);
  console.log(JSON.stringify({ type: "tunnel_paired", user: user.sub, service: service.id, name, ...(result.replaced ? { replaced: true } : {}) }));
  return redirect("/app/connections?pairing=done");
}
