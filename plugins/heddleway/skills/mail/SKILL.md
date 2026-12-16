---
name: mail
description: IMAP と SMTP でつないだメールアカウント(iCloud メール、アプリ用パスワードでつないだ Gmail、プロバイダのメールなど)を Heddleway 経由で扱う。フォルダの一覧、メールの検索・一覧・本文の取得、添付ファイルと原本の保存、送信・返信、下書きの作成、既読・フラグ、フォルダの移動。「iCloud のメールを見て」「○○さんからのメールを探して」「この見積依頼に返信して」「返信の下書きを作って」「添付の PDF を保存して」などの依頼で使う。Microsoft 365 は microsoft-graph、Google Workspace の Gmail は gmail スキル。
---

# メール(IMAP・SMTP)

ゲートウェイが IMAP と SMTP でメールのサーバーにつなぎ、JSON の口(`/mail/...`)で返す。利用者はメールアドレスとアプリ用パスワードをゲートウェイの画面で登録してある。トークンの発行と呼び出し方は `heddleway` スキルに従う。

## サービスを選ぶ

- `list_credentials` の `mail_services` に出るサービスが、このスキルで扱うメールアカウント(例: `icloud`)。サービス名はデプロイごとに違う
- 認証情報がなければ、`register_url` を案内する。アプリ用パスワードは、メールの提供元の設定で作ってもらう(iCloud は Apple アカウントの「サインインとセキュリティ」→「アプリ用パスワード」、個人の Gmail は Google アカウントの「アプリ パスワード」(https://myaccount.google.com/apppasswords)。どちらも 2 段階認証が条件)。パスワードを会話で受け取らない

## 口

`<service>` は選んだサービス名。小さな呼び出しは MCP の `api_get` / `api_request`、添付や原本の保存はスクリプト(`scripts/gw_request.py` の `-o`)で行う。

| メソッドとパス | すること |
|---|---|
| `GET /mail/mailboxes` | フォルダの一覧。`role` は `inbox`・`sent`・`drafts`・`trash`・`junk`・`archive` など。`messages`(通数)と `unseen`(未読) |
| `GET /mail/messages` | 一覧(新しい順)。`mailbox`(フォルダ名か `inbox`・`sent` などの役割。既定は受信)、`q`(本文と件名)、`from`、`to`、`subject`、`since` / `before`(日付)、`unseen=true`、`limit`(既定 50、最大 100)。続きは応答の `next` を `cursor` に渡す |
| `GET /mail/messages/{id}` | 1 通。`text`(本文。HTML だけのメールはテキストにしたもの)、`attachments`(`part`・`filename`・`content_type`・`size`)、`reply_to` |
| `GET /mail/messages/{id}/attachments/{part}` | 添付の中身(バイナリ) |
| `GET /mail/messages/{id}/raw` | 原本(`.eml`) |
| `POST /mail/messages` | 送る。JSON: `to`・`cc`・`bcc`(文字列か配列。`"名前 <a@example.com>"` も可)、`subject`、`text`、`attachments`(`[{filename, content_type, content_base64}]`)、`from_name`。返信は `reply_to` に元のメールの `id` を渡す(宛先と件名を省くと元のメールから付ける。返信のヘッダーも付く) |
| `POST /mail/drafts` | 下書きのフォルダに入れる。形は送るときと同じ(宛先は省ける) |
| `PATCH /mail/messages/{id}` | `{"seen": true}`、`{"flagged": true}` |
| `POST /mail/messages/{id}/move` | `{"mailbox": "フォルダ名"}` |

- `id` はフォルダと UID をまとめた文字列。一覧の `id` をそのまま使う。フォルダが作り直されると古い `id` は 404 になるので、一覧から取り直す
- 一覧の 1 通には、差出人・宛先・件名・日時・既読・添付の有無(`has_attachments`)・`message_id`・`in_reply_to`・`references` が入る。やりとりは `message_id` と `references` でたどる。本文は 1 通ずつ取る
- 一覧を読んでも既読にはならない。読んだことにするときだけ `seen` を付ける

```sh
GW="${CLAUDE_SKILL_DIR}/scripts/gw_request.py"
python3 "$GW" GET icloud /mail/messages -q q=見積 -q limit=20
python3 "$GW" GET icloud "/mail/messages/{id}/attachments/2" -o 見積.pdf
```

## 送る前に

- 送信(`POST /mail/messages`)は、宛先・CC・BCC・件名・本文・添付のファイル名を利用者に見せて、OK をもらってから。返信で宛先を省いたときは、付く宛先(元のメールの差出人)も見せる
- 利用者が自分で見直して送りたいとき、または迷うときは、下書き(`POST /mail/drafts`)に入れる。利用者はスマホやパソコンのメールアプリの下書きから、そのまま直して送れる
- 送ったものは送信済みのフォルダに入る(応答の `saved_to`)
- 添付は 1 通あたり合計 10MB ほどまでにする。大きいファイルはリンクで渡す

## うまくいかないとき

- 401: メールのサーバーがメールアドレスかアプリ用パスワードを受け付けない。アプリ用パスワードを取り消した、作り直したなど。ゲートウェイの画面で接続を削除して登録し直してもらう
- 502: メールのサーバーにつながらない、または断られた。少し待って一度だけやり直す。続くときはエラーの文を利用者に伝える
