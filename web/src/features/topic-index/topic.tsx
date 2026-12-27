import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { AWAITING_NEXT, Loading } from "@/components/loading";
import { Message } from "@/components/message";
import { Button, buttonVariants } from "@/components/ui/button";
import { Refused } from "@/lib/api";
import { cn } from "@/lib/cn";
import { dueDay, fullWhen } from "@/lib/format";
import { type Entry, type Op, type Suggestion, type Topic, topicQuery } from "./api";
import { patchTopic, useWrites } from "./writes";

const LABEL: Record<Op, string> = { claim: "担当する", release: "担当を解除", acknowledge: "アテンションを解除", dismiss: "完了にする", reopen: "再開する" };

const titleClass = "px-4 py-2.5 text-[17px] leading-snug font-bold wrap-anywhere md:text-[15px]";

/** The operation to put first: take an unassigned topic, then look at what is addressed to the user, then finish it. */
function primaryOf(topic: Topic): Op | undefined {
  const order: Op[] = topic.triage ? ["claim", "acknowledge", "dismiss", "reopen"] : ["acknowledge", "dismiss", "reopen"];
  return order.find((op) => topic.actions.includes(op));
}

/**
 * A topic and what can be done with it. The one before it stays, out of reach, until it arrives.
 * `title`: what the list already knows. `onLeave`: an operation took it off the list.
 */
