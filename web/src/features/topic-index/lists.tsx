import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Plus, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { Loading, LoadingScreen } from "@/components/loading";
import { Message } from "@/components/message";
import { Screen } from "@/components/screen";
import { Refresh, ScreenHeader } from "@/components/screen-header";
import { Button } from "@/components/ui/button";
import { InfoDialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { fullDay, shortWhen } from "@/lib/format";
import { useDebounced } from "@/lib/use-debounced";
import { doneQuery, type ListInfo, type Lists, listsQuery, type OpenSection, PAGE, type TeamRow, type TopicFilter, topicsQuery } from "./api";
import { type Column, DueText, TopicList } from "./topic-list";
import { patchTopics, useWrites } from "./writes";

// リスト (the topic index's 0059, decision 2): the team's view. Every topic of a list the user is a member of,
// or of all of them, whoever has it.

export type TeamSection = OpenSection | "done";

export const TEAM_SECTIONS: { id: TeamSection; label: string; empty: string }[] = [
  { id: "triage", label: "割当待ち", empty: "割当待ちのトピックはありません。" },
  { id: "active", label: "対応中", empty: "対応中のトピックはありません。" },
  { id: "awaiting", label: "返事待ち", empty: "返事待ちのトピックはありません。" },
  { id: "done", label: "完了", empty: "直近 7 日間に完了したトピックはありません。" },
];

export interface ListsSearch {
  list?: string;
  topic?: string;
  section?: TeamSection;
}

export function ListsScreen({ search }: { search: ListsSearch }) {
  const lists = useQuery(listsQuery);
  if (!lists.data) {
    if (lists.error) throw lists.error;
    return <LoadingScreen title="リスト" />;
  }
  // A list the user is no longer a member of, or never was: all of theirs.
  const chosen = lists.data.lists.find((l) => l.id === search.list);
  return <Team info={lists.data} chosen={chosen} search={search} refetchLists={lists.refetch} />;
}

type Asked = TopicFilter & { limit: number };
const sameAnswer = (a: Asked, b: Asked) => a.list === b.list && a.q === b.q && a.assignee === b.assignee && a.limit === b.limit;

function Team({ info, chosen, search, refetchLists }: { info: Lists; chosen: ListInfo | undefined; search: ListsSearch; refetchLists: () => unknown }) {
  const [text, setText] = useState("");
  const [assignee, setAssignee] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const paused = useDebounced(text.trim());
  const q = text.trim() && paused;
  const list = chosen?.id ?? "";
  // Another list starts without the narrowing of the last one.
  const [narrowedList, setNarrowedList] = useState(list);
  if (narrowedList !== list) {
    setNarrowedList(list);
    setText("");
    setAssignee("");
    setLimit(PAGE);
  }

  // What is asked for, and what is on the screen: the last answer stays whole until the next one is there,
  // unfinished and finished topics together.
  const asked = { list, q, assignee, limit };
  const askedOpen = useQuery(topicsQuery(asked, limit));
  const askedDone = useInfiniteQuery(doneQuery(asked));
  const [shown, setShown] = useState(asked);
  const held = !sameAnswer(asked, shown);
  if (held && askedOpen.data && !askedDone.isPending) setShown(asked);
  const open = useQuery(topicsQuery(shown, shown.limit));
  const done = useInfiniteQuery(doneQuery(shown));
  const shownList = info.lists.find((l) => l.id === shown.list);
  const { patches } = useWrites();
  const navigate = useNavigate();

  const view = useMemo(
    () => patchTopics(open.data, done.data?.pages.flatMap((p) => p.rows) ?? [], patches, { name: info.name || "自分", shared: (id) => !!info.lists.find((l) => l.id === id)?.shared }),
    [open.data, done.data, patches, info],
  );
  // The assignees to narrow by: the members of the list, the user first.
  const people = useMemo(() => {
    const all = new Map((chosen ? [chosen] : info.lists).filter((l) => l.shared).flatMap((l) => l.members.map((m) => [m.id, m.name] as const)));
    all.delete(info.userId);
    return [...all].filter(([, name]) => name !== "").sort((a, b) => a[1].localeCompare(b[1], "ja"));
  }, [chosen, info]);

  const toList = (list: string | undefined) => void navigate({ to: "/lists", search: { list, section: search.section }, replace: true });
  const refresh = () => {
    void refetchLists();
    void open.refetch();
    void done.refetch();
  };
  const option = (l: ListInfo) => (
    <option key={l.id} value={l.id}>
      {l.name} ({l.open})
    </option>
  );
  const above = (
    <>
      <ScreenHeader title="リスト">
        <Select aria-label="リスト" value={chosen?.id ?? ""} onChange={(e) => toList(e.target.value || undefined)} className="min-w-0 flex-1 lg:hidden">
          <option value="">すべてのリスト</option>
          {info.lists.filter((l) => !quiet(l) || l === chosen).map(option)}
          {info.lists.some((l) => quiet(l) && l !== chosen) && <optgroup label="0 件のリスト">{info.lists.filter((l) => quiet(l) && l !== chosen).map(option)}</optgroup>}
        </Select>
        <Input type="search" aria-label="件名・相手で検索" placeholder="件名・相手で検索" value={text} onChange={(e) => setText(e.target.value)} className="order-last w-full md:order-none md:w-56" />
        <Select aria-label="担当者" value={assignee} onChange={(e) => setAssignee(e.target.value)} className="hidden max-w-44 md:block">
          <option value="">すべての担当者</option>
          <option value={info.userId}>自分</option>
          {people.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <Refresh at={open.data?.at} busy={askedOpen.isFetching || askedDone.isFetching} onClick={refresh} />
      </ScreenHeader>
      {info.name === "" && <p className="border-b bg-surface px-3 py-2">表示名が未設定です。エージェント(Claude など)に「トピック索引での私の呼び方を〇〇にして」と依頼すると、設定できます。</p>}
    </>
  );

  if (info.lists.length === 0) {
    return (
      <Screen>
        {above}
        <Message action={<AddList guides={info.guides} />}>参加中のリストがありません。</Message>
      </Screen>
    );
  }
  if (askedOpen.error && !askedOpen.data) throw askedOpen.error;
  if (!view.sections) {
    return (
      <Screen>
        {above}
        <Loading />
      </Screen>
    );
  }
  const narrowed = shown.q !== "" || shown.assignee !== "";
  const { sections: s } = view;
  const next = done.data?.pages.at(-1)?.next;
  const sections = TEAM_SECTIONS.map((x) => {
    const empty = narrowed ? "該当するトピックはありません。" : x.empty;
    if (x.id === "done") {
      const more = done.isPending ? (
        <More text="読み込んでいます…" />
      ) : done.isError ? (
        <More text="完了したトピックを取得できませんでした。" label="再読み込み" onClick={() => done.refetch()} />
      ) : (
        next && <More text={`${fullDay(next.at)} 以降の完了分を${narrowed ? "検索" : "表示"}しました`} label={narrowed ? "続きを検索" : "さらに表示"} busy={done.isFetchingNextPage} onClick={() => done.fetchNextPage()} />
      );
      return { ...x, empty, rows: view.done, total: `${view.done.length}${next ? "+" : ""}`, more };
    }
    const { rows, total } = s[x.id];
    return { ...x, empty, rows, total, more: total > rows.length && <More text={`${total} 件中 ${rows.length} 件を表示しています`} label="さらに表示" busy={held || open.isFetching} onClick={() => setLimit(Math.min(1000, limit + 200))} /> };
  });

  const listName = (r: TeamRow) => info.lists.find((l) => l.id === r.listId)?.name ?? "";
  const assignees: Column<TeamRow> = { label: "担当", width: "84px", cell: (r) => r.assignees.join("、") };
  const triage = new Set(s.triage.rows.map((r) => r.id));
  return (
    <TopicList
      topic={search.topic}
      section={search.section}
      onOpen={(topic, replace) => void navigate({ to: "/lists", search: { ...search, topic }, replace, resetScroll: false })}
      onSection={(section) => void navigate({ to: "/lists", search: { list: chosen?.id, section }, replace: true })}
      sections={sections}
      scope={shown.list}
      held={held}
      columns={[
        ...(shownList ? [assignees, { label: "相手", width: "84px", cell: (r: TeamRow) => r.counterparts.join("、") }] : [{ label: "リスト", width: "84px", cell: listName }, assignees]),
        { label: "更新", width: "44px", cell: (r) => shortWhen(r.at) },
        { label: "期限", width: "44px", cell: (r) => (r.done ? null : <DueText due={r.due} />) },
      ]}
      meta={(r) => [shortWhen(r.at), !shownList && listName(r), r.assignees.length > 0 && `担当 ${r.assignees.join("、")}`, r.counterparts.join("、")].filter(Boolean).join(" · ")}
      bulk={[
        { op: "claim", label: "担当する", about: (r) => triage.has(r.id), can: (r) => r.claimable },
        { op: "dismiss", label: "完了にする", about: (r) => r.done === null, can: (r) => r.dismissible },
      ]}
      empty={narrowed ? "該当するトピックはありません。" : "トピックはありません。"}
      aside={<ListNav info={info} chosen={chosen?.id} onChoose={toList} />}
      heading={shownList ? <ListFacts list={shownList} /> : <AllLists />}
      back="リスト"
    >
      {above}
    </TopicList>
  );
}

/** Under a section's rows: how far they go, and what brings the rest. */
function More({ text, label, busy, onClick }: { text: string; label?: string; busy?: boolean; onClick?: () => void }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1 text-xs text-muted md:min-h-[34px]">
      {text}
      {label && (
        <Button disabled={busy} onClick={onClick}>
          {label}
        </Button>
      )}
    </div>
  );
}

const EMPTY_KEY = "empty-lists";

/** Nothing to do in it, and nothing wrong with it. */
const quiet = (l: ListInfo) => l.open === 0 && l.sync?.status !== "broken" && l.sync?.status !== "setup";

function ListNav({ info, chosen, onChoose }: { info: Lists; chosen: string | undefined; onChoose: (list: string | undefined) => void }) {
  const [all, setAll] = useState(() => localStorage.getItem(EMPTY_KEY) === "1");
  const hidden = (l: ListInfo) => quiet(l) && l.id !== chosen;
  const shown = info.lists.filter((l) => all || !hidden(l));
  const count = info.lists.filter(hidden).length;
  const toggle = () => {
    localStorage.setItem(EMPTY_KEY, all ? "0" : "1");
    setAll(!all);
  };
  const item = (id: string | undefined, name: string, open: number, trouble = false) => (
    <li key={id ?? ""}>
      <button type="button" aria-current={id === chosen || undefined} onClick={() => onChoose(id)} title={name} className={cn("flex h-[30px] w-full cursor-pointer items-center gap-1.5 px-3 text-left hover:bg-selected", id === chosen && "bg-selected font-bold text-primary")}>
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {trouble && <TriangleAlert aria-label="取り込み停止中" size={13} className="flex-none text-danger" />}
        <span className="flex-none text-xs font-medium text-muted">{open}</span>
      </button>
    </li>
  );
  const group = (label: string, lists: ListInfo[]) =>
    lists.length > 0 && (
      <section aria-label={label}>
        <h2 className="px-3 pt-3 pb-1 text-xs font-bold text-muted">{label}</h2>
        <ul>{lists.map((l) => item(l.id, l.name, l.open, l.sync?.status === "broken"))}</ul>
      </section>
    );
  return (
    <nav aria-label="リスト" className="relative flex w-[190px] flex-none flex-col overflow-y-auto border-r pt-1 pb-2">
      <ul>
        {item(
          undefined,
          "すべてのリスト",
          info.lists.reduce((n, l) => n + l.open, 0),
        )}
      </ul>
      {group(
        "共有リスト",
        shown.filter((l) => l.shared),
      )}
      {group(
        "個人リスト",
        shown.filter((l) => !l.shared),
      )}
      {count > 0 && (
        <button type="button" onClick={toggle} className="mt-2 h-7 flex-none cursor-pointer px-3 text-left text-xs text-primary hover:underline">
          {all ? "0 件のリストを非表示" : `0 件のリストを表示 (${count})`}
        </button>
      )}
      {info.guides.length > 0 && (
        <div className="px-3 pt-4">
          <AddList guides={info.guides} />
        </div>
      )}
    </nav>
  );
}

const SYNC = { ok: "取り込み中", setup: "準備中", broken: "取り込み停止中", disconnected: "接続解除済み" };

const factsClass = "flex flex-none flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-1.5 text-xs";

/** As tall as the facts of one list, so that the table keeps its place. A phone has the name in its menu. */
const AllLists = () => (
  <div className={cn(factsClass, "hidden lg:flex")}>
    <strong className="text-sm">すべてのリスト</strong>
  </div>
);

/** The chosen list: where it comes from, whether it is being read, and who else sees it. */
function ListFacts({ list }: { list: ListInfo }) {
  const { sync } = list;
  return (
    <div className={factsClass}>
      <strong className="text-sm">{list.name}</strong>
      <span className="text-muted">{[list.kindName, sync && SYNC[sync.status], sync?.at && `最終取り込み ${shortWhen(sync.at)}`].filter(Boolean).join(" · ")}</span>
      {list.shared && (
        <InfoDialog title={`${list.name}のメンバー`} trigger={<button type="button" className="-my-2 h-11 cursor-pointer text-primary underline md:my-0 md:h-auto">{`メンバー ${list.members.length} 人`}</button>}>
          <ul>
            {list.members.map((m) => (
              <li key={m.id} className="py-1">
                {m.name || "(表示名なし)"}
              </li>
            ))}
          </ul>
        </InfoDialog>
      )}
      {sync?.status === "broken" && (
        <p className="w-full text-danger">
          {sync.reason ? `${sync.reason}。` : ""}
          <Link to="/connections" className="text-primary underline">接続・連携</Link>
          で再接続してから、エージェントにリストの接続を依頼してください。
        </p>
      )}
      {sync?.status === "disconnected" && <p className="w-full text-muted">新しいメッセージは取り込まれません。これまでのトピックは閲覧できます。</p>}
    </div>
  );
}

function AddList({ guides }: { guides: Lists["guides"] }) {
  if (guides.length === 0) return null;
  return (
    <InfoDialog
      title="リストを追加"
      trigger={
        <Button>
          <Plus aria-hidden size={14} />
          リストを追加
        </Button>
      }
    >
      <p>エージェント(Claude など)に、次のように依頼します。</p>
      <ul className="mt-2">
        {guides.map((g) => (
          <li key={g.title} className="border-t py-2.5">
            <h3 className="font-semibold">{g.title}</h3>
            {g.text && <p className="text-xs text-muted">{g.text}</p>}
            <p className="mt-1">「{g.ask}」</p>
          </li>
        ))}
      </ul>
    </InfoDialog>
  );
}
