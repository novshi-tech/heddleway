import { type FormEvent } from "react";
import { CopyText } from "@/components/copy-text";
import { Button } from "@/components/ui/button";
import { DialogActions } from "@/components/ui/dialog";
import { ErrorText, Field, Input } from "@/components/ui/field";
import { useAction } from "@/lib/use-action";
import { type Client, saveClient } from "./api";

const secretName = (client: string) => `OAUTH_${client.toUpperCase().replace(/-/g, "_")}_CLIENT_ID / _CLIENT_SECRET`;

/** The OAuth client that built-in services and those of the settings file share. */
export function ClientForm({ client, users, callbackUrl, onSaved, onDelete }: { client: Client; users: string[]; callbackUrl: string; onSaved: () => void; onDelete: () => void }) {
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(() => saveClient(client.name, String(data.get("id")).trim(), String(data.get("secret")).trim()), onSaved);
  };
  return (
    <section aria-label="OAuth クライアント" className="mt-5 border-t pt-3">
      <h3 className="font-bold">OAuth クライアント</h3>
      {users.length > 1 && <p className="mt-1 text-muted">次のサービスで共通です: {users.join("、")}</p>}
      {client.state === "secret" ? (
        <p className="mt-2">
          デプロイのシークレット <code className="break-all">{secretName(client.name)}</code> を使用しています。画面で設定するには、シークレットを削除します。
        </p>
      ) : (
        <form onSubmit={submit}>
          <div className="mt-2">
            <CopyText label="リダイレクト URI(連携先のアプリに登録)" text={callbackUrl} />
          </div>
          <Field label="クライアント ID" note={client.state === "admin" && "変更すると、既存の接続を利用できなくなります。"}>
            <Input name="id" defaultValue={client.id} required autoComplete="off" spellCheck={false} className="w-full" />
          </Field>
          <Field label="クライアントシークレット" note={client.state === "admin" && "変更しない場合は空欄にします。"}>
            <Input name="secret" type="password" required={client.state === "unset"} autoComplete="off" className="w-full" />
          </Field>
          <ErrorText>{error}</ErrorText>
          <DialogActions>
            {client.state === "admin" && (
              <Button variant="danger" disabled={busy} onClick={onDelete}>
                削除
              </Button>
            )}
            <Button type="submit" variant="primary" disabled={busy}>
              保存
            </Button>
          </DialogActions>
        </form>
      )}
    </section>
  );
}