export function TopicPane({ id, title, back: to, onLeave }: { id: string; title?: string; back?: { label: string; onClick: () => void }; onLeave: (id: string) => void }) {
  const { data, error, refetch, isPlaceholderData: before } = useQuery({ ...topicQuery(id), placeholderData: keepPreviousData });
  // A topic starts at its top, however far down the last one was read.
  const top = useRef<HTMLDivElement>(null);
  const reading = data?.id ?? id;
  useLayoutEffect(() => {
    top.current?.closest("[data-pane]")?.scrollTo?.(0, 0);
    scrollTo(0, 0);
  }, [reading]);
  const { patches, op } = useWrites();
  const back = to && (
    <button type="button" onClick={to.onClick} className="flex h-11 cursor-pointer items-center gap-1.5 px-3 text-primary">
      <ArrowLeft aria-hidden size={18} />
      {to.label}
    </button>
  );
  if (!data) {
    const gone = error instanceof Refused;
    return (
      <div ref={top} className="flex flex-1 flex-col">
        {back}
        {title && !error && <h2 className={titleClass}>{title}</h2>}
        {error ? (
          <Message action={!gone && <Button onClick={() => refetch()}>再読み込み</Button>}>{gone ? "トピックが見つかりません。" : "データを取得できませんでした。"}</Message>
        ) : (
          <Loading />
        )}
      </div>
    );
  }
  const topic = patchTopic(data, patches);
  const primary = primaryOf(topic);
  const press = (kind: Op) => {
    op(topic, kind);
    if (kind === "dismiss" || kind === "acknowledge") onLeave(topic.id);
  };
  const facts = [
    ["リスト", topic.list.name],
    ["担当", topic.assignees.join("、") || (topic.triage ? "未割当" : "")],
    ["相手", topic.counterparts.join("、")],
    ["状態", topic.done === "here" ? "完了" : topic.done === "source" ? "参照元で完了" : topic.status],
    [topic.due?.kind === "reply" ? "返事期限" : "期限", topic.due && `${dueDay(topic.due.at)}${topic.due.state === "overdue" ? "(超過)" : topic.due.state === "today" ? "(本日)" : ""}`],
  ].filter((f): f is [string, string] => !!f[1]);
  const same = topic.linked.filter((l) => l.same);
  const related = topic.linked.filter((l) => !l.same);

  return (
    <div ref={top}>
      {back}
      <article key={topic.id} inert={before} aria-busy={before} className={cn(before && AWAITING_NEXT)}>
        <header className="border-b px-4 py-2.5">
          <h2 className="text-[17px] leading-snug font-bold wrap-anywhere md:text-[15px]">{topic.title}</h2>
          <dl className="mt-1 mb-2.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
            {facts.map(([name, value]) => (
              <div key={name} className="flex min-w-0 gap-1">
                <dt className="flex-none text-muted">{name}</dt>
                <dd className={name.endsWith("期限") && topic.due?.state === "overdue" ? "font-semibold text-danger" : "wrap-anywhere"}>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap gap-1.5">
            {[...topic.actions].sort((a, b) => Number(b === primary) - Number(a === primary)).map((kind) => (
              <Button key={kind} variant={kind === primary ? "primary" : "secondary"} onClick={() => press(kind)}>
                {LABEL[kind]}
              </Button>
            ))}
            {topic.agentUrl && (
              <a href={topic.agentUrl} target="_blank" rel="noopener noreferrer" className={buttonVariants()}>
                エージェントに依頼
              </a>
            )}
            {topic.source && (
              <a href={topic.source.url} target="_blank" rel="noopener noreferrer" className={buttonVariants()}>
                {topic.source.label}
              </a>
            )}
          </div>
        </header>
        {topic.suggestions.map((s) => (
          <TopicSuggestion key={s.suggestionId} suggestion={s} />
        ))}
        <Linked title="同じ話題" items={same} />
        <Linked title="関連するトピック" items={related} />
        <h3 className="px-4 pt-3 pb-1 text-xs font-bold text-muted">履歴</h3>
        <ol>
          {topic.entries.map((e, i) => (
            <EntryItem key={`${e.at}-${i}`} entry={e} />
          ))}
        </ol>
      </article>
    </div>
  );
}

function TopicSuggestion({ suggestion }: { suggestion: Suggestion }) {
  const { decide } = useWrites();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-selected px-4 py-2">
      <div className="min-w-0 flex-[1_1_240px]">
        <p>
          <strong className="text-primary">提案</strong> {suggestion.label}
        </p>
        <p className="text-xs text-muted">{suggestion.reason}</p>
        <Detail text={suggestion.detail} />
      </div>
      <div className="flex gap-1.5">
        <Button variant="primary" onClick={() => decide([suggestion], "accepted")}>
          承認
        </Button>
        <Button onClick={() => decide([suggestion], "declined")}>却下</Button>
      </div>
    </div>
  );
}

/** What an agent would do, in full: the recipient and the text of a message, for instance. */
export function Detail({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <details className="mt-1">
      <summary className="flex min-h-11 cursor-pointer items-center text-xs text-primary md:min-h-0">作業内容を表示</summary>
      <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{text}</p>
    </details>
  );
}

function Linked({ title, items }: { title: string; items: Topic["linked"] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="px-4 pt-3 pb-1 text-xs font-bold text-muted">{title}</h3>
      <ul>
        {items.map((l) => (
          <li key={l.id} className="border-b">
            <Link to="." search={(old) => ({ ...old, topic: l.id })} className="flex min-h-11 items-center gap-2 px-4 text-foreground no-underline hover:bg-surface md:min-h-[30px]">
              <span className="min-w-0 flex-1 truncate">{l.title}</span>
              <span className="flex-none text-xs text-muted">{[l.listName, l.dismissed && "完了"].filter(Boolean).join(" · ")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function EntryItem({ entry: e }: { entry: Entry }) {
  const from = e.fromLinked && <span className="truncate text-muted">{`${e.fromSame ? "同じ話題" : "関連"}: ${e.fromLinked}`}</span>;
  if (!e.signal && !e.note) {
    return (
      <li className="flex gap-2 border-b px-4 py-1.5 text-xs text-muted">
        <span className="min-w-0 flex-1">{e.text ?? e.kind}</span>
        <time dateTime={e.at}>{fullWhen(e.at)}</time>
      </li>
    );
  }
  const kind = e.note ? "メモ" : e.signal!.direction === "outbound" ? "送信" : "受信";
  const to = e.signal && e.signal.to.length > 0 ? `宛先: ${e.signal.to.slice(0, 3).join("、")}${e.signal.to.length > 3 ? ` 他 ${e.signal.to.length - 3} 件` : ""}` : null;
  return (
    <li className="border-b px-4 pt-1.5 pb-2">
      <p className="flex items-baseline gap-2 text-xs">
        <strong className="min-w-0 truncate">{e.note?.author ?? e.signal!.from}</strong>
        <span className="flex-none text-muted">{kind}</span>
        {from}
        <time dateTime={e.at} className="ml-auto flex-none text-muted">
          {fullWhen(e.at)}
        </time>
      </p>
      {to && <p className="truncate text-xs text-muted">{[to, e.signal!.attachments > 0 && `添付 ${e.signal!.attachments} 件`].filter(Boolean).join(" · ")}</p>}
      {e.signal?.subject && <p className="mt-0.5 font-semibold wrap-anywhere">{e.signal.subject}</p>}
      <Body text={e.note?.body ?? e.signal!.body} />
    </li>
  );
}

const SHOWN = 600;

function Body({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const body = text.trim();
  const cut = !all && body.length > SHOWN;
  return (
    <>
      <p className="mt-0.5 whitespace-pre-wrap wrap-anywhere">{cut ? `${body.slice(0, SHOWN)}…` : body}</p>
      {cut && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 cursor-pointer text-xs text-primary md:min-h-7">
          続きを表示
        </button>
      )}
    </>
  );
}
