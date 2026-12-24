import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { CopyText } from "@/components/copy-text";
import { Button } from "@/components/ui/button";
import { ErrorText, Field, Input, Select } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { type Auth, type Config, type HeaderField, saveService, type Service } from "./api";

const TYPES: Record<Auth["type"], string> = { headers: "API キー", basic: "Basic 認証", oauth2: "OAuth 2.0", client_credentials: "OAuth 2.0 (サーバー間)" };
const NEW_HEADER: HeaderField = { name: "", label: "" };

/** Every value of the form as text, for all kinds of sign-in, so that changing the kind keeps what was typed. */
function valuesOf(config: Config | undefined, clientId: string) {
  const auth = config?.auth;
  const oauth = auth?.type === "oauth2" ? auth : undefined;
  const basic = auth?.type === "basic" ? auth : undefined;
  return {
    display_name: config?.display_name ?? "",
    provider: config?.provider ?? "",
    base_url: config?.base_url ?? "",
    username: basic?.username ?? "",
    username_label: basic?.username_label ?? "",
    password_label: basic?.password_label ?? "",
    authorization_url: oauth?.authorization_url ?? "",
    token_url: auth && "token_url" in auth ? auth.token_url : "",
    scope: auth && "scope" in auth ? (auth.scope ?? "") : "",
    params: Object.entries(oauth?.authorize_params ?? {})
      .map(([name, value]) => `${name}=${value}`)
      .join("\n"),
    clientId,
    clientSecret: "",
  };
}

/** `NAME=value` on each line. null when a line is not. */
function paramsOf(text: string): Record<string, string> | null {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.some((l) => l.indexOf("=") <= 0)) return null;
  return Object.fromEntries(lines.map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
}

