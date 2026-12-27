import { useQuery } from "@tanstack/react-query";
import { LoadingScreen } from "@/components/loading";
import { ResultLine, useOperations } from "@/components/operations";
import { Empty, Facts, RowButton, Table } from "@/components/panel";
import { Pane, Screen } from "@/components/screen";
import { ScreenHeader } from "@/components/screen-header";
import { fullDay, fullWhen } from "@/lib/format";
import { ADMIN, deleteLocalService, localServicesQuery } from "./api";

// ローカルサービス管理 (docs/adr/0003): everyone's, so that one whose owner is gone can be removed.

export function LocalServicesScreen() {
  const { data, error } = useQuery(localServicesQuery);
  const operations = useOperations([ADMIN, "settings"]);
  if (!data) {
    if (error) throw error;
    return <LoadingScreen title="ローカルサービス管理" />;
  }
  return (
    <Screen>
      <ScreenHeader title="ローカルサービス管理" />
      <ResultLine text={operations.said} onClose={operations.clear} />
      <Pane className="p-3">
        {data.services.length === 0 ? (
          <Empty>ペアリング済みのローカルサービスはありません。</Empty>
        ) : (
          <Table
            label="ローカルサービス"
            rows={data.services.map((s) => ({ ...s, key: s.id }))}
            columns={[
              { label: "名称", cell: (s) => s.name },
              { label: "所有者", wideOnly: true, className: "w-[24%]", cell: (s) => s.owner },
              { label: "状態", className: "w-24", cell: (s) => (s.connected ? "オンライン" : <span className="text-muted">{s.connectedAt || s.disconnectedAt ? "オフライン" : "未接続"}</span>) },
              { label: "切断日時", wideOnly: true, className: "w-32", cell: (s) => <span className="text-muted">{!s.connected && s.disconnectedAt ? fullWhen(s.disconnectedAt) : ""}</span> },
              { label: "ペアリング日", wideOnly: true, className: "w-28", cell: (s) => <span className="text-muted">{fullDay(s.createdAt)}</span> },
              {
                label: "操作",
                className: "w-16",
                cell: (s) => (
                  <RowButton
                    label="削除"
                    about={`${s.name} (${s.owner})`}
                    onClick={() =>
                      operations.ask({ title: `${s.name} を削除`, text: `所有者: ${s.owner}。接続を切断し、ペアリングを解除します。再度利用するには、所有者がペアリングします。`, action: "削除" }, () => deleteLocalService(s.id), `${s.name} を削除しました。`)
                    }
                  />
                ),
              },
            ]}
            meta={(s) => s.owner}
          />
        )}
        <section aria-label="デプロイの設定" className="mt-5">
          <h2 className="mb-1.5 font-bold">デプロイの設定</h2>
          <Facts
            items={[
              ["新規のペアリング", data.pairing ? "許可" : "停止中"],
              ["接続サービスの呼び出し", data.callback ? "許可(所有者が対象を指定)" : "停止中"],
            ]}
          />
          <p className="mt-2 text-muted">変更するには、設定ファイルの TUNNEL_PAIRING と TUNNEL_CALLBACK を編集してデプロイします。</p>
        </section>
      </Pane>
      {operations.confirm}
    </Screen>
  );
}
