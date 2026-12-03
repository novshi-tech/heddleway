import type { Directory } from './directory';
import type { CoreContext } from './context';
import { DomainError } from './errors';
import { draft, type Author, type DraftEvent, type SuggestedAction } from './events';
import { acknowledgeAttention, claimThread, dismissThread, linkThreads, visibleThreadOrThrow } from './commands';
import type { Projections, Suggestion, Thread } from './projections';
import { canReadDataSource, type Viewer } from './viewer';
import { isOpenThread } from './scope';

// エージェントの提案と、本人の承認（0056 の決定 2）。
// 提案は承認する本人にだけ見える下書き。承認は本人の操作の入口にすぎず、索引の操作の提案は承認と同じ書き込みでその操作が入る。
// エージェントの作業（agent_task）は、承認しても本体は何もしない（0012）。エージェントが拾って実行し、done で閉じる

/** 1 つのスレッドに置ける開いた提案の上限（同じ書き手が溜め込まないように） */
export const MAX_OPEN_SUGGESTIONS_PER_THREAD = 20;

/**
 * 提案の中身の操作を、本人（viewer）の操作として組み立てる。提案を作るときの確かめ（できない操作は提案させない）と、
 * 承認したときの実行の両方に使う。片付けの理由は提案の理由
 */
function operationEvents(p: Projections, viewer: Viewer, dir: Directory, t: Thread, action: SuggestedAction, reason: string): DraftEvent[] {
  switch (action.kind) {
    case 'dismiss':
      return dismissThread(p, viewer, dir, { threadId: t.id, reason });
    case 'claim':
      // ほかの人が担当になっていたら、承認で黙って取り上げない（担当を替えるなら本人が詳細で操作する）
      if (t.ownerUserId && t.ownerUserId !== viewer.userId) throw new DomainError('invalid', `thread ${t.id} is already claimed by another member`);
      return claimThread(p, viewer, dir, { threadId: t.id, userId: viewer.userId, reason });
    case 'acknowledge':
      return acknowledgeAttention(p, viewer, dir, { threadId: t.id, reason });
    case 'link_same':
      return linkThreads(p, viewer, { threadId: t.id, otherThreadId: action.otherThreadId, kind: 'same', reason });
    case 'agent_task':
      return [];
  }
}

function sameAction(a: SuggestedAction, b: SuggestedAction): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'link_same' && b.kind === 'link_same') return a.otherThreadId === b.otherThreadId;
  if (a.kind === 'agent_task' && b.kind === 'agent_task') return a.summary === b.summary && (a.detail ?? '') === (b.detail ?? '');
  return true;
}

/**
 * 提案を作る。提案は書き手の本人（viewer）宛て（エージェントは本人として動く）。
 * 索引の操作は、今できないもの（タスクの片付け・個人リストの担当など）と、もう済んでいるもの（片付け済み・担当済み・外すアテンションがない・結び済み）を断る。
 * 同じ中身の開いた提案があれば何もしない。エージェントの作業は 1 つのトピックに 1 つまで（決めていない・承認して実行待ちのものがあれば、
 * 言い回しが違っても同じ作業の重ね提案になりやすいので断る。直すなら前の提案を却下・取り消してから）
 */
export function suggest(
  p: Projections,
  viewer: Viewer,
  dir: Directory,
  ctx: Pick<CoreContext, 'newId'>,
  input: { threadId: string; action: SuggestedAction; reason: string; author?: Author },
): { events: DraftEvent[]; suggestionId: string | null } {
  const t = visibleThreadOrThrow(p, viewer, input.threadId);
  const open = (t.suggestions ?? []).filter((s) => s.forUserId === viewer.userId && s.status === 'open');
  const dup = open.find((s) => sameAction(s.action, input.action));
  if (dup) return { events: [], suggestionId: dup.suggestionId };
  if (input.action.kind === 'agent_task') {
    const pending = (t.suggestions ?? []).find((s) => s.forUserId === viewer.userId && s.action.kind === 'agent_task' && (s.status === 'open' || s.status === 'accepted'));
    if (pending) throw new DomainError('invalid', `thread ${t.id} already has an agent task ${pending.status === 'open' ? 'waiting for a decision' : 'accepted and not done yet'} (${pending.suggestionId}); decline or cancel it first`);
  }
  if (open.length >= MAX_OPEN_SUGGESTIONS_PER_THREAD) throw new DomainError('invalid', `thread ${t.id} already has ${open.length} open suggestions`);
  if (input.action.kind !== 'agent_task' && operationEvents(p, viewer, dir, t, input.action, input.reason).length === 0) {
    throw new DomainError('invalid', `nothing to do: ${input.action.kind} is already done for thread ${t.id}`);
  }
  const suggestionId = ctx.newId('sug');
  return {
    suggestionId,
    events: [
      draft('ThreadSuggested', {
        suggestionId,
        threadId: t.id,
        forUserId: viewer.userId,
        action: input.action,
        reason: input.reason,
        author: input.author ?? { kind: 'user' },
        actorUserId: viewer.userId,
      }),
    ],
  };
}

/** cancel: 承認してまだ実行していないエージェントの作業の承認を取り消す（決着は declined として残る） */
export type SuggestionDecision = 'accepted' | 'declined' | 'cancel';

export interface ResolveOutcome {
  threadId: string;
  suggestionId: string;
  /** accepted / declined: 決めた。cancelled: 承認を取り消した。skipped: もう決着している・操作がもう済んでいる・取り消せない。failed: 今はできない（理由つき） */
  status: 'accepted' | 'declined' | 'cancelled' | 'skipped' | 'failed';
  error?: string;
}

