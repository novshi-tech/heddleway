import type { Directory } from './directory';
import type { DataSource, SourceConnector } from './entities';
import type { AddressRef, Author, MirrorFields } from './events';
import { sortLog } from './comm';
import type { Projections, SignalRecord, SourceState, Thread, ThreadLink, ThreadLogEntry } from './projections';
import { commView, directionOf } from './sides';
import {
  assigneeOf,
  attentionOf,
  derivedBall,
  isAwaiting,
  isAwaitingFor,
  isMyTurn,
  isTaskSource,
  isTriage,
  linkCandidates,
  candidateIndex,
  type CandidateIndex,
  linkedActiveSinceDismissed,
  listKindOf,
  myTurnOf,
  replyStateOf,
  type Assignee,
  type Attention,
  type DerivedBall,
  type LinkCandidate,
  type MyTurnReason,
} from './turn';
import { canReadDataSource, type Viewer } from './viewer';

// クエリ層の可視性。投影のスナップショットと Viewer から「見えるもの」だけを返す純関数。
// - リストの読者には、そのデータソースのスレッドの生の中身と、そこに書いたメモが見える（メモを書けるのは個人リストだけ。0039）
// - 持ち主はスレッドの側にあるので、スレッドが見える人に見える。リンクは両端を読める人にだけ見える（0033 の 3）
// - Contact のない User は 0 件、ゴースト Contact は Viewer になれない

/**
 * - my_turn: Viewer の担当か名指しが残っている（自分が担当・自分への名指し・リスト宛ての名指し。0038）、開いているもの
 * - mine: Viewer のタスク（個人リストのタスクのサービスのスレッド。閉じたものも。0039）
 * - open: 開いているもの（片付けていない・ソースで完了していない）
 * - awaiting: Viewer が持っている（個人リストか、担当に Viewer がいる）相手待ち（読者でないアドレスへの名指しが残っている）で、開いているもの（0053）
 * - overdue: 返事期待の期限を過ぎたもの
 * - triage: 仕分け待ち（共有リストで、開いていて、担当がいない）
 * - all: 全部
 *
 * since を渡せば、それより後に動いたものだけ（スレッド自身か、見えるリンク先の updatedAt。タスクの結んだ先の様子はリンク先で変わるため）
 */
export type ThreadFilter = 'my_turn' | 'mine' | 'open' | 'awaiting' | 'overdue' | 'triage' | 'all';

/**
 * 写しの状態に、ソースでの区切り（key）を足したもの。key はソースでその件を指す ID（Google Tasks・To Do はタスクの ID、
 * Jira は課題キー）。スタンドがソースのデータ（タスクの詳細など）を読みに行くのに使う。dataSource.origin と組み合わせる
 */
export interface SourceView extends SourceState {
  key: string | null;
}

/**
 * データソースが取り込んでいるソースの入れ物（つないだリスト・チャネル・プロジェクト）。スタンドがソースの API を呼ぶのに使う。
 * 見えるのはそのリストの読者だけで、読者はソースでも同じものを見られる
 */
export type SourceOrigin =
  | { kind: 'graph-mail'; mailbox: string }
  | { kind: 'gmail'; mailbox: string }
  | { kind: 'jira'; cloudId: string; site: string; projectKey: string | null }
  | { kind: 'teams'; teamId: string; channelId: string }
  /** 本人の Teams のチャット（0044）。どのチャットかはメッセージの anchors.conversationId（チャットの ID） */
  | { kind: 'teams-chat' }
  /** Google Chat のスペース（0045）。space は spaces/<ID> */
  | { kind: 'google-chat'; space: string }
  /** 本人の Google Chat の DM・グループ（0045）。どれかはメッセージの anchors.conversationId（スペースの名前） */
  | { kind: 'google-chat-dm' }
  /** LINE 公式アカウント（0049）。organizationId は受け口の組織。相手はメッセージの anchors.conversationId（userId か groupId） */
  | { kind: 'line'; organizationId: string }
  | { kind: 'graph-todo'; listId: string }
  | { kind: 'google-tasks'; listId: string };

