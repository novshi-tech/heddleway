# 0016 IMAP・SMTP のメールを、JSON の口でつなぐ

- 状態: 採用(2026-12-16)。直樹と Claude で方針を決め、Claude が書いた。実装は同じ PR に入れる
- 関連: [0004](0004-one-deployment-per-organization.md)(1 つの組織に 1 つのデプロイ)、[0007](0007-call-apis-from-mcp-tools.md)(MCP のツールから API を呼ぶ)、[0008](0008-narrow-grants-for-apps.md)(アプリの使える口)、`src/proxy.ts`・`src/vault.ts`・`src/config.ts`、トピック索引の [0041](../../topic-index/docs/adr/0041-gmail-and-google-tasks.md)(Gmail の取り込み)・[0050](../../topic-index/docs/adr/0050-source-threading-without-ai.md)(スレッドのまとめ方)

## 背景

ゲートウェイがつなげるメールは、Microsoft 365 と Google Workspace の API だけ。どちらも使わず、スマホの標準のメールアプリで仕事を回している組織(社員数人の会社の社長など)は、メールを Claude に渡せない。

こうした組織のメールも、多くは標準のプロトコル(IMAP で読み、SMTP で送る)で外から読める。iCloud・Gmail・プロバイダのメールは、アプリ用パスワード(2 段階認証を条件に発行する、メール専用のパスワード)でつなげる。OAuth のクライアントの審査も、組織の契約も要らない。

ただし、IMAP と SMTP は HTTP ではない。今のゲートウェイは、上流の HTTP の API に認証ヘッダーを差して中継するだけなので、そのままでは渡せない。

## 決定

### 1. ゲートウェイの中に、IMAP・SMTP を JSON の口に変える「アダプタ」を置く

- サービスの定義に `mail`(IMAP と SMTP)を足す。`mail` を持つサービスは、上流の HTTP の API の代わりに、ゲートウェイの中のアダプタにリクエストを渡す。アダプタは `fetch` と同じ形の関数で、今の `binding`(Service Binding 経由で届く上流)と同じ場所で差し替える。トークン・接続・ログ・アプリの使える口(0008)・`api_get` / `api_request`(0007)は、今の中継の道をそのまま通る
- 認証は今の `basic`(ユーザー名=メールアドレス、パスワード=アプリ用パスワード)。ゲートウェイは `Authorization: Basic` を差してアダプタに渡し、アダプタがそれで IMAP・SMTP にログインする。認証情報の保存と暗号化は今の `basic` のまま
- `mail` を持つサービスには `base_url` が要らない。パスは `/mail/...`

```jsonc
"icloud": {
  "display_name": "iCloud",
  "mail": {
    "imap": { "host": "imap.mail.me.com", "port": 993 },
    "smtp": { "host": "smtp.mail.me.com", "port": 587, "tls": "starttls" }
  },
  "auth": { "type": "basic", "username_label": "Apple ID のメールアドレス", "password_label": "アプリ用パスワード" }
}
```

### 2. つなぐのはリクエストごと

- Workers の TCP ソケット(`connect()`、TLS と STARTTLS)で、リクエストのたびに IMAP・SMTP にログインし、終わったら閉じる。Worker は状態を持たないので、接続を使い回さない
- 1 回のリクエストで送る IMAP のコマンドは少なくする(一覧は `SEARCH` と `FETCH` の 2 往復)。遅さは数百ミリ秒から 1 秒ほどを見込む

### 3. メールの口

一覧と本文は JSON、添付と原本はそのままのバイト列で返す。

| メソッドとパス | すること |
|---|---|
| `GET /mail/mailboxes` | フォルダの一覧。受信・送信済み・下書き・ごみ箱・アーカイブは `role` で示す(IMAP の SPECIAL-USE。なければ名前から推す) |
| `GET /mail/messages` | 検索と一覧。`mailbox`(既定は受信)、`q`(本文と件名)、`from`、`to`、`since`、`before`、`unseen`、`limit`(既定 50)。新しい順。続きは `next` を次の `cursor` に渡す |
| `GET /mail/messages/{id}` | 1 通。ヘッダー、本文(テキスト。HTML だけのメールはテキストにして返す)、添付の一覧(`part`・ファイル名・種類・大きさ) |
| `GET /mail/messages/{id}/attachments/{part}` | 添付の中身 |
| `GET /mail/messages/{id}/raw` | 原本(`message/rfc822`) |
| `POST /mail/messages` | 送る(SMTP)。宛先・件名・本文・添付(base64)。`reply_to` に `id` を渡すと、返信のヘッダー(`In-Reply-To`・`References`)と件名を付ける。送ったものを送信済みのフォルダに入れる |
| `POST /mail/drafts` | 下書きに入れる(IMAP の `APPEND`)。形は送るときと同じ。利用者はスマホのメールアプリの下書きから見直して送れる |
| `PATCH /mail/messages/{id}` | 既読・フラグ |
| `POST /mail/messages/{id}/move` | フォルダを移す |

- `id` はフォルダ・`UIDVALIDITY`・UID を 1 つにまとめた文字列。フォルダが作り直されて UID が振り直されたら、古い `id` は 404 になる
- 一覧の 1 通には、`id`・`message_id`・日時・差出人・宛先・件名・既読・添付の有無・`in_reply_to`・`references` を載せる。スレッドは `message_id` と `references` でたどる
- 送信済みのフォルダに自分で入れる発行元(Gmail など)では二重にならないよう、定義の `smtp.saves_sent: true` で入れないようにする

### 4. つないだときに、ログインを確かめる

- 利用者が画面でアプリ用パスワードを保存したら、IMAP に 1 回ログインしてみて、通らなければその場で知らせる。アプリ用パスワードの打ち間違いや、2 段階認証がないアカウントを、使う段になってから見つけずに済む

### 5. Claude からの使い方は、汎用のスキルにする

- heddleway プラグインに、メール(`mail`)のスキルを足す。発行元に関係なく、`mail` を持つサービスなら同じ手順で使える
- メールを送るのは、宛先・件名・本文・添付を利用者に見せて確かめてから。利用者が自分で見直して送りたいときは、下書きに入れる

### 6. トピック索引は、このメールの口から取り込む

- トピック索引のメールのコネクタに、このメールの口を足す。受信と送信済みのフォルダを見回り(0041 と同じ 5 分)で読み、フォルダごとに `UIDVALIDITY` と最後の UID を覚えて差分を取る。スレッドは `message_id` と `references` でまとめる(0050)。個人リストのメールとして、Outlook・Gmail と同じ形に載る
- 取り込みの細部(初回に読む範囲、送信の記録)は、トピック索引の ADR で決める

## 今のデプロイ

- `mail` を持たないサービスの動きは変わらない。定義を足さなければ、今のデプロイには何も起きない

## 確かめること

- iCloud の IMAP(993)・SMTP(587、STARTTLS)に、Workers のソケットからアプリ用パスワードで届くか。Gmail(IMAP 993・SMTP 465)でも同じか
- iCloud で SMTP から送ったメールが、送信済みのフォルダに自動で入るか(`saves_sent` の既定を決める)
- 受信が数千通あるフォルダで、一覧の 1 ページが 1 秒ほどで返るか
