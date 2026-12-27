import { ChevronDown, ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AWAITING_NEXT } from "@/components/loading";
import { Message } from "@/components/message";
import { Pane, Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import { Check } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { dueDay } from "@/lib/format";
import { useWide } from "@/lib/use-wide";
import type { Due, Op } from "./api";
import { TopicPane } from "./topic";
import { type BulkOp, useWrites } from "./writes";

// What 今やること and リスト share (docs/adr/0017, decision 4): the topics in sections, the chosen one's
// detail, ticking several, and the keys. A wide screen shows every section in one table with the topic beside
// it; a phone shows one section at a time and opens the topic over the list.

/** What any row of a topic list has. */
export interface Line {
  id: string;
  title: string;
  due: Due | null;
  dismissible: boolean;
}

export interface Section<T extends Line, S extends string = string> {
  id: S;
  label: string;
  empty: string;
  rows: T[];
  /** How many there are in all, when `rows` is only the first of them. */
  total?: number | string;
  /** Under the rows: what loads the rest. */
  more?: ReactNode;
}

export interface Column<T> {
  label: string;
  /** Its width as a grid track. The title takes what is left. */
  width: string;
  cell: (row: T) => ReactNode;
}

export interface Bulk<T> {
  op: BulkOp;
  label: string;
  /** The ticked rows the button is about; none hides it. */
  about: (row: T) => boolean;
  /** Of those, the ones this can be done to here. */
  can: (row: T) => boolean;
}

export interface TopicListProps<T extends Line, S extends string> {
  /** The chosen topic, from the address. */
  topic: string | undefined;
  /** The section a phone shows, from the address. */
  section: S | undefined;
  onOpen: (topic: string | undefined, replace: boolean) => void;
  onSection: (section: S) => void;
  sections: Section<T, S>[];
  columns: Column<T>[];
  marks?: (row: T) => ReactNode;
  /** The line under the title on a phone, after the due date. */
  meta: (row: T) => string;
  bulk: Bulk<T>[];
  /** What the list is of: another scope starts at the top, with nothing ticked. */
  scope?: string;
  /** The rows are the last ones, until those that were asked for arrive. */
  held?: boolean;
  /** What to say when no section has a row. */
  empty: string;
  /** Left of the table on a wide screen. */
  aside?: ReactNode;
  /** What the rows are of. On a wide screen it stands beside `aside`, which stays in place when it changes. */
  heading?: ReactNode;
  /** The screen's name, on the way back from a topic on a phone. */
  back: string;
  /** Everything above the list. */
  children: ReactNode;
}

export function TopicList<T extends Line, S extends string>({ topic, section, onOpen, onSection, sections, columns, marks, meta, bulk, scope, held = false, empty, aside, heading, back, children }: TopicListProps<T, S>) {
  const { op, opMany } = useWrites();
  const wide = useWide();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [closed, setClosed] = useState<ReadonlySet<S>>(new Set());

  const current = section ?? sections.find((s) => s.rows.length > 0)?.id ?? sections[0]!.id;
  const shown = wide ? sections.filter((s) => !closed.has(s.id)).flatMap((s) => s.rows) : (sections.find((s) => s.id === current)?.rows ?? []);
  // Rows on their way out do not choose a topic: the one beside them stays until the new rows do.
  const first = shown[0]?.id;
  const [chosen, setChosen] = useState(topic ?? first);
  if (!held && chosen !== (topic ?? first)) setChosen(topic ?? first);
  const selected = topic ?? (wide ? (held ? chosen : first) : undefined);
  const [of, setOf] = useState(scope);
  if (of !== scope) {
    setOf(scope);
    setTicked(new Set());
  }

  // One column: a topic takes the place of the list, which comes back where it was left.
  const list = useRef<HTMLDivElement>(null);
  const left = useRef({ page: 0, pane: 0 });
  const reading = !wide && topic !== undefined;
  useLayoutEffect(() => {
    if (wide || reading || !(left.current.page || left.current.pane)) return;
    scrollTo(0, left.current.page);
    list.current?.scrollTo?.(0, left.current.pane);
    left.current = { page: 0, pane: 0 };
  }, [wide, reading]);

  // On a wide screen going from topic to topic leaves no trail in the history; on a phone, back returns to the list.
  const open = (id: string | undefined, replace = wide) => {
    if (!wide && id !== undefined && !reading) left.current = { page: scrollY, pane: list.current?.scrollTop ?? 0 };
    onOpen(id, replace);
  };
  const step = (by: 1 | -1) => {
    const next = shown[shown.findIndex((r) => r.id === selected) + by];
    if (next) open(next.id, true);
  };
  /** After an operation that takes the topic off the list: the next one on a wide screen, the list on a phone. */
  const leave = (id: string) => {
    const i = shown.findIndex((r) => r.id === id);
    if (!wide) open(undefined, true);
    else if (i >= 0) open((shown[i + 1] ?? shown[i - 1])?.id);
  };

  useEffect(() => {
    if (!wide) return;
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if ((event.target as Element).closest?.("input:not([type=checkbox]), select, textarea, [role=menu], [role=dialog]")) return;
      const key = event.key.toLowerCase();
      if (key === "j") step(1);
      else if (key === "k") step(-1);
      else if (key === "e") {
        const row = shown.find((r) => r.id === selected);
        if (!row?.dismissible || event.repeat) return;
        op(row, "dismiss" satisfies Op);
        leave(row.id);
      } else return;
      event.preventDefault();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  });

  if (!wide && topic) {
    return (
      <Pane key="topic">
        <TopicPane id={topic} title={shown.find((r) => r.id === topic)?.title} back={{ label: back, onClick: () => open(undefined, true) }} onLeave={leave} />
      </Pane>
    );
  }

  const tickedRows = shown.filter((r) => ticked.has(r.id));
  const toggle = (id: string) => setTicked((old) => (old.has(id) ? new Set([...old].filter((x) => x !== id)) : new Set([...old, id])));
  const bulkBar = tickedRows.length > 0 && (
    <div className="flex flex-wrap items-center gap-1.5">
      <strong className="mr-1">{tickedRows.length} 件を選択中</strong>
      {bulk.map((b, i) => {
        const about = tickedRows.filter(b.about);
        if (about.length === 0) return null;
        const press = () => {
          const rows = about.filter(b.can);
          opMany(rows, b.op, about.length - rows.length);
          setTicked(new Set());
        };
        return (
          <Button key={b.op} variant={i === 0 ? "primary" : "secondary"} onClick={press}>
            {b.label}
          </Button>
        );
      })}
      <Button onClick={() => setTicked(new Set())}>選択を解除</Button>
    </div>
  );
  // Inline: the columns differ from screen to screen, and Tailwind only knows class names it finds in the source.
  const grid = { gridTemplateColumns: ["minmax(0,1fr)", ...columns.map((c) => c.width)].join(" ") };
  const rowOf = (r: T) => {
    const props = { row: r, marks: marks?.(r), ticked: ticked.has(r.id), onTick: () => toggle(r.id), onOpen: () => open(r.id) };
    return wide ? <WideRow key={r.id} {...props} columns={columns} grid={grid} selected={r.id === selected} /> : <PhoneRow key={r.id} {...props} meta={meta(r)} />;
  };

  if (!wide) {
    const now = sections.find((s) => s.id === current)!;
    return (
      <Screen>
        {children}
        {heading}
        <div role="group" aria-label="表示する区分" className="flex flex-none gap-2 overflow-x-auto border-b px-3 py-2">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={s.id === current}
              onClick={() => {
                setTicked(new Set());
                onSection(s.id);
              }}
              className="h-11 flex-none cursor-pointer rounded-full border border-input px-3.5 font-semibold aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              {s.label} {s.total ?? s.rows.length}
            </button>
          ))}
        </div>
        <Pane key={`list ${scope}`} ref={list} aria-busy={held} className={cn(held && AWAITING_NEXT)}>
          {bulkBar && <div className="sticky top-0 z-[1] border-b bg-background px-3 py-2">{bulkBar}</div>}
          {shown.length > 0 ? <ul>{shown.map(rowOf)}</ul> : <Message>{now.empty}</Message>}
          {now.more}
        </Pane>
      </Screen>
    );
  }
  return (
    <Screen>
      {children}
      <div className="flex min-h-0 flex-1">
        {aside}
        <div className="flex min-w-0 flex-1 flex-col">
          {heading}
          <div className="flex min-h-0 flex-1">
            <section aria-label="トピック一覧" className={cn("flex min-w-0 flex-col border-r", aside ? "flex-[1.4]" : "flex-[1.15]")}>
              <div className="flex h-[34px] flex-none items-center border-b pr-3 pl-[34px] text-xs text-muted">
                {bulkBar || (
                  <div className="grid flex-1 items-center gap-x-2.5" style={grid}>
                    <span>件名</span>
                    {columns.map((c) => (
                      <span key={c.label}>{c.label}</span>
                    ))}
                  </div>
                )}
              </div>
              <Pane key={scope} aria-busy={held} className={cn(held && AWAITING_NEXT)}>
                {sections.map((s) => {
                  const expanded = !closed.has(s.id);
                  return (
                    <section key={s.id} aria-label={s.label}>
                      <button
                        type="button"
                        aria-expanded={expanded}
                        onClick={() => setClosed((old) => (old.has(s.id) ? new Set([...old].filter((x) => x !== s.id)) : new Set([...old, s.id])))}
                        className="sticky top-0 z-[1] flex h-[27px] w-full cursor-pointer items-center gap-1.5 border-b bg-surface px-2.5 text-xs font-bold"
                      >
                        {expanded ? <ChevronDown aria-hidden size={14} className="text-muted" /> : <ChevronRight aria-hidden size={14} className="text-muted" />}
                        {s.label}
                        <span className="font-medium text-muted">{s.total ?? s.rows.length}</span>
                      </button>
                      {expanded && <ul>{s.rows.map(rowOf)}</ul>}
                      {expanded && s.more}
                    </section>
                  );
                })}
              </Pane>
            </section>
            <Pane role="region" aria-label="トピック詳細">
              {selected ? <TopicPane id={selected} title={shown.find((r) => r.id === selected)?.title} onLeave={leave} /> : <Message>{empty}</Message>}
            </Pane>
          </div>
        </div>
      </div>
    </Screen>
  );
}

