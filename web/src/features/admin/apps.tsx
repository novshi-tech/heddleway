import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Message } from "@/components/message";
import { ResultLine, useOperations } from "@/components/operations";
import { Empty, Facts, RowName, Table } from "@/components/panel";
import { ScreenHeader } from "@/components/screen-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions, DialogBody, DialogBox, DialogTop } from "@/components/ui/dialog";
import { ErrorText, Field, Input } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { fullDay } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { ADMIN, type AppDefinition, type AppPreview, approveApp, appsQuery, deleteApp, type Port, readApp } from "./api";

// アプリ管理 (docs/adr/0008): the apps users can allow, and exactly which API each may call.

const servicesOf = (app: AppDefinition) => [...new Set(app.ports.map((p) => p.serviceName))].join("、");

export function AppsScreen() {
  const { data, error } = useQuery(appsQuery);
  const operations = useOperations([ADMIN]);
  const [detail, setDetail] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  if (!data) {
    if (error) throw error;
    return <Message>読み込んでいます…</Message>;
  }
  const chosen = data.apps.find((a) => a.name === detail);
  const saved = (name: string) => {
    setDetail(null);
    setRegistering(false);
    void operations.changed(`${name} の定義を承認しました。`);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader title="アプリ管理">
        <Button variant="primary" className="ml-auto" onClick={() => setRegistering(true)}>
          <Plus aria-hidden size={14} />
          登録
        </Button>
      </ScreenHeader>
      <ResultLine text={operations.said} onClose={operations.clear} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <p className="mb-3 text-muted">登録したアプリは、ユーザーが同意すると、承認した API だけをそのユーザーの接続で呼び出せます。</p>
        {data.apps.length === 0 ? (
          <Empty>登録済みのアプリはありません。</Empty>
        ) : (
          <Table
            label="アプリ"
            rows={data.apps.map((a) => ({ ...a, key: a.name }))}
            columns={[
              { label: "名称", cell: (a) => <RowName onClick={() => setDetail(a.name)}>{a.displayName}</RowName> },
              { label: "識別子", wideOnly: true, className: "w-[18%]", cell: (a) => <span className="text-muted">{a.name}</span> },
              { label: "サービス", wideOnly: true, className: "w-[30%]", cell: (a) => <span className="text-muted">{servicesOf(a)}</span> },
              { label: "許可 API", wideOnly: true, className: "w-20", cell: (a) => a.ports.length },
              { label: "承認日", className: "w-24", cell: (a) => <span className="text-muted">{fullDay(a.approvedAt)}</span> },
            ]}
            meta={(a) => `${servicesOf(a)} · 許可 API ${a.ports.length}`}
          />
        )}
      </div>
      <Dialog open={registering} onOpenChange={setRegistering}>
        {registering && (
          <DialogBox className="w-[min(720px,calc(100vw-24px))]">
            <DialogTop title="アプリの登録" />
            <DialogBody>
              <Register onSaved={saved} />
            </DialogBody>
          </DialogBox>
        )}
      </Dialog>
      <Dialog open={chosen !== undefined} onOpenChange={(open) => !open && setDetail(null)}>
        {chosen && (
          <DialogBox className="w-[min(720px,calc(100vw-24px))]">
            <DialogTop title={chosen.displayName} />
            <DialogBody>
              <Detail
                app={chosen}
                onSaved={saved}
                onDelete={() => {
                  setDetail(null);
                  operations.ask(
                    { title: `${chosen.displayName} を削除`, text: "登録を削除し、すべてのユーザーの許可を無効にします。再度利用するには、登録とユーザーの同意が必要です。", action: "削除" },
                    () => deleteApp(chosen.name),
                    `${chosen.displayName} を削除しました。`,
                  );
                }}
              />
            </DialogBody>
          </DialogBox>
        )}
      </Dialog>
      {operations.confirm}
    </div>
  );
}

function Detail({ app, onSaved, onDelete }: { app: AppDefinition & { approvedAt: number }; onSaved: (name: string) => void; onDelete: () => void }) {
  const [preview, setPreview] = useState<AppPreview | null>(null);
  const { busy, error, run } = useAction();
  if (preview) return <Preview preview={preview} onBack={() => setPreview(null)} onSaved={onSaved} />;
  return (
    <>
      <Facts
        items={[
          ["識別子", <code key="name">{app.name}</code>],
          ["クライアント ID", <span key="id" className="break-all">{app.clientId}</span>],
          ["説明", app.description],
          ["承認日", fullDay(app.approvedAt)],
        ]}
      />
      <h3 className="mt-4 mb-1.5 font-bold">許可 API</h3>
      <Ports ports={app.ports} />
      <ErrorText>{error}</ErrorText>
      <DialogActions>
        <Button variant="danger" disabled={busy} onClick={onDelete}>
          削除
        </Button>
        <Button disabled={busy} onClick={() => run(() => readApp(app.clientId), setPreview)}>
          {busy ? "読み込んでいます…" : "最新の定義を確認"}
        </Button>
      </DialogActions>
    </>
  );
}

