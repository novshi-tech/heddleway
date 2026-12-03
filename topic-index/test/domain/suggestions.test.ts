import { describe, expect, it } from 'vitest';
import { completeSuggestion, draft, fold, getThreadView, listSuggestions, listThreads, resolveSuggestions, suggest } from '../../src/domain';
import { alice, answer, bob, dir, email, EventLog, ingestPure, makeCtx, task } from '../helpers/world';

// エージェントの提案と本人の承認（0056 の決定 2）

const T1 = '2026-10-16T10:01:00.000Z';
const T2 = '2026-10-16T10:02:00.000Z';

function world() {
  const log = new EventLog();
  const ctx = makeCtx();
  // support@（読者は Alice と Bob）→ 割当待ち
  const shared = ingestPure(log, ctx, email({ from: 'carol@example.com', sourceRef: 'r1', anchors: { messageId: '<m1>' } }), () => answer({ title: '雨漏り' }));
  const other = ingestPure(log, ctx, email({ from: 'info@dave.example', sourceRef: 'r2' }), () => answer({ title: '見積', thread: 'new' }));
  return { log, ctx, shared: shared.outcome!.threadId, other: other.outcome!.threadId };
}

describe('提案を作る（ThreadSuggested）', () => {
  it('H3 提案は本人にだけ見え、トピックの経過・更新時刻・担当は動かさない。同じ中身の開いた提案があれば作らない', () => {
    const { log, ctx, shared } = world();
    const before = log.state().threads[shared]!;
    const r = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'dismiss' }, reason: '対応済みの連絡', author: { kind: 'agent', name: 'Claude' } });
    expect(r.events.map((e) => e.type)).toEqual(['ThreadSuggested']);
    log.push(r.events, T1);
    const p = log.state();
    const t = p.threads[shared]!;
    expect(t.updatedAt).toBe(before.updatedAt);
    expect(t.log).toEqual(before.log);
    expect(listSuggestions(alice, p)).toMatchObject([{ suggestionId: r.suggestionId, threadId: shared, threadTitle: '雨漏り', status: 'open', reason: '対応済みの連絡', author: { kind: 'agent', name: 'Claude' } }]);
    expect(listSuggestions(bob, p)).toEqual([]);
    // 一覧・詳細には出さない（Bob にも Alice にも、提案はトピックの中身として見えない）
    expect(JSON.stringify(getThreadView(dir, bob, p, shared))).not.toContain(r.suggestionId!);
    expect(JSON.stringify(listThreads(dir, alice, p))).not.toContain(r.suggestionId!);
    // 同じ中身なら同じ提案を返す
    expect(suggest(p, alice, dir, ctx, { threadId: shared, action: { kind: 'dismiss' }, reason: '別の理由' })).toEqual({ events: [], suggestionId: r.suggestionId });
  });

  it('H3 今できない・もう済んでいる索引の操作は提案させない（タスクの片付け・個人リストの担当・片付け済み）。エージェントの作業はいつでも', () => {
    const { log, ctx, shared } = world();
    const n = task(log, ctx, 'タスク');
    expect(() => suggest(log.state(), alice, dir, ctx, { threadId: n, action: { kind: 'dismiss' }, reason: 'x' })).toThrow(/at the source/);
    expect(() => suggest(log.state(), alice, dir, ctx, { threadId: n, action: { kind: 'claim' }, reason: 'x' })).toThrow();
    const r = suggest(log.state(), alice, dir, ctx, { threadId: n, action: { kind: 'agent_task', summary: 'To Do を完了にする' }, reason: '済んだ' });
    expect(r.events).toHaveLength(1);
    log.push([draft('ThreadDismissed', { threadId: shared, actorUserId: 'u_bob', reason: '済み' })], T1);
    expect(() => suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'dismiss' }, reason: 'x' })).toThrow(/already done/);
    expect(() => suggest(log.state(), bob, dir, ctx, { threadId: n, action: { kind: 'agent_task', summary: 'x' }, reason: 'x' })).toThrow(/not found/);
  });
});

