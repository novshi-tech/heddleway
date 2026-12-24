import { describe, expect, it } from 'vitest';
import { listGuides } from '../../src/http/my-lists';
import { makeService } from '../helpers/service';
import { Seed } from '../../src/domain';
import { answer, email, seed } from '../helpers/world';

describe('参加中のリスト（0048）', () => {
  it('H3 まだつないでいない個人リストを IdP ごとに案内し、共有リストは許されたサービスの入り方だけを書く', () => {
    const entra = listGuides({ userId: 'entra_tenant_me', personalKinds: ['outlook'], sharedServices: ['jira'] });
    expect(entra.map((g) => g.title)).toEqual(['To Do のタスク', 'Teams のチャット', 'Jira のプロジェクト']);
    expect(entra[0]!.ask).toBe('トピック索引に To Do を接続して');

    const google = listGuides({ userId: 'google_123', personalKinds: [], sharedServices: ['google-chat', 'teams'] });
    expect(google.map((g) => g.title)).toEqual(['Gmail', 'Google Tasks のタスク', 'Google Chat のチャット', 'Google Chat のスペース']);
  });

  it('H3 service.myLists は見えるリストと開いているトピックだけを返し、User を作らない', async () => {
    const { service } = await makeService(seed, { decide: () => answer({ title: '雨漏り' }) });
    await service.ingest(email({ from: 'carol@example.com', sourceRef: 'r1' }));
    const alice = await service.myLists('u_alice');
    expect(alice.name).toBe('Alice');
    expect(alice.lists.map((l) => l.dataSource.id)).toContain('ds_support');
    expect(alice.lists.every((l) => l.shared === false)).toBe(true);
    expect(alice.threads.length).toBeGreaterThan(0);

    const stranger = await service.myLists('entra_t_nobody');
    expect(stranger).toEqual({ name: '', lists: [], threads: [], suggestions: 0, details: {} });
    expect((await service.directory()).user('entra_t_nobody')).toBeUndefined();
  });

  it('H3 service.myLists は、呼び方のない人をアドレス（Teams の ID など）でなく名前なしで出す', async () => {
    const id = 'tenant/oid-x';
    const withNameless = Seed.parse({
      ...seed,
      users: [...seed.users, { id: 'u_x', name: '' }],
      contacts: [...seed.contacts, { id: 'p_x', name: id, userId: 'u_x' }],
      addresses: [...seed.addresses, { id: 'a_x', channel: 'teams', value: id, contactId: 'p_x' }],
      listMembers: [...seed.listMembers, { listId: 'l_support', userId: 'u_x' }],
    });
    const { service } = await makeService(withNameless);
    const support = (await service.myLists('u_alice')).lists.find((l) => l.dataSource.id === 'ds_support')!;
    expect(support.readers.map((r) => r.name).sort()).toEqual(['', 'Alice', 'Bob']);
  });
});
