import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Message } from "@/components/message";
import { ResultLine, useOperations } from "@/components/operations";
import { Facts, RowName, Table } from "@/components/panel";
import { ScreenHeader } from "@/components/screen-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogActions, DialogBody, DialogBox, DialogTop } from "@/components/ui/dialog";
import { ErrorText, Field } from "@/components/ui/field";
import { fullDay } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { ADMIN, deletePlugin, pluginsQuery, uploadPlugin } from "./api";

// プラグイン管理: what the users download for their agents.

export function PluginsScreen() {
  const { data, error } = useQuery(pluginsQuery);
  const operations = useOperations([ADMIN, "settings"]);
  const [detail, setDetail] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  if (!data) {
    if (error) throw error;
    return <Message>読み込んでいます…</Message>;
  }
  const chosen = data.plugins.find((p) => p.name === detail);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader title="プラグイン管理">
        <Button variant="primary" className="ml-auto" onClick={() => setAdding(true)}>
          <Plus aria-hidden size={14} />
          追加
        </Button>
      </ScreenHeader>
      <ResultLine text={operations.said} onClose={operations.clear} />
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <p className="mb-3 text-muted">すべてのユーザーの「接続・連携」で配布します。</p>
        <Table
          label="プラグイン"
          rows={data.plugins.map((p) => ({ ...p, key: p.name }))}
          columns={[
            { label: "名称", cell: (p) => <RowName onClick={() => setDetail(p.name)}>{p.name}</RowName> },
            { label: "バージョン", className: "w-24", cell: (p) => p.version },
            { label: "登録元", className: "w-20", cell: (p) => <span className="text-muted">{p.uploaded ? "画面" : "標準"}</span> },
            { label: "更新日", wideOnly: true, className: "w-28", cell: (p) => <span className="text-muted">{p.uploaded && fullDay(p.uploaded.at)}</span> },
          ]}
        />
      </div>
      <Dialog open={adding} onOpenChange={setAdding}>
        {adding && (
          <DialogBox>
            <DialogTop title="プラグインの追加" />
            <DialogBody>
              <Upload
                onSaved={(name) => {
                  setAdding(false);
                  void operations.changed(`${name} を追加しました。`);
                }}
              />
            </DialogBody>
          </DialogBox>
        )}
      </Dialog>
      <Dialog open={chosen !== undefined} onOpenChange={(open) => !open && setDetail(null)}>
        {chosen && (
          <DialogBox>
            <DialogTop title={chosen.name} />
            <DialogBody>
              <Facts
                items={[
                  ["バージョン", chosen.version],
                  ["説明", chosen.description],
                  ...(chosen.dependencies.length > 0 ? [["必要なプラグイン", chosen.dependencies.join("、")] as [string, string]] : []),
                  ["登録元", chosen.uploaded ? "画面" : "標準(デプロイ時に更新)"],
                  ...(chosen.uploaded ? ([["更新日", fullDay(chosen.uploaded.at)], ["サイズ", `${Math.ceil(chosen.uploaded.size / 1024)} KB`]] as [string, string][]) : []),
                ]}
              />
              <DialogActions>
                {chosen.uploaded && (
                  <Button
                    variant="danger"
                    onClick={() => {
                      setDetail(null);
                      operations.ask({ title: `${chosen.name} を削除`, text: "配布を停止します。追加済みのエージェントには影響しません。", action: "削除" }, () => deletePlugin(chosen.name), `${chosen.name} を削除しました。`);
                    }}
                  >
                    削除
                  </Button>
                )}
                <a href={`/plugins/${chosen.name}.zip`} download className={buttonVariants()}>
                  ダウンロード
                </a>
              </DialogActions>
            </DialogBody>
          </DialogBox>
        )}
      </Dialog>
      {operations.confirm}
    </div>
  );
}

function Upload({ onSaved }: { onSaved: (name: string) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const { busy, error, run } = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (file) void run(() => uploadPlugin(file), ({ name }) => onSaved(name));
  };
  return (
    <form onSubmit={submit}>
      <Field label="zip ファイル" note=".claude-plugin/plugin.json を含む zip ファイル(2 MB まで)を指定します。画面で追加した同じ名前のプラグインは置き換えます。">
        <input type="file" accept=".zip,application/zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="w-full text-xs file:mr-2.5 file:h-11 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-input file:bg-background file:px-3 file:font-semibold file:text-foreground md:file:h-7" />
      </Field>
      <ErrorText>{error}</ErrorText>
      <DialogActions>
        <Button type="submit" variant="primary" disabled={busy || !file}>
          {busy ? "追加しています…" : "追加"}
        </Button>
      </DialogActions>
    </form>
  );
}
