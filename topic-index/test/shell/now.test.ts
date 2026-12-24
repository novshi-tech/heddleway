import { drizzle } from 'drizzle-orm/d1';
import { afterAll, describe, expect, it } from 'vitest';
import { localD1Raw } from '../../scripts/lib/d1';
import { createTopicIndex } from '../../src/feature';
import { D1MasterStore, type Db } from '../../src/store/d1';
import { attentionGroups, dueState, sortNow, type NowThread, type PageList } from '../../src/http/now';
import { makeService } from '../helpers/service';
import { answer, email, line, seed } from '../helpers/world';
import { Seed } from '../../src/domain';

// 本人の「今やること」の区分と、トピックの詳細（0051・0052）

const NOW = '2026-11-25T03:00:00Z'; // 12:00 JST

const lists: PageList[] = [
  { id: 'ds_mail', name: '野瀬 の Outlook', kind: 'outlook', shared: false, jiraSite: null },
  { id: 'ds_todo', name: 'タスク', kind: 'todo', shared: false, jiraSite: null },
  { id: 'ds_bo', name: 'バックオフィス', kind: 'jira', shared: true, jiraSite: 'https://x.atlassian.net/' },
  { id: 'ds_ch', name: '全社チャネル', kind: 'teams', shared: true, jiraSite: null },
];

function thread(id: string, dataSourceId: string, over: Partial<NowThread> = {}): NowThread {
  return {
    id,
    dataSourceId,
    title: `件名 ${id}`,
    assignee: null,
    attention: { named: [], list: null },
    triage: false,
    awaiting: false,
    counterpartContactIds: [],
    counterpartAddresses: [],
    lastInboundAt: null,
    lastOutboundAt: null,
    dismissed: false,
    dismissReason: null,
    activeSinceDismissed: false,
    replyExpectedBy: null,
    overdue: false,
    closedAtSource: false,
    links: [],
    source: null,
    signalCount: 1,
    updatedAt: '2026-11-24T00:00:00Z',
    lastActivityAt: '2026-11-24T00:00:00Z',
    myTurn: [],
    derivedBall: null,
    linkedActiveSinceDismissed: false,
    linkCandidates: [],
    same: [],
    ...over,
  } as NowThread;
}

describe('今やることの区分（0051・0052）', () => {
  it('H3 自分の担当（担当とタスク）・アテンション・返事待ち・割当待ちに分け、1 つのトピックは最初の区分にだけ出す', () => {
    const threads = [
      thread('t_jira', 'ds_bo', { myTurn: ['assignee', 'named'], source: { key: 'BO-12', closed: false, holders: [], title: 'x', statusLabel: '進行中', due: null } as never }),
      thread('t_task', 'ds_todo', { source: { key: 'task1', closed: false, holders: [], title: 'x', statusLabel: 'タスク', due: '2026-11-24' } as never }),
      thread('t_list', 'ds_ch', { myTurn: ['list'], lastActivityAt: '2026-11-25T02:00:00Z' }),
      thread('t_named', 'ds_mail', { myTurn: ['named'] }),
      thread('t_wait', 'ds_mail', { awaiting: true, overdue: true, replyExpectedBy: '2026-11-24T09:00:00Z' }),
      thread('t_triage', 'ds_ch', { triage: true }),
      thread('t_none', 'ds_mail'),
    ];
    const s = sortNow({ lists, threads });
    expect(s.mine.map((t) => t.id)).toEqual(['t_task', 't_jira']);
    expect(s.attention.map((t) => t.id)).toEqual(['t_named', 't_list']);
    expect(s.awaiting.map((t) => t.id)).toEqual(['t_wait']);
    expect(s.triage.map((t) => t.id)).toEqual(['t_triage']);
    // アテンションはリストごとにまとめ、新しく動いたリストが上
    expect(attentionGroups({ lists }, s.attention).map((g) => [g.listId, g.named])).toEqual([
      ['ds_ch', 0],
      ['ds_mail', 1],
    ]);
  });

  it('H3 期限切れと今日までを、タスクの期限と返事の期限から、そのタイムゾーンの日付で決める', () => {
    const task = (due: string | null) => dueState(thread('t', 'ds_todo', { source: { due } as never }), NOW, 'Asia/Tokyo');
    expect([task('2026-11-24'), task('2026-11-25'), task('2026-11-26'), task(null)]).toEqual(['overdue', 'today', null, null]);
    // 11/24 15:30Z は東京の 11/25
    expect(task('2026-11-24T15:30:00Z')).toBe('today');
    const reply = (at: string, overdue: boolean) => dueState(thread('t', 'ds_mail', { replyExpectedBy: at, overdue }), NOW, 'Asia/Tokyo');
    expect([reply('2026-11-25T01:00:00Z', true), reply('2026-11-25T09:00:00Z', false), reply('2026-11-27T09:00:00Z', false)]).toEqual(['overdue', 'today', null]);
  });
});