/** Adds a service, or changes one that an admin added here. */
export function ServiceForm({ service, callbackUrl, onSaved, onClose, onDelete }: { service?: Service; callbackUrl: string; onSaved: (name: string) => void; onClose: () => void; onDelete?: () => void }) {
  const config = service?.entered?.config;
  const [id, setId] = useState("");
  const [v, setValues] = useState(() => valuesOf(config, service?.entered?.clientId ?? ""));
  const [type, setType] = useState<Auth["type"]>(config?.auth.type ?? "headers");
  const [headers, setHeaders] = useState<HeaderField[]>(config?.auth.type === "headers" ? config.auth.headers : [NEW_HEADER]);
  const [basicClient, setBasicClient] = useState(config?.auth.type === "oauth2" && config.auth.client_auth === "basic");
  const { busy, error, run } = useAction();
  const oauth = type === "oauth2" || type === "client_credentials";
  const params = paramsOf(v.params);

  const auth = (): Auth => {
    if (type === "headers") return { type, headers };
    if (type === "basic") return { type, username: v.username, username_label: v.username_label, password_label: v.password_label };
    if (type === "client_credentials") return { type, token_url: v.token_url, scope: v.scope };
    return { type, authorization_url: v.authorization_url, token_url: v.token_url, scope: v.scope, authorize_params: params ?? {}, client_auth: basicClient ? "basic" : "post" };
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (type === "oauth2" && !params) return;
    const entry = { config: { display_name: v.display_name, provider: v.provider, base_url: v.base_url, auth: auth() }, clientId: oauth ? v.clientId : "", clientSecret: oauth ? v.clientSecret : "" };
    void run(
      () => saveService(entry, service ? { path: service.service } : { add: id }),
      () => onSaved(v.display_name.trim() || (service?.service ?? id)),
    );
  };
  const text = (name: keyof ReturnType<typeof valuesOf>, props: { required?: boolean; placeholder?: string; type?: string } = {}) => (
    <Input {...props} value={v[name]} onChange={(e) => setValues({ ...v, [name]: e.target.value })} autoComplete="off" autoCapitalize="none" spellCheck={false} className="w-full" />
  );
  const setHeader = (i: number, change: Partial<HeaderField>) => setHeaders(headers.map((h, x) => (x === i ? { ...h, ...change } : h)));

  return (
    <form onSubmit={submit}>
      <Field label="名称">{text("display_name", { required: true })}</Field>
      {service ? (
        <p className="mt-3">
          <span className="block text-xs font-bold">識別子</span>
          <code>{service.service}</code>
        </p>
      ) : (
        <Field label="識別子" note="API のパス(/api/識別子/)に使用します。英小文字・数字・ハイフンを使用できます。追加後は変更できません。">
          <Input value={id} onChange={(e) => setId(e.target.value)} required pattern="[a-z0-9][a-z0-9\-]*" title="英小文字・数字・ハイフン" autoComplete="off" autoCapitalize="none" spellCheck={false} className="w-full" />
        </Field>
      )}
      <Field label="提供元" note="追加画面での分類に使用します。">
        {text("provider", { placeholder: "その他" })}
      </Field>
      <Field label="ベース URL" note={service && "ホストを変更すると、既存の接続を利用できなくなります。"}>
        {text("base_url", { required: true, placeholder: "https://api.example.com" })}
      </Field>
      <Field label="認証方式">
        <Select value={type} onChange={(e) => setType(e.target.value as Auth["type"])} className="w-full">
          {Object.entries(TYPES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </Field>

      {type === "headers" && (
        <fieldset className="mt-3">
          <legend className="text-xs font-bold">ヘッダー</legend>
          <p className="mt-1 text-xs text-muted">ユーザーが入力した値を、指定したヘッダーで送信します。{service && "ヘッダー名を変更すると、既存の接続を利用できなくなります。"}</p>
          {headers.map((h, i) => (
            <div key={i} className="mt-2 grid grid-cols-[1fr_1fr_auto] gap-1.5 rounded-lg border p-2">
              <Input aria-label={`ヘッダー名 ${i + 1}`} placeholder="ヘッダー名" value={h.name} onChange={(e) => setHeader(i, { name: e.target.value })} required autoComplete="off" autoCapitalize="none" spellCheck={false} />
              <Input aria-label={`入力欄の表示名 ${i + 1}`} placeholder="入力欄の表示名" value={h.label} onChange={(e) => setHeader(i, { label: e.target.value })} autoComplete="off" />
              <button type="button" aria-label={`ヘッダー ${i + 1} を削除`} disabled={headers.length === 1} onClick={() => setHeaders(headers.filter((_, x) => x !== i))} className="grid size-11 cursor-pointer place-items-center rounded-md text-muted hover:bg-surface disabled:invisible md:size-7">
                <Trash2 aria-hidden size={15} />
              </button>
              <Input aria-label={`接頭辞 ${i + 1}`} placeholder="接頭辞(例: Bearer )" value={h.prefix ?? ""} onChange={(e) => setHeader(i, { prefix: e.target.value })} autoComplete="off" autoCapitalize="none" spellCheck={false} className="col-span-2" />
            </div>
          ))}
          <Button className="mt-2" onClick={() => setHeaders([...headers, NEW_HEADER])}>
            <Plus aria-hidden size={14} />
            ヘッダーを追加
          </Button>
        </fieldset>
      )}
      {type === "basic" && (
        <>
          <Field label="固定のユーザー名" note="指定すると、ユーザーはパスワードだけを入力します。">
            {text("username", { placeholder: "x-access-token" })}
          </Field>
          {!v.username && <Field label="ユーザー名の表示名">{text("username_label", { placeholder: "ユーザー名" })}</Field>}
          <Field label="パスワードの表示名">{text("password_label", { placeholder: "パスワード" })}</Field>
        </>
      )}
      {type === "client_credentials" && <p className="mt-3 text-xs text-muted">ゲートウェイ自身の権限で接続します。バックグラウンドの処理だけが使用し、ユーザーの画面には表示しません。</p>}
      {type === "oauth2" && (
        <>
          <div className="mt-3">
            <CopyText label="リダイレクト URI(連携先のアプリに登録)" text={callbackUrl} />
          </div>
          <Field label="認可 URL">{text("authorization_url", { required: true })}</Field>
        </>
      )}
      {oauth && (
        <>
          <Field label="トークン URL" note={service && "変更すると、既存の接続を利用できなくなります。"}>
            {text("token_url", { required: true })}
          </Field>
          <Field label="スコープ" note="複数の場合は空白で区切ります。">
            {text("scope")}
          </Field>
        </>
      )}
      {type === "oauth2" && (
        <>
          <Field label="認可の追加パラメータ" note={params ? "1 行に 1 つ、「名前=値」の形式で入力します。" : <span className="text-danger">「名前=値」の形式で入力してください。</span>}>
            <textarea rows={2} value={v.params} onChange={(e) => setValues({ ...v, params: e.target.value })} spellCheck={false} className="block w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-base md:px-2 md:py-1 md:text-xs" />
          </Field>
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 md:min-h-7">
            <input type="checkbox" className="size-4 flex-none accent-primary md:size-3.5" checked={basicClient} onChange={(e) => setBasicClient(e.target.checked)} />
            クライアント認証に Basic 認証を使用
          </label>
        </>
      )}
      {oauth && (
        <>
          <Field label="クライアント ID" note={service && "変更すると、既存の接続を利用できなくなります。"}>
            {text("clientId", { required: true })}
          </Field>
          <Field label="クライアントシークレット" note={service?.entered?.clientId && "変更しない場合は空欄にします。"}>
            {text("clientSecret", { type: "password", required: !service?.entered?.clientId })}
          </Field>
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <div className="mt-4 flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {service ? "保存" : "追加"}
        </Button>
        <Button disabled={busy} onClick={onClose}>
          キャンセル
        </Button>
        {onDelete && (
          <Button variant="danger" className="ml-auto" disabled={busy} onClick={onDelete}>
            削除
          </Button>
        )}
      </div>
    </form>
  );
}
