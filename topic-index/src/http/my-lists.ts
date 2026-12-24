import type { ListView } from '../domain';
import type { ConnectionView } from '../app/connections';

// リストの種類の名前と、リストの増やし方の案内（0048）。純関数。画面の JSON（ui.ts）が使う。
// ほかの共有リストは名前も出さない（あることが分かってしまうため）

export type ListKind = ConnectionView['kind'];

export const KIND_LABEL: Record<ListKind, string> = {
  outlook: 'Outlook のメール',
  'shared-mailbox': '共有メールボックス',
  gmail: 'Gmail',
  jira: 'Jira のプロジェクト',
  teams: 'Teams のチャネル',
  'teams-chat': 'Teams のチャット',
  'google-chat': 'Google Chat のスペース',
  'google-chat-dm': 'Google Chat のチャット',
  todo: 'To Do のタスク',
  'google-tasks': 'Google Tasks のタスク',
  line: 'LINE 公式アカウント',
};

/** 個人リストにできるもの（IdP ごと）と、エージェントへの頼み方 */
const PERSONAL: Record<'entra' | 'google', { kind: ListKind; ask: string }[]> = {
  entra: [
    { kind: 'outlook', ask: 'トピック索引に Outlook を接続して' },
    { kind: 'todo', ask: 'トピック索引に To Do を接続して' },
    { kind: 'teams-chat', ask: 'トピック索引に Teams のチャットを接続して' },
  ],
  google: [
    { kind: 'gmail', ask: 'トピック索引に Gmail を接続して' },
    { kind: 'google-tasks', ask: 'トピック索引に Google Tasks を接続して' },
    { kind: 'google-chat-dm', ask: 'トピック索引に Google Chat のチャットを接続して' },
  ],
};

/** 共有リストの入り方（MURMUR_SHARED_SERVICES の名前ごと）。どのスペースがあるかは書かない */
const SHARED_GUIDE: { service: string; idp?: 'entra' | 'google'; title: string; text: string; ask: string }[] = [
  {
    service: 'teams',
    idp: 'entra',
    title: 'Teams のチャネル',
    text: 'チャネルのメンバーなら、他のユーザーが接続したチャネルに自動で参加します(1 時間ごとに反映)。未接続のチャネルは、エージェントに依頼して接続します。',
    ask: 'トピック索引に Teams の〇〇チャネルを接続して',
  },
  {
    service: 'google-chat',
    idp: 'google',
    title: 'Google Chat のスペース',
    text: 'スペースのメンバーなら、他のユーザーが接続したスペースに自動で参加します(1 時間ごとに反映)。未接続のスペースは、エージェントに依頼して接続します。',
    ask: 'トピック索引に Google Chat の〇〇スペースを接続して',
  },
  {
    service: 'jira',
    title: 'Jira のプロジェクト',
    text: '自分の Jira をゲートウェイに接続してから、エージェントに依頼してプロジェクトを接続すると、メンバーになります。',
    ask: 'トピック索引に Jira の〇〇プロジェクトを接続して',
  },
  {
    service: 'shared-mailbox',
    idp: 'entra',
    title: '共有メールボックス',
    text: 'メールボックスを閲覧できるユーザー(Exchange のフルアクセス権限があるユーザー)が、それぞれ接続するとメンバーになります。',
    ask: 'トピック索引に共有メールボックス 〇〇@… をつないで',
  },
  {
    service: 'line',
    title: 'LINE 公式アカウント',
    text: '業務システムで公式アカウントのメッセージを閲覧できるユーザーが、業務システムの API キーをゲートウェイに登録してから、それぞれ接続するとメンバーになります。',
    ask: 'トピック索引に LINE 公式アカウントを接続して',
  },
];

/** リストの増やし方（まだない個人リストと、デプロイが許す共有リスト） */
export function listGuides(input: { userId: string; personalKinds: (ListKind | null)[]; sharedServices: readonly string[] }): { title: string; text: string; ask: string }[] {
  const idp = idpOf(input.userId);
  const missing = idp ? PERSONAL[idp].filter((p) => !input.personalKinds.includes(p.kind)) : [];
  const shared = SHARED_GUIDE.filter((g) => input.sharedServices.includes(g.service) && (!g.idp || !idp || g.idp === idp));
  return [...missing.map((p) => ({ title: KIND_LABEL[p.kind], text: '', ask: p.ask })), ...shared.map(({ title, text, ask }) => ({ title, text, ask }))];
}

export function idpOf(userId: string): 'entra' | 'google' | null {
  if (userId.startsWith('entra_')) return 'entra';
  if (userId.startsWith('google_')) return 'google';
  return null;
}

/** リストの種類。取り込みの状態があればそれ、なければデータソースの経路から */
export function kindOf(list: { dataSource: Pick<ListView['dataSource'], 'origin'> }, connection: ConnectionView | undefined): ListKind | null {
  if (connection) return connection.kind;
  const o = list.dataSource.origin;
  if (!o) return null;
  switch (o.kind) {
    case 'graph-mail':
      return o.mailbox === 'me' ? 'outlook' : 'shared-mailbox';
    case 'graph-todo':
      return 'todo';
    default:
      return o.kind;
  }
}
