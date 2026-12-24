import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CircleCheck, List, MessageSquare } from "lucide-react";
import type { Hit } from "@/components/palette";
import { useDebounced } from "@/lib/use-debounced";
import { doneQuery, listsQuery, topicsQuery } from "./api";

const SHOWN = 8;

/** What ⌘K finds in the topic index: the user's lists by name, topics by title or counterpart. */
export function useFindTopics(text: string, enabled: boolean): { hits: Hit[]; busy: boolean } {
  const navigate = useNavigate();
  const q = useDebounced(text);
  const filter = { list: "", q, assignee: "" };
  const on = enabled && q !== "";
  const lists = useQuery({ ...listsQuery, enabled });
  const open = useQuery({ ...topicsQuery(filter, SHOWN), enabled: on });
  const done = useInfiniteQuery({ ...doneQuery(filter), enabled: on });
  if (!enabled) return { hits: [], busy: false };
  const listName = (id: string) => lists.data?.lists.find((l) => l.id === id)?.name;
  const s = open.data?.sections;
  const rows = on ? [...(s ? [...s.triage.rows, ...s.active.rows, ...s.awaiting.rows].sort((a, b) => (a.at < b.at ? 1 : -1)) : []), ...(done.data?.pages[0]?.rows.slice(0, SHOWN) ?? [])] : [];
  return {
    busy: q !== text || open.isFetching || done.isFetching,
    hits: [
      ...(lists.data?.lists ?? [])
        .filter((l) => l.name.toLowerCase().includes(text.toLowerCase()))
        .map((l) => ({ key: `list:${l.id}`, icon: <List aria-hidden size={15} />, label: l.name, note: "リスト", go: () => void navigate({ to: "/lists", search: { list: l.id } }) })),
      ...rows.map((r) => ({
        key: r.id,
        icon: r.done ? <CircleCheck aria-label="完了" size={15} /> : <MessageSquare aria-hidden size={15} />,
        label: r.title,
        note: listName(r.listId),
        go: () => void navigate({ to: "/lists", search: { topic: r.id } }),
      })),
    ],
  };
}
