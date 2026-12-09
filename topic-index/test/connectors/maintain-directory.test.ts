import { drizzle } from 'drizzle-orm/d1';
import { afterAll, describe, expect, it } from 'vitest';
import type { TopicIndexService } from '../../src/app/service';
import { onceDirectory } from '../../src/connectors/directory-once';
import { GraphMailSync } from '../../src/connectors/graph/sync';
import { JiraSync } from '../../src/connectors/jira/sync';
import { TeamsSync } from '../../src/connectors/teams/sync';
import { TodoSync } from '../../src/connectors/todo/sync';
import { GtasksSync } from '../../src/connectors/gtasks/sync';
import type { SourceState } from '../../src/connectors/graph/state';
import { createTopicIndex } from '../../src/feature';
import type { GatewayPort } from '../../src/ports/gateway';
import { D1ConnectorState, MemoryConnectorState } from '../../src/store/connector-state';
import type { Db } from '../../src/store/d1';
import { localD1Raw } from '../../scripts/lib/d1';
import { makeService } from '../helpers/service';
import { seed } from '../helpers/world';

// 見回り（maintain）は、データソースの数にかかわらずマスタを 1 回だけ読む（0041 の決定 1）

const source = (id: string, kind: SourceState['kind'], userId = 'u_alice'): SourceState =>
  ({ kind, dataSourceId: id, userId, gatewayCredentialId: 'gw', status: 'ok', reason: null, folders: {}, connectedAt: '2026-11-05T03:00:00.000Z', lastSyncAt: null, lastRetryAt: null }) as SourceState;

async function setup() {
  const { service } = await makeService(seed);
  let loads = 0;
  const original = service.directory.bind(service);
  const counting = Object.assign(Object.create(service) as TopicIndexService, {
    directory: async () => {
      loads++;
      return original();
    },
  });
  const state = new MemoryConnectorState();
  // どのコネクタのデータソースも、それぞれ 3 つずつ。マスタにはない（guard はマスタを引いたところで止まる）
  for (const kind of ['outlook', 'todo', 'gtasks', 'jira', 'teams'] as const) {
    for (const n of [1, 2, 3]) await state.putSource(source(`ds_${kind}_${n}`, kind));
  }
  const deps = {
    service: counting,
    state,
    queue: { send: async () => undefined },
    now: () => '2026-11-05T03:00:00.000Z',
    notificationUrl: 'https://gw.test/topic-index/webhooks/graph',
    newClientState: () => 'cs',
    hash: async (t: string) => t,
  };
  const syncs = {
    graph: new GraphMailSync({ ...deps, graphFor: async () => ({}) as never }),
    todo: new TodoSync({ ...deps, todoFor: async () => ({}) as never }),
    gtasks: new GtasksSync({ service: counting, state, now: deps.now, gtasksFor: async () => ({}) as never }),
    jira: new JiraSync({ ...deps, jiraFor: async () => ({}) as never, webhookUrlFor: async () => 'https://gw.test/hook' }),
    teams: new TeamsSync({ ...deps, teamsFor: async () => ({}) as never }),
  };
  return { syncs, loads: () => loads };
}

describe('見回りのマスタの読み込み', () => {
  it('Outlook の maintain は、データソースが 12 個あっても（ほかのコネクタのものを含め）マスタを 1 回だけ読む', async () => {
    const { syncs, loads } = await setup();
    await syncs.graph.handle({ kind: 'maintain' });
    expect(loads()).toBe(1);
  });

  it('To Do・Google Tasks・Jira・Teams の maintain は、自分のデータソースが 3 個あってもマスタを 1 回だけ読む', async () => {
    for (const name of ['todo', 'gtasks', 'jira', 'teams'] as const) {
      const { syncs, loads } = await setup();
      await syncs[name].handle({ kind: 'maintain' });
      expect(loads(), name).toBe(1);
    }
  });

  it('読み込みを渡せば、5 つのコネクタの maintain をまとめて 1 回で済ませる', async () => {
    const { syncs, loads } = await setup();
    const directory = onceDirectory(() => (syncs.graph as unknown as { deps: { service: TopicIndexService } }).deps.service.directory());
    for (const s of [syncs.graph, syncs.jira, syncs.teams, syncs.todo, syncs.gtasks]) await s.handle({ kind: 'maintain' }, directory);
    expect(loads()).toBe(1);
  });

  it('dataSourceId のある maintain は、そのデータソースだけを手入れする（全部を読まない）', async () => {
    for (const name of ['graph', 'todo', 'gtasks', 'jira', 'teams'] as const) {
      const { syncs } = await setup();
      const state = (syncs[name] as unknown as { deps: { state: MemoryConnectorState } }).deps.state;
      const touched: string[] = [];
      let listed = 0;
      const source = state.source.bind(state);
      const sources = state.sources.bind(state);
      state.source = async (id: string) => (touched.push(id), source(id));
      state.sources = async () => (listed++, sources());
      const target = name === 'graph' ? 'ds_outlook_2' : `ds_${name}_2`;
      await syncs[name].handle({ kind: 'maintain', dataSourceId: target });
      expect(listed, name).toBe(0);
      expect(new Set(touched), name).toEqual(new Set([target]));
    }
  });

  it('maintain 以外の仕事は、仕事ごとに読む（使い回さない）', async () => {
    const { syncs, loads } = await setup();
    await syncs.teams.handle({ kind: 'sync', dataSourceId: 'ds_teams_1', folder: 'inbox' });
    await syncs.teams.handle({ kind: 'sync', dataSourceId: 'ds_teams_2', folder: 'inbox' });
    expect(loads()).toBe(2);
  });
});

