import { describe, expect, it } from 'vitest';
import { handleUi, type UiDeps, type UiRow, type UiSuggestion, type UiTopic } from '../../src/http/ui';
import type { TopicIndexService } from '../../src/app/service';
import { makeService } from '../helpers/service';
import { answer, email, seed } from '../helpers/world';

// 画面（ゲートウェイの web/）が読み書きする JSON（0059）

const deps = (service: TopicIndexService): UiDeps => ({
  service,
  pageList: (ds, shared) => ({ id: ds.id, name: ds.name, kind: null, shared, jiraSite: null }),
  conversationUrl: (c) => `https://line.example/${c}`,
  agentLaunchUrl: 'https://agent.example/new?q={prompt}',
  connections: async () => [],
  sharedServices: [],
  now: '2026-11-25T03:00:00Z',
});

async function world() {
  const { service } = await makeService(seed, { decide: () => answer({ title: '雨漏り' }) });
  const r = await service.ingest(email({ from: 'carol@example.com', to: ['support@ubs.example', 'alice@ubs.example'], sourceRef: 'r1', anchors: { messageId: 'm1' } }));
  const id = (r as { threadId: string }).threadId;
  const get = async (path: string, user = 'u_alice', query = '') => handleUi(deps(service), user, { method: 'GET', path, query: new URLSearchParams(query), body: undefined });
  const post = async (path: string, body: unknown, user = 'u_alice') => handleUi(deps(service), user, { method: 'POST', path, body });
  const sections = async () => ((await get('now'))!.body as { sections: Record<string, UiRow[]> }).sections;
  return { service, id, get, post, sections };
}

