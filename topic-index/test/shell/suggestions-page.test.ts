import { drizzle } from 'drizzle-orm/d1';
import { afterAll, describe, expect, it } from 'vitest';
import { localD1Raw } from '../../scripts/lib/d1';
import { createTopicIndex } from '../../src/feature';
import { D1MasterStore, type Db } from '../../src/store/d1';
import { renderNow, renderThread, type PageList } from '../../src/http/now';
import { parseItemValue, renderSuggestions, RUN_ACCEPTED_PROMPT } from '../../src/http/suggestions-page';
import { suggestionsAppHtml } from '../../src/http/suggestions-app';
import { makeService } from '../helpers/service';
import { answer, email, seed } from '../helpers/world';

// 提案の画面と、詳細の 1 タップの操作（0056 の決定 3）

const NOW = '2026-11-25T03:00:00Z';

describe('詳細の 1 タップの操作（0056）', () => {
  it('H4 今できる操作だけを出し、押すと本人の操作として入る（担当する → 担当を外れる、片付ける → 再開する、目を通した）', async () => {
    const { service } = await makeService(seed, { decide: () => answer({ title: '雨漏り' }) });
    const r = await service.ingest(email({ from: 'carol@example.com', to: ['support@ubs.example', 'alice@ubs.example'], sourceRef: 'r1' }));
    const threadId = (r as { threadId: string }).threadId;

    expect((await service.threadPage('u_alice', threadId))?.actions).toEqual(['claim', 'acknowledge', 'dismiss']);
    expect(await service.threadAction('u_alice', threadId, 'claim')).toBe(true);
    expect((await service.threadPage('u_alice', threadId))?.actions).toEqual(['release', 'acknowledge', 'dismiss']);
    expect(await service.threadAction('u_alice', threadId, 'claim')).toBe(false);
    expect(await service.threadAction('u_alice', threadId, 'acknowledge')).toBe(true);
    expect(await service.threadAction('u_alice', threadId, 'dismiss')).toBe(true);
    const after = await service.threadPage('u_alice', threadId);
    expect(after?.actions).toContain('reopen');
    expect(after?.actions).not.toContain('dismiss');
    expect(after?.view.timeline.find((e) => e.kind === 'dismissed')?.reason).toBe('画面から片付けた');
    // 見えない人には何もできない
    await expect(service.threadAction('u_eve', threadId, 'reopen')).rejects.toThrow(/not found/);
  });

  it('H3 操作のボタンはフォームの POST（スクリプトなし）。なければ出さない', () => {
    const t = { id: 't1', dataSourceId: 'ds', title: '件名', myTurn: [], same: [], awaiting: false, dismissed: false, closedAtSource: false, triage: false, source: null, replyExpectedBy: null, overdue: false };
    const html = renderThread({ base: '/f', thread: t as never, list: undefined, assigneeNames: [], counterparts: [], linked: [], entries: [], now: NOW, actions: ['claim', 'dismiss'] });
    expect(html).toContain('<form method="post" action="/f/threads/t1"');
    expect(html).toContain('<button name="op" value="claim">担当する</button>');
    expect(html).toContain('<button class="quiet" name="op" value="dismiss">片付ける</button>');
    expect(renderThread({ base: '/f', thread: t as never, list: undefined, assigneeNames: [], counterparts: [], linked: [], entries: [], now: NOW })).not.toContain('<form');
  });
});