/**
 * 提案をまとめて決める（承認・却下）。決められるのは本人宛ての開いた提案だけ。
 * 取り消し（cancel）は、承認してまだ実行していないエージェントの作業だけに効き、却下として閉じる（間違えて承認したとき）。
 * 索引の操作の提案は承認と同時に操作が入っているので取り消さない（戻すのは詳細の操作で）。
 * 承認した索引の操作は、本人の操作として同じ書き込みで入る。今はできないもの（ほかの人が先に片付けた後の担当など）は failed で残し、
 * ほかの提案の決着は止めない。操作がもう済んでいれば、提案だけ閉じる（skipped ではなく accepted）
 */
export function resolveSuggestions(
  p: Projections,
  viewer: Viewer,
  dir: Directory,
  input: { items: { threadId: string; suggestionId: string }[]; decision: SuggestionDecision },
): { events: DraftEvent[]; outcomes: ResolveOutcome[] } {
  const events: DraftEvent[] = [];
  const outcomes: ResolveOutcome[] = [];
  // 同じ書き込みの中で前の承認が投影に効いていないので、同じ操作を 2 回入れないよう、入れた操作を覚える
  const done = new Set<string>();
  for (const item of input.items) {
    // 見えない・知らないものはその行だけ failed にして、ほかの決定は止めない
    const t = p.threads[item.threadId];
    const s = t && canReadDataSource(viewer, t.dataSourceId) ? t.suggestions?.find((x) => x.suggestionId === item.suggestionId && x.forUserId === viewer.userId) : undefined;
    if (!t || !s) {
      outcomes.push({ ...item, status: 'failed', error: `suggestion ${item.suggestionId} not found` });
      continue;
    }
    if (input.decision === 'cancel') {
      if (s.status === 'accepted' && s.action.kind === 'agent_task') {
        events.push(draft('SuggestionResolved', { suggestionId: s.suggestionId, threadId: t.id, decision: 'declined', actorUserId: viewer.userId }));
        outcomes.push({ ...item, status: 'cancelled' });
      } else {
        outcomes.push({ ...item, status: 'skipped' });
      }
      continue;
    }
    if (s.status !== 'open') {
      outcomes.push({ ...item, status: 'skipped' });
      continue;
    }
    if (input.decision === 'accepted') {
      let ops: DraftEvent[];
      try {
        ops = operationEvents(p, viewer, dir, t, s.action, s.reason);
      } catch (err) {
        if (!(err instanceof DomainError)) throw err;
        outcomes.push({ ...item, status: 'failed', error: err.message });
        continue;
      }
      for (const op of ops) {
        const key = JSON.stringify(op);
        if (done.has(key)) continue;
        done.add(key);
        events.push(op);
      }
    }
    events.push(draft('SuggestionResolved', { suggestionId: s.suggestionId, threadId: t.id, decision: input.decision, actorUserId: viewer.userId }));
    outcomes.push({ ...item, status: input.decision });
  }
  return { events, outcomes };
}

/** エージェントの作業を実行したら閉じる（承認済みの agent_task だけ）。もう done なら何もしない */
export function completeSuggestion(
  p: Projections,
  viewer: Viewer,
  input: { threadId: string; suggestionId: string; result?: string },
): DraftEvent[] {
  const t = visibleThreadOrThrow(p, viewer, input.threadId);
  const s = t.suggestions?.find((x) => x.suggestionId === input.suggestionId && x.forUserId === viewer.userId);
  if (!s) throw new DomainError('not_found', `suggestion ${input.suggestionId} not found`);
  if (s.status === 'done') return [];
  if (s.action.kind !== 'agent_task' || s.status !== 'accepted') {
    throw new DomainError('invalid', `suggestion ${s.suggestionId} is ${s.status} (${s.action.kind}); only accepted agent tasks can be completed`);
  }
  return [draft('SuggestionResolved', { suggestionId: s.suggestionId, threadId: t.id, decision: 'done', actorUserId: viewer.userId, result: input.result })];
}

/** 一覧の 1 行（本人宛ての提案と、そのトピック） */
export interface SuggestionItem extends Suggestion {
  threadId: string;
  threadTitle: string;
  dataSourceId: string;
}

/**
 * 本人宛ての提案。status で絞る（open: 決めていないもの、accepted: 承認済みで、エージェントの作業ならまだ実行していないもの）。
 * 見えないリストのトピックの提案は出さない。open は開いているトピックのものだけ。新しい順
 */
export function listSuggestions(viewer: Viewer, p: Projections, status: Suggestion['status'] = 'open'): SuggestionItem[] {
  const out: SuggestionItem[] = [];
  for (const t of Object.values(p.threads)) {
    if (!t.suggestions || !canReadDataSource(viewer, t.dataSourceId)) continue;
    // 決めていない提案は開いているトピックのものだけ（閉じたトピックへの提案はもう決める意味がない）。承認済みの作業は閉じても残す
    if (status === 'open' && !isOpenThread(t)) continue;
    for (const s of t.suggestions) {
      if (s.forUserId !== viewer.userId || s.status !== status) continue;
      out.push({ ...s, threadId: t.id, threadTitle: t.title, dataSourceId: t.dataSourceId });
    }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.suggestionId < b.suggestionId ? -1 : 1));
}
