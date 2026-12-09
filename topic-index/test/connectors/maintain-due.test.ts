import { describe, expect, it } from 'vitest';
import type { SourceState } from '../../src/connectors/graph/state';
import { isMaintainDue, planNextMaintain, pollInterval, shouldFreshen } from '../../src/connectors/maintain-due';

// 見回りの期限（0058）

const NOW = '2026-12-09T03:00:00.000Z';
const at = (minutes: number) => new Date(Date.parse(NOW) + minutes * 60_000).toISOString();
const source = (kind: SourceState['kind'], extra: Partial<SourceState> = {}): SourceState =>
  ({ kind, dataSourceId: 'ds_1', userId: 'u_alice', gatewayCredentialId: 'gw', status: 'ok', reason: null, folders: {}, connectedAt: at(-600), lastSyncAt: null, lastRetryAt: null, ...extra }) as SourceState;

describe('planNextMaintain（0058 の決定 1・4）', () => {
  it('通知で読むソースは、最後の取り込みから保険の間隔（30 分）のあと', () => {
    for (const kind of [undefined, 'outlook', 'todo', 'teams', 'teams-chat'] as const) {
      expect(planNextMaintain(source(kind, { lastSyncAt: at(-10) }), NOW, false).nextMaintainAt, String(kind)).toBe(at(20));
    }
  });

  it('取り込んだことがない・保険の間隔を過ぎたものは、次の Cron で', () => {
    expect(planNextMaintain(source('teams'), NOW, false).nextMaintainAt).toBe(NOW);
    expect(planNextMaintain(source('teams', { lastSyncAt: at(-45) }), NOW, false).nextMaintainAt).toBe(NOW);
  });

  it('共有リストの読者の確かめ直し（60 分）が先なら、そちら', () => {
    const s = source('teams', { lastSyncAt: at(-1), teams: { syncedUntil: at(-1), readersSyncedAt: at(-50) } });
    expect(planNextMaintain(s, NOW, false).nextMaintainAt).toBe(at(10));
  });

  it('通知のないソースは、静かな見回りが続くと 5 → 10 → 15 分に延び、新しいものがあれば 5 分に戻る', () => {
    let s = source('gmail', { lastSyncAt: NOW });
    const intervals: number[] = [];
    for (let i = 0; i < 8; i++) {
      const next = planNextMaintain(s, NOW, false);
      intervals.push((Date.parse(next.nextMaintainAt) - Date.parse(NOW)) / 60_000);
      s = { ...s, ...next };
    }
    expect(intervals).toEqual([5, 5, 10, 10, 10, 15, 15, 15]);
    const active = planNextMaintain(s, NOW, true);
    expect(active).toEqual({ nextMaintainAt: at(5), quietMaintains: 0 });
  });

  it('延ばす上限はデプロイの設定で変えられる（5 分より短くはしない）', () => {
    expect(pollInterval(100, 30)).toBe(30);
    expect(pollInterval(100, 1)).toBe(5);
    expect(pollInterval(100)).toBe(15);
  });

  it('Webhook のない Jira は見回りで読むソースとして延ばす（10 分より短くしない）。Webhook が生きていれば保険の 30 分', () => {
    expect(planNextMaintain(source('jira', { jira: { syncedUntil: NOW, webhookIds: [], webhookExpiresAt: null } }), NOW, true).nextMaintainAt).toBe(at(10));
    expect(planNextMaintain(source('jira', { jira: { syncedUntil: NOW, webhookIds: [], webhookExpiresAt: null }, quietMaintains: 10 }), NOW, false).nextMaintainAt).toBe(at(15));
    const live = source('jira', { lastSyncAt: NOW, jira: { syncedUntil: NOW, webhookIds: [1], webhookExpiresAt: at(30 * 24 * 60) } });
    expect(planNextMaintain(live, NOW, false).nextMaintainAt).toBe(at(30));
  });

  it('読みかけ（ページの上限で止めた）なら、間隔を待たずに次の Cron で', () => {
    const s = source('gtasks', { quietMaintains: 10, gtasks: { updatedMin: null, resume: { pageToken: 'p', mode: 'full', updatedMin: null, startedAt: NOW, maxUpdated: null } } });
    expect(planNextMaintain(s, NOW, false).nextMaintainAt).toBe(NOW);
  });

  it('どのデータソースも、つながっていれば 30 分より先にしない', () => {
    const s = source('jira', { lastSyncAt: NOW, jira: { syncedUntil: NOW, webhookIds: [1], webhookExpiresAt: at(30 * 24 * 60), readersSyncedAt: NOW } });
    expect(planNextMaintain({ ...s, lastSyncAt: at(60) }, NOW, false).nextMaintainAt).toBe(at(30));
    expect(planNextMaintain(source('gmail'), NOW, false, 120).nextMaintainAt <= at(30)).toBe(true);
  });

  it('setup は次の Cron、broken は試し直しの間隔（60 分。上限 30 分で 1 回空振りしてよい）', () => {
    expect(planNextMaintain(source('todo', { status: 'setup' }), NOW, false).nextMaintainAt).toBe(NOW);
    expect(planNextMaintain(source('todo', { status: 'broken', lastRetryAt: at(-50) }), NOW, false).nextMaintainAt).toBe(at(10));
    expect(planNextMaintain(source('todo', { status: 'broken', lastRetryAt: at(-5) }), NOW, false).nextMaintainAt).toBe(at(30));
    expect(planNextMaintain(source('todo', { status: 'broken', lastRetryAt: null }), NOW, false).nextMaintainAt).toBe(NOW);
  });

  it('外したものは 1 日に 1 回。Jira の Webhook が残っていれば後始末を続ける', () => {
    expect(planNextMaintain(source('teams', { status: 'disconnected' }), NOW, false).nextMaintainAt).toBe(at(24 * 60));
    expect(planNextMaintain(source('jira', { status: 'disconnected', jira: { syncedUntil: NOW, webhookIds: [3], webhookExpiresAt: at(100) } }), NOW, false).nextMaintainAt).toBe(NOW);
  });
});