export function originOf(connector: SourceConnector | undefined): SourceOrigin | null {
  if (!connector) return null;
  switch (connector.kind) {
    case 'graph-mail':
    case 'gmail':
      return { kind: connector.kind, mailbox: connector.mailbox };
    case 'jira':
      return { kind: 'jira', cloudId: connector.cloudId, site: connector.site, projectKey: connector.projectKey ?? null };
    case 'teams':
      return { kind: 'teams', teamId: connector.teamId, channelId: connector.channelId };
    case 'teams-chat':
      return { kind: 'teams-chat' };
    case 'google-chat':
      return { kind: 'google-chat', space: connector.space };
    case 'google-chat-dm':
      return { kind: 'google-chat-dm' };
    case 'line':
      return { kind: 'line', organizationId: connector.organizationId };
    case 'graph-todo':
    case 'google-tasks':
      return { kind: connector.kind, listId: connector.listId };
  }
}

export interface ThreadSummary {
  id: string;
  dataSourceId: string;
  title: string;
  /** 担当（0038 の決定 1）。個人リストと、担当のいないスレッドは null */
  assignee: Assignee | null;
  /** 残っている名指し（0038 の決定 2〜4） */
  attention: Attention;
  /** 仕分け待ち（共有リストで、開いていて、担当がいない） */
  triage: boolean;
  /** 相手待ち（読者でないアドレスへの名指しが残っている） */
  awaiting: boolean;
  counterpartContactIds: string[];
  /** 相手のうち、Contact に解決できなかったアドレス（0030） */
  counterpartAddresses: AddressRef[];
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  dismissed: boolean;
  dismissReason: string | null;
  activeSinceDismissed: boolean;
  replyExpectedBy: string | null;
  overdue: boolean;
  closedAtSource: boolean;
  links: ThreadLink[];
  source: SourceView | null;
  signalCount: number;
  updatedAt: string;
}

/** 一覧と詳細で返すスレッド。投影の要約に、Viewer から見たもの（担当か名指しが残っているか・リンク先から導出した様子・結び候補）を足す */
export interface ThreadItem extends ThreadSummary {
  /** Viewer の返事待ち: Viewer が持っている（個人リストか、担当に Viewer がいる）相手待ち（0053） */
  awaiting: boolean;
  /** 自分か、見える結んだ先のうち一番新しい更新（一覧の並び。0031 の 5） */
  lastActivityAt: string;
  /** Viewer に残っている理由（担当・名指し・リスト宛て）。空なら何も残っていない */
  myTurn: MyTurnReason[];
  derivedBall: DerivedBall | null;
  /** 閉じたスレッドに結ばれた先で、閉じたあとにシグナルが来た */
  linkedActiveSinceDismissed: boolean;
  linkCandidates: LinkCandidate[];
  /**
   * 同じ話題として結んだ、見えるトピック（0056 の決定 1）。groupSameTopics でまとめた行は、
   * まとめた先（代表以外）の全部が入る。まとめていない行は、直接結んだ先だけ
   */
  same: SameTopic[];
}

/** 同じ話題のトピック（0056）。一覧の行で、まとめた先を示す */
export interface SameTopic {
  threadId: string;
  title: string;
  dataSourceId: string;
}

export function summarizeThread(dir: Directory, p: Projections, t: Thread): ThreadSummary {
  const comm = commView(dir, t);
  return {
    id: t.id,
    dataSourceId: t.dataSourceId,
    title: t.title,
    assignee: assigneeOf(dir, t),
    attention: attentionOf(dir, t),
    triage: isTriage(dir, t),
    awaiting: isAwaiting(dir, t),
    counterpartContactIds: comm.counterpartContactIds,
    counterpartAddresses: comm.counterpartAddresses,
    lastInboundAt: comm.lastInboundAt,
    lastOutboundAt: comm.lastOutboundAt,
    dismissed: t.dismissed,
    dismissReason: t.dismissReason,
    activeSinceDismissed: t.activeSinceDismissed,
    ...replyStateOf(dir, t),
    closedAtSource: t.closedAtSource,
    links: t.links,
    source: t.source ? { ...t.source, key: t.sourceKey ?? null } : null,
    signalCount: t.signalIds.length,
    updatedAt: t.updatedAt,
  };
}