describe('トピックの詳細（0051）', () => {
  it('H3 service.threadPage は LINE のトピックの会話を返す（0055）', async () => {
    const lineSeed = Seed.parse({
      ...seed,
      dataSources: seed.dataSources.map((d) => (d.id === 'ds_line' ? { ...d, connector: { kind: 'line', organizationId: 'org_1' } } : d)),
    });
    const { service } = await makeService(lineSeed, { decide: () => answer({ title: '休みの連絡' }) });
    const r = await service.ingest(line({ from: 'U_carol', sourceRef: 'l1', anchors: { messageId: 'm1', conversationId: 'U_carol' } }));
    expect(r.status).toBe('threaded');
    const threadId = (r as { threadId: string }).threadId;
    const readers = lineSeed.listMembers.filter((m) => lineSeed.lists.find((l) => l.id === m.listId)?.dataSourceId === 'ds_line').map((m) => m.userId);
    const page = await service.threadPage(readers[0]!, threadId);
    expect(page?.lineConversation).toBe('U_carol');

    const { service: mail } = await makeService(seed, { decide: () => answer({ title: '雨漏り' }) });
    const m = await mail.ingest(email({ from: 'carol@example.com', sourceRef: 'r1', subject: '雨漏りの件' }));
    expect((await mail.threadPage('u_alice', (m as { threadId: string }).threadId))?.lineConversation).toBeNull();
  });

  it('H3 service.threadPage は見えるトピックだけを返し、名前を解決する', async () => {
    const { service } = await makeService(seed, { decide: () => answer({ title: '雨漏り' }) });
    const r = await service.ingest(email({ from: 'carol@example.com', sourceRef: 'r1', subject: '雨漏りの件' }));
    expect(r.status).toBe('threaded');
    const threadId = (r as { threadId: string }).threadId;

    const alice = await service.threadPage('u_alice', threadId);
    expect(alice?.view.thread.title).toBe('雨漏り');
    const first = alice?.entries[0];
    expect(first && 'signal' in first ? first.signal.from : null).toBe('Carol（顧客）');
    expect(alice?.counterparts).toEqual(['Carol（顧客）']);

    // Contact のないアドレスは、ソースが添えた表示名で呼ぶ（0054）
    const r2 = await service.ingest({ ...email({ from: 'dave@example.org', sourceRef: 'r2', subject: '雨漏りの件', anchors: { threadKey: 'x' } }), fromName: 'Dave 工務店' });
    const t2 = (r2 as { threadId: string }).threadId;
    const page2 = await service.threadPage('u_alice', t2);
    const e2 = page2?.entries.find((e) => 'signal' in e && e.signal);
    expect(e2 && 'signal' in e2 ? e2.signal!.from : null).toBe('Dave 工務店');
    expect(page2?.counterparts).toContain('Dave 工務店');

    // ID だけのアドレス（Jira の accountId など）は出さずに人数で言う。宛先の表示名があればそれで呼ぶ
    const r3 = await service.ingest({ ...email({ from: 'dave@example.org', sourceRef: 'r3', subject: '雨漏りの件', anchors: { threadKey: 'x' } }), to: [{ channel: 'email', value: '600eaa70b7bd' }, { channel: 'email', value: 'id-named' }], toNames: [{ value: 'id-named', name: '原' }] });
    const page3 = await service.threadPage('u_alice', (r3 as { threadId: string }).threadId);
    const e3 = page3?.entries.find((e) => 'signal' in e && e.signal && e.signal.to.includes('原'));
    expect(e3 && 'signal' in e3 ? e3.signal!.to : null).toEqual(['原', 'ほか 1 人']);
    expect(JSON.stringify([page3?.entries, page3?.counterparts, page3?.assigneeNames])).not.toContain('600eaa70b7bd');

    expect(await service.threadPage('u_eve', threadId)).toBeNull();
    expect(await service.threadPage('entra_t_nobody', threadId)).toBeNull();
    expect((await service.directory()).user('entra_t_nobody')).toBeUndefined();

    const lists = await service.myLists('u_alice');
    expect(lists.threads.map((t) => t.id)).toContain(threadId);
  });
});

describe('Heddleway のトップ（ゲートウェイの 0011）', () => {
  let close: (() => Promise<void>) | undefined;
  afterAll(() => close?.());

  it('H3 isHome は、どれかのリストのメンバーなら true。知らない人の User は作らない', async () => {
    const local = await localD1Raw();
    close = local.close;
    await new D1MasterStore(drizzle(local.d1) as Db).replaceSeed(seed);
    const handlers = createTopicIndex({ db: local.d1, anthropicApiKey: 'k', claudeModel: 'm' }, async () => null);
    expect(await handlers.isHome('u_alice')).toBe(true);
    expect(await handlers.isHome('u_mallory')).toBe(false);
    expect(await handlers.isHome('entra_t_nobody')).toBe(false);
    expect((await new D1MasterStore(drizzle(local.d1) as Db).loadSeed()).users.map((u) => u.id)).not.toContain('entra_t_nobody');
  });
});
