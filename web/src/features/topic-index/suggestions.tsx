import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { LoadingScreen } from "@/components/loading";
import { Message } from "@/components/message";
import { Pane, Screen } from "@/components/screen";
import { ScreenHeader } from "@/components/screen-header";
import { Button } from "@/components/ui/button";
import { Check } from "@/components/ui/field";
import { fullWhen } from "@/lib/format";
import { type Suggestion, suggestionsQuery } from "./api";
import { Detail } from "./topic";
import { keyOf, patchSuggestions, useWrites } from "./writes";

// 提案 (the topic index's 0056): what agents suggest, approved or declined one by one or together. An approved
// task waits at the top until an agent carries it out.

export function SuggestionsScreen() {
  const { data, error } = useQuery(suggestionsQuery);
  const { patches, decide, flush } = useWrites();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  if (!data) {
    if (error) throw error;
    return <LoadingScreen title="提案" />;
  }
  const { open, accepted, runUrl } = patchSuggestions(data, patches);
  const chosen = open.filter((s) => ticked.has(keyOf(s)));
  const toggle = (key: string) => setTicked((old) => (old.has(key) ? new Set([...old].filter((x) => x !== key)) : new Set([...old, key])));
  const decideChosen = (decision: "accepted" | "declined") => {
    decide(chosen, decision);
    setTicked(new Set());
  };
  // The agent reads the approvals from the server: send the ones still held before it starts. The tab opens
  // first, while the browser still counts it as the user's press.
  const run = async () => {
    const tab = window.open("about:blank", "_blank");
    await flush();
    if (tab) {
      tab.opener = null;
      tab.location.replace(runUrl!);
    } else location.assign(runUrl!);
  };

  return (
    <Screen>
      <ScreenHeader title="提案">
        {open.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 md:ml-2">
            <Check
              label="すべて選択"
              className="size-11 md:size-7"
              checked={chosen.length === open.length}
              ref={(box) => {
                if (box) box.indeterminate = chosen.length > 0 && chosen.length < open.length;
              }}
              onChange={() => setTicked(chosen.length === open.length ? new Set() : new Set(open.map(keyOf)))}
            />
            <Button variant="primary" disabled={chosen.length === 0} onClick={() => decideChosen("accepted")}>
              選択した提案を承認
            </Button>
            <Button disabled={chosen.length === 0} onClick={() => decideChosen("declined")}>
              却下
            </Button>
          </div>
        )}
      </ScreenHeader>
      <Pane>
        {accepted.length > 0 && (
          <section aria-label="実行待ち">
            <div className="flex min-h-[34px] items-center gap-1.5 border-b bg-surface px-3 py-1">
              <h2 className="text-xs font-bold">実行待ち</h2>
              <span className="flex-1 text-xs text-muted">{accepted.length}</span>
              {runUrl && (
                <Button variant="primary" onClick={run}>
                  エージェントで実行
                </Button>
              )}
            </div>
            <ul>
              {accepted.map((s) => (
                <Item key={keyOf(s)} suggestion={s}>
                  <Button onClick={() => decide([s], "cancel")}>承認を取り消す</Button>
                </Item>
              ))}
            </ul>
          </section>
        )}
        {open.length > 0 && (
          <section aria-label="承認待ち">
            <div className="flex h-[34px] items-center gap-1.5 border-b bg-surface px-3">
              <h2 className="text-xs font-bold">承認待ち</h2>
              <span className="text-xs text-muted">{open.length}</span>
            </div>
            <ul>
              {open.map((s) => (
                <Item key={keyOf(s)} suggestion={s} check={<Check label={`${s.label}を選択`} checked={ticked.has(keyOf(s))} onChange={() => toggle(keyOf(s))} className="w-11 self-stretch md:w-[34px]" />}>
                  <Button variant="primary" onClick={() => decide([s], "accepted")}>
                    承認
                  </Button>
                  <Button onClick={() => decide([s], "declined")}>却下</Button>
                </Item>
              ))}
            </ul>
          </section>
        )}
        {open.length + accepted.length === 0 && <Message>承認待ちの提案はありません。</Message>}
      </Pane>
    </Screen>
  );
}

function Item({ suggestion: s, check, children }: { suggestion: Suggestion; check?: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex border-b">
      {check}
      <div className={`flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 py-2 pr-3 ${check ? "" : "pl-3"}`}>
        <div className="min-w-0 flex-[1_1_320px]">
          <p className="font-semibold wrap-anywhere">{s.label}</p>
          <p className="flex min-w-0 gap-1.5 text-xs">
            <Link to="/now" search={{ topic: s.threadId }} className="min-w-0 truncate text-primary">
              {s.threadTitle}
            </Link>
            <span className="flex-none text-muted">{s.listName}</span>
          </p>
          <p className="text-xs text-muted wrap-anywhere">{[s.reason, s.agent, fullWhen(s.at)].filter(Boolean).join(" · ")}</p>
          <Detail text={s.detail} />
        </div>
        <div className="flex flex-none gap-1.5">{children}</div>
      </div>
    </li>
  );
}
