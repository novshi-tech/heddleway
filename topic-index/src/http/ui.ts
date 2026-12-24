import { z } from 'zod';
import type { ThreadOp, TopicIndexService } from '../app/service';
import { DomainError, type ListView, type SuggestionItem, type ThreadItem } from '../domain';
import { KIND_LABEL } from './my-lists';
import { attentionGroups, dueState, jiraUrl, sortNow, type PageEntry, type PageList, type ThreadAction } from './now';
import { actionLabel, RUN_ACCEPTED_PROMPT } from './suggestions-page';

// 画面（ゲートウェイの web/）が読み書きする JSON（ゲートウェイの docs/adr/0017、本体の 0059）。
// 区分・並び・できる操作はここで決め、画面は並べて見せるだけにする。型は web/src/features/topic-index/api.ts と揃える。
// 本人の確かめと同じオリジンの確かめはゲートウェイが済ませている

export interface UiRequest {
  method: 'GET' | 'POST';
  /** /ui/api/features/topic-index/ の下の経路（例: now、threads/thr_1） */
  path: string;
  /** POST の本文（JSON） */
  body: unknown;
}

export interface UiResponse {
  status: number;
  body: unknown;
}

export interface UiDeps {
  service: TopicIndexService;
  pageList: (ds: Pick<ListView['dataSource'], 'id' | 'name' | 'origin'>, shared: boolean) => PageList;
  /** 元のアプリで開くリンク（LINE の会話の画面）。Jira はリストのサイトから作る */
  conversationUrl: (conversation: string) => string;
  agentLaunchUrl?: string;
  now: string;
  timeZone?: string;
}

export type SectionId = 'mine' | 'attention' | 'awaiting' | 'triage';

export interface UiDue {
  /** 日付（YYYY-MM-DD）か時刻 */
  at: string;
  /** reply は送ったときに決めた返事の期限 */
  kind: 'task' | 'reply';
  state: 'overdue' | 'today' | null;
}

export interface UiRow {
  id: string;
  title: string;
  listId: string;
  /** 最後の動き */
  at: string;
  due: UiDue | null;
  /** 本人宛てのアテンション */
  named: boolean;
  /** 同じ話題としてまとめたほかのトピックの数 */
  same: number;
  counterparts: string[];
  /** 画面から完了にできる（状態を持つソースのものは参照元で完了にする。0057） */
  dismissible: boolean;
}

export interface UiSuggestion {
  threadId: string;
  suggestionId: string;
  threadTitle: string;
  listName: string;
  label: string;
  detail: string | null;
  reason: string;
  /** 提案したエージェントの名前。本人の提案なら null */
  agent: string | null;
  at: string;
}

const Op = z.object({ op: z.enum(['claim', 'release', 'acknowledge', 'dismiss', 'reopen']) });
const Decide = z.object({
  items: z.array(z.object({ threadId: z.string().max(128), suggestionId: z.string().max(128) })).min(1).max(100),
  decision: z.enum(['accepted', 'declined', 'cancel']),
});

const STATUS: Record<DomainError['code'], number> = { invalid: 400, forbidden: 403, not_found: 404, conflict: 409 };

/** ない経路は null */
export async function handleUi(deps: UiDeps, userId: string, request: UiRequest): Promise<UiResponse | null> {
  try {
    const body = await route(deps, userId, request);
    return body === null ? null : { status: 200, body };
  } catch (err) {
    if (err instanceof DomainError) return { status: STATUS[err.code], body: { error: err.code } };
    if (err instanceof z.ZodError) return { status: 400, body: { error: 'invalid' } };
    throw err;
  }
}

async function route(deps: UiDeps, userId: string, { method, path, body }: UiRequest): Promise<unknown> {
  const thread = /^threads\/([A-Za-z0-9_-]{1,128})$/.exec(path)?.[1];
  if (method === 'GET') {
    if (path === 'now') return nowView(deps, userId);
    if (path === 'suggestions') return suggestionsView(deps, userId);
    if (thread) return threadView(deps, userId, thread);
    return null;
  }
  if (path === 'suggestions') return deps.service.resolveSuggestions(userId, Decide.parse(body));
  if (thread) {
    const { op } = Op.parse(body);
    return { changed: await deps.service.threadAction(userId, thread, op satisfies ThreadOp) };
  }
  return null;
}

function due(t: ThreadItem, now: string, timeZone: string): UiDue | null {
  const at = t.replyExpectedBy ?? t.source?.due;
  return at ? { at, kind: t.replyExpectedBy ? 'reply' : 'task', state: dueState(t, now, timeZone) } : null;
}

