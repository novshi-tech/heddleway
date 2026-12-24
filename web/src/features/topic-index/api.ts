import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api, keptQuery } from "@/lib/api";
import { keep, kept } from "@/lib/kept";

// The topic index's API for its screens. The types match topic-index/src/http/ui.ts.

export const FEATURE = "topic-index";

export type SectionId = "mine" | "attention" | "awaiting" | "triage";
export type Op = "claim" | "release" | "acknowledge" | "dismiss" | "reopen";
export type Decision = "accepted" | "declined" | "cancel";

export interface Due {
  at: string;
  kind: "task" | "reply";
  state: "overdue" | "today" | null;
}

export interface Row {
  id: string;
  title: string;
  listId: string;
  at: string;
  due: Due | null;
  named: boolean;
  same: number;
  counterparts: string[];
  dismissible: boolean;
}

export interface Now {
  at: string;
  lists: { id: string; name: string; shared: boolean }[];
  suggestions: number;
  sections: Record<SectionId, Row[]>;
}

export interface Suggestion {
  threadId: string;
  suggestionId: string;
  threadTitle: string;
  listName: string;
  label: string;
  detail: string | null;
  reason: string;
  agent: string | null;
  at: string;
}

export interface Suggestions {
  open: Suggestion[];
  accepted: Suggestion[];
  runUrl: string | null;
}

export interface Entry {
  at: string;
  kind: string;
  fromLinked: string | null;
  fromSame?: boolean;
  signal?: { direction: "inbound" | "outbound"; from: string; to: string[]; subject?: string; body: string; attachments: number };
  note?: { body: string; author: string };
  text?: string;
}

export interface Topic {
  id: string;
  title: string;
  list: { id: string; name: string; kind: string | null; shared: boolean };
  assignees: string[];
  triage: boolean;
  counterparts: string[];
  status: string | null;
  due: Due | null;
  done: "here" | "source" | null;
  actions: Op[];
  source: { url: string; label: string } | null;
  agentUrl: string | null;
  suggestions: Suggestion[];
  linked: { id: string; title: string; listName: string; same: boolean; dismissed: boolean }[];
  entries: Entry[];
}

export type OpenSection = "triage" | "active" | "awaiting";

export interface ListInfo {
  id: string;
  name: string;
  kind: string | null;
  kindName: string | null;
  shared: boolean;
  open: number;
  members: { id: string; name: string }[];
  sync: { status: "ok" | "setup" | "broken" | "disconnected"; reason: string | null; at: string | null } | null;
}

export interface Lists {
  userId: string;
  name: string;
  lists: ListInfo[];
  guides: { title: string; text: string; ask: string }[];
}

/** A row of リスト: anyone's topic. */
export interface TeamRow {
  id: string;
  title: string;
  listId: string;
  at: string;
  due: Due | null;
  assignees: string[];
  counterparts: string[];
  dismissible: boolean;
  claimable: boolean;
  done: "here" | "source" | null;
}

export interface Topics {
  at: string;
  sections: Record<OpenSection, { total: number; rows: TeamRow[] }>;
}

export interface Done {
  rows: TeamRow[];
  /** Where the next page starts, and up to when this one looked. */
  next: { before: string; at: string } | null;
}

/** Empty strings do not narrow. */
export interface TopicFilter {
  list: string;
  q: string;
  assignee: string;
}

const BASE = `/features/${FEATURE}`;

export const nowQuery = queryOptions({ queryKey: [FEATURE, "now"], ...keptQuery("now", () => api<Now>(`${BASE}/now`)), staleTime: 30_000 });
export const suggestionsQuery = queryOptions({ queryKey: [FEATURE, "suggestions"], queryFn: () => api<Suggestions>(`${BASE}/suggestions`), staleTime: 30_000 });
export const topicQuery = (id: string) => queryOptions({ queryKey: [FEATURE, "topic", id], queryFn: () => api<Topic>(`${BASE}/threads/${encodeURIComponent(id)}`), staleTime: 30_000 });

export const listsQuery = queryOptions({ queryKey: [FEATURE, "lists"], ...keptQuery("lists", () => api<Lists>(`${BASE}/lists`)), staleTime: 30_000 });

export const PAGE = 100;

/** The unfinished topics. The first page of the list looked at last is kept on this device. */
export function topicsQuery(filter: TopicFilter, limit = PAGE) {
  const { list } = filter;
  const plain = filter.q === "" && filter.assignee === "" && limit === PAGE;
  return queryOptions({
    queryKey: [FEATURE, "topics", list, filter.q, filter.assignee, limit],
    queryFn: async () => {
      const data = await api<Topics>(`${BASE}/topics?${new URLSearchParams({ ...filter, limit: String(limit) })}`);
      if (plain) keep("topics", { list, data });
      return data;
    },
    initialData: () => {
      const last = plain ? kept<{ list: string; data: Topics }>("topics") : undefined;
      return last?.list === list ? last.data : undefined;
    },
    initialDataUpdatedAt: 0,
    // While typing, the last answer stays; another list starts empty.
    placeholderData: (old: Topics | undefined, query) => (query?.queryKey[2] === list ? old : undefined),
    staleTime: 30_000,
  });
}

export const doneQuery = (filter: TopicFilter) =>
  infiniteQueryOptions({
    queryKey: [FEATURE, "done", filter],
    queryFn: ({ pageParam }) => api<Done>(`${BASE}/topics/done?${new URLSearchParams({ ...filter, before: pageParam })}`),
    initialPageParam: "",
    getNextPageParam: (last) => last.next?.before,
    staleTime: 30_000,
  });

export const sendOp = (id: string, op: Op) => api(`${BASE}/threads/${encodeURIComponent(id)}`, { op });

export async function sendDecision(s: Pick<Suggestion, "threadId" | "suggestionId">, decision: Decision) {
  return api(`${BASE}/suggestions`, { items: [{ threadId: s.threadId, suggestionId: s.suggestionId }], decision });
}