describe('組み立て（createTopicIndex）の見回り', () => {
  let close: (() => Promise<void>) | undefined;
  afterAll(() => close?.());

  it('種類の違う 12 個のデータソース（Outlook・To Do・Google Tasks・Gmail・Jira・Teams）があっても、maintain はマスタを 1 回だけ読む', async () => {
    const local = await localD1Raw();
    close = local.close;
    // マスタの読み込み（master テーブルの select）を数える
    let masterLoads = 0;
    const counting = new Proxy(local.d1, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target) as unknown;
        if (prop === 'prepare') return (query: string) => {
          // 版の確認（master_changes の最大の id）は数えない
          if (/^\s*select\b[^]*\bfrom\s+"?master"?(?![_\w])/i.test(query)) masterLoads++;
          return target.prepare(query);
        };
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as D1Database;
    const state = new D1ConnectorState(drizzle(local.d1) as Db);
    const kinds = ['outlook', 'todo', 'gtasks', 'gmail', 'jira', 'teams'] as const;
    for (const kind of kinds) for (const n of [1, 2]) await state.putSource({ ...source(`ds_${kind}_${n}`, kind), kind });
    const gateway = { upstream: async () => { throw new Error('マスタにないデータソースはゲートウェイを呼ばない'); } } as unknown as GatewayPort;
    const handlers = createTopicIndex(
      { db: counting, anthropicApiKey: 'k', claudeModel: 'm', connectors: { publicUrl: 'https://gw.test/topic-index', gateway, webhookKey: 'wk' } },
      async () => null,
    );
    const acked: string[] = [];
    const batch = { messages: [{ body: { kind: 'maintain' }, ack: () => acked.push('ack'), retry: () => acked.push('retry') }] } as unknown as MessageBatch<unknown>;
    masterLoads = 0;
    await handlers.queue(batch, { waitUntil: () => undefined } as unknown as ExecutionContext);
    expect(acked).toEqual(['ack']);
    expect(masterLoads).toBe(1);
  });
});

describe('組み立て（createTopicIndex）の見回りの分割', () => {
  let close: (() => Promise<void>) | undefined;
  afterAll(() => close?.());

  it('キューがあれば、Cron の maintain をデータソースごとの maintain に分けて積み、自分では手入れしない（マスタも読まない）', async () => {
    const local = await localD1Raw();
    close = local.close;
    let masterLoads = 0;
    const counting = new Proxy(local.d1, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target) as unknown;
        if (prop === 'prepare') return (query: string) => {
          if (/^\s*select\b[^]*\bfrom\s+"?master"?(?![_\w])/i.test(query)) masterLoads++;
          return target.prepare(query);
        };
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as D1Database;
    const state = new D1ConnectorState(drizzle(local.d1) as Db);
    const kinds = ['outlook', 'todo', 'gtasks', 'gmail', 'jira', 'teams'] as const;
    for (const kind of kinds) for (const n of [1, 2]) await state.putSource({ ...source(`ds_${kind}_${n}`, kind), kind });
    const gateway = { upstream: async () => { throw new Error('分けるだけの仕事はゲートウェイを呼ばない'); } } as unknown as GatewayPort;
    const sent: unknown[][] = [];
    const queue = { send: async () => { throw new Error('sendBatch で積む'); }, sendBatch: async (msgs: { body: unknown }[]) => void sent.push(msgs.map((m) => m.body)) } as unknown as Queue<never>;
    const handlers = createTopicIndex(
      { db: counting, anthropicApiKey: 'k', claudeModel: 'm', queue, connectors: { publicUrl: 'https://gw.test/topic-index', gateway, webhookKey: 'wk' } },
      async () => null,
    );
    const acked: string[] = [];
    const batch = { messages: [{ body: { kind: 'maintain' }, ack: () => acked.push('ack'), retry: () => acked.push('retry') }] } as unknown as MessageBatch<unknown>;
    masterLoads = 0;
    await handlers.queue(batch, { waitUntil: () => undefined } as unknown as ExecutionContext);
    expect(acked).toEqual(['ack']);
    expect(masterLoads).toBe(0);
    const byId = (a: { dataSourceId: string }, b: { dataSourceId: string }) => a.dataSourceId.localeCompare(b.dataSourceId);
    expect((sent.flat() as { dataSourceId: string }[]).sort(byId)).toEqual(kinds.flatMap((kind) => [1, 2].map((n) => ({ kind: 'maintain', dataSourceId: `ds_${kind}_${n}` }))).sort(byId));
  });
});