describe('提案の画面（0056）', () => {
  it('H4 提案を作ると今やることに数が出て、画面でまとめて承認できる。承認した索引の操作は入り、エージェントの作業は承認済みに残る', async () => {
    const { service } = await makeService(seed, { decide: () => answer({ title: '雨漏り' }) });
    const r = await service.ingest(email({ from: 'carol@example.com', sourceRef: 'r1' }));
    const threadId = (r as { threadId: string }).threadId;
    const made = await service.suggest('u_alice', {
      items: [
        { threadId, action: { kind: 'claim' }, reason: '担当がいない' },
        { threadId, action: { kind: 'agent_task', summary: 'Carol さんに返信する', detail: '宛先: carol@example.com\n本文: 明日伺います' }, reason: '返事が要る' },
        { threadId, action: { kind: 'claim' }, reason: '重複' },
      ],
      author: { kind: 'agent', name: 'Claude' },
    });
    expect(made.suggestionIds).toHaveLength(3);
    expect(made.suggestionIds[2]).toBe(made.suggestionIds[0]);
    expect((await service.myLists('u_alice', { group: true })).suggestions).toBe(2);
    expect((await service.myLists('u_bob', { group: true })).suggestions).toBe(0);

    const page = await service.suggestionsPage('u_alice');
    expect(page.open.map((s) => s.action.kind).sort()).toEqual(['agent_task', 'claim']);
    const { outcomes } = await service.resolveSuggestions('u_alice', { items: page.open.map((s) => ({ threadId: s.threadId, suggestionId: s.suggestionId })), decision: 'accepted' });
    expect(outcomes.map((o) => o.status)).toEqual(['accepted', 'accepted']);
    expect((await service.getThread('u_alice', threadId)).thread.assignee?.userIds).toEqual(['u_alice']);
    const later = await service.suggestionsPage('u_alice');
    expect(later.open).toEqual([]);
    expect(later.accepted.map((s) => s.action.kind)).toEqual(['agent_task']);
    // エージェントが実行して閉じる
    await service.completeSuggestion('u_alice', { threadId, suggestionId: later.accepted[0]!.suggestionId, result: '送った' });
    expect((await service.suggestionsPage('u_alice')).accepted).toEqual([]);
    expect((await service.listSuggestions('u_alice', 'done'))[0]).toMatchObject({ result: '送った' });
  });

  it('H3 行ごとの承認・却下と、選んでまとめての両方を出す。エージェントの作業は中身を畳み、承認済みには（設定があれば）エージェントで実行するリンク', () => {
    const base = { suggestionId: 'sug_1', threadId: 'th_1', threadTitle: '雨漏り<b>', dataSourceId: 'ds_support', forUserId: 'u_alice', reason: '済み', author: { kind: 'agent' as const, name: 'Claude' }, actorUserId: 'u_alice', at: NOW };
    const html = renderSuggestions({
      base: '/f',
      open: [
        { ...base, action: { kind: 'dismiss' }, status: 'open' },
        { ...base, suggestionId: 'sug_2', action: { kind: 'agent_task', summary: '返信する', detail: '本文' }, status: 'open' },
      ],
      accepted: [{ ...base, suggestionId: 'sug_3', action: { kind: 'agent_task', summary: 'To Do を完了にする' }, status: 'accepted' }],
      listNames: { ds_support: 'support@' },
      agentLaunchUrl: 'https://claude.ai/new?q={prompt}',
      now: NOW,
    }).body;
    // 画面を出し直さずに送るフォーム（ゲートウェイの 0014）。押した行・選んだ行を data-key で消し、件数を数え直す
    expect(html).toContain('<form method="post" action="/f/suggestions" data-async><ul class="list" id="sg-open">');
    expect(html).toContain('<li class="suggestion" data-key="open:th_1|sug_1">');
    expect(html).toContain('<li data-key="accepted:th_1|sug_3">');
    expect(html).toContain('<span class="count" data-count-for="sg-open">2</span>');
    expect(html).toContain('<span class="count" data-count-for="sg-accepted">1</span>');
    expect(html).toContain('<label class="row-title check-title"><input type="checkbox" name="item" value="th_1|sug_1">');
    expect(html).toContain('<button name="one" value="accepted|th_1|sug_1">承認</button>');
    expect(html).toContain('<button name="decision" value="accepted">選んだものを承認</button>');
    expect(html).toContain('雨漏り&lt;b&gt;');
    expect(html).toContain('<summary>中身を見る</summary>');
    expect(html).toContain(`href="https://claude.ai/new?q=${encodeURIComponent(RUN_ACCEPTED_PROMPT)}"`);
    expect(html).toContain('エージェントの作業: To Do を完了にする');
    // 実行を頼むボタンは決めていない提案より上に、まとめての操作は画面の下に留める（決めたあとボタンを探さなくていい）
    expect(html.indexOf('エージェントで実行')).toBeLessThan(html.indexOf('<li class="suggestion"'));
    expect(html).toContain('<div class="row-actions bulk-actions bulk-sticky">');
    expect(html).not.toContain('<textarea');
    // 承認したエージェントの作業は、実行前なら取り消せる
    expect(html).toContain('<button class="quiet" name="one" value="cancel|th_1|sug_3">承認を取り消す</button>');
    // 設定がなければボタンを出さない（承認した作業の一覧だけ）
    const plain = renderSuggestions({ base: '/f', open: [], accepted: [{ ...base, action: { kind: 'agent_task', summary: 'x' }, status: 'accepted' }], listNames: {}, now: NOW }).body;
    expect(plain).not.toContain('エージェントで実行');
    expect(plain).not.toContain(RUN_ACCEPTED_PROMPT);
    expect(plain).toContain('エージェントの作業: x');
    expect(parseItemValue('th_1|sug_1')).toEqual({ threadId: 'th_1', suggestionId: 'sug_1' });
    expect(parseItemValue('th_1|sug_1|x')).toBeNull();
    expect(parseItemValue('<x>|y')).toBeNull();
  });

  it('H3 今やることは、決めていない提案があるときだけ提案の画面への一行を出す', () => {
    const lists: PageList[] = [{ id: 'ds', name: 'support', kind: null, shared: true, jiraSite: null }];
    expect(renderNow({ base: '/f', name: '', lists, threads: [], now: NOW, suggestions: 3 })).toContain('<a class="alert" href="/f/suggestions">エージェントからの提案 <b>3</b></a>');
    expect(renderNow({ base: '/f', name: '', lists, threads: [], now: NOW, suggestions: 0 })).not.toContain('/f/suggestions');
  });
});