/**
 * Viewer に見えるリンク。両端のスレッドを読めるもの（相手のデータソースのリストの読者であること）だけ（0033 の 3）。
 * 見えない辺は、あることも含めて出さない
 */
export function visibleLinks(viewer: Viewer, p: Projections, t: Thread): ThreadLink[] {
  return t.links.filter((l) => {
    const u = p.threads[l.threadId];
    return u !== undefined && canReadDataSource(viewer, u.dataSourceId);
  });
}

export function threadItem(dir: Directory, viewer: Viewer, p: Projections, t: Thread, index?: CandidateIndex): ThreadItem {
  return {
    ...summarizeThread(dir, p, t),
    links: visibleLinks(viewer, p, t),
    lastActivityAt: lastActivityAt(viewer, p, t),
    awaiting: isAwaitingFor(dir, viewer, t),
    myTurn: myTurnOf(dir, viewer, t),
    derivedBall: derivedBall(dir, viewer, p, t),
    linkedActiveSinceDismissed: linkedActiveSinceDismissed(viewer, p, t),
    linkCandidates: linkCandidates(viewer, p, t, index),
    same: sameLinks(viewer, p, t).map((l) => sameTopic(p, l.threadId)),
  };
}

function sameTopic(p: Projections, id: string): SameTopic {
  const u = p.threads[id]!;
  return { threadId: u.id, title: u.title, dataSourceId: u.dataSourceId };
}

/** Viewer に見える、同じ話題のリンク（0056。見え方は 0033 のまま） */
export function sameLinks(viewer: Viewer, p: Projections, t: Thread): ThreadLink[] {
  return visibleLinks(viewer, p, t).filter((l) => l.kind === 'same');
}

/**
 * 同じ話題のリンクでつながった行を 1 行にまとめる（0056 の決定 1）。まとめるのは渡した行の中だけで、
 * 並びは代表の位置（いちばん前に出てくるメンバーの位置）。代表は状態を持つソースの写しがあるもの、なければ最後に動いたもの。
 * 代表の行に、ほかのメンバーの名指しの理由・最後の動き・返事待ちを合わせ、same にまとめた先を全部入れる。
 * fold は 1 段のまま、クエリ層だけで合わせる（0014）
 */
export function groupSameTopics(viewer: Viewer, p: Projections, items: ThreadItem[]): ThreadItem[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let r = id;
    while (parent.get(r) !== undefined && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(id, r);
    return r;
  };
  for (const i of items) parent.set(i.id, i.id);
  for (const i of items) {
    const t = p.threads[i.id];
    if (!t) continue;
    for (const l of sameLinks(viewer, p, t)) {
      if (!byId.has(l.threadId)) continue;
      const a = find(i.id);
      const b = find(l.threadId);
      if (a !== b) parent.set(b, a);
    }
  }
  const groups = new Map<string, ThreadItem[]>();
  for (const i of items) {
    const r = find(i.id);
    const g = groups.get(r);
    if (g) g.push(i);
    else groups.set(r, [i]);
  }
  const out: ThreadItem[] = [];
  const emitted = new Set<string>();
  for (const i of items) {
    const r = find(i.id);
    if (emitted.has(r)) continue;
    emitted.add(r);
    const members = groups.get(r)!;
    if (members.length === 1) {
      out.push(i);
      continue;
    }
    const rep = [...members].sort(representativeOrder)[0]!;
    const others = members.filter((m) => m.id !== rep.id);
    const reasons = new Set(members.flatMap((m) => m.myTurn));
    const same = new Map<string, SameTopic>();
    for (const m of members) for (const s of m.same) if (s.threadId !== rep.id) same.set(s.threadId, s);
    for (const m of others) same.set(m.id, sameTopic(p, m.id));
    out.push({
      ...rep,
      myTurn: (['assignee', 'named', 'list'] as const).filter((x) => reasons.has(x)),
      awaiting: members.some((m) => m.awaiting),
      triage: members.some((m) => m.triage),
      overdue: members.some((m) => m.overdue),
      replyExpectedBy: members.reduce<string | null>((by, m) => (m.replyExpectedBy !== null && (by === null || m.replyExpectedBy < by) ? m.replyExpectedBy : by), null),
      lastActivityAt: members.reduce((at, m) => (m.lastActivityAt > at ? m.lastActivityAt : at), rep.lastActivityAt),
      same: [...same.values()].sort((a, b) => (a.threadId < b.threadId ? -1 : 1)),
    });
  }
  return out;
}

