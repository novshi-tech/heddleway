import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Message } from "@/components/message";
import { Empty, Facts, Panel, RowButton, Table } from "@/components/panel";
import { ScreenHeader } from "@/components/screen-header";
import { Button } from "@/components/ui/button";
import { Confirm, type Question } from "@/components/ui/confirm";
import { Dialog, DialogActions, DialogBody, DialogBox, DialogTop } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { fullDay, fullWhen, shortWhen } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { AddConnection } from "./add-connection";
import { AgentPanel } from "./agent";
import { type AllowedApp, appsQuery, type Connection, type Connections, connectionsQuery, deleteConnection, disableFeature, type Feature, revokeApp, SETTINGS, signInTo } from "./api";
import { LocalServicesPanel } from "./local-services";

// 接続・連携 (docs/adr/0017, decision 5): the user's services, and what may use them.

export interface ConnectionsSearch {
  /** The service to connect: opens its form. "" opens the choice of a service. */
  add?: string;
  /** What signing in at a service led to (src/web/connections.ts). */
  added?: string;
  reconnected?: string;
  error?: string;
  service?: string;
  pairing?: "done" | "denied";
}

export function readSearch(search: Record<string, unknown>): ConnectionsSearch {
  const text = (name: string) => (typeof search[name] === "string" ? search[name] : undefined);
  const { pairing } = search;
  return { add: text("add"), added: text("added"), reconnected: text("reconnected"), error: text("error"), service: text("service"), pairing: pairing === "done" || pairing === "denied" ? pairing : undefined };
}

interface Result {
  text: string;
  failed: boolean;
}

function resultOf(search: ConnectionsSearch, data: Connections): Result | null {
  const nameOf = (service: string | undefined) => [...data.available, ...data.connections].find((s) => s.service === service)?.name ?? "サービス";
  const name = nameOf(search.service);
  const errors: Record<string, string> = {
    expired: "接続の有効期限が切れたか、別のタブで操作したため、接続できませんでした。再度接続してください。",
    denied: `${name} で許可されなかったため、接続できませんでした。`,
    unconfigured: `${name} の設定が変更されたため、接続できませんでした。管理者に連絡してください。`,
    connected: `${name} は接続済みです。`,
    gone: "接続が削除されているため、再接続できませんでした。接続を追加してください。",
    failed: `${name} に接続できませんでした。時間をおいて再度接続し、解決しない場合は管理者に連絡してください。`,
  };
  const done = (text: string) => ({ text, failed: false });
  if (search.added) return done(`${nameOf(search.added)} を接続しました。`);
  if (search.reconnected) return done(`${nameOf(search.reconnected)} を再接続しました。`);
  if (search.pairing === "done") return done("ローカルサービスをペアリングしました。ローカルサービスが接続するとオンラインになります。");
  if (search.pairing === "denied") return done("ペアリングを拒否しました。");
  if (search.error) return { text: errors[search.error] ?? errors.failed!, failed: true };
  return null;
}

