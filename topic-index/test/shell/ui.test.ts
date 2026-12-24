import { describe, expect, it } from 'vitest';
import { handleUi, type UiDeps, type UiRow, type UiSuggestion } from '../../src/http/ui';
import type { TopicIndexService } from '../../src/app/service';
import { makeService } from '../helpers/service';
import { answer, email, seed } from '../helpers/world';

// 画面（ゲートウェイの web/）が読み書きする JSON（0059）

const deps = (service: TopicIndexService): UiDeps => ({
  service,
  pageList: (ds, shared) => ({ id: ds.id, name: ds.name, kind: null, shared, jiraSite: null }),
  conversationUrl: (c) => `https://line.example/${c}`,
  agentLaunchUrl: 'https://agent.example/new?q={prompt}',
  now: '2026-11-25T03:00:00Z',
});

async function world() {
  const { service } = await makeService(seed, { decide: () => answer({ title: '雨漏り' }) });
  const r = await service.ingest(email({ from: 'carol@example.com', to: ['support@ubs.example', 'alice@ubs.example'], sourceRef: 'r1' }));
  const id = (r as { threadId: string }).threadId;
  const get = async (path: string, user = 'u_alice') => handleUi(deps(service), user, { method: 'GET', path, body: undefined });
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

  it('H3 形の違う本文は 400、ない経路は null', async () => {
    const { id, get, post } = await world();
    expect((await post(`threads/${id}`, { op: 'delete' }))!.status).toBe(400);
    expect((await post('suggestions', { items: [], decision: 'accepted' }))!.status).toBe(400);
    expect(await get('elsewhere')).toBeNull();
    expect(await post('now', {})).toBeNull();
  });
});