/** 代表の選び方: 状態を持つソースの写しがあるもの → 最後に動いたもの → ID */
function representativeOrder(a: ThreadItem, b: ThreadItem): number {
  if (!!a.source !== !!b.source) return a.source ? -1 : 1;
  if (a.lastActivityAt !== b.lastActivityAt) return a.lastActivityAt < b.lastActivityAt ? 1 : -1;
  return a.id < b.id ? -1 : 1;
}

/** Viewer に見えるスレッド（読者になっているデータソースのもの） */
export function listThreads(
  dir: Directory,
  viewer: Viewer,
  p: Projections,
  opts: { filter?: ThreadFilter; dataSourceId?: string; since?: string; limit?: number; group?: boolean } = {},
): ThreadItem[] {
  const filter = opts.filter ?? 'open';
  const out: ThreadItem[] = [];
  // 結び候補の総当たりは件数の 2 乗になるので、キーの逆引きを 1 回だけ作る
  let index: CandidateIndex | undefined;
  for (const t of Object.values(p.threads)) {
    if (!canReadDataSource(viewer, t.dataSourceId)) continue;
    if (opts.dataSourceId && t.dataSourceId !== opts.dataSourceId) continue;
    if (filter === 'open' && (t.dismissed || t.closedAtSource)) continue;
    if (filter === 'triage' && !isTriage(dir, t)) continue;
    if (filter === 'awaiting' && !isAwaitingFor(dir, viewer, t)) continue;
    if (filter === 'overdue' && !replyStateOf(dir, t).overdue) continue;
    if (filter === 'my_turn' && !isMyTurn(dir, viewer, t)) continue;
    if (filter === 'mine' && !(isTaskSource(dir.dataSource(t.dataSourceId)) && listKindOf(dir, t.dataSourceId) === 'personal')) continue;
    if (opts.since !== undefined && !movedSince(viewer, p, t, opts.since)) continue;
    out.push(threadItem(dir, viewer, p, t, (index ??= candidateIndex(p))));
  }
  out.sort((a, b) => (a.lastActivityAt < b.lastActivityAt ? 1 : a.lastActivityAt > b.lastActivityAt ? -1 : a.id < b.id ? -1 : 1));
  const rows = opts.group ? groupSameTopics(viewer, p, out) : out;
  return opts.limit === undefined ? rows : rows.slice(0, opts.limit);
}

/**
 * 自分か、見える結んだ先のうち一番新しい更新（0031 の 5）。結んだ PR にレビューが返れば、メモにだれも書く前でもタスクが上に来る。
 * fold は 1 段のまま（0014）、クエリ層で合わせる
 */
export function lastActivityAt(viewer: Viewer, p: Projections, t: Thread): string {
  let at = t.updatedAt;
  for (const l of t.links) {
    const u = p.threads[l.threadId];
    if (u && canReadDataSource(viewer, u.dataSourceId) && u.updatedAt > at) at = u.updatedAt;
  }
  return at;
}