describe('onceDirectory', () => {
  it('失敗は覚えず、次の呼び出しでやり直す', async () => {
    let n = 0;
    const load = onceDirectory(async () => {
      if (++n === 1) throw new Error('boom');
      return {} as never;
    });
    await expect(load()).rejects.toThrow('boom');
    await load();
    await load();
    expect(n).toBe(2);
  });
});

describe('組み立て（createTopicIndex）の見回りの期限（0058）', () => {
  let close: (() => Promise<void>) | undefined;
  afterAll(() => close?.());

  it('Cron は、期限が来た（期限のない）データソースの maintain だけを、キューに直接積む（Cron の 1 回をキューに通さない）', async () => {
    const local = await localD1Raw();
    close = local.close;
    const state = new D1ConnectorState(drizzle(local.d1) as Db);
    const past = '2000-01-01T00:00:00.000Z';
    const future = '2999-01-01T00:00:00.000Z';
    await state.putSource({ ...source('ds_due', 'gmail'), nextMaintainAt: past });
    await state.putSource({ ...source('ds_new', 'teams') });
    await state.putSource({ ...source('ds_later', 'teams'), nextMaintainAt: future });
    await state.putSource({ ...source('ds_gone', 'jira'), status: 'disconnected', nextMaintainAt: future });
    const gateway = { upstream: async () => { throw new Error('積むだけ'); } } as unknown as GatewayPort;
    const sent: unknown[] = [];
    const queue = { send: async () => { throw new Error('Cron は maintain を 1 通で送らない'); }, sendBatch: async (msgs: { body: unknown }[]) => void sent.push(...msgs.map((m) => m.body)) } as unknown as Queue<never>;
    const handlers = createTopicIndex(
      { db: local.d1, anthropicApiKey: 'k', claudeModel: 'm', queue, connectors: { publicUrl: 'https://gw.test/topic-index', gateway, webhookKey: 'wk' } },
      async () => null,
    );
    await handlers.scheduled({ waitUntil: () => undefined } as unknown as ExecutionContext);
    const ids = (sent as { dataSourceId: string }[]).map((j) => j.dataSourceId).sort();
    expect(ids).toEqual(['ds_due', 'ds_new']);
  });

  it('データソースの maintain は、その種類のコネクタにだけ渡し、終えたら次の期限と静かな回数を書く', async () => {
    const local = await localD1Raw();
    const prev = close;
    close = async () => { await prev?.(); await local.close(); };
    let sourceSelects = 0;
    const counting = new Proxy(local.d1, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target) as unknown;
        if (prop === 'prepare') return (query: string) => {
          if (/^\s*select\b[^]*\bfrom\s+"?connector_sources"?/i.test(query)) sourceSelects++;
          return target.prepare(query);
        };
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as D1Database;
    const state = new D1ConnectorState(drizzle(local.d1) as Db);
    await state.putSource({ ...source('ds_g', 'gmail'), quietMaintains: 2 });
    const gateway = { upstream: async () => { throw new Error('マスタにないデータソースはゲートウェイを呼ばない'); } } as unknown as GatewayPort;
    const handlers = createTopicIndex(
      { db: counting, anthropicApiKey: 'k', claudeModel: 'm', connectors: { publicUrl: 'https://gw.test/topic-index', gateway, webhookKey: 'wk' } },
      async () => null,
    );
    const acked: string[] = [];
    const batch = { messages: [{ body: { kind: 'maintain', dataSourceId: 'ds_g' }, ack: () => acked.push('ack'), retry: () => acked.push('retry') }] } as unknown as MessageBatch<unknown>;
    sourceSelects = 0;
    const before = Date.now();
    await handlers.queue(batch, { waitUntil: () => undefined } as unknown as ExecutionContext);
    expect(acked).toEqual(['ack']);
    // 振り分けの 1 回 + Gmail の見回りの 2 回（maintainSources と guard）+ 期限を書く前の読み直し 1 回。9 つのコネクタ全部には渡さない
    expect(sourceSelects).toBeLessThanOrEqual(4);
    const after = await state.source('ds_g');
    expect(after?.quietMaintains).toBe(3);
    // 静かな見回りが 3 回続いたので 10 分後
    const minutes = (Date.parse(after!.nextMaintainAt!) - before) / 60_000;
    expect(minutes).toBeGreaterThan(9.9);
    expect(minutes).toBeLessThan(10.1);
  });
});