describe('isMaintainDue', () => {
  it('期限のないもの（0058 より前の行・つないだ直後）と期限が来たものだけ積む', () => {
    expect(isMaintainDue(source('gmail'), NOW)).toBe(true);
    expect(isMaintainDue(source('gmail', { nextMaintainAt: NOW }), NOW)).toBe(true);
    expect(isMaintainDue(source('gmail', { nextMaintainAt: at(1) }), NOW)).toBe(false);
  });
});

describe('shouldFreshen（0058 の決定 5）', () => {
  it('通知のないソースで、最後の取り込みから 5 分を超え、期限がまだ先なら前倒しする', () => {
    expect(shouldFreshen(source('gmail', { lastSyncAt: at(-12), nextMaintainAt: at(3) }), NOW)).toBe(true);
  });

  it('取り込んだばかり・期限が来ている（Cron が積む）・前倒ししたばかり・通知で読むソース・ok でないものは前倒ししない', () => {
    expect(shouldFreshen(source('gmail', { lastSyncAt: at(-2), nextMaintainAt: at(3) }), NOW)).toBe(false);
    expect(shouldFreshen(source('gmail', { lastSyncAt: at(-12), nextMaintainAt: NOW }), NOW)).toBe(false);
    expect(shouldFreshen(source('gmail', { lastSyncAt: at(-12), nextMaintainAt: at(3), freshenedAt: at(-1) }), NOW)).toBe(false);
    expect(shouldFreshen(source('teams', { lastSyncAt: at(-12), nextMaintainAt: at(3) }), NOW)).toBe(false);
    expect(shouldFreshen(source('gmail', { status: 'broken', lastSyncAt: at(-12), nextMaintainAt: at(3) }), NOW)).toBe(false);
  });
});
