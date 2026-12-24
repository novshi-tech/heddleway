import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Message } from "@/components/message";
import { ScreenHeader } from "@/components/screen-header";
import { Button } from "@/components/ui/button";
import { Check, Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { dueDay, shortWhen } from "@/lib/format";
import { useWide } from "@/lib/use-wide";
import { type Due, type Now, nowQuery, type Row, type SectionId } from "./api";
import { TopicPane } from "./topic";
import { patchNow, useWrites } from "./writes";

// 今やること (the topic index's 0059, decision 1): the user's own view. A wide screen shows every section in one
// table with the topic beside it; a phone shows one section at a time and opens the topic over the list.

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

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_96px_96px_48px_60px] items-center gap-x-2.5";

const matches = (r: Row, q: string) => [r.title, ...r.counterparts].some((s) => s.toLowerCase().includes(q.toLowerCase()));

export function NowScreen({ search, enabled }: { search: NowSearch; enabled: boolean }) {
  const { data, error, isFetching, refetch } = useQuery(nowQuery);
  const { patches, op, opMany } = useWrites();
  const wide = useWide();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [list, setList] = useState("");
  const [due, setDue] = useState<DueFilter>("");
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [closed, setClosed] = useState<ReadonlySet<SectionId>>(new Set());

  const now = useMemo(() => data && patchNow(data, patches), [data, patches]);
  const sections = useMemo(
    () =>
      SECTIONS.map((s) => ({
        ...s,
        rows: (now?.sections[s.id] ?? []).filter((r) => matches(r, q.trim()) && (list === "" || r.listId === list) && (due === "" || r.due?.state === due)),
      })),
    [now, q, list, due],
  );
  const current = search.section ?? sections.find((s) => s.rows.length > 0)?.id ?? "mine";
  const shown = wide ? sections.filter((s) => !closed.has(s.id)).flatMap((s) => s.rows) : (sections.find((s) => s.id === current)?.rows ?? []);
  const selected = search.topic ?? (wide ? shown[0]?.id : undefined);

  // On a wide screen going from topic to topic leaves no trail in the history; on a phone, back returns to the list.
  const open = (topic: string | undefined, replace = wide) => navigate({ to: "/now", search: { ...search, topic }, replace });
  const step = (by: 1 | -1) => {
    const next = shown[shown.findIndex((r) => r.id === selected) + by];
    if (next) void open(next.id, true);
  };
  /** After an operation that takes the topic off the list: the next one on a wide screen, the list on a phone. */
  const leave = (id: string) => {
    const i = shown.findIndex((r) => r.id === id);
    if (!wide) void open(undefined, true);
    else if (i >= 0) void open((shown[i + 1] ?? shown[i - 1])?.id);
  };

  useEffect(() => {
    if (!wide) return;
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if ((event.target as Element).closest?.("input:not([type=checkbox]), select, textarea, [role=menu]")) return;
      const key = event.key.toLowerCase();
      if (key === "j") step(1);
      else if (key === "k") step(-1);
      else if (key === "e") {
        const row = shown.find((r) => r.id === selected);
        if (!row?.dismissible || event.repeat) return;
        op(row, "dismiss");
        leave(row.id);
      } else return;
      event.preventDefault();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  });

  if (!now) {
    // Without anything kept from before, a failure has nothing to show beside it.
    if (error) throw error;
    return <Message>読み込んでいます…</Message>;
  }

  if (!wide && search.topic) return <TopicPane id={search.topic} onBack={() => open(undefined, true)} onLeave={leave} />;

  const tickedRows = shown.filter((r) => ticked.has(r.id));
  const toggle = (id: string) => setTicked((old) => (old.has(id) ? new Set([...old].filter((x) => x !== id)) : new Set([...old, id])));
  const hasAttention = (r: Row) => r.named || now.sections.attention.some((a) => a.id === r.id);
  const bulk = (kind: "dismiss" | "acknowledge") => {
    const rows = tickedRows.filter((r) => (kind === "dismiss" ? r.dismissible : hasAttention(r)));
    opMany(rows, kind, kind === "dismiss" ? tickedRows.length - rows.length : 0);
    setTicked(new Set());
  };

  const bulkBar = tickedRows.length > 0 && (
    <div className="flex flex-wrap items-center gap-1.5">
      <strong className="mr-1">{tickedRows.length} 件を選択中</strong>
      <Button variant="primary" onClick={() => bulk("dismiss")}>
        完了にする
      </Button>
      {tickedRows.some(hasAttention) && <Button onClick={() => bulk("acknowledge")}>アテンションを解除</Button>}
      <Button onClick={() => setTicked(new Set())}>選択を解除</Button>
    </div>
  );
  const filtered = q.trim() !== "" || list !== "" || due !== "";
  const rowOf = (r: Row) => <TopicRow key={r.id} row={r} wide={wide} now={now} selected={wide && r.id === selected} ticked={ticked.has(r.id)} onTick={() => toggle(r.id)} onOpen={() => open(r.id)} />;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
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
        <span className="ml-auto text-xs text-muted">最終更新 {shortWhen(now.at)}</span>
        <button type="button" aria-label="再読み込み" onClick={() => refetch()} className="-m-2 grid size-11 cursor-pointer place-items-center rounded-md text-muted hover:bg-surface md:m-0 md:size-7">
          <RefreshCw aria-hidden size={15} className={cn(isFetching && "animate-spin")} />
        </button>
      </ScreenHeader>
      {!enabled && (
        <p className="border-b bg-surface px-3 py-2">
          トピック索引は無効です。新しいメッセージは取り込まれません。<a href="/connections" className="text-primary underline">接続・連携を開く</a>
        </p>
      )}
      {now.suggestions > 0 && (
        <Link to="/suggestions" className="flex min-h-11 items-center gap-2 border-b bg-selected px-3 font-semibold text-primary no-underline hover:underline md:min-h-8">
          <Sparkles aria-hidden size={15} />
          <span className="flex-1">エージェントの提案</span>
          <span>{now.suggestions} 件</span>
        </Link>
      )}
      {now.lists.length === 0 ? (
        <Message>参加中のリストがありません。エージェント(Claude など)に「トピック索引にメールを接続して」と依頼すると、トピックを表示します。</Message>
      ) : wide ? (
        <div className="flex min-h-0 flex-1">
          <section aria-label="トピック一覧" className="flex min-w-0 flex-[1.15] flex-col border-r">
            <div className="flex h-[34px] flex-none items-center border-b pr-3 pl-[34px] text-xs text-muted">
              {bulkBar || (
                <div className={cn(COLUMNS, "flex-1")}>
                  <span>件名</span>
                  <span>リスト</span>
                  <span>相手</span>
                  <span>更新</span>
                  <span>期限</span>
                </div>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {sections.map((s) => {
                const open = !closed.has(s.id);
                return (
                  <section key={s.id} aria-label={s.label}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setClosed((old) => (old.has(s.id) ? new Set([...old].filter((x) => x !== s.id)) : new Set([...old, s.id])))}
                      className="sticky top-0 z-[1] flex h-[27px] w-full cursor-pointer items-center gap-1.5 border-b bg-surface px-2.5 text-xs font-bold"
                    >
                      {open ? <ChevronDown aria-hidden size={14} className="text-muted" /> : <ChevronRight aria-hidden size={14} className="text-muted" />}
                      {s.label}
                      <span className="font-medium text-muted">{s.rows.length}</span>
                    </button>
                    {open && <ul>{s.rows.map(rowOf)}</ul>}
                  </section>
                );
              })}
            </div>
          </section>
          <section aria-label="トピック詳細" className="min-w-0 flex-1 overflow-y-auto">
            {selected ? <TopicPane key={selected} id={selected} onLeave={leave} /> : <Message>{filtered ? "該当するトピックはありません。" : "対応が必要なトピックはありません。"}</Message>}
          </section>
        </div>
      ) : (
        <>
          <div role="group" aria-label="表示する区分" className="flex gap-2 overflow-x-auto border-b px-3 py-2">
            {sections.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === current}
                onClick={() => {
                  setTicked(new Set());
                  void navigate({ to: "/now", search: { section: s.id }, replace: true });
                }}
                className="h-11 flex-none cursor-pointer rounded-full border border-input px-3.5 font-semibold aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              >
                {s.label} {s.rows.length}
              </button>
            ))}
          </div>
          {bulkBar && <div className="sticky top-0 z-[1] border-b bg-background px-3 py-2">{bulkBar}</div>}
          {shown.length > 0 ? <ul>{shown.map(rowOf)}</ul> : <Message>{filtered ? "該当するトピックはありません。" : sections.find((s) => s.id === current)!.empty}</Message>}
        </>
      )}
    </div>
  );
}

