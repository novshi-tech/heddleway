import { z } from 'zod';
import { AddressRef, Anchors, Author, Channel, FileRef, MirrorFields, SuggestedAction } from '../domain';

// HTTP API の入力スキーマ。キーはツール定義に合わせて snake_case。
// ツールの一覧は計画 v2 の「スタンド接続」の表（ステップ 5）。スキルの API の表と合わせる

/** オフセット付きの時刻を受け、UTC の ISO 8601 にそろえる（文字列で比べるため。v1 の H7 のバグ） */
export const Instant = z.iso.datetime({ offset: true }).transform((s) => new Date(s).toISOString());

export const ListThreadsQuery = z.object({
  filter: z.enum(['my_turn', 'mine', 'open', 'awaiting', 'overdue', 'triage', 'all']).default('open'),
  data_source: z.string().optional(),
  /** 前回見た時刻。それより後に動いたスレッドだけ */
  since: Instant.optional(),
  /** 返す件数の上限。新しい順（lastActivityAt）の先頭から。省略すれば全部 */
  limit: z.coerce.number().int().min(1).max(500).optional(),
  /** same: 同じ話題のリンクでつながったトピックを 1 行にまとめる（0056）。省略すればまとめない */
  group: z.enum(['same']).optional(),
});

export const GetThreadQuery = z.object({ since: Instant.optional() });

export const AddNoteBody = z.object({
  /** メモを書くスレッド。個人リスト（読者が本人 1 人）のスレッドだけ（0039 の決定 2）。新しく追うものは、タスクのサービスにタスクを作る */
  thread_id: z.string().min(1),
  body: z.string().min(1),
  /** 書き手。省略すれば本人（user）。エージェント自身が書いたものは {kind:'agent', name}（0031 の 3） */
  author: Author.optional(),
});

export const ClaimBody = z
  .object({
    /** 担当させる User。省略すれば自分、null なら手放す（状態を持つソースと個人リストでは断る。0038 の決定 1） */
    user_id: z.string().nullable().optional(),
    reason: z.string().optional(),
  })
  .default({});

export const LinkBody = z.object({
  thread_id: z.string(),
  /** same: 同じ話題（一覧で 1 行にまとめる。0056）。省略すれば、結んであればその種類のまま、なければ関連。結んであるものを別の種類で送ると種類が変わる */
  kind: z.enum(['related', 'same']).optional(),
  reason: z.string().optional(),
});

/**
 * 名指しを外す（0038 の決定 3・4）。until_signal_id までの名指しを外す（省けばスレッドの最新のシグナルまで）。
 * addresses を省けば自分への名指し（自分のアドレスとリスト宛て）。渡せば、自分のアドレスか、このリストの読者でないアドレス
 */
export const AcknowledgeBody = z
  .object({
    until_signal_id: z.string().min(1).optional(),
    addresses: z.array(AddressRef).optional(),
    reason: z.string().optional(),
  })
  .default({});

/** 複数のスレッドの自分への名指しをまとめて外す（参加したときなど。スレッドごとのイベントになる） */
export const AcknowledgeManyBody = z.object({ thread_ids: z.array(z.string().min(1)).min(1).max(500), reason: z.string().optional() });

export const RecordSentBody = z
  .object({
    data_source: z.string(),
    /** 宛先のアドレス（チャネルはデータソースのもの）。to か to_contact_ids のどちらかが要る（タスクのサービスでタスクを作った記録だけ要らない。0039） */
    to: z.array(z.string()).default([]),
    to_contact_ids: z.array(z.string()).default([]),
    /** 送ったアドレス（Jira・Slack の自分のアカウントなど）。省けばデータソースの窓口、窓口がなければ自分の Contact のアドレス */
    from: z.string().optional(),
    subject: z.string().optional(),
    body: z.string().min(1),
    sent_ref: z.string().min(1),
    anchors: z
      .object({
        in_reply_to: z.string().optional(),
        thread_ts: z.string().optional(),
        quoted_message_id: z.string().optional(),
        /** Teams のチャットの ID と、グループのチャットか（0044。チャットで送ったときに渡す） */
        conversation_id: z.string().optional(),
        conversation_group: z.boolean().optional(),
        thread_key: z.string().optional(),
        jira_keys: z.array(z.string()).optional(),
        pr_refs: z.array(z.string()).optional(),
      })
      .default({}),
    reply_to_thread_id: z.string().optional(),
    source_thread_id: z.string().optional(),
    reply_expected_by: Instant.optional(),
    /** 送ったスレッドの、送る前までの自分への名指しを一緒に外す（0038） */
    acknowledge: z.boolean().optional(),
  });

