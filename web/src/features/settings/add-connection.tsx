import { Check as CheckIcon, ChevronRight } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogActions, DialogBody, DialogBox, DialogTop } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { addConnection, type Available, type Connections, signInTo } from "./api";

/** Choosing a service, then signing in at it or typing its key. */
export function AddConnection({ data, service, onChoose, onAdded }: { data: Connections; service: string; onChoose: (service: string) => void; onAdded: (name: string) => void }) {
  const chosen = data.available.find((s) => s.service === service);
  const connected = (name: string) => data.connections.some((c) => c.service === name);
  return (
    <DialogBox>
      <DialogTop title={chosen ? `${chosen.name} の接続` : "サービスの追加"} />
      <DialogBody>
        {chosen ? (
          <Form key={chosen.service} service={chosen} connected={connected(chosen.service)} onBack={() => onChoose("")} onAdded={() => onAdded(chosen.name)} />
        ) : (
          <>
            {service !== "" && <p className="mb-2 text-danger">「{service}」は追加できるサービスにありません。</p>}
            <Choice available={data.available} connected={connected} onChoose={onChoose} />
          </>
        )}
      </DialogBody>
    </DialogBox>
  );
}

function Choice({ available, connected, onChoose }: { available: Available[]; connected: (service: string) => boolean; onChoose: (service: string) => void }) {
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const found = available.filter((s) => [s.name, s.service, s.provider].some((n) => n.toLowerCase().includes(q)));
  const providers = [...new Set(found.map((s) => s.provider))];
  if (available.length === 0) return <p className="text-muted">追加できるサービスはありません。管理者に連絡してください。</p>;
  return (
    <>
      <Input type="search" aria-label="サービスを検索" placeholder="サービスを検索" value={text} onChange={(e) => setText(e.target.value)} className="w-full" />
      {found.length === 0 && <p className="mt-3 text-muted">該当するサービスはありません。</p>}
      {providers.map((provider) => (
        <section key={provider} aria-label={provider} className="mt-3">
          <h3 className="mb-1 text-xs font-bold text-muted">{provider}</h3>
          <ul className="overflow-hidden rounded-lg border">
            {found
              .filter((s) => s.provider === provider)
              .map((s) => (
                <li key={s.service} className="not-first:border-t">
                  <button type="button" disabled={connected(s.service)} onClick={() => onChoose(s.service)} className="flex min-h-11 w-full items-center gap-2 px-3 text-left enabled:cursor-pointer enabled:hover:bg-selected disabled:text-muted md:min-h-8">
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    {connected(s.service) ? (
                      <span className="flex flex-none items-center gap-1 text-xs">
                        <CheckIcon aria-hidden size={13} />
                        接続済み
                      </span>
                    ) : (
                      <ChevronRight aria-hidden size={15} className="flex-none text-muted" />
                    )}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Form({ service: s, connected, onBack, onAdded }: { service: Available; connected: boolean; onBack: () => void; onAdded: () => void }) {
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (s.signIn) return void run(() => signInTo(s.service));
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value)]));
    void run(() => addConnection(s.service, values), onAdded);
  };
  if (connected) {
    return (
      <>
        <p>{s.name} は接続済みです。1 つのサービスに接続できるアカウントは 1 つです。</p>
        <DialogActions>
          <Button onClick={onBack}>サービスの選択に戻る</Button>
        </DialogActions>
      </>
    );
  }
  return (
    <form onSubmit={submit}>
      <p>{s.signIn ? `${s.name} のサインイン画面に移動します。許可すると、この画面に戻ります。` : `${s.name} で発行した認証情報を入力してください。暗号化して保存し、エージェントには開示しません。`}</p>
      {s.fields.map((f) => (
        <label key={f.name} className="mt-3 block">
          <span className="mb-1 block text-xs font-bold">{f.label}</span>
          <Input name={f.name} type={f.secret ? "password" : "text"} required autoComplete="off" autoCapitalize="none" spellCheck={false} className="w-full" />
        </label>
      ))}
      {error && (
        <p role="alert" className="mt-2 text-danger">
          {error}
        </p>
      )}
      <DialogActions>
        <Button disabled={busy} onClick={onBack}>
          戻る
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "接続しています…" : s.signIn ? "サインイン" : "接続"}
        </Button>
      </DialogActions>
    </form>
  );
}
