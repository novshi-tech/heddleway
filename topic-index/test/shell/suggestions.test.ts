import { describe, expect, it } from 'vitest';
import { RUN_ACCEPTED_PROMPT } from '../../src/http/suggestions';
import { suggestionsAppHtml } from '../../src/http/suggestions-app';
import { makeService } from '../helpers/service';
import { answer, email, seed } from '../helpers/world';

// 提案と、詳細の 1 タップの操作（0056 の決定 3）

describe('詳細の 1 タップの操作（0056）', () => {
  it('H4 今できる操作だけを出し、押すと本人の操作として入る（担当する → 担当を外れる、完了にする → 再開する、目を通した）', async () => {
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
    expect(after?.view.timeline.find((e) => e.kind === 'dismissed')?.reason).toBe('画面から操作');
    // 見えない人には何もできない
    await expect(service.threadAction('u_eve', threadId, 'reopen')).rejects.toThrow(/not found/);
  });

});

describe('提案（0056）', () => {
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