describe('画面のフォーム（userAction。0056）', () => {
  let close: (() => Promise<void>) | undefined;
  afterAll(() => close?.());

  it('H4 提案の承認（行ごと・まとめて）と 1 タップの操作を受け、戻り先を返す。古い画面からの送信は断らずに戻すだけ。知らない経路は null', async () => {
    const local = await localD1Raw();
    close = local.close;
    await new D1MasterStore(drizzle(local.d1) as Db).replaceSeed(seed);
    const handlers = createTopicIndex({ db: local.d1, anthropicApiKey: 'k', claudeModel: 'm' }, async (token) => token);
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;
    const api = async (method: string, path: string, body?: unknown) => {
      const res = await handlers.fetch(new Request(`http://x/api${path}`, { method, headers: { authorization: 'Bearer u_alice', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), ctx);
      return (await res.json()) as any;
    };
    // To Do のタスクを記録してトピックを作る（AI を呼ばない）
    const sent = await api('POST', '/sent', { data_source: 'ds_tasks_alice', subject: '見積を出す', body: '今週中', sent_ref: 'AAMk-1' });
    const threadId = sent.thread.id as string;
    const made = await api('POST', '/suggestions', { items: [{ thread_id: threadId, action: { kind: 'agent_task', summary: 'To Do を完了にする' }, reason: '出した' }] });
    const sid = made.suggestionIds[0] as string;
    expect((await api('GET', '/suggestions')).map((s: { suggestionId: string }) => s.suggestionId)).toEqual([sid]);

    const form = (fields: [string, string][]) => {
      const f = new FormData();
      for (const [k, v] of fields) f.append(k, v);
      return f;
    };
    const base = '/features/topic-index';
    expect(await handlers.userAction('u_alice', { path: 'suggestions', base, form: form([['one', `accepted|${threadId}|${sid}`]]) }, ctx)).toEqual({ location: `${base}/suggestions` });
    expect((await api('GET', '/suggestions?status=accepted')).map((s: { suggestionId: string }) => s.suggestionId)).toEqual([sid]);
    // もう決めたもの・知らないもの・形の違う値は、戻すだけ
    expect(await handlers.userAction('u_alice', { path: 'suggestions', base, form: form([['item', `${threadId}|${sid}`], ['item', 'th_nope|sug_nope'], ['item', 'bad'], ['decision', 'declined']]) }, ctx)).toEqual({
      location: `${base}/suggestions`,
    });
    expect((await api('GET', '/suggestions?status=accepted')).length).toBe(1);
    // 承認を取り消す（実行前のエージェントの作業だけ）
    expect(await handlers.userAction('u_alice', { path: 'suggestions', base, form: form([['one', `cancel|${threadId}|${sid}`]]) }, ctx)).toEqual({ location: `${base}/suggestions` });
    expect((await api('GET', '/suggestions?status=accepted')).length).toBe(0);
    expect((await api('GET', '/suggestions?status=declined')).map((s: { suggestionId: string }) => s.suggestionId)).toEqual([sid]);
    // 1 タップの操作（タスクは写しがないので片付けられる）
    expect(await handlers.userAction('u_alice', { path: `threads/${threadId}`, base, form: form([['op', 'dismiss']]) }, ctx)).toEqual({ location: `${base}/threads/${threadId}` });
    expect((await api('GET', `/threads/${threadId}`)).thread.dismissed).toBe(true);
    expect(await handlers.userAction('u_alice', { path: `threads/${threadId}`, base, form: form([['op', 'explode']]) }, ctx)).toEqual({ location: `${base}/threads/${threadId}` });
    expect(await handlers.userAction('u_alice', { path: 'lists', base, form: form([]) }, ctx)).toBeNull();
    // 提案の画面
    const pageHtml = await handlers.userPage('u_alice', { path: 'suggestions', base }, ctx);
    expect(pageHtml?.title).toBe('エージェントからの提案');
  });
});

describe('会話の中の提案の画面（MCP Apps。0056）', () => {
  it('H3 画面の HTML は自分の中で完結し（外のスクリプトなし）、スクリプトは読める。同じ REST をゲートウェイのツールで呼ぶ', () => {
    const html = suggestionsAppHtml();
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).not.toMatch(/https?:\/\//);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts).toHaveLength(1);
    expect(() => new Function(scripts[0]!)).not.toThrow();
    // 決めた行はその場に残して畳み、結果と実行を頼むボタンはまとめての操作のそばに出す（一覧が縮んでボタンを見失わない）
    expect(scripts[0]).toContain("status: 'gone'");
    expect(scripts[0]).toContain("'この会話で実行を頼む ('");
    expect(scripts[0]).toContain("resolve([s], 'cancel')");
    for (const s of ["'/suggestions'", "'/suggestions/resolve'", "'api_get'", "'api_request'", "'ui/initialize'", "'ui/message'", JSON.stringify(RUN_ACCEPTED_PROMPT)]) expect(scripts[0]).toContain(s);
  });
});