// ---- User と Contact（0030 の 6〜9） ----

export const RenameBody = z.object({ name: z.string().min(1) });

/** 個人のリスト。スタンドはゲートウェイで目的のサービスがつながっているかを確かめてから作る */
export const CreateDataSourceBody = z.object({
  /** タスクのサービス（todo）は POST /connections/todo・/connections/google-tasks でつなぐ（経路のないタスクのリストは写しが来ない。0039・0041） */
  channel: Channel.exclude(['todo']),
  name: z.string().min(1),
  description: z.string().optional(),
  /** そのリストでの自分のアイデンティティ（つないだアカウントのアドレス） */
  identity: z.string().min(1),
  /** ゲートウェイの自分の接続の識別子 */
  gateway_credential_id: z.string().min(1),
  group: z.boolean().optional(),
});

export const IdentityBody = z.object({ identity: z.string().min(1) });

export const ContactsQuery = z.object({ q: z.string().optional() });

export const CreateContactBody = z.object({ name: z.string().min(1), address: AddressRef.optional() });

export const AddAddressBody = z.object({
  channel: Channel,
  value: z.string().min(1),
  valid_from: Instant.optional(),
  reason: z.string().optional(),
});

export const EndAddressBody = z.object({ valid_to: Instant.optional(), reason: z.string().optional() }).default({});

export const MergeContactBody = z.object({ from: z.string().min(1), reason: z.string().optional() });

export const DismissBody = z.object({ reason: z.string().min(1) });
export const ReopenBody = z.object({ reason: z.string().optional() }).default({});
/** 件名を変える（0050 の決定 4） */
export const RetitleBody = z.object({ title: z.string().min(1).max(200), reason: z.string().optional() });

export const MoveSignalBody = z
  .object({
    /** 移し先の既存のスレッド。省略して new_thread_title を渡せば新しいスレッド */
    thread_id: z.string().optional(),
    new_thread_title: z.string().min(1).optional(),
    reason: z.string().min(1),
  })
  .refine((b) => (b.thread_id === undefined) !== (b.new_thread_title === undefined), {
    message: 'thread_id か new_thread_title のどちらか一方',
  });

export const InboundSignalBody = z.object({
  dataSourceId: z.string(),
  channel: Channel,
  from: AddressRef,
  to: z.array(AddressRef).default([]),
  subject: z.string().optional(),
  body: z.string(),
  anchors: Anchors.default({}),
  attachments: z.array(FileRef).default([]),
  sourceRef: z.string(),
});

/** 状態の写し（ダミーの Jira など）。holders はそのチャネルのアカウント（0031 の 6） */
export const InboundMirrorBody = z.object({
  kind: z.literal('mirror'),
  dataSourceId: z.string(),
  channel: Channel,
  threadKey: z.string(),
  fields: MirrorFields,
  sourceRef: z.string(),
});

/** Webhook・ダミー上流に積む 1 件（シグナルか状態の写し） */
export const InboundItemBody = z.union([InboundMirrorBody, InboundSignalBody]);

/** POST /api/connections/outlook。credential_id はゲートウェイの Graph の接続（複数あるときに選ぶ） */
export const ConnectOutlookBody = z.object({ credential_id: z.string().min(1).optional() });

/** POST /api/connections/gmail。credential_id はゲートウェイの Gmail の接続（複数あるときに選ぶ。0041） */
export const ConnectGmailBody = z.object({ credential_id: z.string().min(1).optional() });

/** POST /api/connections/shared-mailbox（0042）。mailbox は共有メールボックスのアドレス、credential_id はゲートウェイの Graph の接続 */
export const ConnectSharedMailboxBody = z.object({
  credential_id: z.string().min(1).optional(),
  mailbox: z.string().regex(/^[^@\s]+@[^@\s]+$/),
});

