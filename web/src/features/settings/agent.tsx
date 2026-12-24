import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyText } from "@/components/copy-text";
import { Empty, Panel } from "@/components/panel";
import { Button, buttonVariants } from "@/components/ui/button";
import { InfoDialog } from "@/components/ui/dialog";
import { useAction } from "@/lib/use-action";
import { type Agent, agentQuery, SETTINGS, saveBuiltinSkills } from "./api";

/** What an agent needs to use the gateway: the connector's URL, and the plugins that hold the skills. */
export function AgentPanel() {
  const { data, isError } = useQuery(agentQuery);
  return (
    <Panel title="エージェント連携">
      {!data ? (
        <Empty>{isError ? "データを取得できませんでした。" : "読み込んでいます…"}</Empty>
      ) : (
        <div className="grid gap-2.5 rounded-lg border p-2.5">
          <CopyText label="コネクタ URL" text={data.url} />
          <div className="flex flex-wrap gap-2">
            <InfoDialog title="エージェントの設定手順" trigger={<Button>設定手順</Button>}>
              <Steps agent={data} />
            </InfoDialog>
            <InfoDialog title="プラグイン" trigger={<Button>プラグイン</Button>}>
              <Plugins agent={data} />
            </InfoDialog>
          </div>
        </div>
      )}
    </Panel>
  );
}

const heading = "mt-4 mb-1 font-bold first:mt-0";

function Steps({ agent }: { agent: Agent }) {
  const settings = (
    <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener" className="text-primary underline">
      設定 &gt; コネクタ
    </a>
  );
  return (
    <>
      <div className="grid gap-2">
        <CopyText label="コネクタ URL" text={agent.url} />
        <CopyText label="コネクタ名(推奨)" text={agent.name} />
      </div>
      <h3 className={heading}>Claude(Pro・Max)</h3>
      <p>{settings}の「カスタムコネクタを追加」に名前と URL を入力し、「連携させる」からサインインします。</p>
      <h3 className={heading}>Claude(Team・Enterprise)</h3>
      <p>組織の Owner が、組織の設定にコネクタを追加します。メンバーは{settings}で「連携させる」を選択し、サインインします。</p>
      <h3 className={heading}>Claude Code</h3>
      <p className="mb-1">次のコマンドで追加し、/mcp からサインインします。</p>
      <CopyText label="コマンド" text={agent.command} hideLabel />
      <h3 className={heading}>ネットワークの許可</h3>
      <p>
        コード実行の接続先を制限している場合は、<code>{agent.host}</code> を許可するドメインに追加します。
      </p>
    </>
  );
}

function Plugins({ agent }: { agent: Agent }) {
  const client = useQueryClient();
  const { busy, error, run } = useAction();
  const { builtin, uploaded } = agent.skills;
  return (
    <>
      <p>各サービスの操作方法(スキル)をエージェントに追加します。heddleway と、使用するサービスのプラグインを追加してください。</p>
      {uploaded && <p className="mt-2 text-muted">管理者が追加したプラグインのスキルは、コネクタからも配信します。配信に対応したエージェントでは、追加は不要です。</p>}
      {builtin !== null && (
        <div className="mt-3 rounded-lg border p-2.5">
          <p className="font-bold">共通スキルの配信: {builtin ? "有効" : "無効"}</p>
          <p className="my-1 text-muted">共通スキルをこのゲートウェイのコネクタから配信します。複数の組織のゲートウェイを使用している場合は、1 つだけ有効にします。新しい会話から反映します。</p>
          <Button disabled={busy} onClick={() => run(async () => void (await saveBuiltinSkills(!builtin), await client.invalidateQueries({ queryKey: [SETTINGS, "agent"] })))}>
            {builtin ? "無効化" : "有効化"}
          </Button>
          {error && (
            <p role="alert" className="mt-2 text-danger">
              {error}
            </p>
          )}
        </div>
      )}
      {agent.plugins.length === 0 ? (
        <p className="mt-3 text-muted">配布中のプラグインはありません。</p>
      ) : (
        <>
          <h3 className={heading}>Claude アプリ</h3>
          <p>zip をダウンロードし、Customize &gt; Plugins の「Upload plugin」で追加します。</p>
          <ul className="mt-2 rounded-lg border">
            {agent.plugins.map((p) => (
              <li key={p.name} className="flex items-start gap-3 px-2.5 py-2 not-first:border-t">
                <div className="min-w-0 flex-1">
                  <p>
                    <strong>{p.name}</strong> <span className="text-xs text-muted">{[p.version, p.uploaded && "管理者が追加"].filter(Boolean).join(" · ")}</span>
                  </p>
                  <p className="text-xs text-muted">{p.description}</p>
                  {p.dependencies.length > 0 && <p className="text-xs text-muted">必要なプラグイン: {p.dependencies.join("、")}</p>}
                </div>
                <a href={`/plugins/${p.name}.zip`} download aria-label={`${p.name} をダウンロード`} className={buttonVariants()}>
                  ダウンロード
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      {agent.marketplace.length > 0 && (
        <>
          <h3 className={heading}>Claude Code</h3>
          <p className="mb-1">マーケットプレイスから追加します。使用しないプラグインは省略できます。</p>
          <CopyText label="コマンド" text={agent.marketplace.join("\n")} hideLabel />
        </>
      )}
    </>
  );
}
