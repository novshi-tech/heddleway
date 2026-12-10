# Google Chat の操作

例の `$GW` は `python3 "${CLAUDE_SKILL_DIR}/scripts/gw_request.py"`。

## スペースと DM を探す

```sh
$GW GET chat /v1/spaces -q pageSize=1000 -q 'filter=spaceType = "SPACE"'
$GW GET chat /v1/spaces -q pageSize=1000 -q 'filter=spaceType = "DIRECT_MESSAGE" OR spaceType = "GROUP_CHAT"'
$GW GET chat /v1/spaces/{space}
```

- `spaceType`: `SPACE`(名前のあるスペース)・`GROUP_CHAT`(名前のないグループのチャット)・`DIRECT_MESSAGE`(1 対 1)。`filter` で絞れるのは `spaceType` だけ
- `displayName` はスペースの名前(DM にはない)。名前で探すときは一覧を取ってから絞る
- `spaceThreadingState`: `THREADED_MESSAGES` ならスレッドを使うスペース(返信はスレッドに付く)。`UNTHREADED_MESSAGES` はスレッドを使わない設定
- `lastActiveTime`: 最後にメッセージが投稿された時刻。最近動いたスペースを探すのに使える
- DM の相手は `GET /v1/spaces/{space}/members` で見る(本人と相手。アプリとの DM は `singleUserBotDm: true` か、メンバーに `type: BOT`)

## メッセージを読む

```sh
$GW GET chat /v1/spaces/{space}/messages -q pageSize=100 -q orderBy="createTime desc"
$GW GET chat /v1/spaces/{space}/messages -q pageSize=1000 -q 'filter=createTime > "2026-11-01T00:00:00+09:00"'
$GW GET chat /v1/spaces/{space}/messages -q 'filter=thread.name = spaces/{space}/threads/{thread}'
$GW GET chat /v1/spaces/{space}/messages/{message}
```

- 既定は `createTime` の古い順。新しい順は `orderBy="createTime desc"`。`pageSize` は最大 1000
- 絞り込みは `createTime`(`>`・`<`。`AND` で範囲)と `thread.name`(1 つだけ)。本文の検索はできないので、期間で取ってから絞る
- 項目: `sender`(`name` が `users/{ID}`、`type`、`displayName`)、`createTime`、`text`(素の文。メンションは `@名前`)、`thread.name`、`threadReply`(返信なら `true`。スレッドの最初のメッセージには付かない)、`annotations`(`USER_MENTION` はメンション、`userMention.user.name` が相手)、`quotedMessageMetadata.name`(引用元)、`attachment`(添付)、`lastUpdateTime`(編集)
- システムのメッセージ(メンバーの出入りなど)は一覧に出ない。スペースの「タスク」タブのタスクは読めない(公開の API にない)

## 投稿する

```sh
# スペースに新しいスレッドとして(DM でも同じ)
$GW POST chat /v1/spaces/{space}/messages -q requestId={UUID} --json '{"text": "本文"}'

# スレッドに返信する
$GW POST chat /v1/spaces/{space}/messages -q requestId={UUID} -q messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD \
  --json '{"text": "本文", "thread": {"name": "spaces/{space}/threads/{thread}"}}'
```

- **メンション**: 本文に `<users/{ID}>` と書く(`{ID}` は `users/{ID}` の数字)。スペースの全員は `<users/all>`。`@名前` と書いてもメンションにならない
- **本文は Markdown として解釈される**(返事の `markupSyntax` が `MARKUP_SYNTAX_MARKDOWN`)。改行 1 つ(`\n`)は段落の中の折り返しとみなされ、空白 1 つにつぶれる。`"段落\n• 項目1\n• 項目2"` は「段落 • 項目1 • 項目2」の 1 行になる(2026-12-10 に確かめた)。次のように書く:
  - 段落は空行(`\n\n`)で区切る
  - 箇条書きは行頭を `- ` にする(番号つきは `1. `)。項目のあいだは改行 1 つでよく、前に空行がなくてもリストになる。`• ` は記号の文字なので、使うなら項目ごとに空行で区切る
  - 段落の中でどうしても改行したいときは、行末に空白 2 つか `\` を置く
  - 送ったら返事の `text` を見る。改行が空白に置き換わっていたら、つぶれている
- 書式(Markdown): `**太字**`・`_斜体_`(`*斜体*` も斜体になる。`*太字*` は太字にならない)・`~~取り消し~~`・`` `コード` ``・`[リンクの文字](https://example.com)`・行頭の `> ` で引用。旧来の `<https://example.com|リンクの文字>` はリンクにならず、`|` ごと文字で出る
- `requestId`: 投稿ごとに新しい UUID を付ける。同じ `requestId` で送り直すと、二重に投稿されずに最初のメッセージが返る(タイムアウトしたときの送り直しに使う)
- `messageReplyOption=REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD` はスレッドが見つからなければ新しいスレッドにする。スレッドを使わないスペースでは返信にならない
- 返事の `name`(`spaces/{space}/messages/{message}`)が投稿したメッセージ。`thread.name` がスレッド

## 編集・削除する

本人が送ったメッセージだけ。崩れた投稿は送り直さずに編集で直す(送り直すと通知が 2 回飛ぶ)。

```sh
# 本文を直す(updateMask が要る。返事の text で改行が残ったかを見る)
$GW PATCH chat /v1/spaces/{space}/messages/{message} -q updateMask=text --json '{"text": "直した本文"}'

# 消す
$GW DELETE chat /v1/spaces/{space}/messages/{message}

# リアクションを付ける
$GW POST chat /v1/spaces/{space}/messages/{message}/reactions --json '{"emoji": {"unicode": "👍"}}'
```

- 編集・削除も外に見える変更なので、投稿と同じく相手のいるスペースでは先にユーザーに確かめる。自分の投稿の書式の崩れを直すだけなら、直した本文を見せてから行う

## トピック索引に記録する

トピック索引の Google Chat のリスト(スペースの共有リスト・本人の Google Chat のチャット)のトピックに返事を投稿したら、すぐ topic-index スキルの `record_sent` で記録する(「送信の記録」の「Google Chat で送った」)。

- `sent_ref` に投稿の返事の `name`(`spaces/.../messages/...`)
- スレッドに返信したら `anchors.thread_ts` にスレッドの `name`
- DM・グループで送ったら `anchors.conversation_id` にスペースの `name`(グループなら `anchors.conversation_group: true`)
- `to` は Google のアカウントの ID(`users/{ID}` の `{ID}`)。DM なら相手、スペース・グループならメンションした人

トピックの元のメッセージは、タイムラインのメッセージの `anchors.messageId`(そのまま `GET /v1/{messageId}`)、スレッドは `anchors.threadTs`。