describe('提案を決める（SuggestionResolved）', () => {
  it('H4 承認すると索引の操作が本人の操作として入り、提案は accepted で閉じる。却下は何もせず閉じる。決着済みは skipped', () => {
    const { log, ctx, shared, other } = world();
    const claim = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'claim' }, reason: '担当者がいない' });
    log.push(claim.events, T1);
    const same = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'link_same', otherThreadId: other }, reason: '同じ雨漏りの話' });
    log.push(same.events, T1);
    const drop = suggest(log.state(), alice, dir, ctx, { threadId: other, action: { kind: 'dismiss' }, reason: '広告' });
    log.push(drop.events, T1);

    const ok = resolveSuggestions(log.state(), alice, dir, {
      items: [
        { threadId: shared, suggestionId: claim.suggestionId! },
        { threadId: shared, suggestionId: same.suggestionId! },
      ],
      decision: 'accepted',
    });
    expect(ok.outcomes.map((o) => o.status)).toEqual(['accepted', 'accepted']);
    expect(ok.events.map((e) => e.type)).toEqual(['ThreadClaimed', 'SuggestionResolved', 'ThreadLinked', 'SuggestionResolved']);
    log.push(ok.events, T2);
    const no = resolveSuggestions(log.state(), alice, dir, { items: [{ threadId: other, suggestionId: drop.suggestionId! }], decision: 'declined' });
    expect(no.events.map((e) => e.type)).toEqual(['SuggestionResolved']);
    log.push(no.events, T2);

    const p = log.state();
    expect(p.threads[shared]!.ownerUserId).toBe('u_alice');
    expect(p.threads[shared]!.links).toMatchObject([{ threadId: other, kind: 'same' }]);
    expect(p.threads[other]!.dismissed).toBe(false);
    expect(listSuggestions(alice, p)).toEqual([]);
    expect(listSuggestions(alice, p, 'accepted').map((s) => s.suggestionId).sort()).toEqual([claim.suggestionId, same.suggestionId].sort());
    expect(listSuggestions(alice, p, 'declined').map((s) => s.suggestionId)).toEqual([drop.suggestionId]);
    // もう決めたものは skipped、ほかの人は決められない（その行だけ failed）
    expect(resolveSuggestions(p, alice, dir, { items: [{ threadId: other, suggestionId: drop.suggestionId! }], decision: 'accepted' }).outcomes[0]!.status).toBe('skipped');
    expect(resolveSuggestions(p, bob, dir, { items: [{ threadId: other, suggestionId: drop.suggestionId! }], decision: 'accepted' })).toMatchObject({ events: [], outcomes: [{ status: 'failed', error: expect.stringMatching(/not found/) }] });
    // イベントから作り直しても同じ（H1）
    expect(fold(log.events).threads[shared]!.suggestions).toEqual(p.threads[shared]!.suggestions);
  });

  it('H4 今はできない承認は failed で残し、ほかは止めない。操作がもう済んでいれば提案だけ閉じる', () => {
    const { log, ctx, shared, other } = world();
    const a = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'dismiss' }, reason: '済み' });
    log.push(a.events, T1);
    const b = suggest(log.state(), alice, dir, ctx, { threadId: other, action: { kind: 'claim' }, reason: '私がやる' });
    log.push(b.events, T1);
    // Bob が先に片付け、Alice が担当を持つ前に Bob が担当した
    log.push([draft('ThreadDismissed', { threadId: shared, actorUserId: 'u_bob', reason: '済み' }), draft('ThreadClaimed', { threadId: other, userId: 'u_alice', actorUserId: 'u_bob' })], T2);
    const r = resolveSuggestions(log.state(), alice, dir, {
      items: [
        { threadId: shared, suggestionId: a.suggestionId! },
        { threadId: other, suggestionId: b.suggestionId! },
      ],
      decision: 'accepted',
    });
    expect(r.outcomes.map((o) => o.status)).toEqual(['accepted', 'accepted']);
    expect(r.events.map((e) => e.type)).toEqual(['SuggestionResolved', 'SuggestionResolved']);

    // 承認の時点でできない操作（作った後で、状態を持つソースのタスクになった、など）は failed で残る
    const n = task(log, ctx, 'タスク');
    log.push([draft('ThreadSuggested', { suggestionId: 'sug_x', threadId: n, forUserId: 'u_alice', action: { kind: 'dismiss' }, reason: '済み', actorUserId: 'u_alice' })], T2);
    const f = resolveSuggestions(log.state(), alice, dir, { items: [{ threadId: n, suggestionId: 'sug_x' }], decision: 'accepted' });
    expect(f.outcomes).toMatchObject([{ status: 'failed', error: expect.stringMatching(/at the source/) }]);
    expect(f.events).toEqual([]);
  });

  it('H4 ほかの人が後から担当した話題の「担当する」は、承認しても取り上げず failed。知らない行があってもほかは決まる', () => {
    const { log, ctx, shared, other } = world();
    const c = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'claim' }, reason: '担当がいない' });
    log.push(c.events, T1);
    const d = suggest(log.state(), alice, dir, ctx, { threadId: other, action: { kind: 'dismiss' }, reason: '広告' });
    log.push(d.events, T1);
    log.push([draft('ThreadClaimed', { threadId: shared, userId: 'u_bob', actorUserId: 'u_bob' })], T2);
    const r = resolveSuggestions(log.state(), alice, dir, {
      items: [
        { threadId: shared, suggestionId: c.suggestionId! },
        { threadId: 'th_nope', suggestionId: 'sug_nope' },
        { threadId: other, suggestionId: d.suggestionId! },
      ],
      decision: 'accepted',
    });
    expect(r.outcomes.map((o) => o.status)).toEqual(['failed', 'failed', 'accepted']);
    expect(r.outcomes[0]!.error).toMatch(/another member/);
    expect(r.events.map((e) => e.type)).toEqual(['ThreadDismissed', 'SuggestionResolved']);
  });

  it('H4 承認済みのエージェントの作業は、トピックを片付けた後も残る。決めていない提案は閉じたトピックのものを出さない。作業は 1 つのトピックに 1 つまで', () => {
    const { log, ctx, shared } = world();
    const task1 = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'agent_task', summary: '返信する', detail: '本文 A' }, reason: '返事' });
    log.push(task1.events, T1);
    // 言い回しの違う同じ作業を重ねて提案させない（決めていないもの・承認して実行待ちのものがあるあいだ）
    expect(() => suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'agent_task', summary: '返信する', detail: '本文 B' }, reason: '返事' })).toThrow(/already has an agent task/);
    const drop = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'dismiss' }, reason: '済み' });
    log.push(drop.events, T1);
    const ok = resolveSuggestions(log.state(), alice, dir, {
      items: [
        { threadId: shared, suggestionId: task1.suggestionId! },
        { threadId: shared, suggestionId: drop.suggestionId! },
      ],
      decision: 'accepted',
    });
    log.push(ok.events, T2);
    const p = log.state();
    expect(p.threads[shared]!.dismissed).toBe(true);
    expect(listSuggestions(alice, p, 'accepted').map((s) => s.suggestionId)).toContain(task1.suggestionId);
    expect(listSuggestions(alice, p, 'open')).toEqual([]);
  });

  it('H4 承認したエージェントの作業は、本体は何もしない。実行したエージェントが done で閉じる（承認前は閉じられない）', () => {
    const { log, ctx } = world();
    const n = task(log, ctx, 'タスク');
    const s = suggest(log.state(), alice, dir, ctx, { threadId: n, action: { kind: 'agent_task', summary: 'To Do を完了にする', detail: 'リスト「タスク」の「タスク」を完了' }, reason: '済んだ' });
    log.push(s.events, T1);
    expect(() => completeSuggestion(log.state(), alice, { threadId: n, suggestionId: s.suggestionId! })).toThrow(/only accepted/);
    const ok = resolveSuggestions(log.state(), alice, dir, { items: [{ threadId: n, suggestionId: s.suggestionId! }], decision: 'accepted' });
    expect(ok.events.map((e) => e.type)).toEqual(['SuggestionResolved']);
    log.push(ok.events, T1);
    expect(listSuggestions(alice, log.state(), 'accepted')).toMatchObject([{ action: { kind: 'agent_task', detail: 'リスト「タスク」の「タスク」を完了' } }]);
    const done = completeSuggestion(log.state(), alice, { threadId: n, suggestionId: s.suggestionId!, result: '完了にした' });
    log.push(done, T2);
    expect(listSuggestions(alice, log.state(), 'done')).toMatchObject([{ result: '完了にした', status: 'done' }]);
    expect(completeSuggestion(log.state(), alice, { threadId: n, suggestionId: s.suggestionId! })).toEqual([]);
  });

  it('H4 間違えて承認したエージェントの作業は、実行前なら取り消せる（却下として閉じる）。取り消すと次の作業を提案できる。索引の操作と実行済みの作業は取り消せない', () => {
    const { log, ctx, shared, other } = world();
    const t1 = suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'agent_task', summary: '返信する' }, reason: '返事' });
    log.push(t1.events, T1);
    const op = suggest(log.state(), alice, dir, ctx, { threadId: other, action: { kind: 'claim' }, reason: '担当がいない' });
    log.push(op.events, T1);
    log.push(resolveSuggestions(log.state(), alice, dir, { items: [{ threadId: shared, suggestionId: t1.suggestionId! }, { threadId: other, suggestionId: op.suggestionId! }], decision: 'accepted' }).events, T1);
    expect(() => suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'agent_task', summary: '別の言い方で返信する' }, reason: '返事' })).toThrow(/accepted and not done yet/);

    // 却下は決着済みの提案に効かない（古い画面から送られても承認は消えない）
    expect(resolveSuggestions(log.state(), alice, dir, { items: [{ threadId: shared, suggestionId: t1.suggestionId! }], decision: 'declined' }).outcomes[0]!.status).toBe('skipped');
    const cancel = resolveSuggestions(log.state(), alice, dir, {
      items: [
        { threadId: shared, suggestionId: t1.suggestionId! },
        { threadId: other, suggestionId: op.suggestionId! },
      ],
      decision: 'cancel',
    });
    expect(cancel.outcomes.map((o) => o.status)).toEqual(['cancelled', 'skipped']);
    log.push(cancel.events, T2);
    expect(listSuggestions(alice, log.state(), 'accepted').map((s) => s.suggestionId)).toEqual([op.suggestionId]);
    expect(listSuggestions(alice, log.state(), 'declined').map((s) => s.suggestionId)).toEqual([t1.suggestionId]);
    // 担当はそのまま（索引の操作の取り消しは詳細の操作で）
    expect(log.state().threads[other]!.ownerUserId).toBe('u_alice');
    // 取り消したので、改めて提案できる
    expect(suggest(log.state(), alice, dir, ctx, { threadId: shared, action: { kind: 'agent_task', summary: '別の言い方で返信する' }, reason: '返事' }).events).toHaveLength(1);

    // 実行済み（done）は取り消せない
    const n = task(log, ctx, 'タスク');
    const t2 = suggest(log.state(), alice, dir, ctx, { threadId: n, action: { kind: 'agent_task', summary: 'To Do を完了にする' }, reason: '済んだ' });
    log.push(t2.events, T1);
    log.push(resolveSuggestions(log.state(), alice, dir, { items: [{ threadId: n, suggestionId: t2.suggestionId! }], decision: 'accepted' }).events, T1);
    log.push(completeSuggestion(log.state(), alice, { threadId: n, suggestionId: t2.suggestionId! }), T2);
    expect(resolveSuggestions(log.state(), alice, dir, { items: [{ threadId: n, suggestionId: t2.suggestionId! }], decision: 'cancel' }).outcomes[0]!.status).toBe('skipped');
  });
});
