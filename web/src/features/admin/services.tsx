import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { LoadingScreen } from "@/components/loading";
import { type Ask, ResultLine, useOperations } from "@/components/operations";
import { Empty, Facts, RowName, Table } from "@/components/panel";
import { Pane, Screen } from "@/components/screen";
import { ScreenHeader } from "@/components/screen-header";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogBox, DialogTop } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/field";
import { useWide } from "@/lib/use-wide";
import { ADMIN, type Client, deleteClient, deleteService, type Service, type Services, servicesQuery } from "./api";
import { ClientForm } from "./client-form";
import { ServiceForm } from "./service-form";

// サービス管理: every service of the deployment, wherever it is defined, and the OAuth clients they use.

const SOURCE: Record<Service["source"], string> = { catalog: "標準", admin: "画面", config: "設定ファイル" };
const AUTH: Record<Service["auth"], string> = { headers: "API キー", basic: "Basic 認証", oauth2: "OAuth 2.0", client_credentials: "OAuth 2.0 (サーバー間)", identity: "ID 連携" };

/** The service it shows, a new one, or nothing. */
type Open = { service: string } | "add" | null;

export function ServicesScreen() {
  const { data, error } = useQuery(servicesQuery);
  const operations = useOperations([ADMIN, "settings"]);
  const wide = useWide();
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [state, setState] = useState("");
  const [open, setOpen] = useState<Open>(null);
  if (!data) {
    if (error) throw error;
    return <LoadingScreen title="サービス管理" />;
  }
  const q = text.trim().toLowerCase();
  const rows = data.services
    .filter((s) => [s.name, s.service].some((n) => n.toLowerCase().includes(q)) && (!source || s.source === source) && (!state || s.ready === (state === "ready")))
    .map((s) => ({ ...s, key: s.service }));
  const chosen = open !== null && open !== "add" ? data.services.find((s) => s.service === open.service) : undefined;
  const close = () => setOpen(null);
  const saved = (what: string) => {
    close();
    return operations.changed(what);
  };
  const ask: Ask = (question, work, done) => operations.ask(question, () => work().then(close), done);
  const title = open === "add" ? "サービスの追加" : (chosen?.name ?? "");
  const detail =
    open === "add" ? (
      <ServiceForm key="" callbackUrl={data.callbackUrl} onSaved={(name) => saved(`${name} を追加しました。`)} onClose={close} />
    ) : (
      chosen && <Detail key={chosen.service} service={chosen} data={data} ask={ask} onSaved={saved} onClose={close} />
    );

  return (
    <Screen>
      <ScreenHeader title="サービス管理">
        <Input type="search" aria-label="名称・識別子で検索" placeholder="名称・識別子で検索" value={text} onChange={(e) => setText(e.target.value)} className="order-last w-full md:order-none md:w-56" />
        <Select aria-label="登録元" value={source} onChange={(e) => setSource(e.target.value)} className="hidden md:block">
          <option value="">すべての登録元</option>
          {Object.entries(SOURCE).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Select>
        <Select aria-label="状態" value={state} onChange={(e) => setState(e.target.value)} className="min-w-0 flex-1 md:flex-none">
          <option value="">すべての状態</option>
          <option value="ready">利用可能</option>
          <option value="unset">OAuth 設定が未完了</option>
        </Select>
        <Button variant="primary" className="md:ml-auto" onClick={() => setOpen("add")}>
          <Plus aria-hidden size={14} />
          追加
        </Button>
      </ScreenHeader>
      <ResultLine text={operations.said} onClose={operations.clear} />
      <div className="flex min-h-0 flex-1">
        <Pane className="p-3">
          {rows.length === 0 ? (
            <Empty>該当するサービスはありません。</Empty>
          ) : (
            <Table
              label="サービス"
              rows={rows}
              selected={chosen?.service}
              columns={[
                { label: "名称", cell: (s) => <RowName onClick={() => setOpen({ service: s.service })}>{s.name}</RowName> },
                { label: "識別子", wideOnly: true, className: "w-[22%]", cell: (s) => <span className="text-muted">{s.service}</span> },
                // The panel says it, and takes the room.
                ...(detail ? [] : [{ label: "認証方式", wideOnly: true, className: "w-40", cell: (s: Service) => <span className="text-muted">{AUTH[s.auth]}</span> }]),
                { label: "登録元", wideOnly: true, className: "w-24", cell: (s) => <span className="text-muted">{SOURCE[s.source]}</span> },
                { label: "状態", className: "w-36", cell: (s) => <State service={s} /> },
              ]}
              meta={(s) => [s.service, SOURCE[s.source]].join(" · ")}
            />
          )}
        </Pane>
        {wide && detail && (
          <aside aria-label={title} className="relative flex w-[380px] flex-none flex-col overflow-y-auto border-l">
            <div className="flex flex-none items-center border-b pl-4">
              <h2 className="min-w-0 flex-1 truncate font-bold">{title}</h2>
              <button type="button" aria-label="閉じる" onClick={close} className="grid size-9 cursor-pointer place-items-center text-muted">
                <X aria-hidden size={16} />
              </button>
            </div>
            <div className="px-4 py-3">{detail}</div>
          </aside>
        )}
      </div>
      <Dialog open={!wide && !!detail} onOpenChange={(o) => !o && close()}>
        {!wide && detail && (
          <DialogBox>
            <DialogTop title={title} />
            <DialogBody>{detail}</DialogBody>
          </DialogBox>
        )}
      </Dialog>
      {operations.confirm}
    </Screen>
  );
}

const State = ({ service: s }: { service: Service }) => (s.ready ? "利用可能" : <span className="font-bold text-warning">OAuth 設定が未完了</span>);

function Detail({ service: s, data, ask, onSaved, onClose }: { service: Service; data: Services; ask: Ask; onSaved: (what: string) => Promise<unknown>; onClose: () => void }) {
  const remove = (text: string) => ask({ title: `${s.name} を削除`, text, action: "削除" }, () => deleteService(s.service), `${s.name} を削除しました。`);
  if (s.source === "admin") {
    return (
      <ServiceForm
        service={s}
        callbackUrl={data.callbackUrl}
        onSaved={() => onSaved(`${s.name} を保存しました。`)}
        onClose={onClose}
        onDelete={() => remove("すべてのユーザーの追加画面から削除し、既存の接続を利用できなくします。同じ識別子と接続先で再度追加すると、既存の接続を利用できます。")}
      />
    );
  }
  const client = data.clients.find((c) => c.name === s.client);
  return (
    <>
      <Facts
        items={[
          ["識別子", <code key="id">{s.service}</code>],
          ["提供元", s.provider || "その他"],
          ["接続先", s.baseUrl],
          ["認証方式", AUTH[s.auth]],
          ["登録元", SOURCE[s.source]],
          ["状態", <State key="state" service={s} />],
        ]}
      />
      {s.auth === "client_credentials" && <Note>バックグラウンドの処理だけが使用します。ユーザーの画面には表示しません。</Note>}
      {s.source === "config" && <Note>定義を変更するには、設定ファイルを編集してデプロイします。</Note>}
      {s.entered && (
        <div className="mt-3 rounded-lg border p-2.5">
          <p>画面で登録した同じ識別子の定義があります。設定ファイルの定義を使用しています。</p>
          <Button variant="danger" className="mt-2" onClick={() => remove("画面で登録した定義だけを削除します。設定ファイルの定義と既存の接続には影響しません。")}>
            画面の定義を削除
          </Button>
        </div>
      )}
      {client && (
        <ClientForm
          client={client}
          users={client.services.map((id) => data.services.find((x) => x.service === id)?.name ?? id)}
          callbackUrl={data.callbackUrl}
          onSaved={() => onSaved(`${client.name} の OAuth クライアントを保存しました。`)}
          onDelete={() => askAboutClient(ask, client, data)}
        />
      )}
    </>
  );
}

const Note = ({ children }: { children: ReactNode }) => <p className="mt-3 text-muted">{children}</p>;

function askAboutClient(ask: Ask, client: Client, data: Services) {
  const names = client.services.map((id) => data.services.find((s) => s.service === id)?.name ?? id).join("、");
  ask(
    { title: `${client.name} の OAuth クライアントを削除`, text: `${names} をユーザーの画面から削除し、既存の接続を利用できなくします。`, action: "削除" },
    () => deleteClient(client.name),
    `${client.name} の OAuth クライアントを削除しました。`,
  );
}
