import type { SourceState } from './graph/state';
import { RETRY_MINUTES, SAFETY_SYNC_MINUTES } from './graph/subscriptions';
import { REFRESH_BEFORE_DAYS, SAFETY_SYNC_MINUTES as JIRA_SAFETY_SYNC_MINUTES, SAFETY_SYNC_MINUTES_WITH_WEBHOOK } from './jira/plan';

// 見回りの期限（0058）。純関数。Cron は期限（nextMaintainAt）が来たデータソースだけを積み、見回りを終えたら次の期限を決める。
// 期限は「次に手入れが要りそうな一番早い時刻」の見積もりで、最後に決めるのは各コネクタの計画（planMaintenance など）。
// 見積もりが早すぎれば仕事が 1 回空振りするだけ、遅すぎないように上限（MAINTAIN_MAX_MINUTES）を置く。

/** Cron の間隔（見回りの最短の間隔） */
export const MAINTAIN_TICK_MINUTES = 5;
/** どのデータソースも、つながっていれば最長この間隔で見回る（期限の見積もりの不具合で取り込みが止まらないための上限） */
export const MAINTAIN_MAX_MINUTES = 30;
/** 外したデータソース（後始末の済んだもの）の見回りの間隔 */
export const DISCONNECTED_MAINTAIN_MINUTES = 24 * 60;
/** 通知のないソースの見回りの間隔の上限の既定（静かなら 5 → 10 → 15 分と延ばす。0058 の決定 4） */
export const QUIET_POLL_MAX_MINUTES = 15;
/** 静かな見回りがこの回数続いたら間隔を 1 段延ばす */
export const QUIET_STEP = 3;
/** 共有リストの読者の確かめ直しの間隔（Teams・Jira・共有メールボックス・Google Chat・LINE で共通の 60 分） */
const READERS_MINUTES = 60;
/** 人やエージェントが見に来たときに前倒しする、最後の取り込みからの経過（0058 の決定 5）。同じデータソースの前倒しもこの間隔に 1 回まで */
export const FRESHEN_MINUTES = 5;

/** 変更の通知がなく、見回りだけで読むソース */
const POLLING_KINDS: ReadonlySet<NonNullable<SourceState['kind']>> = new Set(['shared-mailbox', 'gmail', 'gtasks', 'google-chat', 'google-chat-dm', 'line']);

export interface MaintainSchedule {
  nextMaintainAt: string;
  /** 新しいものがなかった見回りの続いた回数（通知のないソースの間隔を延ばすのに使う） */
  quietMaintains: number;
}

/** Jira の Webhook が生きているか（planJiraMaintenance と同じ判定。受け口の URL の変化は見ない） */
function jiraWebhookLive(source: SourceState, now: string): boolean {
  const j = source.jira;
  return !!j && j.webhookIds.length > 0 && !!j.webhookExpiresAt && j.webhookExpiresAt > now;
}

/** 見回りだけで取り込むデータソースか（通知のないソースと、Webhook のない Jira） */
export function isPolling(source: SourceState, now: string): boolean {
  if (source.kind === 'jira') return !jiraWebhookLive(source, now);
  return source.kind !== undefined && POLLING_KINDS.has(source.kind);
}

/** 静かな見回りの回数から、通知のないソースの見回りの間隔（分）を決める */
export function pollInterval(quietMaintains: number, maxMinutes = QUIET_POLL_MAX_MINUTES): number {
  const steps = Math.floor(quietMaintains / QUIET_STEP);
  const max = Math.max(MAINTAIN_TICK_MINUTES, maxMinutes);
  return Math.min(MAINTAIN_TICK_MINUTES * (1 + steps), max);
}

/** 読みかけ（ページの上限で止めた・拾い直しの途中）なら、間隔を待たずに続ける */
function midRead(source: SourceState): boolean {
  return !!(source.gtasks?.resume || source.jira?.resume || source.googleChat?.pagedOut || source.gmail?.recovery || Object.values(source.googleChatDm?.spaces ?? {}).some((s) => s.pagedOut));
}