export function DueText({ due, long }: { due: Due | null; long?: boolean }) {
  if (!due) return null;
  const text = due.state === "today" ? "本日" : dueDay(due.at);
  return (
    <span className={cn("whitespace-nowrap", due.state === "overdue" ? "font-semibold text-danger" : due.state === "today" && "font-semibold text-warning")}>
      {long ? `${due.kind === "reply" ? "返事期限" : "期限"} ${text}${due.state === "overdue" ? "(超過)" : ""}` : text}
      {!long && due.state === "overdue" && <span className="sr-only">(期限切れ)</span>}
    </span>
  );
}

interface RowProps<T> {
  row: T;
  marks: ReactNode;
  ticked: boolean;
  onTick: () => void;
  onOpen: () => void;
}

function PhoneRow<T extends Line>({ row, marks, meta, ticked, onTick, onOpen }: RowProps<T> & { meta: string }) {
  return (
    <li className="flex border-b">
      <Check label={`${row.title}を選択`} checked={ticked} onChange={onTick} className="w-11" />
      <button type="button" onClick={onOpen} className="min-h-14 min-w-0 flex-1 cursor-pointer py-2.5 pr-3 text-left">
        <span className="line-clamp-2 text-[15px] leading-snug font-semibold">{row.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          <DueText due={row.due} long />
          {marks}
          <span className="min-w-0 truncate">{meta}</span>
        </span>
      </button>
    </li>
  );
}

function WideRow<T extends Line>({ row, marks, columns, grid, selected, ticked, onTick, onOpen }: RowProps<T> & { columns: Column<T>[]; grid: { gridTemplateColumns: string }; selected: boolean }) {
  const line = useRef<HTMLLIElement>(null);
  // J and K, and an address that names a topic, can choose one the pane does not show.
  useEffect(() => {
    if (selected) line.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);
  return (
    // The margin is the height of the section's heading, which stays at the top of the pane.
    <li ref={line} className={cn("flex h-[30px] scroll-mt-[27px] border-b", selected && "bg-selected")}>
      <Check label={`${row.title}を選択`} checked={ticked} onChange={onTick} className="w-[34px]" />
      <button type="button" aria-current={selected || undefined} onClick={onOpen} title={row.title} style={grid} className="grid min-w-0 flex-1 cursor-pointer items-center gap-x-2.5 pr-3 text-left -outline-offset-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{row.title}</span>
          {marks}
        </span>
        {columns.map((c) => (
          <span key={c.label} className="truncate text-xs text-muted">
            {c.cell(row)}
          </span>
        ))}
      </button>
    </li>
  );
}