export function ConnectionsScreen({ search }: { search: ConnectionsSearch }) {
  const { data, error } = useQuery(connectionsQuery);
  const apps = useQuery(appsQuery);
  const client = useQueryClient();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [detail, setDetail] = useState<string | null>(null);
  const [feature, setFeature] = useState<Feature | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [said, setSaid] = useState("");
  if (!data) {
    if (error) throw error;
    return <Message>読み込んでいます…</Message>;
  }

  const go = (next: ConnectionsSearch) => void navigate({ to: "/connections", search: next, replace: true });
  /** After a change: what it did, in place of what an earlier one did, and the new state. */
  const changed = (what: string) => {
    setSaid(what);
    go({});
    // The menu's data also says which features are on.
    return Promise.all([SETTINGS, "me"].map((key) => client.invalidateQueries({ queryKey: [key] })));
  };
  const ask = (q: Omit<Question, "run">, work: () => Promise<unknown>, what: string) => {
    setDetail(null);
    setFeature(null);
    setQuestion({ ...q, run: async () => void (await work(), await changed(what)) });
  };
  const result = said ? { text: said, failed: false } : resultOf(search, data);
  const matches = (...names: string[]) => names.some((n) => n.toLowerCase().includes(text.trim().toLowerCase()));
  const rows: Row[] = [
    ...data.connections.filter((c) => matches(c.name, c.service, c.account)).map((c) => ({ ...c, key: c.id })),
    ...data.builtin.filter((b) => matches(b.name, b.service)).map((b) => ({ ...b, key: b.service })),
  ];
  const chosen = data.connections.find((c) => c.id === detail);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader title="接続・連携">
        <Input type="search" aria-label="サービスを検索" placeholder="サービスを検索" value={text} onChange={(e) => setText(e.target.value)} className="flex-1 md:w-56 md:flex-none" />
      </ScreenHeader>
      {result && (
        <p role={result.failed ? "alert" : "status"} className={`flex flex-none items-center gap-3 border-b bg-surface px-3 py-1.5 ${result.failed ? "text-danger" : ""}`}>
          <span className="min-w-0 flex-1">{result.text}</span>
          <Button
            onClick={() => {
              setSaid("");
              go({});
            }}
          >
            閉じる
          </Button>
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid items-start gap-x-6 gap-y-5 p-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          {apps.data?.apps.length === 0 && (
            <div className="rounded-lg border bg-surface px-3 py-2.5 lg:col-span-2">
              <p className="font-bold">エージェントが未接続です</p>
              <p className="mt-0.5">エージェント(Claude など)に「エージェント連携」のコネクタ URL を登録すると、接続サービスを利用できます。</p>
            </div>
          )}
          <Panel
            title="接続サービス"
            action={
              <Button variant="primary" onClick={() => go({ add: "" })}>
                <Plus aria-hidden size={14} />
                追加
              </Button>
            }
          >
            {rows.length === 0 ? <Empty>{text.trim() ? "該当するサービスはありません。" : "接続済みのサービスはありません。"}</Empty> : <Services rows={rows} onDetail={setDetail} />}
          </Panel>
          <div className="grid min-w-0 gap-5">
            {data.features.length > 0 && (
              <Panel title="機能">
                <Table
                  label="機能"
                  rows={data.features.map((f) => ({ ...f, key: f.name }))}
                  columns={[
                    { label: "名称", cell: (f) => f.displayName },
                    { label: "状態", className: "w-20", cell: (f) => (f.enabled ? "有効" : <span className="text-muted">無効</span>) },
                    { label: "操作", className: "w-16", cell: (f) => <RowButton label="設定" about={f.displayName} onClick={() => setFeature(f)} /> },
                  ]}
                />
              </Panel>
            )}
            <AppsPanel
              apps={apps.data?.apps}
              failed={apps.isError}
              onRevoke={(a) =>
                ask(
                  { title: `${a.name} の許可を取り消し`, text: `${a.name}${a.host && ` (${a.host})`} から接続サービスを利用できなくなります。再度利用するには、アプリからサインインします。`, action: "許可を取り消し" },
                  () => revokeApp(a.id),
                  `${a.name} の許可を取り消しました。`,
                )
              }
            />
            <LocalServicesPanel ask={ask} onChanged={changed} />
            <AgentPanel />
          </div>
        </div>
      </div>
      <Dialog open={search.add !== undefined} onOpenChange={(open) => !open && go({})}>
        {search.add !== undefined && <AddConnection data={data} service={search.add} onChoose={(service) => go({ add: service })} onAdded={(name) => changed(`${name} を接続しました。`)} />}
      </Dialog>
      <Dialog open={chosen !== undefined} onOpenChange={(open) => !open && setDetail(null)}>
        {chosen && (
          <Detail
            connection={chosen}
            onDelete={() =>
              ask(
                { title: `${chosen.name} の接続を削除`, text: `${nameWithAccount(chosen)} の接続を削除し、保存した認証情報を破棄します。エージェントとアプリから ${chosen.name} を利用できなくなります。`, action: "削除" },
                () => deleteConnection(chosen.id),
                `${chosen.name} の接続を削除しました。`,
              )
            }
          />
        )}
      </Dialog>
      <Dialog open={feature !== null} onOpenChange={(open) => !open && setFeature(null)}>
        {feature && (
          <FeatureDialog
            feature={feature}
            onDisable={() =>
              ask(
                { title: `${feature.displayName}を無効化`, text: `${feature.displayName}による接続サービスの読み取りを停止します。`, action: "無効化" },
                () => disableFeature(feature.name),
                `${feature.displayName}を無効にしました。`,
              )
            }
          />
        )}
      </Dialog>
      <Confirm question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}

type Row = (Connection | Connections["builtin"][number]) & { key: string };
const own = (row: Row): (Connection & { key: string }) | null => ("id" in row ? row : null);
const accountOf = (c: Connection) => c.account || (c.signIn ? "" : "API キー");
const nameWithAccount = (c: Connection) => (c.account ? `${c.name} (${c.account})` : c.name);
const lastUsed = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? shortWhen(at) : fullDay(at));

function State({ connection: c }: { connection: Connection }) {
  if (c.broken) return <span className="font-bold text-danger">{c.signIn ? "要再接続" : "要再登録"}</span>;
  if (c.extra) return <span className="font-bold text-warning">重複</span>;
  return "接続済み";
}

function Services({ rows, onDetail }: { rows: Row[]; onDetail: (id: string) => void }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <Table
        label="接続サービス"
        rows={rows}
        columns={[
          { label: "サービス", cell: (r) => r.name },
          { label: "アカウント", wideOnly: true, className: "w-[34%]", cell: (r) => <span className="text-muted">{own(r) ? accountOf(own(r)!) : "サインイン中のアカウント"}</span> },
          { label: "状態", className: "w-20", cell: (r) => (own(r) ? <State connection={own(r)!} /> : "接続済み") },
          { label: "最終利用", wideOnly: true, className: "w-24", cell: (r) => <span className="text-muted">{own(r)?.usedAt ? lastUsed(own(r)!.usedAt!) : ""}</span> },
          {
            label: "操作",
            className: "w-24",
            cell: (r) => {
              const c = own(r);
              if (!c) return null;
              if (c.broken && c.signIn) {
                return (
                  <Button variant="primary" disabled={busy} aria-label={`${c.name}: 再接続`} className="md:h-6" onClick={() => run(() => signInTo(c.service, c.id))}>
                    再接続
                  </Button>
                );
              }
              return <RowButton label="詳細" about={nameWithAccount(c)} onClick={() => onDetail(c.id)} />;
            },
          },
        ]}
        meta={(r) => {
          const c = own(r);
          return c ? [accountOf(c), c.usedAt && `最終利用 ${lastUsed(c.usedAt)}`].filter(Boolean).join(" · ") : "サインイン中のアカウント";
        }}
      />
      {error && (
        <p role="alert" className="mt-1.5 text-danger">
          {error}
        </p>
      )}
    </>
  );
}

