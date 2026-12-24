import type { ThreadItem } from '../domain';
import type { ListKind } from './my-lists';

// 本人の「今やること」の区分と並び（0051・0052）。純関数。画面の JSON（ui.ts）が使う

/** 画面に出すリスト（本人がメンバーのものだけ） */
export interface PageList {
  id: string;
  name: string;
  kind: ListKind | null;
  shared: boolean;
  /** Jira のリストならサイトの URL（課題へのリンクに使う） */
  jiraSite: string | null;
}

/** 一覧の行。相手の名前は一覧に出さず、詳細だけに出す（0052） */
export type NowThread = ThreadItem;

const TASK_KINDS: readonly (ListKind | null)[] = ['todo', 'google-tasks'];

/** 日付（YYYY-MM-DD）をそのタイムゾーンで */
function dayOf(iso: string, timeZone: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('sv-SE', { timeZone });
}

export function jiraUrl(list: PageList | undefined, key: string | null | undefined): string | null {
  if (!list?.jiraSite || !key) return null;
  return `${list.jiraSite.replace(/\/+$/, '')}/browse/${encodeURIComponent(key)}`;
}

/** 期限の近いものを先に（期限のないものは後ろで、最後の動きの新しい順） */
function byDue(a: NowThread, b: NowThread): number {
  const da = a.replyExpectedBy ?? a.source?.due ?? null;
  const db = b.replyExpectedBy ?? b.source?.due ?? null;
  if (da && db && da !== db) return da < db ? -1 : 1;
  if (da && !db) return -1;
  if (!da && db) return 1;
  return byActivity(a, b);
}

function byActivity(a: NowThread, b: NowThread): number {
  return a.lastActivityAt < b.lastActivityAt ? 1 : a.lastActivityAt > b.lastActivityAt ? -1 : 0;
}

/**
 * 区分け（0052）。1 つのトピックは最初に当てはまった区分にだけ出す。
 * 自分の担当（担当と、個人リストのタスク）は 1 つにまとめて期限順。アテンションは本人宛てを先に
 */
export function sortNow(input: { lists: PageList[]; threads: NowThread[] }) {
  const listOf = new Map(input.lists.map((l) => [l.id, l]));
  const seen = new Set<string>();
  const take = (pred: (t: NowThread) => boolean) =>
    input.threads.filter((t) => {
      if (seen.has(t.id) || !pred(t)) return false;
      seen.add(t.id);
      return true;
    });
  const mine = take((t) => {
    if (t.myTurn.includes('assignee')) return true;
    const l = listOf.get(t.dataSourceId);
    return !!l && !l.shared && TASK_KINDS.includes(l.kind);
  }).sort(byDue);
  const named = take((t) => t.myTurn.includes('named')).sort(byActivity);
  const list = take((t) => t.myTurn.includes('list')).sort(byActivity);
  const awaiting = take((t) => t.awaiting).sort((a, b) => (a.overdue === b.overdue ? byDue(a, b) : a.overdue ? -1 : 1));
  const triage = take((t) => t.triage).sort(byActivity);
  return { mine, attention: [...named, ...list], awaiting, triage };
}

type DueState = 'overdue' | 'today' | null;

/** 期限が過ぎたか今日までか（タスクの期限か、送ったときに決めた返事の期限） */
export function dueState(t: Pick<NowThread, 'replyExpectedBy' | 'overdue' | 'source'>, now: string, timeZone: string): DueState {
  if (t.replyExpectedBy) {
    if (t.overdue) return 'overdue';
    return dayOf(t.replyExpectedBy, timeZone) === dayOf(now, timeZone) ? 'today' : null;
  }
  const due = t.source?.due;
  if (!due) return null;
  const day = dayOf(due, timeZone);
  const today = dayOf(now, timeZone);
  if (!day || !today) return null;
  return day < today ? 'overdue' : day === today ? 'today' : null;
}

/** アテンションのリストごとのまとまり。新しく動いたリストが上 */
export interface AttentionGroup {
  list: PageList | undefined;
  listId: string;
  threads: NowThread[];
  named: number;
}

export function attentionGroups(input: { lists: PageList[] }, attention: NowThread[]): AttentionGroup[] {
  const listOf = new Map(input.lists.map((l) => [l.id, l]));
  const groups = new Map<string, AttentionGroup>();
  for (const t of attention) {
    const g = groups.get(t.dataSourceId) ?? { list: listOf.get(t.dataSourceId), listId: t.dataSourceId, threads: [], named: 0 };
    g.threads.push(t);
    if (t.myTurn.includes('named')) g.named += 1;
    groups.set(t.dataSourceId, g);
  }
  const latest = (g: AttentionGroup) => g.threads.reduce((m, t) => (t.lastActivityAt > m ? t.lastActivityAt : m), '');
  return [...groups.values()].sort((a, b) => (latest(a) < latest(b) ? 1 : latest(a) > latest(b) ? -1 : 0));
}

/** トピックの詳細の 1 行（タイムライン） */
export interface PageEntry {
  at: string;
  kind: string;
  /** 結んだ先のトピックのものなら、その件名 */
  fromLinked: string | null;
  /** 結んだ先が同じ話題（0056）。経過では「同じ話題」と添える */
  fromSame?: boolean;
  signal?: { direction: 'inbound' | 'outbound'; from: string; to: string[]; subject?: string; body: string; attachments: number };
  note?: { body: string; author: string };
  /** 操作（担当・アテンションを外した・片付け・再開・件名の変更・状態の写し・期限切れ・関連づけ）の一言 */
  text?: string;
}

/** 詳細の画面の 1 タップの操作（0056） */
export type ThreadAction = 'claim' | 'release' | 'acknowledge' | 'dismiss' | 'reopen';
