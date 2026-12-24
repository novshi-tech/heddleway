import { queryOptions } from "@tanstack/react-query";
import { api, keptQuery } from "@/lib/api";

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

const BASE = `/features/${FEATURE}`;

export const nowQuery = queryOptions({ queryKey: [FEATURE, "now"], ...keptQuery("now", () => api<Now>(`${BASE}/now`)), staleTime: 30_000 });
export const suggestionsQuery = queryOptions({ queryKey: [FEATURE, "suggestions"], queryFn: () => api<Suggestions>(`${BASE}/suggestions`), staleTime: 30_000 });
export const topicQuery = (id: string) => queryOptions({ queryKey: [FEATURE, "topic", id], queryFn: () => api<Topic>(`${BASE}/threads/${encodeURIComponent(id)}`), staleTime: 30_000 });

export const sendOp = (id: string, op: Op) => api(`${BASE}/threads/${encodeURIComponent(id)}`, { op });

export async function sendDecision(s: Pick<Suggestion, "threadId" | "suggestionId">, decision: Decision) {
  return api(`${BASE}/suggestions`, { items: [{ threadId: s.threadId, suggestionId: s.suggestionId }], decision });
}