function movedSince(viewer: Viewer, p: Projections, t: Thread, since: string): boolean {
  return lastActivityAt(viewer, p, t) > since;
}

export type SignalView = { direction: 'inbound' | 'outbound' } & Pick<
  SignalRecord,
  'signalId' | 'channel' | 'from' | 'fromName' | 'to' | 'toNames' | 'subject' | 'body' | 'attachments' | 'anchors' | 'at' | 'threadedBy' | 'recorded'
>;

function signalView(dir: Directory, s: SignalRecord): SignalView {
  return {
    signalId: s.signalId,
    direction: directionOf(dir, s),
    channel: s.channel,
    from: s.from,
    ...(s.fromName ? { fromName: s.fromName } : {}),
    to: s.to,
    ...(s.toNames ? { toNames: s.toNames } : {}),
    subject: s.subject,
    body: s.body,
    attachments: s.attachments,
    anchors: s.anchors,
    at: s.at,
    threadedBy: s.threadedBy,
    recorded: s.recorded,
  };
}

export interface TimelineEntry {
  at: string;
  /** どのスレッドに綴じたものか（このスレッドか、結んだ先のスレッド） */
  threadId: string;
  kind: ThreadLogEntry['kind'];
  signal?: SignalView;
  /** note: メモ（0039 の決定 2） */
  note?: { noteId: string; body: string; author: Author };
  reason?: string;
  actorUserId?: string;
  userId?: string | null;
  otherThreadId?: string;
  route?: ThreadLogEntry['route'];
  /** linked: 同じ話題として結んだ（0056） */
  linkKind?: 'same';
  fields?: MirrorFields;
  replyExpectedBy?: string | null;
  /** acknowledged: 外したアドレス・リスト宛てか・どのシグナルまでか */
  addresses?: AddressRef[];
  list?: boolean;
  untilSignalId?: string;
  /** retitled: 新しい件名（0050 の決定 4） */
  title?: string;
}

/** 結んだ先。両端を読めるものだけ返す（0033 の 3）。visible は互換のために残し、いつも true */
export interface LinkView extends ThreadLink {
  visible: true;
  title: string;
  dataSourceId: string;
  /** Viewer に残っている理由（空なら何も残っていない） */
  myTurn: MyTurnReason[];
  awaiting: boolean;
  dismissed: boolean;
}

export interface ThreadView {
  thread: ThreadItem;
  dataSource: { id: string; name: string; kind: DataSource['kind']; channel: string; origin: SourceOrigin | null };
  linked: LinkView[];
  /**
   * 時刻順のタイムライン: このスレッドに綴じたもの（シグナル・メモ・操作）と、結んだ先のうち見えるスレッドのシグナル。
   * since を渡せば、それより後のものだけ
   */
  timeline: TimelineEntry[];
}

