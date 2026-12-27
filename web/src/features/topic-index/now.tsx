import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { LoadingScreen } from "@/components/loading";
import { Message } from "@/components/message";
import { Screen } from "@/components/screen";
import { Refresh, ScreenHeader } from "@/components/screen-header";
import { Input, Select } from "@/components/ui/field";
import { shortWhen } from "@/lib/format";
import { nowQuery, type Row, type SectionId } from "./api";
import { DueText, TopicList } from "./topic-list";
import { patchNow, useWrites } from "./writes";

// 今やること (the topic index's 0059, decision 1): the user's own view.

export const SECTIONS: { id: SectionId; label: string; empty: string }[] = [
  { id: "mine", label: "担当", empty: "担当中のトピックはありません。" },
  { id: "attention", label: "アテンション", empty: "未確認のアテンションはありません。" },
  { id: "awaiting", label: "返事待ち", empty: "返事待ちのトピックはありません。" },
  { id: "triage", label: "割当待ち", empty: "割当待ちのトピックはありません。" },
];

export interface NowSearch {
  topic?: string;
  section?: SectionId;
}

type DueFilter = "" | "overdue" | "today";

const NO_MATCH = "該当するトピックはありません。";

const matches = (r: Row, q: string) => [r.title, ...r.counterparts].some((s) => s.toLowerCase().includes(q.toLowerCase()));

export function NowScreen({ search, enabled }: { search: NowSearch; enabled: boolean }) {
  const { data, error, isFetching, refetch } = useQuery(nowQuery);
  const { patches } = useWrites();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [list, setList] = useState("");
  const [due, setDue] = useState<DueFilter>("");

  const now = useMemo(() => data && patchNow(data, patches), [data, patches]);
  const filtered = q.trim() !== "" || list !== "" || due !== "";
  const sections = useMemo(
    () =>
      SECTIONS.map((s) => ({
        ...s,
        empty: filtered ? NO_MATCH : s.empty,
        rows: (now?.sections[s.id] ?? []).filter((r) => matches(r, q.trim()) && (list === "" || r.listId === list) && (due === "" || r.due?.state === due)),
      })),
    [now, q, list, due, filtered],
  );

  if (!now) {
    // Without anything kept from before, a failure has nothing to show beside it.
    if (error) throw error;
    return <LoadingScreen title="今やること" />;
  }

  const listName = (r: Row) => now.lists.find((l) => l.id === r.listId)?.name ?? "";
  const who = (r: Row) => r.counterparts.join("、");
  const above = (
    <>
      <ScreenHeader title="今やること">
        <Input type="search" aria-label="件名・相手で検索" placeholder="件名・相手で検索" value={q} onChange={(e) => setQ(e.target.value)} className="order-last w-full md:order-none md:w-56" />
        <Select aria-label="リスト" value={list} onChange={(e) => setList(e.target.value)} className="hidden max-w-44 md:block">
          <option value="">すべてのリスト</option>
          {now.lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
        <Select aria-label="期限" value={due} onChange={(e) => setDue(e.target.value as DueFilter)} className="hidden md:block">
          <option value="">すべての期限</option>
          <option value="overdue">期限切れ</option>
          <option value="today">本日期限</option>
        </Select>
        <Refresh at={now.at} busy={isFetching} onClick={() => refetch()} />
      </ScreenHeader>
      {!enabled && (
        <p className="border-b bg-surface px-3 py-2">
          トピック索引は無効です。新しいメッセージは取り込まれません。<Link to="/connections" className="text-primary underline">接続・連携を開く</Link>
        </p>
      )}
      {now.suggestions > 0 && (
        <Link to="/suggestions" className="flex min-h-11 items-center gap-2 border-b bg-selected px-3 font-semibold text-primary no-underline hover:underline md:min-h-8">
          <Sparkles aria-hidden size={15} />
          <span className="flex-1">エージェントの提案</span>
          <span>{now.suggestions} 件</span>
        </Link>
      )}
    </>
  );
  if (now.lists.length === 0) {
    return (
      <Screen>
        {above}
        <Message>
          参加中のリストがありません。<Link to="/lists" className="text-primary">リスト</Link>の「リストを追加」から始めてください。
        </Message>
      </Screen>
    );
  }
  return (
    <TopicList
      topic={search.topic}
      section={search.section}
      onOpen={(topic, replace) => void navigate({ to: "/now", search: { ...search, topic }, replace, resetScroll: false })}
      onSection={(section) => void navigate({ to: "/now", search: { section }, replace: true })}
      sections={sections}
      columns={[
        { label: "リスト", width: "96px", cell: listName },
        { label: "相手", width: "96px", cell: who },
        { label: "更新", width: "48px", cell: (r) => shortWhen(r.at) },
        { label: "期限", width: "60px", cell: (r) => <DueText due={r.due} /> },
      ]}
      marks={(r) => (
        <>
          {r.named && <span className="flex-none rounded bg-selected px-1.5 text-[11px] font-semibold text-primary">自分宛て</span>}
          {r.same > 0 && <span className="flex-none rounded bg-surface px-1.5 text-[11px] text-muted">同じ話題 +{r.same}</span>}
        </>
      )}
      meta={(r) => [shortWhen(r.at), listName(r), who(r)].filter(Boolean).join(" · ")}
      bulk={[
        { op: "dismiss", label: "完了にする", about: () => true, can: (r) => r.dismissible },
        { op: "acknowledge", label: "アテンションを解除", about: (r) => r.named || now.sections.attention.some((a) => a.id === r.id), can: () => true },
      ]}
      empty={filtered ? NO_MATCH : "対応が必要なトピックはありません。"}
      back="今やること"
    >
      {above}
    </TopicList>
  );
}