/** Jira をつなぐ（0034）。site はサイトの cloudId（choose_site で返したもの）、jql は範囲（省けば担当・起票・ウォッチ） */
/** Teams のチャネルを共有リストとしてつなぐ（0036・0037）。team・channel を省くと一覧（choose_team・choose_channel）を返す */
/** POST /api/connections/line（0049）。LINE 公式アカウントの共有リスト。credential_id はゲートウェイの受け口（業務システム）の接続 */
export const ConnectLineBody = z.object({ credential_id: z.string().min(1).optional() });

/** POST /api/connections/teams-chat（0044）。本人の Teams のチャット全体。credential_id はゲートウェイの Graph の接続 */
export const ConnectTeamsChatBody = z.object({ credential_id: z.string().min(1).optional() });

export const ConnectTeamsBody = z.object({
  credential_id: z.string().min(1).optional(),
  team: z.string().min(1).optional(),
  channel: z.string().min(1).optional(),
});

/** Google Chat のスペースを共有リストとしてつなぐ（0045）。space（spaces/<ID>）を省くと一覧（choose_space）を返す */
export const ConnectGoogleChatBody = z.object({
  credential_id: z.string().min(1).optional(),
  space: z.string().regex(/^spaces\/[A-Za-z0-9_-]+$/).optional(),
});

/** POST /api/connections/google-chat-dm（0045）。本人の Google Chat の DM・グループ全体。credential_id はゲートウェイの chat の接続 */
export const ConnectGoogleChatDmBody = z.object({ credential_id: z.string().min(1).optional() });

/** To Do のタスクのリストを個人リストとしてつなぐ（0039）。list を省くと一覧（choose_list）を返す */
export const ConnectTodoBody = z.object({
  credential_id: z.string().min(1).optional(),
  list: z.string().min(1).optional(),
});

/** Google Tasks のタスクのリストを個人リストとしてつなぐ（0041）。list を省くと一覧（choose_list）を返す */
export const ConnectGoogleTasksBody = z.object({
  credential_id: z.string().min(1).optional(),
  list: z.string().min(1).optional(),
});

/** Jira のプロジェクトを共有リストとしてつなぐ（0037）。project を省くと一覧（choose_project）を返す */
export const ConnectJiraBody = z.object({
  credential_id: z.string().min(1).optional(),
  site: z.string().min(1).optional(),
  project: z.string().regex(/^[A-Z][A-Z0-9_]*$/).optional(),
});

// ---- エージェントの提案と本人の承認（0056 の決定 3） ----

/** 提案の中身（REST の形。thread_id は snake_case） */
const SuggestedActionBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('dismiss') }),
  z.object({ kind: z.literal('claim') }),
  z.object({ kind: z.literal('acknowledge') }),
  z.object({ kind: z.literal('link_same'), thread_id: z.string() }),
  z.object({ kind: z.literal('agent_task'), summary: z.string(), detail: z.string().optional() }),
]);

export function toSuggestedAction(a: z.infer<typeof SuggestedActionBody>): SuggestedAction {
  return SuggestedAction.parse(a.kind === 'link_same' ? { kind: 'link_same', otherThreadId: a.thread_id } : a);
}

/** 提案をまとめて作る（本人宛て）。author はエージェントの印 */
export const SuggestBody = z.object({
  items: z
    .array(z.object({ thread_id: z.string(), action: SuggestedActionBody, reason: z.string() }))
    .min(1)
    .max(100),
  author: Author.optional(),
});

export const ListSuggestionsQuery = z.object({ status: z.enum(['open', 'accepted', 'declined', 'done']).default('open') });

/** 提案をまとめて決める。承認した索引の操作は本人の操作として入る */
export const ResolveSuggestionsBody = z.object({
  items: z
    .array(z.object({ thread_id: z.string(), suggestion_id: z.string() }))
    .min(1)
    .max(100),
  /** cancel: 承認してまだ実行していないエージェントの作業の承認を取り消す */
  decision: z.enum(['accepted', 'declined', 'cancel']),
});

/** エージェントの作業を実行したら閉じる */
export const CompleteSuggestionBody = z.object({ thread_id: z.string(), result: z.string().max(2000).optional() });