function DueText({ due, long }: { due: Due | null; long?: boolean }) {
  if (!due) return null;
  const text = due.state === "today" ? "本日" : dueDay(due.at);
  return (
    <span className={cn("whitespace-nowrap", due.state === "overdue" ? "font-semibold text-danger" : due.state === "today" && "font-semibold text-warning")}>
      {long ? `${due.kind === "reply" ? "返事期限" : "期限"} ${text}${due.state === "overdue" ? "(超過)" : ""}` : text}
      {!long && due.state === "overdue" && <span className="sr-only">(期限切れ)</span>}
    </span>
  );
}

function TopicRow({ row, wide, now, selected, ticked, onTick, onOpen }: { row: Row; wide: boolean; now: Now; selected: boolean; ticked: boolean; onTick: () => void; onOpen: () => void }) {
  const list = now.lists.find((l) => l.id === row.listId)?.name ?? "";
  const who = row.counterparts.join("、");
  const marks = (
    <>
      {row.named && <span className="flex-none rounded bg-selected px-1.5 text-[11px] font-semibold text-primary">自分宛て</span>}
      {row.same > 0 && <span className="flex-none rounded bg-surface px-1.5 text-[11px] text-muted">同じ話題 +{row.same}</span>}
    </>
  );
  if (!wide) {
    return (
      <li className="flex border-b">
        <Check label={`${row.title}を選択`} checked={ticked} onChange={onTick} className="w-11" />
        <button type="button" onClick={onOpen} className="min-h-14 min-w-0 flex-1 cursor-pointer py-2.5 pr-3 text-left">
          <span className="line-clamp-2 text-[15px] leading-snug font-semibold">{row.title}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
            <DueText due={row.due} long />
            {marks}
            <span className="min-w-0 truncate">{[shortWhen(row.at), list, who].filter(Boolean).join(" · ")}</span>
          </span>
        </button>
      </li>
    );
  }
  return (
    <li className={cn("flex h-[30px] border-b", selected && "bg-selected")}>
      <Check label={`${row.title}を選択`} checked={ticked} onChange={onTick} className="w-[34px]" />
      <button type="button" aria-current={selected || undefined} onClick={onOpen} title={row.title} className={cn(COLUMNS, "min-w-0 flex-1 cursor-pointer pr-3 text-left -outline-offset-2")}>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{row.title}</span>
          {marks}
        </span>
        <span className="truncate text-xs text-muted">{list}</span>
        <span className="truncate text-xs text-muted">{who}</span>
        <span className="truncate text-xs text-muted">{shortWhen(row.at)}</span>
        <span className="truncate text-xs">
          <DueText due={row.due} />
        </span>
      </button>
    </li>
  );
}