describe('画面の JSON（0059）', () => {
  it('H4 今やることを区分ごとに返し、担当する・完了にする・再開するで区分が変わる', async () => {
    const { id, post, sections } = await world();
    const before = await sections();
    expect(before.attention).toMatchObject([{ id, title: '雨漏り', named: true, dismissible: true, due: null, same: 0 }]);
    expect(before.attention![0]!.counterparts).toHaveLength(1);
    expect(before.mine).toEqual([]);

    expect(await post(`threads/${id}`, { op: 'claim' })).toEqual({ status: 200, body: { changed: true } });
    expect((await sections()).mine).toMatchObject([{ id }]);
    await post(`threads/${id}`, { op: 'dismiss' });
    expect((await sections()).mine).toEqual([]);
    await post(`threads/${id}`, { op: 'reopen' });
    expect((await sections()).mine).toMatchObject([{ id }]);
  });

  it('H3 詳細は今できる操作・履歴（新しい順）・このトピックへの提案を返す。見えない人には「ない」と答える', async () => {
    const { service, id, get, post } = await world();
    await service.suggest('u_alice', { items: [{ threadId: id, action: { kind: 'dismiss' }, reason: '済み' }], author: { kind: 'agent', name: 'Claude' } });
    const view = (await get(`threads/${id}`))!.body as { suggestions: UiSuggestion[]; entries: { kind: string }[]; agentUrl: string };
    expect(view).toMatchObject({ id, title: '雨漏り', done: null, actions: ['claim', 'acknowledge', 'dismiss'], source: null });
    expect(view.suggestions).toMatchObject([{ label: '完了にする', reason: '済み', agent: 'Claude' }]);
    expect(decodeURIComponent(view.agentUrl)).toContain(`(${id})`);
    await post(`threads/${id}`, { op: 'dismiss' });
    const after = (await get(`threads/${id}`))!.body as typeof view;
    expect(after).toMatchObject({ done: 'here', suggestions: [] });
    expect(after.entries[0]).toMatchObject({ kind: 'dismissed' });

    expect(await get(`threads/${id}`, 'u_eve')).toBeNull();
    expect(await post(`threads/${id}`, { op: 'reopen' }, 'u_eve')).toEqual({ status: 404, body: { error: 'not_found' } });
  });

  it('H4 提案をまとめて決める。エージェントの作業は承認済みに残り、承認を取り消すと消える', async () => {
    const { service, id, get, post } = await world();
    await service.suggest('u_alice', {
      items: [
        { threadId: id, action: { kind: 'claim' }, reason: '担当がいない' },
        { threadId: id, action: { kind: 'agent_task', summary: '返信する', detail: '本文' }, reason: '返事が要る' },
      ],
      author: { kind: 'agent', name: 'Claude' },
    });
    type Page = { open: UiSuggestion[]; accepted: UiSuggestion[]; runUrl: string };
    const page = (await get('suggestions'))!.body as Page;
    expect(page.open).toHaveLength(2);
    const items = page.open.map(({ threadId, suggestionId }) => ({ threadId, suggestionId }));
    expect((await post('suggestions', { items, decision: 'accepted' }))!.body).toMatchObject({ outcomes: [{ status: 'accepted' }, { status: 'accepted' }] });
    const later = (await get('suggestions'))!.body as Page;
    expect(later.open).toEqual([]);
    expect(later.accepted).toMatchObject([{ label: 'エージェントの作業: 返信する', detail: '本文' }]);
    expect(later.runUrl).toMatch(/^https:\/\/agent\.example\/new\?q=%/);
    const { threadId, suggestionId } = later.accepted[0]!;
    await post('suggestions', { items: [{ threadId, suggestionId }], decision: 'cancel' });
    expect((await get('suggestions'))!.body).toMatchObject({ open: [], accepted: [] });
  });

  it('H4 リストのトピックを、担当に関係なく割当待ち・対応中・返事待ち・完了に 1 つずつ分ける', async () => {
    const { service, id, get, post } = await world();
    const second = ((await service.ingest(email({ from: 'info@dave.example', to: ['support@ubs.example'], sourceRef: 'r2', anchors: { messageId: 'm2' } }))) as { threadId: string }).threadId;
    type Page = { sections: Record<string, { total: number; rows: UiTopic[] }> };
    const topics = async (query = '', user = 'u_alice') => ((await get(`topics`, user, query))?.body as Page | undefined)?.sections;
    const at = async (threadId: string) => Object.entries((await topics())!).filter(([, s]) => s.rows.some((r) => r.id === threadId)).map(([name]) => name);

    expect(await at(id)).toEqual(['triage']);
    // ほかのメンバーが担当しても、リストには出る
    await post(`threads/${id}`, { op: 'claim' }, 'u_bob');
    expect(await at(id)).toEqual(['active']);
    expect((await topics())!.active!.rows[0]).toMatchObject({ id, assignees: ['Bob'], dismissible: true, done: null });

    expect((await topics('assignee=u_bob'))!.active!.total).toBe(1);
    expect((await topics('assignee=u_alice'))!.active!.total).toBe(0);
    expect((await topics('q=ＤＡＶＥ'))!.triage!.rows.map((r) => r.id)).toEqual([second]);
    expect((await topics('list=ds_support&limit=1'))!.triage).toMatchObject({ total: 1, rows: [{ id: second }] });
    // 参加していないリストは、ないのと同じ
    expect(await topics('list=ds_line')).toBeUndefined();
    expect((await topics('', 'u_eve'))!.triage!.total).toBe(0);

    // こちらから返信したら返事待ち。担当のいないものは、割当待ちのまま
    for (const [to, sourceRef] of [['carol@example.com', 's1'], ['info@dave.example', 's2']] as const) await service.ingest(email({ from: 'support@ubs.example', to: [to], sourceRef, anchors: { inReplyTo: sourceRef === 's1' ? 'm1' : 'm2' } }));
    expect([await at(id), await at(second)]).toEqual([['awaiting'], ['triage']]);

    await post(`threads/${id}`, { op: 'dismiss' });
    expect(await at(id)).toEqual([]);
    const lists = (await get('lists'))!.body as { lists: { id: string; open: number; members: { name: string }[] }[] };
    expect(lists.lists.find((l) => l.id === 'ds_support')).toMatchObject({ open: 1, members: [{ name: 'Alice' }, { name: 'Bob' }] });
    expect(lists.lists.map((l) => l.id)).not.toContain('ds_line');
  });

  it('H4 完了したものは最初に直近 7 日分を返し、続きと検索はそれより前も返す', async () => {
    const { service, id, get, post } = await world();
    await post(`threads/${id}`, { op: 'dismiss' });
    type Page = { rows: UiTopic[]; next: { before: string; at: string } | null };
    const done = async (now: string, query = '') => (await handleUi({ ...deps(service), now }, 'u_alice', { method: 'GET', path: 'topics/done', query: new URLSearchParams(query), body: undefined }))!.body as Page;
    const [row] = (await done('2026-01-01T00:00:00Z')).rows;
    expect(row).toMatchObject({ id, done: 'here', dismissible: false });
    const days = (n: number) => new Date(Date.parse(row!.at) + n * 86_400_000).toISOString();

    expect((await done(days(6))).rows).toHaveLength(1);
    const later = await done(days(8));
    expect(later).toMatchObject({ rows: [], next: { at: days(1) } });
    expect(await done(days(8), `before=${encodeURIComponent(later.next!.before)}`)).toMatchObject({ rows: [{ id }], next: null });
    expect(await done(days(8), 'q=雨漏り')).toMatchObject({ rows: [{ id }], next: null });
    expect((await done(days(8), 'q=見積')).rows).toEqual([]);
    // 期間の境目で完了したものは、1 回だけ返す
    const edge = await done(days(7));
    expect(edge.rows).toHaveLength(1);
    expect((await done(days(7), `before=${encodeURIComponent(edge.next!.before)}`)).rows).toEqual([]);
  });

  it('H3 形の違う本文は 400、ない経路は null', async () => {
    const { id, get, post } = await world();
    expect((await post(`threads/${id}`, { op: 'delete' }))!.status).toBe(400);
    expect((await post('suggestions', { items: [], decision: 'accepted' }))!.status).toBe(400);
    expect(await get('elsewhere')).toBeNull();
    expect(await post('now', {})).toBeNull();
  });
});