const plus = (at: string, minutes: number) => new Date(Date.parse(at) + minutes * 60_000).toISOString();

/**
 * 見回りを終えたデータソースの次の期限。active は今回の見回りで新しいもの（取り込み・写しの変化）があったか。
 * 通知で読むソースは、保険の取り直し・読者の確かめ直し・Webhook の延長のうち一番早い時刻。通知のないソースは、静かなら間隔を延ばす
 */
export function planNextMaintain(source: SourceState, now: string, active: boolean, quietPollMaxMinutes = QUIET_POLL_MAX_MINUTES): MaintainSchedule {
  const quietMaintains = active ? 0 : (source.quietMaintains ?? 0) + 1;
  const at = (nextMaintainAt: string) => ({ nextMaintainAt, quietMaintains });
  switch (source.status) {
    case 'disconnected':
      // Jira の Webhook が残っていれば後始末を続ける。ほかは外す仕事（disconnect）が購読を消すので、まれに見るだけ
      return at(source.kind === 'jira' && (source.jira?.webhookIds.length ?? 0) > 0 ? now : plus(now, DISCONNECTED_MAINTAIN_MINUTES));
    case 'setup':
      return at(now);
    case 'broken':
      return at(source.lastRetryAt ? clamp(plus(source.lastRetryAt, RETRY_MINUTES), now) : now);
  }
  if (midRead(source)) return at(now);
  const times: string[] = [];
  if (isPolling(source, now)) {
    const interval = pollInterval(quietMaintains, quietPollMaxMinutes);
    times.push(plus(now, source.kind === 'jira' ? Math.max(interval, JIRA_SAFETY_SYNC_MINUTES) : interval));
  } else {
    const safety = source.kind === 'jira' ? SAFETY_SYNC_MINUTES_WITH_WEBHOOK : SAFETY_SYNC_MINUTES;
    times.push(source.lastSyncAt ? plus(source.lastSyncAt, safety) : now);
    if (source.kind === 'jira' && source.jira?.webhookExpiresAt) times.push(plus(source.jira.webhookExpiresAt, -REFRESH_BEFORE_DAYS * 24 * 60));
  }
  for (const r of [source.teams?.readersSyncedAt, source.jira?.readersSyncedAt, source.mailbox?.readersSyncedAt, source.googleChat?.readersSyncedAt, source.line?.readersSyncedAt]) {
    if (r) times.push(plus(r, READERS_MINUTES));
  }
  return at(clamp(times.reduce((a, b) => (a < b ? a : b)), now));
}

/** now より前にせず、上限（MAINTAIN_MAX_MINUTES）より後にしない */
function clamp(next: string, now: string): string {
  const max = plus(now, MAINTAIN_MAX_MINUTES);
  if (next < now) return now;
  return next > max ? max : next;
}

/** Cron がこのデータソースの見回りを積むか。期限のないもの（つないだ直後・0058 より前のもの）は積む */
export function isMaintainDue(source: SourceState, now: string): boolean {
  return !source.nextMaintainAt || source.nextMaintainAt <= now;
}

/**
 * 人やエージェントが見に来たとき、このデータソースを前倒しで見回るか（0058 の決定 5）。通知のないソースで、
 * 最後の取り込みから FRESHEN_MINUTES を超え、次の期限がまだ先で、直前に前倒ししていないもの
 */
export function shouldFreshen(source: SourceState, now: string): boolean {
  if (source.status !== 'ok' || !isPolling(source, now)) return false;
  if (isMaintainDue(source, now)) return false;
  const old = (t: string | null | undefined) => !t || Date.parse(now) - Date.parse(t) >= FRESHEN_MINUTES * 60_000;
  return old(source.lastSyncAt) && old(source.freshenedAt);
}