async function nowView(deps: UiDeps, userId: string) {
  const timeZone = deps.timeZone ?? 'Asia/Tokyo';
  const data = await deps.service.myLists(userId, { group: true, details: true });
  const lists = data.lists.map((l) => deps.pageList(l.dataSource, l.shared));
  const row = (t: ThreadItem): UiRow => ({
    id: t.id,
    title: t.title,
    listId: t.dataSourceId,
    at: t.lastActivityAt,
    due: due(t, deps.now, timeZone),
    named: t.myTurn.includes('named'),
    same: t.same.length,
    counterparts: data.details[t.id]?.counterparts ?? [],
    dismissible: data.details[t.id]?.dismissible ?? false,
  });
  const s = sortNow({ lists, threads: data.threads });
  // アテンションは、いまの画面と同じくリストごとにまとめる（動きの新しいリストが上）
  const attention = attentionGroups({ lists }, s.attention).flatMap((g) => g.threads);
  return {
    at: deps.now,
    lists: lists.map((l) => ({ id: l.id, name: l.name, shared: l.shared })),
    suggestions: data.suggestions,
    sections: { mine: s.mine.map(row), attention: attention.map(row), awaiting: s.awaiting.map(row), triage: s.triage.map(row) } satisfies Record<SectionId, UiRow[]>,
  };
}

function suggestion(s: SuggestionItem, listName: string, titleOf: (id: string) => string | null): UiSuggestion {
  return {
    threadId: s.threadId,
    suggestionId: s.suggestionId,
    threadTitle: s.threadTitle,
    listName,
    label: actionLabel(s, titleOf),
    detail: s.action.kind === 'agent_task' ? (s.action.detail ?? null) : null,
    reason: s.reason,
    agent: s.author.kind === 'agent' ? s.author.name : null,
    at: s.at,
  };
}

const launchUrl = (template: string | undefined, prompt: string) => (template ? template.replace('{prompt}', encodeURIComponent(prompt)) : null);

async function suggestionsView(deps: UiDeps, userId: string) {
  const data = await deps.service.suggestionsPage(userId);
  const titles = new Map([...data.open, ...data.accepted].map((s) => [s.threadId, s.threadTitle]));
  const view = (s: SuggestionItem) => suggestion(s, data.listNames[s.dataSourceId] ?? s.dataSourceId, (id) => titles.get(id) ?? null);
  return { open: data.open.map(view), accepted: data.accepted.map(view), runUrl: launchUrl(deps.agentLaunchUrl, RUN_ACCEPTED_PROMPT) };
}

async function threadView(deps: UiDeps, userId: string, threadId: string) {
  const timeZone = deps.timeZone ?? 'Asia/Tokyo';
  const data = await deps.service.threadPage(userId, threadId);
  if (!data) return null;
  const t = data.view.thread;
  const list = deps.pageList(data.view.dataSource, data.shared);
  const jira = list.kind === 'jira' ? jiraUrl(list, t.source?.key) : null;
  const linkTitle = new Map(data.linked.map((l) => [l.id, l.title]));
  return {
    id: t.id,
    title: t.title,
    list: { id: list.id, name: list.name, kind: list.kind ? KIND_LABEL[list.kind] : null, shared: list.shared },
    assignees: data.assigneeNames,
    triage: t.triage,
    counterparts: data.counterparts,
    /** タスクのリストの statusLabel はリストの名前なので出さない */
    status: list.kind === 'todo' || list.kind === 'google-tasks' ? null : (t.source?.statusLabel ?? null),
    due: due(t, deps.now, timeZone),
    /** 完了（画面から）・参照元で完了・未完了 */
    done: t.dismissed ? 'here' : t.closedAtSource ? 'source' : null,
    actions: data.actions satisfies ThreadAction[],
    source: jira ? { url: jira, label: `${t.source?.key ?? ''} を開く`.trim() } : data.lineConversation ? { url: deps.conversationUrl(data.lineConversation), label: 'トークを開く' } : null,
    agentUrl: launchUrl(deps.agentLaunchUrl, `トピック索引のトピック「${t.title}」(${t.id})の内容を確認して、対応を進めて`),
    suggestions: data.suggestions.map((s) => suggestion(s, list.name, (id) => linkTitle.get(id) ?? null)),
    linked: data.linked.map((l) => ({ id: l.id, title: l.title, listName: l.listName, same: !!l.same, dismissed: l.dismissed })),
    /** 新しい順 */
    entries: [...data.entries].reverse() satisfies PageEntry[],
  };
}
