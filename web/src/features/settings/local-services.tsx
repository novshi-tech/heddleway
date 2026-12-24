import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Empty, Facts, Panel, RowButton, Table } from "@/components/panel";
import { Button, buttonVariants } from "@/components/ui/button";
import type { Question } from "@/components/ui/confirm";
import { Dialog, DialogActions, DialogBody, DialogBox, DialogTop } from "@/components/ui/dialog";
import { fullDay, fullWhen } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { deleteLocalService, type LocalService, type LocalServices, localServicesQuery, saveCallback } from "./api";

export type Ask = (question: Omit<Question, "run">, work: () => Promise<unknown>, done: string) => void;

/** The user's own services that reach the gateway over a tunnel (docs/adr/0003). */
export function LocalServicesPanel({ ask, onChanged }: { ask: Ask; onChanged: (what: string) => Promise<unknown> }) {
  const { data, isError } = useQuery(localServicesQuery);
  const [open, setOpen] = useState<string | null>(null);
  if (data && !data.pairing && data.services.length === 0) return null;
  const chosen = data?.services.find((s) => s.id === open);
  return (
    <Panel
      title="ローカルサービス"
      action={
        data?.pairing && (
          // The approval stays a server-rendered page: the local service sends its owner there with the code.
          <a href="/pair" className={buttonVariants()}>
            ペアリング
          </a>
        )
      }
    >
      {!data ? (
        <Empty>{isError ? "データを取得できませんでした。" : "読み込んでいます…"}</Empty>
      ) : data.services.length === 0 ? (
        <Empty>ペアリング済みのローカルサービスはありません。</Empty>
      ) : (
        <Table
          label="ローカルサービス"
          rows={data.services.map((s) => ({ ...s, key: s.id }))}
          columns={[
            { label: "名称", cell: (s) => s.name },
            { label: "状態", className: "w-24", cell: (s) => <Status service={s} /> },
            { label: "操作", className: "w-16", cell: (s) => <RowButton label="設定" about={s.name} onClick={() => setOpen(s.id)} /> },
          ]}
        />
      )}
      <Dialog open={chosen !== undefined} onOpenChange={(o) => !o && setOpen(null)}>
        {chosen && (
          <Settings
            key={chosen.id}
            service={chosen}
            callable={data!.callable}
            onSaved={() => {
              setOpen(null);
              void onChanged(`${chosen.name} の設定を保存しました。`);
            }}
            onDelete={() => {
              setOpen(null);
              ask(
                { title: `${chosen.name} を削除`, text: `${chosen.name} との接続を切断し、ペアリングを解除します。再度利用するには、ローカルサービスからペアリングします。`, action: "削除" },
                () => deleteLocalService(chosen.id),
                `${chosen.name} を削除しました。`,
              );
            }}
          />
        )}
      </Dialog>
    </Panel>
  );
}

const Status = ({ service: s }: { service: LocalService }) => (s.connected ? "オンライン" : <span className="text-muted">{s.connectedAt || s.disconnectedAt ? "オフライン" : "未接続"}</span>);

function Settings({ service: s, callable, onSaved, onDelete }: { service: LocalService; callable: LocalServices["callable"]; onSaved: () => void; onDelete: () => void }) {
  const [callback, setCallback] = useState(s.callback);
  const { busy, error, run } = useAction();
  // One it may call whose connection is gone stays in the list, so that it can be taken out.
  const choices = callable && [...callable, ...s.callback.filter((c) => !callable.some((x) => x.service === c)).map((c) => ({ service: c, name: c }))];
  return (
    <DialogBox>
      <DialogTop title={s.name} />
      <DialogBody>
        <Facts
          items={[
            ["状態", <Status key="status" service={s} />],
            ...(!s.connected && s.disconnectedAt ? [["切断日時", fullWhen(s.disconnectedAt)] as [string, string]] : []),
            ["ペアリング日", fullDay(s.createdAt)],
            ...(s.version ? [["バージョン", s.version] as [string, string]] : []),
            ...(s.strict ? [["モード", "厳格 (再起動後は再度ペアリング)"] as [string, string]] : []),
          ]}
        />
        {choices ? (
          <fieldset className="mt-4">
            <legend className="font-bold">呼び出しを許可するサービス</legend>
            <p className="mb-1.5 text-muted">選択したサービスに限り、{s.name} からあなたのアカウントでの呼び出しを許可します。</p>
            {choices.length === 0 && <p className="text-muted">接続済みのサービスはありません。</p>}
            {choices.map((c) => (
              <label key={c.service} className="flex min-h-11 cursor-pointer items-center gap-2 md:min-h-7">
                <input type="checkbox" className="size-4 accent-primary md:size-3.5" checked={callback.includes(c.service)} onChange={(e) => setCallback(e.target.checked ? [...callback, c.service] : callback.filter((x) => x !== c.service))} />
                {c.name}
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="mt-4 text-muted">接続サービスの呼び出しは、管理者が停止しています。</p>
        )}
        {error && (
          <p role="alert" className="mt-2 text-danger">
            {error}
          </p>
        )}
        <DialogActions>
          <Button variant="danger" disabled={busy} onClick={onDelete}>
            削除
          </Button>
          {choices && choices.length > 0 && (
            <Button variant="primary" disabled={busy} onClick={() => run(() => saveCallback(s.id, callback), onSaved)}>
              保存
            </Button>
          )}
        </DialogActions>
      </DialogBody>
    </DialogBox>
  );
}