function Detail({ connection: c, onDelete }: { connection: Connection; onDelete: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <DialogBox>
      <DialogTop title={c.name} />
      <DialogBody>
        <Facts
          items={[
            ...(accountOf(c) ? [["アカウント", accountOf(c)] as [string, string]] : []),
            ["状態", <State key="state" connection={c} />],
            ["接続日", fullDay(c.createdAt)],
            ["最終利用", c.usedAt ? fullWhen(c.usedAt) : "利用履歴なし"],
            ["接続 ID", <code key="id">{c.id}</code>],
          ]}
        />
        {c.extra && <p className="mt-3">同じサービスの接続が複数あります。使用しない接続を削除してください。</p>}
        <p className="mt-3 text-muted">{c.signIn ? "再接続すると、別のアカウントへの変更や、権限の更新ができます。" : "API キーを変更するには、接続を削除してから追加します。"}</p>
        {error && (
          <p role="alert" className="mt-2 text-danger">
            {error}
          </p>
        )}
        <DialogActions>
          <Button variant="danger" disabled={busy} onClick={onDelete}>
            削除
          </Button>
          {c.signIn && (
            <Button variant="primary" disabled={busy} onClick={() => run(() => signInTo(c.service, c.id))}>
              再接続
            </Button>
          )}
        </DialogActions>
      </DialogBody>
    </DialogBox>
  );
}

function FeatureDialog({ feature: f, onDisable }: { feature: Feature; onDisable: () => void }) {
  return (
    <DialogBox>
      <DialogTop title={f.displayName} />
      <DialogBody>
        <p className="whitespace-pre-line">{f.about}</p>
        {f.enabled ? (
          <DialogActions>
            <Button variant="danger" onClick={onDisable}>
              無効化
            </Button>
          </DialogActions>
        ) : (
          <p className="mt-3 text-muted">エージェントに{f.displayName}の利用を依頼すると、有効化の画面が表示されます。</p>
        )}
      </DialogBody>
    </DialogBox>
  );
}

function AppsPanel({ apps, failed, onRevoke }: { apps: AllowedApp[] | undefined; failed: boolean; onRevoke: (app: AllowedApp) => void }) {
  return (
    <Panel title="許可済みアプリ">
      {!apps ? (
        <Empty>{failed ? "データを取得できませんでした。" : "読み込んでいます…"}</Empty>
      ) : apps.length === 0 ? (
        <Empty>許可済みのアプリはありません。</Empty>
      ) : (
        <Table
          label="許可済みアプリ"
          rows={apps.map((a) => ({ ...a, key: a.id }))}
          columns={[
            { label: "アプリ", cell: (a) => <span title={a.host || undefined}>{a.name}</span> },
            { label: "許可日", className: "w-24", cell: (a) => <span className="text-muted">{fullDay(a.createdAt)}</span> },
            { label: "操作", className: "w-20", cell: (a) => <RowButton label="取り消し" about={`${a.name} (${fullDay(a.createdAt)})`} onClick={() => onRevoke(a)} /> },
          ]}
        />
      )}
    </Panel>
  );
}