function Register({ onSaved }: { onSaved: (name: string) => void }) {
  const [clientId, setClientId] = useState("");
  const [preview, setPreview] = useState<AppPreview | null>(null);
  const { busy, error, run } = useAction();
  if (preview) return <Preview preview={preview} onBack={() => setPreview(null)} onSaved={onSaved} />;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(() => readApp(clientId.trim()), setPreview);
  };
  return (
    <form onSubmit={submit}>
      <Field label="クライアント ID" note="アプリのメタデータ文書の URL を入力します。文書からアプリの定義を読み込み、承認前に内容を表示します。">
        <Input type="url" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="https://app.example/oauth/client.json" required autoComplete="off" className="w-full" />
      </Field>
      <ErrorText>{error}</ErrorText>
      <DialogActions>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "読み込んでいます…" : "読み込む"}
        </Button>
      </DialogActions>
    </form>
  );
}

const keyOf = (p: Port) => `${p.service} ${p.method} ${p.path}`;

/** What approving would register, and what it changes for an app that is registered already. */
function Preview({ preview: { definition: d, existing, conflict, examples, approval }, onBack, onSaved }: { preview: AppPreview; onBack: () => void; onSaved: (name: string) => void }) {
  const { busy, error, run } = useAction();
  const before = new Set(existing?.ports.map(keyOf));
  const after = new Set(d.ports.map(keyOf));
  const update = existing !== null && !conflict;
  const failed = examples.some((e) => e.expected !== e.actual);
  return (
    <>
      {conflict && (
        <p role="alert" className="mb-3 text-danger">
          識別子「{d.name}」は、別のクライアント ID({existing!.clientId})で登録済みです。登録済みのアプリを削除するか、アプリの識別子を変更してください。
        </p>
      )}
      <Facts
        items={[
          ["名称", d.displayName],
          ["識別子", <code key="name">{d.name}</code>],
          ["クライアント ID", <span key="id" className="break-all">{d.clientId}</span>],
          ["説明", d.description],
          ...(update && existing.description !== d.description ? [["変更前の説明", existing.description] as [string, string]] : []),
        ]}
      />
      <h3 className="mt-4 mb-1.5 font-bold">許可 API</h3>
      <Ports ports={[...d.ports, ...(update ? existing.ports.filter((p) => !after.has(keyOf(p))) : [])]} mark={update ? (p) => (!after.has(keyOf(p)) ? "除外" : before.has(keyOf(p)) ? "" : "追加") : undefined} />
      <p className="mt-2 text-xs text-muted">パスは正規表現で、全体が一致する呼び出しだけを許可します。リクエストの本文で操作の対象を指定する API は、パスでは制限できません。取得したデータの用途も制限できないため、アプリの説明とコードを確認してください。</p>
      <h3 className="mt-4 mb-1.5 font-bold">許可のテスト</h3>
      {examples.length === 0 ? (
        <p className="text-muted">アプリの定義に呼び出し例(examples)がありません。</p>
      ) : (
        <ul>
          {examples.map((e) => (
            <li key={`${e.expected} ${e.example}`} className={cn("flex gap-2", e.expected !== e.actual && "text-danger")}>
              <span className="flex-none">{e.expected === e.actual ? "一致" : "不一致"}</span>
              <span className="min-w-0">
                <code className="break-all">{e.example}</code> 想定: {e.expected ? "許可" : "拒否"} / 結果: {e.actual ? "許可" : "拒否"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {failed && (
        <p role="alert" className="mt-2 text-danger">
          テスト結果が想定と一致しないため、承認できません。アプリの定義を修正してから、再度読み込んでください。
        </p>
      )}
      <ErrorText>{error}</ErrorText>
      {approval && <p className="mt-3">{update ? "承認すると、定義を置き換えます。除外した API は、同意済みのユーザーにも直ちに反映します。" : "承認すると、ユーザーがこのアプリに同意できるようになります。"}</p>}
      <DialogActions>
        <Button disabled={busy} onClick={onBack}>
          戻る
        </Button>
        {approval && (
          <Button variant="primary" disabled={busy} onClick={() => run(() => approveApp(approval), ({ name }) => onSaved(name))}>
            承認
          </Button>
        )}
      </DialogActions>
    </>
  );
}

const MARK = { 追加: "text-primary", 除外: "text-danger", "": "" };

function Ports({ ports, mark }: { ports: Port[]; mark?: (port: Port) => keyof typeof MARK }) {
  return (
    <ul className="rounded-lg border">
      {ports.map((p) => {
        const change = mark?.(p) ?? "";
        return (
          <li key={keyOf(p)} className="flex flex-wrap items-baseline gap-x-2 px-2.5 py-1.5 not-first:border-t">
            {change && <span className={cn("text-xs font-bold", MARK[change])}>{change}</span>}
            <span>{p.serviceName}</span>
            <code className={cn("min-w-0 break-all text-xs", change === "除外" && "line-through")}>
              {p.method} {p.path}
            </code>
          </li>
        );
      })}
    </ul>
  );
}