export function getThreadView(
  dir: Directory,
  viewer: Viewer,
  p: Projections,
  threadId: string,
  opts: { since?: string } = {},
): ThreadView | null {
  const t = p.threads[threadId];
  if (!t || !canReadDataSource(viewer, t.dataSourceId)) return null;
  const ds = dir.dataSource(t.dataSourceId);
  const linked: LinkView[] = visibleLinks(viewer, p, t).map((l) => {
    const u = p.threads[l.threadId]!;
    return {
      ...l,
      visible: true,
      title: u.title,
      dataSourceId: u.dataSourceId,
      myTurn: myTurnOf(dir, viewer, u),
      awaiting: isAwaitingFor(dir, viewer, u),
      dismissed: u.dismissed,
    };
  });
  // 見えないスレッドとの「結んだ・外した」は出さない（0033 の 3）
  const readable = (id: string) => {
    const u = p.threads[id];
    return u !== undefined && canReadDataSource(viewer, u.dataSourceId);
  };
  const entries: (ThreadLogEntry & { threadId: string })[] = t.log
    .filter((l) => (l.kind !== 'linked' && l.kind !== 'unlinked') || l.otherThreadId === undefined || readable(l.otherThreadId))
    .map((l) => ({ ...l, threadId: t.id }));
  for (const l of linked) {
    for (const e of p.threads[l.threadId]!.log) if (e.kind === 'signal' || e.kind === 'note') entries.push({ ...e, threadId: l.threadId });
  }
  const timeline = sortLog(entries)
    .filter((e) => opts.since === undefined || e.at > opts.since)
    .map((e) => {
      const entry: TimelineEntry = { at: e.at, threadId: e.threadId, kind: e.kind };
      if (e.signalId) entry.signal = signalView(dir, p.signals[e.signalId]!);
      if (e.reason !== undefined) entry.reason = e.reason;
      if (e.actorUserId !== undefined) entry.actorUserId = e.actorUserId;
      if (e.userId !== undefined) entry.userId = e.userId;
      if (e.otherThreadId !== undefined) entry.otherThreadId = e.otherThreadId;
      if (e.route !== undefined) entry.route = e.route;
      if (e.linkKind !== undefined) entry.linkKind = e.linkKind;
      if (e.kind === 'note') entry.note = { noteId: e.noteId!, body: e.body!, author: e.author ?? { kind: 'user' } };
      if (e.fields !== undefined) entry.fields = e.fields;
      if (e.kind === 'retitled' && e.title !== undefined) entry.title = e.title;
      if (e.kind === 'overdue' && e.replyExpectedBy !== undefined) entry.replyExpectedBy = e.replyExpectedBy;
      if (e.kind === 'acknowledged') {
        entry.addresses = e.addresses ?? [];
        entry.list = e.list ?? false;
        if (e.untilSignalId !== undefined) entry.untilSignalId = e.untilSignalId;
      }
      if (e.kind === 'resolved_at_source' && e.untilSignalId !== undefined) entry.untilSignalId = e.untilSignalId;
      return entry;
    });
  return {
    thread: threadItem(dir, viewer, p, t),
    dataSource: { id: t.dataSourceId, name: ds?.name ?? t.dataSourceId, kind: ds?.kind ?? 'service', channel: ds?.channel ?? '', origin: originOf(ds?.connector) },
    linked,
    timeline,
  };
}

/** Viewer が生ペイロードを読めるシグナル（読者になっているデータソースのものだけ） */
export function visibleSignals(viewer: Viewer, p: Projections): SignalRecord[] {
  return Object.values(p.signals).filter((s) => canReadDataSource(viewer, s.dataSourceId));
}

export interface ListView {
  id: string;
  dataSource: { id: string; kind: DataSource['kind']; name: string; description: string; channel: string; origin: SourceOrigin | null };
  /** 読者（User）と、その Contact（あれば） */
  readers: { userId: string; name: string; contactId: string | null }[];
}

/** 見えるリストの一覧（list_lists） */
export function listLists(dir: Directory, viewer: Viewer): ListView[] {
  return viewer.listIds.map((id) => getListView(dir, viewer, id)).filter((v): v is ListView => v !== null);
}

export function getListView(dir: Directory, viewer: Viewer, listId: string): ListView | null {
  const list = dir.list(listId);
  const ds = list ? dir.dataSource(list.dataSourceId) : undefined;
  if (!list || !ds || !canReadDataSource(viewer, ds.id)) return null;
  return {
    id: list.id,
    dataSource: { id: ds.id, kind: ds.kind, name: ds.name, description: ds.description, channel: ds.channel, origin: originOf(ds.connector) },
    readers: dir.readersOfList(list.id).map((u) => {
      const c = dir.contactOfUser(u);
      return { userId: u, name: c?.name ?? dir.user(u)?.name ?? u, contactId: c?.id ?? null };
    }),
  };
}
