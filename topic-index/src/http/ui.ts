import { z } from 'zod';
import type { ConnectionView } from '../app/connections';
import type { OpenSection, ThreadOp, TopicFilter, TopicIndexService, TopicLine } from '../app/service';
import { DomainError, type ClosedPos, type ListView, type SuggestionItem, type ThreadItem } from '../domain';
import { KIND_LABEL, kindOf, listGuides } from './my-lists';
import { attentionGroups, dueState, jiraUrl, sortNow, type PageEntry, type PageList, type ThreadAction } from './now';
import { actionLabel, RUN_ACCEPTED_PROMPT } from './suggestions-page';

// 画面（ゲートウェイの web/）が読み書きする JSON（ゲートウェイの docs/adr/0017、本体の 0059）。
// 区分・並び・できる操作はここで決め、画面は並べて見せるだけにする。型は web/src/features/topic-index/api.ts と揃える。
// 本人の確かめと同じオリジンの確かめはゲートウェイが済ませている

export interface UiRequest {
  method: 'GET' | 'POST';
  /** /ui/api/features/topic-index/ の下の経路（例: now、threads/thr_1） */
  path: string;
  query?: URLSearchParams;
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
  /** 取り込みの状態（GET /connections と同じ）。外部コネクタがなければ空 */
  connections: () => Promise<ConnectionView[]>;
  sharedServices: readonly string[];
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

/** 「リスト」の画面の 1 行（0059 の決定 2） */
export interface UiTopic {
  id: string;
  title: string;
  listId: string;
  /** 最後の動き。完了したものは完了した時刻 */
  at: string;
  due: UiDue | null;
  assignees: string[];
  counterparts: string[];
  dismissible: boolean;
  claimable: boolean;
  /** 完了したもの: here は画面やエージェントから、source は参照元で */
  done: 'here' | 'source' | null;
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
const Filter = z.object({ list: z.string().max(128).optional(), q: z.string().max(200).optional(), assignee: z.string().max(256).optional() });
const Open = Filter.extend({ limit: z.coerce.number().int().min(1).max(1000).default(100) });
/** before は次の位置（<時刻>|<ID>）。なければ最初 */
const Done = Filter.extend({ before: z.string().regex(/^[^|]{1,40}\|[^|]{1,128}$/).optional() });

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

async function route(deps: UiDeps, userId: string, { method, path, query, body }: UiRequest): Promise<unknown> {
  const thread = /^threads\/([A-Za-z0-9_-]{1,128})$/.exec(path)?.[1];
  if (method === 'GET') {
    if (path === 'now') return nowView(deps, userId);
    if (path === 'suggestions') return suggestionsView(deps, userId);
    if (thread) return threadView(deps, userId, thread);
    if (path === 'lists') return listsView(deps, userId);
    const params = Object.fromEntries([...(query ?? [])].filter(([, v]) => v !== ''));
    if (path === 'topics') return topicsView(deps, userId, Open.parse(params));
    if (path === 'topics/done') return doneView(deps, userId, Done.parse(params));
    return null;
  }
  if (path === 'suggestions') return deps.service.resolveSuggestions(userId, Decide.parse(body));
  if (thread) {
    const { op } = Op.parse(body);
    return { changed: await deps.service.threadAction(userId, thread, op satisfies ThreadOp) };
  }
  return null;
}

function due(t: Parameters<typeof dueState>[0], now: string, timeZone: string): UiDue | null {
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

async function listsView(deps: UiDeps, userId: string) {
  const [data, connections] = await Promise.all([deps.service.listsPage(userId), deps.connections()]);
  const byDs = new Map(connections.map((c) => [c.data_source, c]));
  const lists = data.lists.map((l) => {
    const c = byDs.get(l.dataSource.id);
    const kind = kindOf(l, c);
    return {
      id: l.dataSource.id,
      name: l.dataSource.name,
      kind,
      kindName: kind ? KIND_LABEL[kind] : null,
      shared: l.shared,
      open: l.open,
      members: l.readers.map((r) => ({ id: r.userId, name: r.name })),
      sync: c ? { status: c.status, reason: c.reason, at: c.last_sync_at } : null,
    };
  });
  return {
    userId,
    /** 本人の呼び方（なければ空） */
    name: data.name,
    lists,
    guides: listGuides({ userId, personalKinds: lists.filter((l) => !l.shared).map((l) => l.kind), sharedServices: deps.sharedServices }),
  };
}

const filterOf = (f: z.infer<typeof Filter>): TopicFilter => ({ dataSourceId: f.list, q: f.q, assignee: f.assignee });

function topic(deps: UiDeps, { thread: t, at, assignees, counterparts, can }: TopicLine): UiTopic {
  return {
    id: t.id,
    title: t.title,
    listId: t.dataSourceId,
    at,
    due: due(t, deps.now, deps.timeZone ?? 'Asia/Tokyo'),
    assignees,
    counterparts,
    ...can,
    done: t.dismissed ? 'here' : t.closedAtSource ? 'source' : null,
  };
}

/** 未完了の区分。区分ごとに limit 件までと、全部の数 */
async function topicsView(deps: UiDeps, userId: string, { limit, ...filter }: z.infer<typeof Open>) {
  const data = await deps.service.openTopics(userId, filterOf(filter));
  if (!data) return null;
  const section = (lines: TopicLine[]) => ({ total: lines.length, rows: lines.slice(0, limit).map((l) => topic(deps, l)) });
  return { at: deps.now, sections: { triage: section(data.triage), active: section(data.active), awaiting: section(data.awaiting) } satisfies Record<OpenSection, unknown> };
}

const DAY = 24 * 60 * 60 * 1000;
/** 絞り込みなしの 1 回分と、検索・担当で絞り込むときに 1 回で調べる件数 */
const DONE_PAGE = 50;
const DONE_SCAN = 200;

/** 完了したトピック。最初は直近 7 日分。検索・担当で絞り込むときは期間を限らず、決まった件数ずつ調べる */
async function doneView(deps: UiDeps, userId: string, { before, ...filter }: z.infer<typeof Done>) {
  const narrowed = filter.q !== undefined || filter.assignee !== undefined;
  const [at, id] = before?.split('|') ?? [];
  const pos: ClosedPos | undefined = at && id ? { at, id } : undefined;
  const since = pos || narrowed ? undefined : new Date(Date.parse(deps.now) - 7 * DAY).toISOString();
  const data = await deps.service.closedTopics(userId, filterOf(filter), { before: pos, since, scan: narrowed ? DONE_SCAN : DONE_PAGE });
  if (!data) return null;
  return {
    rows: data.items.map((l) => topic(deps, l)),
    /** 続きの位置と、ここまでに調べた完了の時刻 */
    next: data.next && { before: `${data.next.at}|${data.next.id}`, at: data.next.at },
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
