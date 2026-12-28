# 申し送り

最終更新: 2026-12-29（受け口の「対応済み」の印を LINE のアテンションに反映した。0060。「いまの状態」の先頭）。2026-12-24（本人の画面をゲートウェイの SPA に移し、サーバー描画の画面を消した。0059。「いまの状態」の先頭）。2026-12-09（見回りは期限が来たデータソースだけを積む。0058。「いまの状態」の先頭）。2026-12-02（CPU の上限の対策: 見回りをデータソースごとの仕事に分け、マスタの検索に索引を付けた。「いまの状態」の先頭）。2026-11-26（「今やること」をスマホの 1 画面のファーストビューと区分ごとの画面にした。0052）。2026-11-25（内部の名前 Murmur をトピック索引（topic-index）にそろえた。ゲートウェイの docs/adr/0009）。2026-11-25（本人の「今やること」とトピックの詳細の画面 0051 を提案・実装した）。2026-11-23（LINE 公式アカウントを受け口の原本から読む 0049 を採用・実装した）。2026-11-19（本人の「参加中のリスト」の画面 0048 を提案・実装した）。2026-11-18（API の経路の範囲 0047 を採用・実装した）。2026-11-18（取り込みの作業範囲 0046 を採用・実装した）。2026-11-18（D1 の rows_read を減らす isolate の写し。「いまの状態」の先頭）。2026-11-17（Google Chat の 0045 を採用・実装した。「いまの状態」の先頭）。2026-11-17（Google Chat の 0045 を案で書いた。「いまの状態」の先頭）。2026-11-17（Teams のチャットを個人リストにする。0044。「いまの状態」の先頭）。2026-11-16（共有メールボックスを委任と見回りで読む。0042。「いまの状態」の先頭）。2026-11-12（To Do のタスクが 2 本に割れる件の調査と、投影の保存の巻き戻りの修正。「いまの状態」の先頭）。2026-11-11（Gmail・Google Tasks の最終レビューの指摘を直した）。2026-11-11（Gmail・Google Tasks のスキルとプラグインを更新した）。2026-11-05（ゲートウェイの 0006 で製品の名前を Heddleway にした。「いまの状態」の先頭）。2026-11-04 夜（0023 を「トピック索引をゲートウェイの機能にする」に書き直して採用し、段取り 1〜3 で api-gateway-mcp の `topic-index/` に移し、ゲートウェイの機能にした。「いまの状態」の先頭）。2026-11-04（Jira のコネクタの設計からリストの性格とリンクの可視性を議論し、`docs/adr/0033` を採用・実装した。Outlook の実装が main の申し送りから漏れていたのを足した。「いまの状態」の先頭）。2026-11-03（属性と写しを議論し、`docs/adr/0031`・`0032` を案で書いた。「いまの状態」の先頭）。2026-11-02（UBS のトピック索引に 0030 をデプロイした。「いまの状態」の先頭）。2026-10-31（0030 を実装した。「いまの状態」の先頭）。**2026-10-28〜29 に最初の実コネクタ（Outlook）の設計を議論し、`docs/adr/0024`（採用）と `docs/adr/0023`（構想: リポジトリをまとめる）を書いた。次はゲートウェイの改修（api-gateway-mcp#15）から。****計画 v2（ステップ 1〜8）は完了した**（振り返りは `docs/retrospective-v2.md`、直樹のレビュー済み）。**2026-10-23 にトピック索引の立ち位置を明確にした（`docs/adr/0020`: チーム単位でセルフホストし、チームの境界を越えることを最初から想定する）。マルチテナントを外してストレージを Cloudflare の中に移す方向（`docs/adr/0021`）と、トピック索引間連携の構想（`docs/adr/0022`）も書いた。同じ日に 0021 の決定 1〜3 を実装した（マルチテナントを外す・投影を差分で書く・D1 に移す。ブランチ `claude/adoring-noether-yjejoy`、main には未反映）。次のステップは次の段階（`docs/adr/0016`、汎用の書き方に直した）。** 次のセッションは、まずこのファイルの「次のセッションでやること」と 0020・0021・0016、`docs/retrospective-v2.md` を読む。

## いまの状態

**2026-12-29: 受け口の「対応済み」の印を、LINE のリスト宛てのアテンションに反映するようにした（`docs/adr/0060`、提案・実装。デプロイはまだ）。** 見回りで `lineEvents` に追いついたあと `personConversations` を GET で読み、対応済みの会話のアテンションを読者全員から外す（新しいイベント `AttentionResolvedAtSource`）。D1 のマイグレーションとデプロイの設定の変更はない。デプロイしたら、ログの `line_marks_applied`（反映したトピックの数）と `line_marks_failed` を見る。

**2026-12-24: 本人の画面をゲートウェイの SPA（`/app`）に移した（`docs/adr/0059`、ゲートウェイの `docs/adr/0017`）。** 今やること・提案・リストは `../web/` にあり、本体は `src/http/ui.ts` の JSON を返す。サーバー描画の画面（0048・0051・0052・0056 の画面）とフォームの受け口は消し、`/features/topic-index*` は対応する画面へ転送する。MCP Apps の提案の画面（`suggestions-app.ts`）と参照専用の管理画面（`admin.ts`）はそのまま。

**2026-12-09: 見回りは期限が来たデータソースだけを積む（`docs/adr/0058`、採用・実装）。** 12/02 の分割のあと、キューの仕事が「データソース数 × 288 回/日」になり（仕事 1 つでキューの操作 3 回）、Workers の無料プランの Queues の枠（1 日 1 万回）の 76% に届いたデプロイが出た。仕事の大半は空振り（通知で読むソースは 30 分に 1 回しか仕事がない）で、仕事ごとに 9 つのコネクタ全部が取り込みの状態を読んでいた（D1 の読み取りの回数が約 3 倍）。(1) 取り込みの状態に `nextMaintainAt` を持ち、Cron は期限が来たものだけを `sendBatch` で直接積む（Cron の 1 回をキューに通さない）。期限は見回りを終えたあとに `planNextMaintain`（純関数）で決める。上限 30 分。(2) 仕事は取り込みの状態の種類のコネクタにだけ渡す（`lifecycle` だけは全部）。(3) 通知のないソース（Gmail・Google Tasks・Google Chat・LINE・共有メールボックス・Webhook のない Jira）は、取り込みがない見回りが 3 回続くごとに 5 → 10 → 15 分と延ばす（`MURMUR_QUIET_POLL_MAX_MINUTES`）。(4) 「今やること」の画面と `GET /threads` で、本人のリストのうち 5 分より古いものを前倒しで積む。スキル heddleway 0.36.4 は遅れの文言だけ。残り: デプロイ後に Queues の操作の数と `sync_job` の回数を見直す。決定 6（LINE の受け口からの通知など）は別の ADR

（見回りの分割とマスタの索引）。** Workers の無料プランのデプロイで、キューの見回り（`maintain`）と「今やること」の画面が CPU の上限で打ち切られていた（1 日 100〜500 回。打ち切りの 7 割が見回り、3 割が画面）。見回りは Cron の 1 回で全コネクタの全データソースを順に回し、1 回で CPU 0.3〜1.1 秒・経過 100 秒ほどかかっていた。(1) キューがあるデプロイでは、Cron の `maintain` を受けた仕事が `state.sources()` を読んで、データソースごとの `{ kind: 'maintain', dataSourceId }` を `sendBatch` で積み直すだけにした。各コネクタの見回りは `dataSourceId` があればそのデータソースだけを手入れする（`connectors/maintain-scope.ts`）。1 つの仕事の CPU が小さくなり、通知の `sync` が見回りの後ろで長く待たされず、`sync_job` のログでデータソースごとの重さが見える。キューがないデプロイ（waitUntil）は今までどおり全部を 1 回で回す。(2) `Directory` の検索がマスタの配列を毎回なめていた（スレッド × アドレスの数に比例）。凍ったマスタ（ストアが返すもの）にだけ、最初の検索で索引（Map）を作るようにし、`service.directory()` は同じマスタに同じ `Directory` を返す（索引ごと isolate で使い回す）。凍っていない下書きは今までどおりなめる。本番のデータの写しで、画面の JS の処理が約 1/6 になった。(3) 通知で読むリストの保険の見回りを延ばした: Teams のチャネルとチャットは 10 → 30 分（Outlook と同じ）、Jira は Webhook が生きていれば 30 分（なければ今までどおり 10 分）。(4) Jira の Webhook の登録を断られたら（上限はアプリ × ユーザーで 5 個。UBS で見回りのたびに断られ、72 時間で約 4,800 回）、`webhookRejectedAt` を残して 6 時間は試し直さない（スキル 0.35.5 は見回りの間隔の文言だけ）。残り: デプロイ後に Observability で、データソースごとの見回りと画面の CPU を見直す

**2026-12-01: タスクのリスト（To Do・Google Tasks）がソースで消えたら、写しを閉じるようにした（0039 の追記）。** リストごと消すと、写しは開いたまま残り、本体からもソースからも閉じられなかった（片付けはソースで完了にする決まり）。リストが見つからないとき（Google Tasks は `lists/{id}` か `tasks` の 404、To Do は一覧になく `me/todo/lists/{id}` も 404）、データソースを `broken` にする前に、まだ閉じていない写しに `closed` を写す（写しの経路なので冪等、リストが戻れば全部読み直しで開き直る）。データソースは `broken` のまま残り、外すのは本人。あわせて、外した（`disconnected`）タスクのリストのスレッドは片付け・再開を許した（ソースの完了が届かないので。`ServiceDeps.isFollowed`、スキル 0.35.4）

**2026-11-26: 「今やること」をスマホの 1 画面に収めた（`docs/adr/0052`、提案・実装）。** 情報量が多く、畳んだ区分まで毎回作って重かった。ファーストビューは期限切れ・今日までの数、自分の担当（担当とタスクをまとめて期限順の上位 5 件）、アテンション（リストごとの件数）、返事待ち・割当待ち（件数だけ）。中身は `/mine`・`/attention/<ID>`・`/awaiting`・`/triage` の画面で見る。一覧から相手の名前を外した。同じ日に、ゲートウェイの 0010 で画面を PWA にし（Service Worker が前に開いた画面をすぐ出して裏で差し替える）、0011 でリストのメンバーのトップ（`/`）を今やることにした（接続の管理は `/connections`。`TopicIndexHandlers.isHome`）。一覧の結び候補はキーの逆引き（`candidateIndex`）にし、画面は `listScope` を `candidates: false` で読む。残り: 画面の中の操作（担当する・目を通した）、ソースへのリンク

**2026-11-26: `GET /threads` に `limit`（1〜500、新しい順の先頭から）を足した。** それまでは件数の指定がなく、知らないクエリ（`limit` など）は黙って無視されて全件が返っていた（UBS の `my_turn` で 1 回 約 78KB。MCP の `api_get` の上限 10 万字に近い）。スキル heddleway 0.34.1。ページ送り（cursor）はまだない。差分は `since` で取る

**2026-11-25: 内部の名前 Murmur を `topic-index` にそろえた（ゲートウェイの `docs/adr/0009`）。** モジュールは `topic-index/`、画面は `/features/topic-index`、API は `/api/topic-index/...`、認証情報は `identity:topic-index`。古い名前（`/features/murmur` はリダイレクト、`/api/murmur`・`/murmur/webhooks`・`identity:murmur`・同意・アプリの口）は互換で受け続ける。Graph・Jira の購読は次の見回りで新しい通知先に作り直される。デプロイの設定の `MURMUR_*`（D1・キュー・シークレット・vars）は今回は変えていない。過去の ADR の本文は Murmur のまま

**2026-11-24: AI を使わないデプロイの区切りを `docs/adr/0050` を採用・実装した。** ほかの組織にデプロイするとき Anthropic の API キーを用意してもらう手間を省くため、デプロイ全体の設定で AI を使わない区切りに切り替えられるようにする。区切りはソースのスレッド（Outlook の conversationId・Gmail の threadId・Teams のチャネルと Google Chat のスペースのスレッド・課題やタスクの ID）だけで決め、区切れないリスト（Teams のチャット・Google Chat の DM とグループ・スレッドを使わないスペース・LINE）はつながない。設定はデプロイの vars の `MURMUR_THREADING: "source"`。件名は `POST /threads/:id/title`（`ThreadRetitled`）で人とエージェントが直す（スキル heddleway 0.32.0）。残り: Outlook の送信済みと共有メールボックスで `conversationId` が取れるかを実物で確かめる（0050 の未決 3）。AI を使うデプロイの挙動は変わらない（`conversationId`・`threadId` はシグナルに残るだけ）

**2026-11-23: LINE 公式アカウントを、受け口（業務システム）の原本から見回りで読む共有リストにした（`docs/adr/0049`、採用・実装）。** 0019 の受け口を業務システム（bm-next）に置き、Webhook の原本の保存・差分読みの `lineEvents`・送信の `sendLineMessage` を受け口の側に作った（bm-next の PR 563・564）。本体は 5 分ごとの見回りで、ゲートウェイの受け口のサービス（既定 `bm-next`、`MURMUR_BM_NEXT_SERVICE`）の GET の GraphQL だけで読む（`src/connectors/line/`）。公式アカウント 1 つ（受け口の組織 1 つ）= 共有リスト 1 つで、窓口は `oa:<組織 ID>`、読者は自分の接続で読めた人（0042 と同じ。60 分ごとに確かめ直す）。相手は LINE の userId、会話のアンカーは相手の userId か groupId。使うには、デプロイの設定 `MURMUR_SHARED_SERVICES` に `line`、読者それぞれがゲートウェイに業務システムの API キー（メッセージを読むスコープ付き）を登録し、エージェントから `POST /connections/line`（スキル heddleway 0.31.0）。残り（実物で確かめること）: 受け口の GET の GraphQL が通ること・GET の mutation が断られること、Webhook の疎通、`record_sent` と観測された送信が 1 つになること。グループの公式アカウントへのメンションを名指しにするのは、受け口がメンションを保存してから

**2026-11-25: 本人が「今やること」とトピックの経過をゲートウェイの画面で見られるようにした（`docs/adr/0051`、提案・実装）。** 使い始めた人から「会話の中の一覧は流れていく」「何をしているのか伝わりにくい」の声が出た。`/features/murmur` を今やること（担当・タスク・アテンション・返事待ち・割当待ち）にし、0048 の参加中のリストは `/features/murmur/lists` に移してタブで行き来する。`/features/murmur/threads/<ID>` がトピックの詳細（事実・関連づけたトピック・経過）。参照だけで、操作はエージェントに頼む。`Feature.userPage.render` は経路を受けて `{ title, body } | null` を返す形に広げた。残り: 0051 の採用の判断、操作を置くか、ソースへのリンク（Jira 以外）

**2026-11-19: 本人が「参加中のリスト」をゲートウェイの画面で見られるようにした（`docs/adr/0048`、提案・実装）。** チームに広げる前に、メンバーが自分の目線で入っているリストと増やし方を確かめる場所が要った（Teams のチャネルは自動で入り、Jira・共有メールボックスは自分でつながないと入らず、本人からは見えない）。ゲートウェイの機能に任意の `userPage` を足し、`/features/murmur` でサインインを確かめて `MurmurService.myLists` の材料を `src/http/my-lists.ts` で描く。出すのは本人がメンバーのリストだけ（取り込みの状態・最後の取り込み・担当とアテンション・割当待ちの件数・共有リストのメンバー）と、IdP ごとのまだない個人リスト、`MURMUR_SHARED_SERVICES` ごとの共有リストの入り方。上流は呼ばず、User も作らない。スキルは heddleway 0.30.0（つないだあとにこの画面を案内）。残り: 0048 の採用の判断、トピックの一覧を画面に出すか（使われ方を見て）

**2026-11-18（3）: API の詳細・一覧・操作も範囲で読むようにした（`docs/adr/0047`、採用・実装）。** 0046 のあと残った全件の読み込みは API の経路で、冷えた isolate に当たるたびに全件（あるデプロイで 1 回 1,400 行）を読み、操作は結果の詳細のためにもう 1 回読んでいた。詳細と操作は ID で決まるスレッド・結んだ先・結び候補とそれらのシグナル、送信の記録は 0046 の索引の引き方、一覧は見えるリストのスレッドの行だけ（シグナルを読まず、キーの索引 `thread_keys` から結び候補のキーを添える）。範囲の意味は `selectThreadScope`・`selectListScope`。全件を読むのは、未解決のアドレス（名寄せ）と作り直しだけになった。**デプロイの手順**: `npm run d1-migrate -- <名前>` → `npm run deploy -- <名前>` → 0006 の「0047:」より後ろの文をもう一度流す（キーの索引は消してから入れ直すので、何度流しても同じ）

**2026-11-18（2）: 取り込みを作業範囲で判断するようにした（`docs/adr/0046`、採用・実装）。** isolate の写し（下の項）は冷えた isolate に効かず、全件の読み込みはデータに比例して増え続ける。取り込みの判断のうち、重複・写しの置き先・アンカー・返事待ちは機械的に引けて、全件が要るように見えたのは「全部並べて探す」書き方のせい。AI に選ばせる直近の候補だけを窓（既定 30 日・200 本）で切り、窓の外の続きは新しいスレッドになることを受け入れる。索引は行のテーブル（`signal_keys`）にし、`threads` に `source_key`・`last_signal_at`・`named_pending` を足し、返事待ちを送り主のアドレスで引く `thread_named` を足した（マイグレーション 0004 が既存の行から埋める）。コアの関数は変えず、保存先が作業範囲（部分的な `Projections`）を返す。細部は 0046 の「実装の記録」。デプロイのあと本番で、作業範囲の D1 の読み方の不備（索引の OR が走査になる・WHERE 0 の文・窓が広すぎる）と、見回りが重なりの分を 1 件ずつ取り込みに回していたこと（Teams のチャネルは 24 時間重ねて読む）を直した。キューの仕事は 11/17 から CPU の上限（50 ms）で打ち切られていた（`exceededCpu`）。**デプロイの手順**: `npm run d1-migrate -- <名前>` → `npm run deploy -- <名前>` → 0004 の「0046:」より後ろの文（埋める文。何度流しても同じ）をもう一度流す（`npx wrangler d1 execute MURMUR_DB --remote --config deployments/<名前>.jsonc --file <その部分>`）。マイグレーションのあと、デプロイが切り替わるまでは古いコードが動き、その間に取り込んだシグナルに索引の行ができない（重なり読みで同じものが来ると二重に取り込む）ので、切り替わってから埋め直す。残り: 実データで rows_read を確かめる（0046 の進める順番の 4）、窓の設定をデプロイから変える口、`projection_meta.idx` の列を落とす

**2026-11-18: 投影とマスタを isolate の中に写して持ち、D1 の rows_read を減らした（`src/store/d1.ts`）。** UBS のデプロイで D1 の無料枠（1 日 500 万行の rows_read）の 79% の警告が来た。D1 のクエリの統計（GraphQL の `d1QueriesAdaptiveGroups`）では、rows_read の 98% が投影の全件の読み込み（`signals`・`threads` の select、1 日 4,400 回）とマスタの全件の読み込み（`master`、1 日 5,600 回）だった。`state()` と `directory()` は取り込みの 1 件ごと・API の 1 回ごとに呼ばれ、どちらも全件を読む。行数（データの増加）と呼ぶ回数（共有リストを足すと見回りの仕事が増える。Jira の差分は前回からの間隔に 5 分の重なりを足して読み直し、重複も 1 件ごとに全件を読んでいた）の掛け算で、11/14 の 79 万行から 11/17 の 422 万行に増えていた。直し: D1 のバインディングごとに isolate の中に写し（WeakMap）を持つ。投影は `projection_meta` の `last_seq`（1 行）だけ確かめ、写しより先に進んでいれば写しを返して `state()` が追記から追いつく（差分の保存は「土台 ≤ 保存済み < 新しい lastSeq」なので古い土台からでも正しい）。保存先が消えた・戻った、または 500 件より離れたら全件を読み直す。保存した投影（弾かれた保存も、イベントからの正しい fold なので）で写しを進める。マスタは `master_changes` の最大の id（1 行）を版にする（書き換えは必ず変更の記録を 1 行足す。seed のスクリプトは記録も消すので版が変わる）。写しは凍らせて（`src/store/freeze.ts` の deepFreeze）コピーせずに返す。呼び手は読むだけで（fold はコピーしてから畳む、マスタの書き換えは planMasterEdit がコピーしてから）、書き換えれば TypeError になる。メモリ実装も返す投影とマスタを凍らせ、テスト全体でこの約束を確かめている（`types.ts` に注記）。テストは `test/shell/isolate-cache.test.ts`（別の isolate が進めた分・マスタの書き換え・消された保存先に追いつく）。残り: デプロイしてから D1 の統計で減ったことを確かめる。`connector_sources` の全件の select（1 日 2,400 回・小さい）は残した。`master` の select は `ORDER BY kind, ord` に索引がなく 2 倍読む（写しで回数が減るので後回し）

**2026-11-17（3）: Google Chat のスペースを共有リストに、DM・グループを個人リストにした（`docs/adr/0045`、採用・実装）。** S0 の後半（`docs/research/2026-11-17-google-chat-space-tasks-s0.md`）で、委任でスペース・メンバー・メッセージが読め、Chat の `users/<ID>` がサインインの sub と同じで、送り手とメンバーに表示名とメールアドレスが入る（ドキュメントと違う）ことを確かめてから採用した。ゲートウェイにはサービス `chat`（カタログ）を足し、ノブシテックのデプロイ（nvt）で Chat アプリの構成を作った（インタラクティブ機能なし）。取り込みは 5 分ごとの見回り。使うには、デプロイの設定 `MURMUR_SHARED_SERVICES` に `google-chat`（スペース）、エージェントから `POST /connections/google-chat`・`/connections/google-chat-dm`（スキル heddleway 0.29.0・heddleway-google 0.16.0）。残り: 返信で `lastActiveTime` が動くか（DM の見回りが頼っている）、`@all`・外部のユーザー・グループのチャットの形、クォータは試用で見る。リアルタイム性を上げる（Workspace Events API と Pub/Sub）は 0045 の未決 2

**2026-11-17（2）: Google Chat の `docs/adr/0045` を案で書いた（実装はまだ）。** スペース（`SPACE`）は 0036 の形の共有リスト（スレッドを区切り、メンションで名指し、名指しのない依頼は割当待ちで `ThreadClaimed` を待つ）、DM・グループは 0044 の形の個人リスト 1 つ、取り込みは 0041 の見回り。最初はスペースのタスクを共有リストにすることを考えたが、公開の API では割り当てられた人の写し（`tasks.list` の `showAssigned=true`）しか読めず、割り当てのないタスクも他人のタスクも見えないので、入れないことにした（直樹。調べたことは `docs/research/2026-11-17-google-chat-space-tasks-s0.md`）。ユーザーの認証では Chat の `User` に名前とメールアドレスが入らない（相手の Contact はエージェントが作る。未決 1）。次: ゲートウェイに Google Chat のサービス `chat` を足し（デプロイでは Google Cloud で Chat API を有効にして Chat アプリを構成する）、S0 の後半（委任で読めるか、`users/<ID>` と sub が同じか、`createTime` の絞り込み、メンションの形、`lastActiveTime`）→ 採用して実装（スペース → DM・グループ → スキル）

**2026-11-17: Teams のチャット（1 対 1・グループ）を、本人の個人リストとして取り込むようにした（`docs/adr/0044`、採用・実装。PR novshi-tech/heddleway#76）。** S0（`docs/research/2026-11-17-teams-chats-s0.md`）で、委任で v1.0 の本人の全チャットの購読（`/users/{oid}/chats/getAllMessages`）が作れること、チャットの一覧の並びが正確なこと、メッセージを `lastModifiedDateTime` で絞れること、引用の返信が `messageReference` で引けることを確かめた。1 対 1 はアプリ（Jira Cloud など）の投稿が多いので、人のメンバーが本人だけの 1 対 1 は取り込まない。メンションの 4 分の 1 ほどに `tenantId` がないので、メンバー・チャットのテナントで補う（チャネルの正規化も補うようにした）。決定 3（グループはメンションだけ）を通すため、個人リストのリスト宛ての規則をグループの会話では外した（0044 の実装の記録）。使うには、デプロイを出し直して、エージェントから `POST /connections/teams-chat`（スキル heddleway 0.28.0）。残り: 通知そのものの `resource` の形とライフサイクルの通知、外部の人・ゲスト、人数の多いデプロイでの量と 429 は、試用で見る

**2026-11-16: 共有メールボックスを、メンバーの委任で見回りで読む共有リストにした（`docs/adr/0042`、採用・実装）。** 変更通知をあきらめ、委任の `Mail.Read.Shared` で 5 分ごとの見回りの delta だけで読む。実物の共有メールボックスで、委任の delta（受信トレイ・送信済み、deltaLink の続き）、In-Reply-To と `uniqueBody` が取れることを確かめた。委任の `User.Read` では箱のプロフィール（オブジェクト ID・エイリアス）は読めないので、スペースのキーは箱のアドレス。読者は「自分の委任で箱を読めた人」で、60 分ごとに確かめ直し、取り込みの委任の人が読めなくなれば読める読者に入れ替える。0024 の決定 4（アプリの権限・RBAC for Applications）は使わない。ゲートウェイのカタログの `graph` に一度 `Mail.Read.Shared` を足したが、リフレッシュで未同意のスコープを要求して全員の接続が切れるおそれがあるので戻した（共有の箱を読む許可は、管理者が Entra のアプリに足す）。使うにはデプロイの `MURMUR_SHARED_SERVICES` に `shared-mailbox` を足して出し直す。残りは 0042 の S0 の 3〜5 と未決

**2026-11-12（2）: To Do のタスクが 2 本のスレッドに分かれる原因が分かった（下の 2026-11-12 の項の続き）。** To Do のタスクには ID が 2 種類ある。本体のコネクタは `Prefer: IdType="ImmutableId"` を付けて読むので（`GRAPH_PREFER`）、写しの区切りは「変わらない ID」（70 文字ほど）。スタンドはヘッダーなしでタスクを作り、返ってきた長い ID（150 文字ほど）を `record_sent` の `sent_ref` に渡していた。実物の 47 件で、2 種類の ID は 1 件も一致しなかった。競合ではない（下の項のテストで否定済み）。直しはスキルの側: `heddleway-microsoft` の To Do の手順を、いつも `Prefer: IdType="ImmutableId"` を付けて呼ぶ形にし、`topic-index` の `record_sent` の説明に注意を足した（heddleway 0.25.2・heddleway-microsoft 0.14.3）。本体のコードは変えていない。ヘッダーを付けた POST が変わらない ID を返すことは実物で確かめた。すでに分かれた組は、記録のシグナルを写しのスレッドに移し、リンクを張り直して、空のスレッドを片付ける（下の項の手順）。Google Tasks の ID は 1 種類なので、この問題はない

**2026-11-12（2）: To Do のタスクが 2 本のスレッドに割れる件を調べた。競合は原因ではなかった。投影の保存の巻き戻りを直した。割れた原因は未確定（本番のデータで確かめる）。** 症状: スタンドがタスクを作って `POST /sent` で記録すると、同じデータソースに同じ件名のスレッドが 2 本できる（記録のスレッド = シグナルとリンクがあり `source: null`、写しのスレッド = `source`・`closedAtSource` があり、リンクなし）。2〜3 秒差で、どちらが先でも起きる。調べたこと: (1) 逐次（記録 → 写し、写し → 記録）を、メモリと D1（Miniflare）の両方で、To Do と Jira について確かめた。どちらも 1 本に収まる。(2) 2 つの操作がどちらも追記の前に状態を読み終えるように止めて（`test/shell/keyed-thread.test.ts` の `gateAppends`）、両方の順で追記させた。`events.append` は期待する lastSeq つきで、ぶつかった側が `run()` で読み直してやり直すので、やはり 1 本に収まる（D1 の追記の条件も効いている）。ジッター付きで 40 組を同時に走らせても割れなかった。(3) 本番の症状そのものが競合を否定している: スレッドを探す `threadOfSourceKey` は、まずシグナルのアンカー（threadKey）、次に sent_ref の索引、最後に写しの `sourceKey` の順に見る。記録のシグナルのキーが写しのキーと同じなら、割れたあとの写し（期限・完了）は記録のスレッドに入るはずだが、本番では記録のスレッドに `source` も `closedAtSource` も付かない。つまり**記録のシグナルのキー（`sent_ref` = `anchors.messageId`、`anchors.threadKey`）が、写しの `threadKey` と一致していない**（または別のデータソース）。コードは両方にキーを素通しするので（zod・D1 の往復も 152 文字の ID で確認）、記録に入った `sent_ref` が上流の ID と違う可能性が高い（POST の返事と delta の ID が同じことは確かめてあるが、スタンドが `/sent` に渡した値は確かめていない）。確かめ方: D1 で `SELECT id, json_extract(data,'$.dataSourceId'), json_extract(data,'$.sourceRef'), json_extract(data,'$.anchors.messageId'), json_extract(data,'$.anchors.threadKey') FROM signals WHERE json_extract(data,'$.recorded') IS NOT NULL`（記録のシグナル）と、写しのスレッドの `json_extract(data,'$.sourceKey')` を並べて、文字列とデータソースの一致を見る（`sourceRef` は `sent:<sent_ref>`）。**直したもの（本筋ではないが同じ書き込みの経路の欠陥）**: 投影の保存は、追記したあと（と読み取りの追いつき）に別々に着くので、古い版を持つ書き手の保存が遅れて着くと lastSeq が戻り、先に進んだ行が残ったまま同じイベントをもう一度畳む。スレッドを作るイベントなら `thread ... already exists` で投影が読めなくなる（`test/shell/projection-save.test.ts` で再現。直前のコードで両実装とも落ちる）。保存を単調にした: メモリは保存済みの lastSeq 以下の差分を捨て、D1 は同じ batch の中で保存済みの lastSeq を見て行と meta の upsert を条件つきにする（meta は最後に書く）。続けて、消した直後の空の保存先に古い土台（M>0）からの差分が着くと、差分の行だけで lastSeq が進み、残りのスレッドが作り直されない欠陥（D1 で再現。メモリは空への保存を丸ごと入れ替えていたので隠れていた）も直した: 差分は土台の lastSeq（`ProjectionChanges.baseSeq`）を持ち、「土台 ≤ 保存済みの lastSeq（meta がなければ 0）< 新しい lastSeq」のときだけ当てる（両実装で同じ。D1 は `INSERT … SELECT … FROM (VALUES …) WHERE 条件 ON CONFLICT DO UPDATE` で挿入にも条件を掛け、弾かれた差分は何も書かない）。作り直し（`rebuild()` と形が古い投影の `state()`）は、保存先を消さずにイベントを頭から畳んで丸ごと 1 回の保存（delete と insert が 1 batch）で入れ替える（`test/shell/projection-guard.test.ts`）。デプロイ中に古いコードのインスタンスが動いていても、新しい保存は古い保存を守り、古い保存が空の保存先に部分的な行を残す窓だけが（古いコードが動いている間は）残る。割れたペアの直し方（作り直しの移行は書かない。既存の操作だけで足りる）: 記録のスレッドを R、写しのスレッドを M とする。(1) `POST /signals/{R のシグナル}/move` で `{"thread_id": M}` へ移す（同じデータソースなら写しのスレッドにも移せる）。写しはその後も `sourceKey` で M に入るので、移したシグナルのキーが違っても問題ない。(2) R のリンク先ごとに `POST /threads/{M}/links` で結び直す（リンクはスレッドごとの辺でシグナルと一緒には動かない。経路は `manual` になるが、経路は表示にしか使っていない）。(3) R から `unlink` し、R を `dismiss` する（シグナルがなくなった空のスレッドが残る）。足りない操作の案（実装していない）: キーつきスレッドの併合（R のリンクとシグナルを M へ移して R を片付けるイベントだけの操作）。件数が増えるなら足す。スキル（`plugins/` は触っていない）は、API も挙動も変えていないので直す点はない

**2026-11-12: Google Workspace の組織のデプロイで、Gmail と Google Tasks を実物でつないだ。** Gmail の受信の取り込みと、Google Tasks の最初の読み込み（`userinfo` のアドレスを含む）は動いた。0041 の「実物で確かめること」の残りは確かめている途中。そこで見つけた直し: 個人リストに宛先なし（BCC だけ）で届いた受信に、本人へのリスト宛ての名指しが付いていなかった（`src/domain/turn.ts` の `listSignalsOf`。0038 の状態に注記）。新しく足した Cron は、デプロイから動き出すまで 10 分ほどかかった。空のデータベースへの最初の API の呼び出しが 2 つ重なると、片方が 500 になる（User の行を作る処理がぶつかる。呼び直せば通る。未修正）

**2026-11-11（7）: Gmail・Google Tasks の最終レビューの指摘を直した（`docs/adr/0041` の決定の範囲。ADR は変えていない。heddleway 0.25.1・heddleway-google 0.15.1）。** (D1) 1 通の失敗の扱いを分類にした（`gmail/failure.ts`）。飛ばすのはそのメッセージ固有の失敗（Gmail の 400・404・410 など、本体が断った取り込み）だけ。種類の分からない失敗は見回り 1 回に 1 回だけ数え（最後に数えた時刻を回数と一緒に持ち、4 分以内は数えない）、3 回で飛ばす。Gmail の 429・クォータの 403・5xx・ネットワーク、ゲートウェイの失敗、AI 判断（`LlmApiError` など）の不調は、どれだけ続いても数えず次の見回りで試し直す（障害が長くてもメールを失わない）。(D2) アドレスの一覧の読み取りを線形にし、ヘッダー値は先頭 16 KB だけ読む。(D3) 受信トレイ・送信済みの判定は、履歴のラベルか取ったメールの今のラベルのどちらかにあれば通す（取る前にアーカイブされたメールを失わない。除外は今のラベル。履歴のラベルが届いた時点のものかは実物で確かめる）。(D4) 本文中の「…と書きました：」を引用の見出しとして切らない（> の行がないときは、アドレスか時刻がある見出しだけ切る）。`htmlToText` は blockquote の中の行に「> 」を付け、HTML だけの返信も同じ規則で引用を落とす。(D5) To Do のつなぎ直しで `gtasks` の状態を書いていたのを外した。(D6) setup が、つないでから 60 秒を超えて位置を読んだときは、つないだ時刻から拾い直す。そのほか、使わない読み取りの口（Gmail のラベル、Google Tasks のタスク 1 つの取得）を許可リストから外し、出荷されなかった拾い直しの状態の形の扱いを外し、スキルの細部（Message-ID の探し方、Google Tasks の確認の規則、topic-index の言い回し）を直した。ADR 0041 には、ラベルの口と「アーカイブ済みのメールは取らない」の記述が残っている（直す）

**2026-11-11（6）: Gmail・Google Tasks のスキルとプラグインを `docs/adr/0041` の決定 5 に沿って更新した（heddleway 0.25.0・heddleway-google 0.15.0）。** `heddleway-google` に新しいスキル `google-tasks`（サービス `tasks`。リスト・タスクの一覧・作成・更新・完了・再開・削除・移動、一覧のページングの `tasks_all.py`）を足し、`gmail` のスキルに送ったメールの Message-ID の取り方（`messages.get?format=metadata&metadataHeaders=Message-ID`。`record_sent` の `sent_ref`）を足した。`topic-index` は、Gmail・Google Tasks をつなぐ節を足し、「To Do のタスクで追う」を To Do / Google Tasks のどちらでも同じ流れに書き直した（初めてつないだときは、組織のコネクタの `list_credentials` にあるサービスだけを案内する）。README・`docs/stand/connect.md`・マーケットプレイスの説明も合わせた。残り: (1) Google Workspace のデプロイでの実物の確認（上の「実物の Gmail で確かめること」と、0041 の「進める順番」の 5。Google Tasks のスキルの `due`・完了・`showHidden` の挙動も実物で）、(2) デプロイの手順: ゲートウェイの Google Cloud のプロジェクトで Gmail API と Google Tasks API を有効にする → `tasks` のサービスの OAuth の同意のスコープ（`tasks` と `userinfo.email`）を足す → 利用者がゲートウェイで Gmail と Google Tasks をつなぐ（以前の Google Tasks の接続は `userinfo.email` が足りないのでつなぎ直し）→ そのあと、エージェントからトピック索引でつなぐ（`POST /connections/gmail`・`/connections/google-tasks`）→ プラグインを上げる

**2026-11-11（5）: Gmail のコネクタのレビュー指摘を直した（`docs/adr/0041` の決定 2 の範囲。ADR は変えていない）。**
- 本文の変換（`gmail/body.ts`）は 1 回で前から読む形にした（閉じていないコメント・script・`<` を並べた 400 KB の入力で 50 秒かかっていた。いまは数 ms）。本文の部分は先頭の 256 KB（plain も HTML も）で切り、`<title>` は捨て、属性値の引用符の中の `>` でタグを終わらせない。正規化後の本文は 10 万文字で切る。同じ階層に並んだ text/plain（Apple Mail がインライン画像の前後で分ける）は順に改行でつなぐ。壊れた base64 の符号化された語は元のまま残し、閉じていない `<` `"` `(` はアドレスの一覧の残りを飲み込まない。
- 本人のアイデンティティにするのはメールボックス自身のアドレス（profile）だけにした。sendAs の別名（グループや外部の共有のアドレス）は本人の Contact に付けない（共有のアドレスのメールが本人の送信になり、2 人目がつなげなくなっていた）。別名はあとから Contact の API で付ける。sendAs は主の表示名にだけ使う。
- ゲートウェイの接続を消して足し直して資格情報の ID が変わっても、同じ本人・同じ種類・同じ主のアドレスのメールボックスとして付け替えてつなぎ直す（`connectMailbox`。Outlook も同じ。Outlook はつなぎ直しのとき、フォルダの位置とつないだ時刻を残すようにもなった）。つなぎ直しの呼び出しが setup の前にもう一度来ても、残した位置とつないだ時刻を捨てない。
- 位置が切れたときの拾い直しは、(1) ID を全部集めて（最大 2,000 通。超えたら新しい方だけにして `gmail_recovery_truncated` を記録）、(2) 古い方から 50 通ずつ取り込む 2 段にした（取り込んだ順がスレッドの順なので、新しい順に取り込むと逆になっていた）。集めた ID は源の状態（`recovery.ids`）に残し、取り込んだものから外す。残した検索の pageToken が 4xx になったら、集めた ID を捨てて最初から読み直す。終えたときの `lastSyncAt` は拾い直しを始めた時刻にした。
- 1 回の見回りの取得は 50 通まで。取り込みの途中でも、履歴のレコードの切れ目で 10 通ごとに位置を書く。取り込めない 1 通（4xx・本体が断った）は ID だけ記録して飛ばし、上限・5xx は同じ ID が 3 回続けて失敗するまで止めて試し直す（失敗の回数は `gmail.blocked`）。
- 取り込むのは、取ったメールのラベルに INBOX か SENT があるものだけ（Outlook の inbox・sentitems と同じ。フィルタでアーカイブされたものは飛ばす）。
- `stripQuoted` の Gmail の見出し（`On … wrote:`、日本語の日時の見出し。日本語は `<` での折り返しも）は、下が引用（`>`）の行だけ（または `>` が 1 つもない）ときだけ切る。引用の間に答えを書いたインライン返信は、`>` の行だけを落として答えを残す。Outlook の見出しの規則は変えていない。

実物の Gmail で確かめること:
- 下書きを送信したとき（web の画面と API の両方）、`messagesAdded` のレコードに新しいメッセージ ID が `SENT` つきで出るか。
- スパムから戻したメールが、`messageAdded` だけを読んでいて拾えるか（`labelAdded` を読む必要があるか）。
- `history.list` が返すメッセージのラベルは、追加された時点のものか、いまのものか。
- `messages.list` の pageToken が、見回りをまたいで（5 分後でも）使えるか。何分・何時間で 4xx になるか。
- POP や Gmailify で取り込んだ古い `internalDate` のメールが、`after:` の窓の外になって拾い直しで落ちないか。
- 大きな text/plain の部分が、`body.data` なしで `attachmentId` だけで返ってくることがあるか（あれば本文が空になる）。

**2026-11-11（4）: 読める口のパスのすり抜けを塞ぎ、Gmail・Google Tasks のレビュー指摘を直した（全コネクタに効く）。** 読める口の照合（`inScope`）は生の文字列を見ていたが、ゲートウェイの中核が送るのは WHATWG で正規化したパスで、`\`・`..`・`%2e%2e`・`#` で口の外へ出られた。照合と送るパスを 1 つの関数 `scopeTarget`（`src/ports/gateway.ts`）に寄せ、パスの `\`・全体の `#`・`.` と `..` の区間・符号化された `.` `/` `\`（`%2e %2f %5c`）・正規化でパスが変わるものを断り、正規表現は正規化後のパスに当てる。`src/feature-port.ts` は `scopeTarget` が返した URL だけを送り、`X-HTTP-Method-Override` 系のヘッダーは落とす。**ID は `encodeURIComponent` で符号化して組み立てる前提で、`/` を含む ID（`%2F`）と `..` の ID は断る**（Graph・Teams・Jira・Google の実際の ID は通ることをテストで確認）。そのほか Google Tasks の cursor は読み始めの 1 分前で頭打ちにし（読んでいる間の更新を取りこぼさない）、読みかけは問い合わせ（mode と updatedMin）つきで残し、つないだ直後の取り込みの二重読みをなくした。Gmail・Google Tasks の見回りは、書くたびに今の状態を読み直して見回りの項目だけ重ね、外された・つなぎ直されたら書かずに止まる（Outlook・To Do・Jira・Teams の同期は同じ形のまま。次の作業）。Google のエラーは構造（429・403 の reason）で分類し、API が有効でないものは broken（同意の問題と書かない）にする

**2026-11-11（3）: Gmail のコネクタを `docs/adr/0041` に沿って実装した。** 経路 `gmail`（チャネル `email`）、`POST /api/connections/gmail`（Outlook と同じ流れと状態。本文は `{credential_id?}`）、`GET /api/connections` の `kind: 'gmail'`。メールボックスのアドレスは `profile`、別名は `settings/sendAs`（主か確認済みのもの）で、Outlook と同じ `connectMailbox` に渡す（別の人のアドレスなら `conflict`）。5 分ごとの見回り（maintain）で `history.list`（`messageAdded`）の差分を読み、増えたメールを `messages.get` で取る。つないだ直後は `profile.historyId` を位置にするだけで過去のメールは取らない。位置は取り込みの状態の JSON（`SourceState.gmail`。マイグレーションなし）。位置は処理し終えた履歴のレコードまでしか進めない（1 回の上限は 200 通。超えたら最後に処理し終えたレコードの id で止めて次の見回りが続ける）。位置が切れたら（404）、`profile.historyId` を先に読んで残し、最後に読めた時刻の 10 分前から `messages.list` の検索で拾い直し、読み切ってから新しい位置に移る（1 回に 2 ページ。続きは検索の pageToken を残す）。重なって取ったメールは `sourceRef` の重複排除で 1 通になる。`stripQuoted` は共有の `connectors/strip-quoted.ts` に移し、Gmail の見出し（折り返し・日本語）を足した。残り: スキル（topic-index の書き直し・Google Tasks と Gmail のスキル。Gmail で送ったあとの `record_sent` の `sent_ref` は、送ったメッセージのヘッダーの Message-ID）、Google Workspace の組織のデプロイでの実物の確認（履歴が startHistoryId を含めて返すか、ヘッダー値が復号済みか、本文の文字コード、Workers の `TextDecoder` が ISO-2022-JP・Shift_JIS を読めるか、下書きの送信が `messageAdded` に出るか）

**2026-11-11（2）: Google Tasks のコネクタを `docs/adr/0041` に沿って実装した。** 経路 `google-tasks`（チャネルは To Do と同じ `todo`）、`POST /api/connections/google-tasks`（To Do と同じ流れと状態）、`GET /api/connections` の `kind: 'google-tasks'`。5 分ごとの見回り（maintain）で `updatedMin` の差分を読み（`MURMUR_TASKS_POLL_MINUTES` で間隔を延ばせる）、つないだ直後はリストを全部読む。位置は取り込みの状態（`connector_sources` の JSON。マイグレーションなし）。ゲートウェイのカタログの `tasks` は `www.googleapis.com` を向き、スコープに `userinfo.email` を足した（アカウントのアドレスを `oauth2/v3/userinfo` で知るため。**デプロイ済みの Google Tasks の接続はスコープが足りないので、つなぎ直しが要る**）。残り: Gmail のコネクタ、スキル（topic-index の書き直しと Google Tasks のスキル）、実物での確認（0041 の「進める順番」の 4・5）。既知の制約: 一覧の `pageToken` が見回りの間に期限切れになると、20 ページを超える一覧（1 回の見回りで読み切れない一覧）は見回りのたびに最初からやり直しになる。実際の API で確かめる

**2026-11-11: Gmail と Google Tasks のコネクタの `docs/adr/0041` を採用した（実装中）。** Google の取り込みは 5 分ごとの見回りから始め、Pub/Sub は使わない（決定 1。未決 1 で後から足せる）。Gmail は履歴（`history.list`）の差分、Google Tasks は `updatedMin` の差分。ゲートウェイには Google Tasks のサービスと、読める口を足す。0041 の「進める順番」で実装する。見回り 1 回につきマスタの読み込みを 1 回にすることと、Tasks の見回りの間隔を別に決められるようにすることも入れる。0039 の未決 3（Google Tasks は次）の続き

**2026-11-08（3）: 表の言葉を整理する `docs/adr/0040` を採用し、スキル・画面に反映した。** 表ではトピック索引を「トピック索引」と呼び、スキルは `heddleway:topic-index`（`plugins/heddleway/skills/topic-index/`、heddleway 0.22.0）。索引の 1 項目（スレッド）は「トピック」、自分の番のトピックが「タスク」、To Do のものは「To Do のタスク」。名指しは「アテンション」、スタンドは「エージェント」、読者は「メンバー」、シグナルは「メッセージ」、仕分け待ちは「割当待ち」、開き直しは「再開」。API・イベント・コードの名前は変えていない。残り: 同意の画面の文面を直樹に見てもらう（0040 の未決 1）

**2026-11-08（2）: 0039 を実装した（To Do まで。Google Tasks はまだ）。** 個人のメモのデータソースと本人が付ける属性をなくし、メモは `ThreadNoted`（個人リストのスレッドだけ）にした。タスクのサービス（チャネル `todo`）は個人リストで状態を持つソース。To Do のコネクタ（経路 `graph-todo`、`POST /api/connections/todo`）を足した。To Do のリストはいくつでもつなげる（フラグを付けたメールのリストも）。スキルは heddleway 0.21.1・heddleway-microsoft 0.14.0。**デプロイの順番**（0039 の実装の記録）: (1) テナントの管理者が `Tasks.ReadWrite` に管理者の同意を付ける（付けないと、トークンの更新で全員の graph の接続が止まり、Outlook の取り込みも止まる）→ (2) トピック索引への書き込みを止める → (3) D1 のマイグレーション 0003（`npm run d1-migrate -- <名前>`。個人のメモと属性のデータを消し、投影を消す。当て直してよい）→ (4) コードを出す → (5) プラグインを上げる。2026-11-08 に ubs で 0003 を当ててデプロイし、To Do の実物で通した（作成・期限・完了・削除が通知で写る。期限は UTC を丸める。記録は 0039 の実装の記録）。残りはフラグを付けたメールのリストで、完了がメールのフラグに反映されるかだけ。決定と違えたところ・残りは 0039 の実装の記録

**2026-11-08: 個人のメモをやめる `docs/adr/0039` を採用した（実装はまだ）。** リストは個人リスト（読者が本人 1 人）と共有リストの 2 つだけにし、件の置き場は組織のアカウントのタスク（To Do・Google Tasks）を個人リストの状態を持つソースとして写す。経過の記録（メモ）は判断の台帳として、個人リストのスレッドにだけ書く（Outlook のスレッドにも直接書ける）。本人が付ける属性はなくし、`due` は写しにする。移行は考えなくてよい（直樹）。メモはトピック索引が正の「スレッドへの操作」の 1 つで、中身を持つので個人リストのスレッドにだけ書ける。想定する使い方は、共有の Jira の課題を個人のタスクと結んで進めること。0014・0026・0031・0038 に注記し、`CLAUDE.md` に反映した（`docs/PLAN.md` は完了した計画なので直さない）。次は実装（イベント `ThreadNoted` と、To Do か Google Tasks のコネクタ。どちらからかは未決 3）。未決は 0039 の末尾

**2026-11-06（2）: 0038 を採用し、実装した。** API の `ball`・`turn` は `assignee`・`attention`・`myTurn`・`triage`・`awaiting` に変わった（スキルは heddleway 0.19.0。デプロイとプラグインの更新をそろえる）。投影は最初の読みでイベントから作り直される。AI は区切りと件名だけ。窓口宛ての通知が読者全員の自分の番に出るので、名指しの煩雑さを試用で見る（0038 の実装の記録）

**2026-11-06: 誰の番のモデルを見直し、`docs/adr/0038` を案で書いた（実装はまだ）。** Jira の共有リストで、担当者でも起票者でもない読者の「自分の番」に課題が出た件（担当者が読者でなく Contact もない、起票のシグナルを AI が「求めている」と判断、`resolveBall` が送り主で側を決めて `us`、「読者が 1 人」でその読者へ）から、ボール・どちら側か・読者が 1 人をやめ、「担当」（ソースの担当者か claim。データソースの種類で出所を 1 つ）と「名指し」（宛先から溜まり、明示的な操作だけで外れる。読者でないアドレスの分は読者が代わりに外せる）の 2 軸にする案。再現テスト `test/domain/turn-shared-jira.test.ts` は 0038 の実装で新しい形に書き直し、通っている。未決は 0038 の末尾

**2026-11-05: 0023 で保留した総称を決めた（ゲートウェイの `docs/adr/0006`。Heddleway、説明の言葉は「チームのゲートウェイ」）。** トピック索引は Heddleway の機能の名前として残す（経路・`identity:murmur`・`topic-index/` は変えない）。リポジトリは novshi-tech/heddleway に改名済み。プラグインは `api-gateway*` → `heddleway*` で、使っている人は入れ直す。スタンド用の `murmur` スキルは共通のプラグイン `heddleway`（0.18.0）に移した（`heddleway-murmur:murmur` という名前がトピック索引を外のサービスのように見せるため。`heddleway-murmur` は配る前になくした）。各デプロイの Worker の名前とドメインは変えない

**2026-11-04（夜）: 次の段階の前の課題 2（ゲートウェイとトピック索引の統合）を議論し、`docs/adr/0023` を書き直して採用した（`0023-murmur-as-gateway-feature.md`。総称の単語は保留）。** 前の構想（リポジトリだけまとめて Worker は分ける）をやめ、トピック索引をゲートウェイの機能にして 1 つの Worker・1 つのデプロイにする案。実装はまだ。
- 直樹の動機: トピック索引は利用者に存在が分かりにくく、実態は「スタンドのために構造化されたタスクの記憶」。黒子の意図どおりなら、記憶のように有効・無効にできる機能の 1 つであるほうが自然。「いまやるべきことは？」にスタンドが裏でトピック索引を読んで答える世界を目指す
- 前に 2 回見送った理由（ゲートウェイの性格、単独で使う、Webhook の密結合、運用の違い）を表で見直した。前回から変わった前提: ゲートウェイの 0004（デプロイ = 組織）と 0020（トピック索引はゲートウェイと 1 対 1）で境界が一致し、0026 でゲートウェイのないトピック索引もなくなった
- 案の柱: 有効化は 2 段（管理者が D1・キューを足す／本人が画面で有効にする＝ 0024 の同意の代わり）、コードの境界はモジュールと中核の狭い口（読み取りだけを通す。今より強い保証）、消える配線（トピック索引向けの identity・Service Binding・CIMD・`TOKEN_KEY`・murmur-deployments）、リポジトリも 1 つで PR に寄せる
- 正直に書いた弱み: 同じ Worker なので、トピック索引の依存がゲートウェイの鍵と同じプロセスで動く（Worker を分ける代案 B が本当に強いところ）。プロトタイプの変更で本番のゲートウェイのデプロイが落ちうる
- 秘密の隔離は、直樹の提案で決定 7（vertical slice）を足した: スライスは互いの実装を import しない、env は入口だけが持ってスライスごとに分ける（`cloudflare:workers` の `env` は入口のほかで禁止）、秘密ではなく能力（関数）を渡す、トピック索引は実行時の依存を足さない（`@anthropic-ai/sdk`・`hono` は置き換え、`drizzle-orm` は未決）、バンドルを許可リストで検査（Workers は eval を許さないので静的に確かめられる）。残るのはゲートウェイがもともと持つ依存の乗っ取りで、まとめても増えない。足りなければ鍵を持つ部分だけを小さな Worker に分ける
- 続けて決めた: MCP のツールは足さない（決定 5。スキルと REST、`issue_token` の短命トークン）。名前は総称を新しく付けてトピック索引は機能名に残す、「gateway」は残す（未決 3）。UBS のドメイン `gateway.urban-b.com` は変えない（一般社員に Claude を展開する予定なので、配ったコネクタの URL を動かさない。直樹）
- **同じ日に採用した**（単語は保留）。0003・0020・0021・0024・0029 の状態に「0023 で改める」の注記、CLAUDE.md に方向を 1 行足した（配線の説明は実装まで今のまま）。採用したら直すものの本文の書き換えは実装のときに
- **段取り 1（リポジトリをまとめる）をやった**（直樹の判断で統合を Teams より先に）: murmur#22 で docs を main に入れ、その main を api-gateway-mcp の `topic-index/` に `git subtree add` で取り込んだ（履歴つき。ブランチ `claude/gifted-mccarthy-3ab6w1`）。`topic-index/` は別のパッケージで npm に移した（`package-lock.json`。コマンドは `npm run scenario verify all -- --ai replay` のように、フラグの前に `--`）。ルートの CI に murmur のジョブ、ルートの vitest から `topic-index/` を外した。ゲートウェイ側に ADR 0005（トピック索引を機能として持つ。本体は 0023）。確認: murmur 308 件緑・4 シナリオ（replay・d1 も）一致・ドライランのバンドルは gzip 376 KiB、ゲートウェイ 132 件緑
  - これからの作業場所は api-gateway-mcp の `topic-index/`。novshi-tech/murmur は、PR が main に入ったら archive する（直樹）。murmur-deployments は段取り 4 まで今のまま（`murmur/deployments/` に clone する）
- **段取り 2（中核の口と依存の削減）もやった**（同じブランチ、api-gateway-mcp#39 に積んだ）。詳細は 0023 の「実装の記録」。要点: `src/ports/gateway.ts` の口、今の実装は `connectors/gateway/remote.ts`、読める口の許可リストを口が強制（メールの送信・起票は通らない）、`@anthropic-ai/sdk`・`hono` を外して実行時の依存は `zod`・`drizzle-orm` だけ（バンドル gzip 214 KiB）、境界のテスト。320 件緑、4 シナリオは replay・d1 も一致
  - 挙動の変更 1 つ: 同意は有効で接続がゲートウェイで「つなぎ直し」を要るときは 409（前はトピック索引の同意を取り直させていた）
  - Graph の GET は `/v1.0/me` の下を広めに許した（delta の続きのリンクの形を固定しないため）。UBS に出したら、通知 → delta が通るかを見る
- api-gateway-mcp#39 で段取り 1・2 を main に入れた（merge コミットで履歴を残した）
- **段取り 3（1 つの Worker）をやった**（ブランチ `claude/gifted-mccarthy-3ab6w1` を main から切り直した。詳細は 0023 の「実装の記録」と、ゲートウェイの 0005 の「段取り 3 の形」）
  - ゲートウェイの中核には汎用の機能の口（`src/features.ts`）だけ。トピック索引を登録するのは入口（`src/topic-index-feature.ts`）だけ。トピック索引の口の実装は `src/feature-port.ts`（トークンは中核の中だけ、読める口は入口で固定）
  - スタンドから見た API は変えなかった（`identity:murmur` と `/api/murmur/...`。中継が同じ Worker のトピック索引に渡す）。スキルは文言だけ（`api-gateway-murmur` 0.1.7）
  - 同意はゲートウェイの `/features/murmur/consent`、無効化はホームから。サインインの戻り先（`next`）を足した
  - トピック索引が有効になるのは `MURMUR_DB` と `ANTHROPIC_API_KEY` があるデプロイだけ。無効なら今と同じ（既存のテストはそのまま通る）。有効のときの結合テストは `test/topic-index-feature.test.ts`（12 件）
  - ゲートウェイ 144 件・murmur 323 件緑。Worker のバンドルは gzip 468 KiB → 681 KiB
- api-gateway-mcp#40 で段取り 3 を main に入れた
- **段取り 4 の準備**（2026-11-05）: api-gateway-mcp#41（通知先が変わったサブスクリプションと Jira の Webhook を作り直す。同意がなければ取り込みは broken）、api-gateway-deployments#4（UBS のゲートウェイでトピック索引を有効にする設定。今の D1 `murmur` とキュー `murmur-sync` をそのまま使う、`SERVICES` の `murmur` と Service Binding を外す）
  - UBS を移す手順（直樹と合わせてから出す）:
    1. #41 を main に入れる
    2. 別の Worker のトピック索引のキューの consumer を外す（`npx wrangler queues consumer remove murmur-sync murmur`）。キューの consumer は 1 つだけなので、先に外さないとゲートウェイの出し直しが落ちる。外したあと見回りの仕事はキューに溜まり、ゲートウェイが拾う
    3. ゲートウェイの ubs にシークレット: `ANTHROPIC_API_KEY`（今のトピック索引と同じ鍵。値は Cloudflare から読み出せないので直樹が入れる）、`MURMUR_WEBHOOK_SECRET`（新しく作る）、`MURMUR_TIMELINE_TOKEN`（管理画面を使うなら）
    4. deployments#4 を main に入れ、api-gateway-mcp の main でゲートウェイの ubs を出し直す（`npm run deploy -- ubs`。D1 のマイグレーションは当て済みなので要らない）
    5. 確かめる: スタンドから `GET /api/murmur/me`・`GET /api/murmur/threads` が 200
    6. 直樹がスタンドから Outlook と Jira をつなぎ直す（`POST /connections/outlook`・`/connections/jira`）→ ゲートウェイの「トピック索引を有効にしますか?」→ 有効にする。データソースは setup に戻り、Graph のサブスクリプションは `https://gateway.urban-b.com/murmur/webhooks/graph` で作り直され、Jira の Webhook も登録し直される。古いサブスクリプションは見回りが消す
    7. 別の Worker のトピック索引を消す（`npx wrangler delete murmur`）。そのあと murmur-deployments を archive、コードの単独の Worker（`topic-index/src/index.ts`・`connectors/gateway/`・JWKS の検証）を消す
  - 同意を有効にするまで（6 の前）は、既存のデータソースは見回りで broken（「トピック索引がゲートウェイで有効になっていない」）になる。取り込みはその間止まるが、つなぎ直すと setup から戻る。broken からの戻りは delta の位置（Outlook）と取り込みの位置（Jira）を引き継ぐので、止まっていた間の分も拾う（delta の位置が古すぎて 410 になれば取り直し）。間を空けないよう 4〜6 は続けてやる
- **2026-11-05: UBS を移した（段取り 4 の 1〜7 は済み）。** 古い Worker からキューの consumer を外し、deployments#4 を入れてゲートウェイの ubs を出し直した（バージョン `0ca374e5-18dc-4f66-a809-02e5a572ded8`。D1 のマイグレーションは当て済み）。直樹がゲートウェイの画面でトピック索引を有効にし、古い Worker `murmur` を消した
  - 確かめた: スタンドの道（`identity:murmur` → `/api/murmur/...`）で `/me`・`/threads`・`/connections` が 200（前の D1 のスレッドがそのまま見える）。Graph のサブスクリプションは `https://gateway.urban-b.com/murmur/webhooks/graph` で作り直され（古いものは見回りが消した）、Jira の Webhook も登録し直された（URL のハッシュを記録）。直樹のテストメールが新しい受け口から入り、スレッド「お打ち合わせの件（明日13:00の確認）」ができて誰の番は本人
  - シークレット: `ANTHROPIC_API_KEY`（直樹）、`MURMUR_WEBHOOK_SECRET`・`MURMUR_TIMELINE_TOKEN`（新しく作った。管理画面は `https://gateway.urban-b.com/murmur/admin?token=…`、値は直樹に渡した）
  - **片付けた**（同じ日、PR）: 単独の Worker のコード（`src/index.ts`・`connectors/gateway/`・JWKS の検証・`SecretBox`・同意のトークンのストア・CIMD のメタデータの経路・`wrangler.example.jsonc`・`tools/wrangler.mjs`・deploy 系のスクリプト）を消した。`Connections` のテストは口の偽物（`FakeGatewayPort`）にした。seed はゲートウェイのデプロイの `MURMUR_DB` に流す。CLAUDE.md・`docs/stand/connect.md`・README・ADR の状態を今の形に直した。`gateway_grants` のテーブルは残してある
  - 残り: murmur-deployments と novshi-tech/murmur を archive（直樹）
  - api-gateway-mcp#42 で片付けを main に入れた
- **課題 1（Teams）: `docs/adr/0036`（案）を書いた**（2026-11-05）。チャネル 1 つ = 共有リスト、読者はチャネルのメンバーのうちトピック索引の User（見回りでメンバーの一覧から写す。oid がゲートウェイの User ID に入っているので対応が取れる）、経路はつないだ人の委任（アプリの権限は保護された API で重い。0024 の「個人の資格情報は読者 1 人」を、読者をソースのメンバーから写すときに限って改める）、区切りは投稿と返信を `threadTs` で構造で 1 本、誰の番はメンションを宛先にし、なければ仕分け待ち → `ThreadClaimed`、チャネル `teams` を足す。チャットは入れない
- **`docs/adr/0037`（採用、2026-11-05）: 共有リストはスペース単位で作り、読者はソースから写す。** 「共有リストを誰が作ってよいか」の議論から（ソースの所有者は UI で見つけにくく、Slack・Jira と形がそろわない）
  - スペース（Teams・Slack のチャネル、Jira のプロジェクト）に 1 つ。読者はソースの読める人のうち、本人が名乗って対応が付いた User（Teams は Entra の oid、Jira・Slack は本人の接続の `myself`）。メールアドレスで推測しない
  - 経路は作った人の委任（0024 の「個人の資格情報は読者 1 人」を改めた）。作れるのはそのスペースを読める人なら誰でも、管理者がデプロイの設定でサービスを許す（既定は許さない）。作ったらスタンドがスペースに知らせる。外せるのは作った人と管理者。ミュートは最初は入れない
  - Jira はプロジェクトの共有リストに置き換える（0034 の個人リストをやめる。セキュリティレベル付きの課題は入れない）。直樹の Jira の個人リストは、共有リストができたら消す（直樹の了承済み）
  - 0036（Teams）は 0037 に合わせて縮めた（案のまま。S0 待ち）。0024・0033・0034・0035 の状態に注記
  - **S0 を回した**（UBS、Teams は UBS全社 の 94_電話対応、Jira は スポット作業 SPW。`docs/research/2026-11-05-teams-jira-s0.md`）。Teams: メンバーの一覧は `ChannelMember.Read.All` が要る（403）、delta は返信を含まず、返信で投稿の更新時刻も動かないので、投稿の一覧（`$expand=replies`）を新しい順に重なり 1 日で走査する形にした（0036 の決定 6）。委任で変更通知が作れて期限 3 日。メンションは個人の Entra の oid。Jira: 閲覧できる人の一覧が読める（人 7・アプリ 15）、セキュリティレベルは 0 件
  - **0037 の土台を実装した**（同じ日。0037 の「実装の記録」）: `shared`（スペースの鍵・作った人）、`src/domain/shared.ts`（作る・読者を写す・入れ替え・外せる人）、口の `isAdmin`、`MURMUR_SHARED_SERVICES`。外す操作は作った人と管理者
- **障害と直し（2026-11-05）**: 段取り 3 で出したあと、Jira の取り込みが 00:41 から止まっていた。ゲートウェイの口が読める口の許可リストをクエリ込みで照合し、Jira の `…/search/jql?jql=…` などが断られていた（Graph は許可リストがクエリを許す書き方で無事）。照合をパスだけにした（api-gateway-mcp#44）。直樹の了承で UBS に出し直し（バージョン `9ddfd1db-08d5-443d-9569-b431c3779dd3`）、02:25 に Jira の同期が戻った（止まる前の位置から取り直し）
- **Jira をプロジェクトの共有リストに置き換えた**（同じ日、PR。0037 の「実装の記録」）。範囲 `project = KEY AND level IS EMPTY`、Webhook はプロジェクトで絞る、つなぐときに `project`（なければ一覧）、既にあればその場で読者を写す、止まっていればその人の委任でつなぎ直す、見回りで 60 分ごとに読者を同期、つないだ人が閲覧できなくなれば broken。個人リストを作る経路と `PATCH /connections/{id}` をやめた。スキル 0.1.8
  - **UBS に出して、SPW をつないだ**（api-gateway-mcp#45・api-gateway-deployments#5、ゲートウェイのバージョン `7e360a4b-96da-4066-89df-f733922d69b4`、`MURMUR_SHARED_SERVICES=jira`）。直樹の権限で「スポット作業（Jira）」（`ds_423931eacf1448b08e6f`、作った人は直樹）を作り、setup で読者の同期（02:32）と Webhook の登録（ID 7、プロジェクトで絞る）が通って ok。直樹の Jira の個人リスト（`ds_0ffe435ee180420aa54d`）は外した（disconnected、Webhook も消えた。スレッドは残る）。SPW のメンバーには直樹から伝える
  - 今の読者は直樹だけ。ほかのメンバーは、自分の Jira をゲートウェイにつなぎ、トピック索引を有効にして、自分のスタンドから `POST /connections/jira`（`project: SPW`）を 1 回呼ぶと名乗りが付いて読者になる（スキルの「Jira をつなぐ」のとおり。`created: false` が返る）。同意した人のアカウントをトピック索引が自分で読みに行く形（名乗りの自動化）は、困ったら考える
  - **Teams のコネクタを実装した**（同じ日、PR。0036 を採用し、「実装の記録」に書いた）。ゲートウェイの `graph` の接続に `ChannelMember.Read.All` を足して直樹がつなぎ直した（ゲートウェイの接続の画面に「つなぎ直す」を足した。消して足し直すと接続の ID が変わり、トピック索引のデータソースが壊れる）。`POST /connections/teams`（`team`・`channel`）、走査・サブスクリプション・読者の同期、チームの中のメンションは読者の番（`by: 'addressed'`）。スキル 0.1.9。347 件緑
  - **UBS に出して、94_電話対応をつないだ**（api-gateway-mcp#47・api-gateway-deployments#6、ゲートウェイのバージョン `cd2048a4-0c1e-4438-bf68-9e63c07d478a`、`MURMUR_SHARED_SERVICES=jira,teams`）。直樹の権限で「UBS全社 / 94_電話対応（Teams）」（`ds_9e4d4a13fb04417a95ea`、リスト `l_bb9f31ea1331482494b4`）を作り、setup で読者の同期・サブスクリプション（期限 11/8、見回りで延長）・最初の走査が通って ok（03:46）
  - 今の読者は直樹だけ。ほかのメンバーはトピック索引の User がまだない（トピック索引の API を一度も呼んでいない）ので読者にならない。各自がゲートウェイにサインインしてスタンドからトピック索引を使えば、次の読者の同期（60 分ごと）で読者になる（名乗りは要らない）。社員への説明は直樹が口頭でする。チャネルへの「追い始めた」の投稿はしない（直樹）
  - 次: 試用（0016 の段階 5）。チャネルの投稿・返信がスレッドになり、メンションが読者の番になるか、メンションなしの依頼が仕分け待ち → `claim` で回るかを見る
  - 次: Teams（0036）。ゲートウェイの `graph` に `ChannelMember.Read.All` を足すか（全デプロイに効き、管理者の同意と利用者のつなぎ直しが要る）を直樹と決めてから
  - 本筋の外: 直樹の箱に murmur-dev 宛ての Outlook のサブスクリプションが 2 本残っている（10-30 の dev の試験。murmur-dev が延長していれば止める）
- プラグイン名 `api-gateway-*` は変えない（入れ直しを避ける）

**2026-11-04: Jira のコネクタの設計を議論し、`docs/adr/0033` を書いて実装した。** 要点:
- 共有リストの本質は共有の状態（`ThreadClaimed`・誰の番）。それが活きるのは共有の状態を持たないデータソース（LINE 公式アカウント ＞ チャット ＞ 共有メールボックス）。Jira のように共有の状態を自分で持つものは個人リストを既定にする（本人の資格情報、範囲は本人の JQL）
- トピック索引は会話から生まれる最小限の状態だけ持つ。説明は Notion や Drive、まとめた画面はスタンド
- リンクは両端を読める人にだけ見せる（個人リストのスレッドとのリンクは持ち主だけ）。共有したい情報はスタンドが共有のデータソースに書く（個人とチームの間で要約のレベルを変える作業。0020・0022 と同じ形）
- **同じ日に採用し、実装した**（直樹: 共有リスト同士は両方の `ListMember` に入っているときだけ見える）。ブランチ `claude/gifted-mccarthy-3ab6w1`。クエリ層だけでイベントと fold は変えていない。expected の 3 か所（見えないリンク先の id が見える、を確かめていた）を反転した。238 件緑、4 シナリオは `--ai replay`・`--db d1` も一致。詳細は 0033 の「実装の記録」
- スキル: api-gateway-mcp の同名ブランチで `api-gateway-murmur` を 0.1.1 に（`linked` の説明、共有したい進みは共有のデータソースに書く）。ゲートウェイを先に main に入れる
- **同じ日に main に入れてデプロイした**: ゲートウェイ（api-gateway-mcp#35、`api-gateway-murmur` 0.1.1）を nvt・ubs・kujira に出し直したあと、本体（murmur#17、main の eef53db）を UBS に出した（Worker のバージョン `ab34465b-43a0-4506-8a62-26e3ba5c35fd`。D1 のマイグレーションはなし）。UBS のゲートウェイ経由の `GET /me`・`GET /threads` が 200。使っている人は Cowork で `api-gateway-murmur` を入れ直す
- 次: Outlook を main に入れる（下）。そのあと Jira のコネクタの ADR（個人リスト既定、0024 の個人の箱の経路にゲートウェイの `jira`（3LO）を載せる、JQL で差分、写しは 0031 の形、シグナルは起票とコメント）を書く

**2026-11-04（後半）: Outlook の個人の箱（0024。ブランチ `claude/determined-goldberg-yuf8v3`、2026-10-30 に murmur-dev で通したもの）を main に載せ直した（ブランチ `claude/gifted-mccarthy-3ab6w1`）。** 10-30 のブランチは main の 26 コミット前（0030・0031 より前）から分かれていたので、Outlook の 5 コミットのコードを 1 つにまとめて当て直した。
- データソースの作り方を 0030 に合わせた: `planMailboxSource`（Party・`selfAddressIds`・`MasterStore.append`）→ `connectMailbox`（`src/domain/connection.ts`）。0030 の個人のリスト（`createPersonalDataSource`）の上で、主のアドレスをアイデンティティにし、エイリアスも本人の Contact に付ける。マスタの書き換えは `changeMaster`（変更の記録に残る）。サインインした User なら Contact がなくてもつなげる（0030 の個人のリストと同じ）
- D1: 取り込みの運用の状態のテーブルは `drizzle/0002_connectors.sql`（ブランチの `0001_connectors` と同じ SQL を、main の `0001_master_keys` の後ろに作り直した）。**UBS に出すときは `pnpm db:migrate ubs` を先に当てる**
- 外部コネクタは `PUBLIC_URL` と `TOKEN_KEY` があるデプロイだけ有効。設定の書き方は `wrangler.example.jsonc` の末尾（キュー・`GATEWAY_WEB`）。UBS の設定にはまだ書いていない（つなぐときに足す）
- ブランチ側の 0029（ボールの相手側を `them` + `awaiting` のアドレスで持つ）とその実装は載せなかった。main の 0030（イベントはアドレスだけ、Contact はクエリ層で解決、名寄せは人とスタンド）に置き換わっている。番号もぶつかっていた（main の 0029 はデプロイの設定）
- 0030 の今の実装でも、Contact に解決できない保持者はボールが `{ kind: 'contact', contactIds: [] }` になっていた（決定の「解決できなければアドレスのまま」が入っていなかった）。同じブランチで直した: `Ball`・`Turn` の `contact` に `addresses`、スレッドに `counterpartAddresses`（クエリ層だけ。0030 の末尾の追記）。0029 の問題意識はこれで片付く
- スキル: api-gateway-mcp の同名ブランチで `api-gateway-murmur` 0.1.3（0.1.2 で「Outlook をつなぐ」の手順と connections の API の表、0.1.3 で解決できなかった相手のアドレス）
- テスト: 283 件緑。4 シナリオは `--ai replay`・`--db d1` も一致
- **同じ日に main に入れてデプロイした**: api-gateway-mcp#36（`api-gateway-murmur` 0.1.3）を nvt・ubs・kujira に出し直し、murmur#18（main の 15c36f7）を UBS に出した。UBS の D1 に `0002_connectors` を当ててから Worker を出した（バージョン `9aa1d19d-5cb0-466d-b45b-3c3332381377`）。ゲートウェイ経由の `GET /me`・`GET /threads` は 200、`GET /connections` は「connectors are not configured」の 404（UBS には外部コネクタの設定を入れていないので想定どおり）
- 10-30 のブランチ（`claude/determined-goldberg-yuf8v3`）は main に入ったので消してよい
- **同じ日に UBS で Outlook を有効にして、直樹の箱をつないだ。** 設定（murmur-deployments のブランチ `claude/gifted-mccarthy-3ab6w1`、main には未反映）: `PUBLIC_URL` は開いていた workers.dev（`https://murmur.urban-b.workers.dev`）、ゲートウェイへは Service Binding `GATEWAY_WEB`、キュー `murmur-sync`（作成済み）、secret の `TOKEN_KEY`。Worker のバージョン `7c07f59d-99a7-4d04-8f48-f15924fc98bd`
  - ゲートウェイが workers.dev の CIMD（`/oauth/client.json`）を読めた。同意 → コールバック → データソース「野瀬直樹 の Outlook」（読者は直樹だけ、Contact は自動で作られ名前はアドレスのまま）
  - 実物で確かめた: 受信（返事の要らない文面）→ 新しいスレッド・`needsResponse: false`・ボールなし。返事の要る文面 → `true`・こちらの番。**Outlook から返信 → 送信済みの取り込みで同じスレッドに入り（区切りは AI。送信済みにはヘッダーがない）、ボールは相手へ。相手はマスタにないので `addresses` に出る**（10-30 に残っていた「送信済みの取り込みを実物で見る」は済み）
  - 既知: `last_sync_at` が通知の同期では進まない（10-30 の申し送りのまま）
- murmur-deployments の設定は main に入れた（murmur-deployments#1）。直樹の User と Contact に名前を付けた（`PATCH /me` は User だけで Contact の名前は変わらないので、`PATCH /contacts/{id}` も呼んだ）
- **Jira のコネクタの ADR `docs/adr/0034`（案）を書いた。** 個人リストとして本人の権限（ゲートウェイの `jira`、本体の同意は Outlook と共有）、範囲は本人の JQL（既定は担当・起票・ウォッチ）＋開いているスレッドの課題キー、差分は相対時刻の JQL、通知はヒント（動的 Webhook は S0 で確かめてから）、写像は 0031 の形（状態の変更は写しだけ、シグナルは起票とコメント）。直樹のレビュー待ち
  - 直樹の指示で、動的 Webhook を最初の版から入れる形に直した（Outlook と同じ）。受け口は URL に入れたデータソースごとの秘密で守る（Graph の clientState と同じ強さ。Jira の署名の JWT はゲートウェイの Atlassian のアプリの鍵なので本体だけでは検証できない）
  - S0 は UBS で回す（直樹）。UBS のゲートウェイに組み込みの `jira` を有効にする: Atlassian の developer console で OAuth 2.0 のアプリを作り（Callback は `https://gateway.urban-b.com/connect/callback`、スコープは api-gateway-mcp の README の Jira の節）、`OAUTH_ATLASSIAN_CLIENT_ID` / `_SECRET` を ubs のゲートウェイに入れる
- **UBS のゲートウェイに組み込みの `jira` を有効にし（Atlassian のアプリ。User identity API の `read:me` を足し忘れて一度失敗）、0034 の S0 を回した**（`docs/research/2026-11-04-jira-s0.md`）。読み取りは全部通る（GET の search/jql・相対時刻・`nextPageToken`・コメントは課題ごと）。動的 Webhook は登録・到達とも通った。わかった制約: URL は本人ごとに 1 つ、jqlFilter に `watcher` は使えない。0034 に反映した。テストの Webhook とコメントは消した
- **0034 を採用し、S1・S2 を実装した**（0034 の「実装の記録」）。`POST /connections/jira`・`PATCH /connections/{id}`・`/webhooks/jira/<秘密>`。307 件緑、4 シナリオは `--ai replay`・`--db d1` も一致。スキルは api-gateway-mcp の同名ブランチで `api-gateway-murmur` 0.1.4
- **同じ日に main に入れて出した**: api-gateway-mcp#37（スキル 0.1.4）→ ゲートウェイ 3 つ、murmur#19 → UBS（Worker `2796120e-59a5-4be7-bad4-819192208ab9`、マイグレーションなし）。直樹の Jira をつないで（「野瀬 直樹 の Jira（urban-b）」、既定の範囲）、コメントの通知から 8 秒でスレッドになるのを確かめた。届いた本文の形は `docs/research/2026-11-04-jira-s0.md`
  - 起票も実物で見た: 直樹が自分の担当で起票した課題が、写し（To Do・担当は本人）と起票のシグナル（本人から、宛先なし）でスレッドになり、誰の番は担当者で本人（`by: holder`）、`filter=my_turn` に出た
  - 見つけた違和感: 宛先のない「こちらからの」シグナル（自分で起票して自分が担当）のあと、ボールが `{ kind: 'contact', contactIds: [], addresses: [] }`（相手待ちなのに相手が空）になっていた。直樹の了承でクエリ層を直した（保持者のいない求めはボールなし。0030 の末尾の追記）。murmur#20 で main に入れて UBS に出した（Worker `df34dd52-6948-479d-be83-6124499ef3d5`）。テスト課題のボールが「なし」、誰の番は担当者で本人のまま
- **`docs/adr/0035`（採用）: 状態を持つデータソースで「アクションが要る」のは、ソースでボールを持つ人（`holders`）に自分がいるものだけ。** Jira の担当者を変えたらどうなるかの議論から。起票・ウォッチは文脈として取り込み、範囲の中の話しかけ（担当が別の人の課題でのメンション）は `holders` の番のまま（Jira は担当者が 1 人だけ。ソースの弱点で、トピック索引では埋めない）、範囲の外の話しかけは取り込まない（ソースの通知がメールで Outlook のリストに入る経路で気づく。経緯を残したければソースで範囲に入れる）。解決されていない登場人物は、スタンドがそのサービスのスキルで表示名を引いて新しい Contact を作る（新規は確かめなくてよい、既存に付ける・まとめるは確かめる）。0012 の定義（抽出と追跡）と突き合わせ、矛盾しないことを確かめた
  - 最初は Jira に限った書き方（`0035-jira-action-scope.md`）だったが、直樹の指摘で、どのデータソースでも通用する原則として書き直した（`0035-action-scope-of-stateful-sources.md`）。スキルも、トピック索引のスキル（`api-gateway-murmur` 0.1.6）にはサービスに依らない原則だけを書き、Jira の API の使い方（表示名を引く・ウォッチ）は Jira のスキル（`api-gateway-atlassian` 0.1.1）に置いた。表示名を引く口とウォッチャーの一覧は実物で読めた
  - murmur#21・api-gateway-mcp#38 を main に入れ、ゲートウェイ 3 つを出し直した（nvt `8e2c97aa`・ubs `36ea40f4`・kujira `a7c2de3d`。`api-gateway-murmur` 0.1.6・`api-gateway-atlassian` 0.1.1）。本体はコードの変更なし
  - 実物で確かめた（0035 の決定 1 の最後）: 他の人が起票した古い課題（範囲の外）の担当を直樹に変えると、`jira:issue_updated` の Webhook が届き（条件の「担当が自分」は変更後の状態で判定される）、7 秒後に写しだけのスレッドができた（シグナル 0。つなぐ前の起票・コメントは取らない）。写しの担当は直樹。課題が完了済みだったので誰の番は「なし」（担当で本人の番になるのはテスト課題で確かめ済み）
- 次のセッション: 次の段階（0016 の段階 5、2 週間の試用）の前に、直樹がクリアしたい課題が 2 つある（2026-11-04、直樹）。そのあと試用のゴールの数字と数え方
  1. **Teams の統合**: 共有リストの実例を 1 つ検証しておきたい（0033 で、共有リストがいちばん効くのは共有の状態を持たないデータソース＝チャット、と整理した。その実物の検証）。UBS の仕事では Teams が重要。Graph（チャネルのメッセージ・チャット）で取り込む形になる見込みで、0024 の経路（共有はアプリの権限、個人は本人の委任）のどちらにするか、区切り（チャネルのスレッド・チャット）と「誰の番」（`ThreadClaimed`）を実物で見る。着手の前に ADR に案を書く
  2. **api-gateway-mcp とトピック索引の統合を蒸し返して検討する**: `docs/adr/0023`（構想: 1 つのリポジトリにまとめる。Worker は分けたまま）の再検討。今日だけでも、スキルの版上げ・PR 2 本・ゲートウェイ 3 つとトピック索引の出し直しの往復が何度もあった（HTTP API を変えるたびにスキルを同時に直す約束、Service Binding・CIMD・JWKS の配線、デプロイの設定のリポジトリが 2 つ）。どこまでまとめるか（リポジトリ・デプロイ・Worker）を検討する
- 残り（10-30 のまま）: 0024 の未決 3（Claude に送る本文の範囲）、送信済みの取り込みを実物で見る、コールバック・キューの `console.error(err)` のメッセージ落ち、`last_sync_at` の見せ方

**2026-11-03（後半）: スタンド用スキルをゲートウェイに同梱した（3 つのリポジトリのブランチ `ccr-59689cfd-kswup8`、main には未反映）。** 直樹の方向: スキルはゲートウェイに同梱すべき（ゲートウェイは `plugins/` を Worker に組み込んで `/setup` で配り、共通スクリプトも `lib/plugin/` から同期している）。
- api-gateway-mcp: `plugins/api-gateway-murmur`（0.1.0）を足した。中身は 0030・0031・0032 に合わせた版（タスクを 1 つのメモのスレッドで追う手順、エージェントとして参加するときの約束を足した）。マーケットプレイスと README の表にも足した
- nvt-api-gateway-skills: `murmur` を外して `nvt-api-gateway` を 0.8.0 に（bm-next だけが残る）。README に移った先を書いた
- murmur: 下書き `docs/stand/skill-murmur.md` を消した。CLAUDE.md・connect.md・skill.md・PLAN の参照を直した。HTTP API を変えたら、ゲートウェイのスキルも直す
- 残り: 3 つのブランチを main に入れる（ゲートウェイを先に）。入れたら、使っている人に `nvt-api-gateway` を 0.8.0 に上げて `api-gateway-murmur` を入れてもらう（Cowork のプラグインの入れ直し）。ゲートウェイの各デプロイを出し直すと `/setup` に並ぶ

**2026-11-03: スレッドの属性の扱いを議論し、`docs/adr/0031`（案）と `docs/adr/0032`（案、0027 を改める）を書いた。コードは変えていない。** きっかけ: `AttributeDef` が写しと本人の属性の 2 役を兼ね、定義は seed でしか作れず、実データでは属性を書くことも写すこともできない。要点:
- 0031: 1 タスク = 1 メモスレッド（着手を決めたらスタンドが作り、共有スレッドと結ぶ。`record_sent` の `source_thread_id` で実装・レビュー・修正のループが 1 本に綴じる）。共有スレッドには事実と構造の操作だけ。メモのシグナルに書き手の印（`author: user | agent(名前)`、自己申告、番には使わない）。属性はメモだけのもので標準は `due` だけ、完了は片付け。一覧は結んだ先も含めた最終更新の降順。写しは決まった形（`closed / holders / title / statusLabel / due`）でコネクタは標準の意味で写す（Jira はステータスカテゴリと担当者、PR はレビュー待ちならレビュアー・変更を求められたら作者）。写しにスレッドを作らせ、件名は写しの `title`（0016 の段取り 2・4 を置き換える）
- 0032: 次の一手を決める者が書く。オーケストレータの下のエージェント（boid の job・サブエージェント）は書かず、直接の参加者（オーケストレータ、PR を見張る Codex）は書き手の印を付けて書く（コレオグラフィ）。boid を使わないときはサブエージェントが基本。メモを共有できるのは本人のエージェントまで
- **同じ日に採用し、実装した**（ブランチ `ccr-59689cfd-kswup8`、PR #15。5 コミット）。4 シナリオは expected と一致（development の写しの行・expected・seed の属性定義だけ書き直した）、AI の記録の再生と D1 も一致。実装で決めたことは 0031 の「実装の記録」（`due` はマスタに書かず標準の定義として足す、など）
- HTTP API が変わった: スレッドに `source`（写し）・`lastActivityAt`、`turn.by` の `assignee` → `holder`、`POST /notes` の `author`
- 残り:
  - ~~スキルを直す~~ → 下の「スキルをゲートウェイに同梱した」で済んだ
  - 0031 の未決 1〜4、0032 の未決 1〜3

**2026-11-02: UBS のトピック索引に 0030 の実装をデプロイした（main の 2b764d3、Worker のバージョン `a9189f7b-e5b2-4a4c-bab4-14b0c0108207`）。** 10-31 は D1 に `0001_master_keys` を当てたが、Worker は 0030 より前のコード（10-31 16:22 JST のデプロイ）のままだった。クラウドセッションから `murmur-deployments` を clone して `pnpm run deploy ubs` で出し直した（マイグレーションは当て済みなので migrate は不要）。
- 確かめたこと: UBS のゲートウェイ（`identity:murmur`）経由の `GET /me` が 200 で `{ user: { id: <直樹の Entra の sub>, name: "" }, contact: null, lists: [] }`。これで直樹の User の行が 1 つできた（ほかは空）
- クラウドセッションからは `*.workers.dev` に直接届かない（プロキシが拒否）。確かめるときはゲートウェイの REST（`issue_token` → `https://gateway.urban-b.com/api/murmur/...`）から呼ぶ
- 次: データソースを入れて、リストに入るときのアイデンティティを選ぶ（0030 の流れ）。スキルの直し（下の「残り」）

**2026-10-31: Party の作り方を議論し、`docs/adr/0030`（`0030-contacts-and-query-time-resolution.md`）を採用した（直樹。実装は未着手）。** きっかけ: マスタは seed でしか作れず、`--user u_kimura=<ゲートウェイの ID>` の差し替えで直樹が接続すると「木村」になる。要点:
- Party を **Contact**（Outlook の連絡先と同じ形。アドレスを束ねた連絡の相手）に改め、組織の概念を外す（`kind`・`internal` を消す。どこからも読まれていなかった）。資格情報の主語 `organization` は `team` に。データソースの窓口のアドレスは値（`selfAddresses: AddressRef[]`）で持ち、チームの Contact は作らない
- イベントと fold はマスタに依存しない。`SignalObserved` から `direction` と Party ID を外し、fold はボールを「どのアドレスが持っているか」（`holders`・`requestedBy`）で畳む。どちら側のボールか・誰の番かはクエリ層がそのときのマスタで解決する（「こちら」= 窓口のアドレス + 読者の Contact のアドレス）。名寄せを後から直すと過去のスレッドの誰の番も直る。`needsResponse` はすべてのシグナルに付ける（こちらからなら Ingest が AI に聞かずに true）
- 読者は User で持つ（`ListMember = { listId, userId }`）。Contact の責務は名寄せとボールの判定だけ。個人のメモは `ownerUserId` で Contact に依存しない
- マスタはその場で書き換え、変更の記録を表 1 つに残す
- サインインの直後は sub だけの名無し（User の行だけ）。自分の Contact は、リストに入るときに、そのリストでのアイデンティティ（アドレス）を選んで決める。そのアドレスのゴーストがあれば sub に結ぶ。個人のリストはスタンドが API で作り（ゲートウェイの接続を先に確かめる）、共有のリストと読者は当面は管理者だけが足す
- 名寄せはスタンドがやる: `GET /addresses/unresolved` → `GET /contacts?q=` → 本人に確かめて `POST /contacts`・`POST /contacts/:id/addresses`。トピック索引は自動では付けない。0016 の段取り 1 を含む。まとめる（別名を残す）・付け替える・結びを外す操作も持つ
- **実装した（2026-10-31、ブランチ `claude/laughing-einstein-0sdrz4`、5 コミット）。** 4 シナリオは expected のまま一致（担当者の写しの値だけアカウントに直した）、AI の記録の再生と D1 も一致。実装で決めたことは 0030 の「実装の記録」
- HTTP API が変わった: `/me` は `{ user, contact | null, lists }`、`list_lists` の読者は `{ userId, name, contactId }`、`record_sent` の `to_party_ids` → `to_contact_ids` と任意の `from`。足した: `PATCH /me`・`POST /data-sources`・`POST /lists/{id}/identity`・`/addresses/unresolved`・`/contacts`（作る・引く・名前・アドレスを付ける / 終わらせる・まとめる・結びを外す）
- 残り:
  - **スキル（novshi-tech/nvt-api-gateway-skills の `plugins/nvt-api-gateway/skills/topic-index/`）を `docs/stand/skill-murmur.md` に合わせて直す**（API の表と「初めてつないだとき」「名寄せ」。このセッションの範囲外のリポジトリ）
  - デプロイ済みのトピック索引は `pnpm db:migrate <名前>` のあと seed を入れ直す（投影とマスタの形が変わった）。実データのデプロイは空で始め、データソースだけを入れる
  - 共有のリストに読者を足す管理者の入口（スクリプト）。いまは `MurmurService.addListMember` だけ
  - ゲートウェイの JWT に `name` を足すか（足しても Contact を作るときの名前の初期値だけ）

**2026-10-31: UBS のトピック索引を新しい Cloudflare アカウントに立てた（`docs/adr/0029`）。** デプロイの設定はリポジトリの外（`deployments/`。設定の private リポジトリを clone）に出し、CI のデプロイはやめた。
- UBS: ゲートウェイ https://gateway.urban-b.com（Entra）とトピック索引（Service Binding でつなぐ）を同じアカウントに置いた。ゲートウェイ → Service Binding → JWT の検証までは通った（`/me` がマスタなしの 404）
- マスタは 0030（上）の流れで作る（空で始め、データソースを入れ、サインインした人がリストに入るときにアイデンティティを選ぶ）。シナリオの seed は架空のユーザなので使わない。それまで UBS のトピック索引の D1 は空。0030 の実装を入れたら `pnpm db:migrate ubs` してからデプロイする
- novshi-tech のアカウントの `murmur-dev` は削除した（Worker・D1・Queue `murmur-dev-sync`）。nvt のゲートウェイ（https://gateway.novshi-tech.com、Google）用のトピック索引は、あとで新しく立てる

**2026-10-30: 組織の使い分けを「切り替える」から「並べてつなぐ」に変えた（api-gateway-mcp の `docs/adr/0004`、採用。0018 に追記）。** 1 つのデプロイ = 1 つの組織のまま、組織ごとのゲートウェイを別々のコネクタとして Claude に並べる。実装（3 つのリポジトリのブランチ `claude/eager-ride-i7ul38`、main には未反映）:
- ゲートウェイ: 設定 `ORGANIZATION_NAME`（空なら `PUBLIC_URL` のホスト名）を、MCP の title・instructions、ツールの説明、`list_credentials` / `issue_token` の `gateway`、Web 画面の見出しに出す。登録画面のラベル欄は「同じ組織の中の使い分け」の文言に
- スキル: `api-gateway` に「コネクタの選び方」（api-gateway 0.14.0）。murmur・bm-next はそれを参照（nvt-api-gateway 0.7.0）。`docs/stand/skill-murmur.md` と `connect.md` も合わせた
- マルチアカウントはやめた（0004 の決定 5 を改めた）。1 人がつなげるのは 1 つのサービスにつき 1 つ。以前の 2 つ目以降の接続は残り、画面で削除を促す
- 残り: 各デプロイの設定に `ORGANIZATION_NAME` を書いて出し直す。コネクタの名前を組織が分かるものに付け直す。0004 の未決（顧客のゲートウェイの置き場所、独自ドメインで揃えるか）

**2026-10-29（後半）: ゲートウェイに client credentials・Background の入口・許可したアプリの取り消しを実装した（api-gateway-mcp のブランチ `claude/busy-feynman-5zz6sk`）。** `docs/background-access.md` の 1〜3。本体のコードは変えていない。要点:
- 認証方式 `client_credentials`: 管理画面（「OAuth 2.0(client credentials)」）か設定ファイルで登録。トークンはゲートウェイのメモリで使い回し、保管しない。利用者の画面・`list_credentials`・REST（`/api/`）には出ない
- 名前付きのエントリポイント `Background`: 本体は `{ "binding": "GATEWAY", "service": "<ゲートウェイの Worker 名>", "entrypoint": "Background" }` を張り、`env.GATEWAY.fetch("https://gateway/<サービス名>/<Graph のパス>")` で呼ぶ（`/api` は付けない、Authorization も要らない）。`client_credentials` の接続先にだけ届く
- 許可したアプリ: ゲートウェイのトップに許可ごとに出て、本人が取り消せる。名前はクライアントの `client_name`（本体は CIMD のメタデータに書いておく）
- 共有の箱の RBAC for Applications は必須。権限は Exchange の役割 `Application Mail.Read` をスコープ付きで渡し、Entra では何も付けない（Entra で `Mail.Read` のアプリ権限に同意すると全員の箱が読めて、スコープが効かない）。やめたのは、個人の箱もアプリの権限で読んで人ごとにスコープを足す案（0024 の議論の経過 4）
- 共有のアドレスが Microsoft 365 グループ（`GroupMailbox`）だとわかった。グループの会話はアプリの権限では変更通知が作れず、delta もない（公式ドキュメント）。`docs/adr/0025`（採用、直樹）: 共有メールボックスをグループのメンバー・購読者にして、0024 のとおり読む。実装は後回し
- 次の検証: 変更通知（サブスクリプション）は本人の箱で確かめる（0024 の決定 3、委任の `graph` の接続）。client credentials の実機の検証は、共有メールボックスを取り込むときに回す
- 残り: 未決 1（client secret をなくす）、確かめること（名前付きエントリポイントがインターネットに出ないこと・RBAC for Applications のスコープの外が 403 になること。実デプロイで）

**2026-10-28〜29: 外部コネクタ（Outlook）の設計を議論した（クラウドセッション、ブランチ `claude/adoring-feynman-yozaf4`。#4・#5 で main に入れた）。ADR だけでコードは変えていない。** 要点（詳細は 0024 と Artifact「トピック索引外部コネクタ設計」v4）:
- **`docs/adr/0024`（採用、2026-10-29、直樹）**: Webhook の管理は本体が持つ（0012 を「中身は書き換えない。取り込みのための購読の管理だけはする」に緩めた。0012 の状態と CLAUDE.md に反映した）。通知はヒントで、正は delta。同期は Cloudflare Queues で直列
- 個人の箱は本人の権限: 本体がゲートウェイの OAuth クライアントになり（Claude と同じ）、本人が同意する。データソースは同意のあと実行時に作る（読者は本人 1 人）
- 共有の箱はアプリの権限: テナントの管理者がゲートウェイの管理画面で client credentials の接続先を登録し、Entra の RBAC for Applications で箱を絞る。本体はゲートウェイの名前付きエントリポイント（Service Binding だけから呼べる）で使う
- 読み取りしかしないことは本体のコードで保証する（取り込みに、書き込むかどうかを AI が判断する箇所がない）。本体のためだけに読み取りだけの接続は用意せず、本人の `graph` の接続をそのまま使う（api-gateway-mcp#15 のレビュー）
- ゲートウェイに頼むこと: client credentials の認証方式（管理画面から登録）、Service Binding だけから呼べる専用の入口、許可したクライアントを取り消す画面（あるとよい）、redesign.md の「認証情報の持ち主はユーザーだけ」の例外。ゲートウェイから本体への呼び出しは増やさない。提案は api-gateway-mcp の `docs/background-access.md`（novshi-tech/api-gateway-mcp#15。ゲートウェイの大規模改善の作業と一緒に、そちらでレビューして main に入れる）
- 議論で外した案: 手元のランナー（0015。先送り）、Webhook をゲートウェイに置く（ゲートウェイの性格が崩れて密結合）、全部アプリの権限（人が増えるたびに管理者の作業）、独自の許可の機構（OAuth の作り直し）
- **`docs/adr/0023`（構想 → 2026-11-04 に案へ書き直し）**: トピック索引をゲートウェイの機能にして、1 つの Worker・1 つのデプロイにする
- nvt-api-gateway-skills の `murmur` スキルの API の表は、0021 の分も直っていた（57bd64c、プラグイン 0.5.0。今の main は 0.6.0 で、SKILL.md は `docs/stand/skill-murmur.md` と同じ）

**2026-10-23（後半）: 0021 の決定 1〜3 を実装した（クラウドセッション、ブランチ `claude/adoring-noether-yjejoy`。main には未反映）。ストレージは D1 に決めた（直樹）。** 詳細は 0021 の「実装の記録」。要点:
- マルチテナントを外した（24e666c）: マスタ・イベントの封筒・投影・API からテナントを外し、1 デプロイ = 1 チーム。User の Party は 1 つまで、Party のない User は何も見えない。
  API が変わった: `/me` は `party`（なければ `null`）、`list_threads`・`list_lists`・`add_note` の `tenant` を外した、Webhook は `POST /webhooks/dummy`、`timeline.html` の `tenant` を外した。
  ~~nvt-api-gateway-skills の `murmur` スキルの API の表を直す必要がある~~ → 直っていた（57bd64c、プラグイン 0.5.0。2026-10-29 に確認）
- 投影を差分で書くようにした（74c55d6）: `foldChanges` が変わったスレッド・シグナル・索引を返し、ストアはそれだけ upsert する（0004 のトレードオフの解消）
- D1 に移した（03f9ef2）: スキーマは SQLite、マイグレーションは `drizzle/` を作り直した（Postgres の 0000〜0003 は消した）。Postgres の実装・Neon・pglite の依存を消した。テストは Miniflare の D1
- テスト: `pnpm test` で 199 件が全部緑。`pnpm scenario verify all`（`--db d1`・`--ai replay` も）は 4 本とも一致（AI の記録はそのまま当たる）。`wrangler dev --env dev --local` で Webhook の取り込み・重複排除・管理画面も確かめた
- 途中で見つけた既存の穴: Postgres の追記が payload の検証より先に挿入していた（直してから D1 に移した。D1 版も検証してから書く）

**2026-10-23: トピック索引の立ち位置とセルフホストの方向を決めた（クラウドセッション、ブランチ `claude/adoring-noether-yjejoy`。api-gateway-mcp を汎用の製品として広げる議論から）。ADR だけでコードは変えていない。** 要点:
- **`docs/adr/0020`（採用）**: トピック索引は 1 チーム（会社・部署・プロジェクトなど、緊密なタスクの共有とディスパッチが要るグループ）に 1 つセルフホストする。ゲートウェイとは 1 対 1。novshi はコードとスキルを配るだけで、資格情報も連絡の中身も預からない。
  チームの境界を越えることを最初から想定し、越えるときはチームの中とは違う要約レベルのスレッドを共有する。0018 の「組織」は「チーム」と読む。トピック索引の設計の多くが「メールで足りないもの」から来ていることも書いた
- **`docs/adr/0021`（採用、方向）**: マルチテナントの概念を本体から外す（境界はデプロイ）。投影を丸ごと入れ替えるのをやめて差分だけ書く（0004 の解消を前倒し）。ストレージは Neon から D1 か Durable Object の SQLite に移し、Postgres の実装は保守しない（抽象は `Repo`）。
  ゲートウェイの `deploy` スキルで一緒にデプロイし、配線（Service Binding・JWKS・シークレット）を自動にする。D1 の上限と、D1 にしたときに直すところ（`batch()` しかない、バインド変数 100 個、`projection_meta.idx` の 2 MB）を書いた。D1 か Durable Object かと着手の時期は未決
- **`docs/adr/0022`（構想）**: チームごとのトピック索引が要約したスレッドを送り合う将来像。送るのはスタンド（0012 のまま）、状態は読み取りで返す。個人のトピック索引は「1 人のチーム」としてつなぐオプション。読む側の境界（チームをまたぐ俯瞰は個人の経路だけ）、act-as・ゲートウェイの接続先・管理者の制御を設計に入るときの論点として残した。個人のトピック索引は組織の管理者から見て情報の脱出口になるので実現は後回し、当面はチームごとのスタンドで各トピック索引を巡回する
- **`docs/adr/0016` を汎用の書き方に直した**: 特定の会社の事情（どの会社のアカウントで回すか、どの会社を入れるか）を外した。最初のデータソースはメール（Outlook）のまま。ADR には個別の事情を書かない（CLAUDE.md に足した）
- 0013・0018 の状態に、読み替え（テナント → デプロイ、組織 → チーム）の注記を足した。CLAUDE.md に 0020〜0022 を足した

**2026-10-22: 1 ユーザマルチテナント対応はやらないと決めた（`docs/adr/0018`、直樹の結論。クラウドセッション、ブランチ `claude/quirky-franklin-o0kaaq`）。** 要点:
- 1 人のユーザが複数の組織（IdP の違うテナント）にまたがる対応は、トピック索引とゲートウェイではやらない。どうやっても適切なセキュリティ境界を引けないため
- ゲートウェイが複数ユーザに同時ログインして切り替えられるのはよいかもしれないが、MCP に同時につながるのは 1 テナントだけ
- 複数の組織を使い分けるなら、スタンド（Claude Code）の側で `settings.json` の claude.ai の公式コネクタを切り、ローカルで別の MCP をつなぐなどして切り替える
- 0017 は「結論が出た」にして論点の記録として残した。0016 の「ログインのアカウント」「複数の組織のメンバー」の節と `docs/stand/connect.md` に反映した。コードは変えていない
- **LINE 公式アカウントのチャネルはトピック索引の手前の別システムが持つ**（`docs/adr/0019`、直樹）。利用者に従業員・応募者・顧客・入居者がいて、属性でリッチメニューを出し分けたいので、userId と人の紐づけは別システムの仕事。トピック索引はその利用者の 1 つ。
  そのため **0016 の最初のデータソースは UBS の Outlook**。チーム全体をシミュレートするために、LINE と Jira はそのあと早めに入れる
- **LINE 公式アカウントの調べ**（`docs/research/2026-10-22-line-messaging-api.md`）: 管理画面のチャットと Webhook は 2022-11-30 から併用できる（公式）。Messaging API をつないでもチャットは無効にならないので、作るのは受信の受け口（webhook を受けて貯め、トピック索引に流す）だけでよい。
  ただし過去の会話は取れず、管理画面から返した分と push した分は webhook に来ない見込み（0012 の未決 2。実物で未確認）。木村さんの返事はトピック索引から見えないので、LINE のボールは記録か片付けでしか動かない。`fixtures/absence` の o02 はこの点で実物とずれる（今は直さない）
- **0016 の最初のデータソースは UBS 側にする**（直樹）。UBS は独自に Claude の Team プランを契約しているので、スタンド・ゲートウェイ・トピック索引が UBS の中で自然に分離できる。UBS のトピック索引には UBS のテナントだけを入れる（ノブシテックの Party は持たせない）。LINE 公式アカウントと Outlook のどちらから始めるかは段階 5 の前に決める

**2026-10-21: ステップ 5 の本体側を実装した（クラウドセッション。ブランチ `ccr-fab8e92c-c9jtn1`、main の c358f37 の上）。** 要点:
- API: 計画の「スタンド接続」の表と突き合わせ、足りなかった 2 つを足した。`GET /api/lists`（list_lists。見えるリストの一覧、`tenant` で絞れる）と、`GET /api/threads` の `since`
  （それより後に動いたスレッドだけ。スレッド自身か、見えるリンク先の updatedAt で見る。メモのスレッドは結んだ先が動けば差分に入る）。
  `since`（一覧・詳細とも）は `Instant` で受け、オフセット付きでも UTC にそろえる。ほかのツール（get_thread・claim・link・unlink・add_note・record_sent など）はステップ 3・4 で入っていた
- 管理 UI（参照専用）: `src/http/admin.ts`（純関数で HTML を描く）。`/admin`（テナントごとのリスト一覧。未片付け・仕分け待ち・期限超過の件数）→ `/admin/lists/:id`（スレッドの一覧。誰の番・ボール・結び・属性・状態）→
  `/admin/threads/:id`（誰の番・結び・結び候補・属性・結んだ先のシグナルも並べたタイムライン）。`timeline.html` と同じく `TIMELINE_TOKEN` をクエリで渡した人だけ（ほかは 404）、トークンはリンクに引き回す。
  運用者は全データソースが見える（結び候補もテナントの全スレッドから出す）。`src/http/timeline.ts` は `admin.ts` に統合した
- スキル: v2 の SKILL.md を `docs/stand/skill-murmur.md` に書いた（ツールの表、`record_sent` の入力、「送る → 記録する」を 1 つの手順に、リンクは候補を見てユーザーと決めてから張る、閉じたメモを勝手に開き直さない）。
  2026-10-21 に、スキルのリポ（novshi-tech/nvt-api-gateway-skills）の `plugins/nvt-api-gateway/skills/murmur/SKILL.md` をこの下書きで置き換え、プラグインを 0.3.0 に上げて main に push した（c3e4c41。README の説明も直した。スキルのリポのテストは 22 件緑）。record_sent の anchors の例に `quoted_message_id` を足し、下書きもそろえた
- `docs/stand/connect.md` の確認手順（list_my_tasks → list_threads）と管理画面の入口、`CLAUDE.md` の構成と公開ルートを直した
- テスト: `pnpm test` で 180 件が全部緑。`pnpm scenario verify all` は 4 本とも一致。スキーマは変わらない（マイグレーション不要）
- 残り（ステップ 5 の完了条件「ゲートウェイ経由で一通り呼べる」）: スキルを反映し、main に入れて murmur-dev にデプロイしたあと、Cowork か Claude Code から一通り呼ぶ（seed を入れて Webhook で受信を流す）。そのあと Claude の記録の取り直し（下の「次のセッションでやること」4）

**2026-10-21（深夜）: ステップ 4 を実装した（クラウドセッション。ブランチ `ccr-fab8e92c-c9jtn1`、ステップ 3 の上）。** 要点:
- イベントを 2 つ足した: `OutboundRecorded`（`merged: false` なら送ったシグナルを作る、`true` なら先に届いた観測された送信に記録を重ねる）、`ReplyOverdue`（期限超過、同じ送信に 1 回）
- `record_sent`（`POST /api/sent`）の判断は新しい `src/domain/outbound.ts`。置き先は `reply_to_thread_id`（同じデータソース）→ アンカー → 新しいスレッド。
  `source_thread_id`（どのデータソースでもよい）があれば経路 sent で結ぶ。sent_ref はシグナルの messageId になり、返事は送ったスレッドに戻る。同じ sent_ref の記録は冪等
- 観測された送信の統合（H5）: 記録 → 観測の順は、Ingest が messageId で記録済みのシグナルを見つけたら `merged` を返してイベントを出さない。観測 → 記録の順は `OutboundRecorded(merged: true)` が返事期待だけを載せる（reply_to が Ingest の置き先と違えば移す）。どちらもシグナルは 1 本、ボールは二重に動かない
- 返事期待: 記録した送信の `reply_expected_by` がスレッドの `replyExpectedBy` になり、受信が来れば消える。Cron（`tick` → `checkOverdue`）が期限を過ぎたスレッドに `ReplyOverdue`、遅れて返事が来れば解消。
  一覧の `filter=overdue`。`reply_expected_by` はオフセット付きでも UTC にそろえる（v1 の `Instant` を `src/api/schemas.ts` に戻した）
- 結び候補のキーに messageId（`msg:<id>`、つまり sent_ref）を足した。同じメールや DM を 2 人がそれぞれのデータソースで見ていれば候補になる
- シナリオ: 既存の観測された送信を `record_sent` に置き換えた（absence の打診 o01、complaint の協力会社への依頼 o01、repair-estimate の鈴木の見積依頼 o02。どれも元のスレッドと経路 sent で結ばれ、ダミーの echo が統合される）。
  complaint・repair-estimate は期限超過 → 返事で解消、complaint のお詫び o03 は観測が先で記録があと（r03）。ステップ 3 で手で張った sent 相当のリンク（absence の a02）は消した
- **記録は取り直していない**（このセッションに `ANTHROPIC_API_KEY` がない）。記録した送信は観測された送信と同じ順に ID を使う（シグナル → 新しいスレッド）ので、置き換えても後の AI のプロンプトは変わらず、再生で 4 本とも一致する。置き換えた行の AI 判断はなくなった（absence の o02 は観測された送信のまま残して AI の区切りを測っている）
- テスト: `pnpm test` で 177 件が全部緑。`pnpm scenario verify all`（`--db pglite`・`--ai replay` も）は 4 本とも一致。スキーマは変わらない（投影は jsonb）

**2026-10-21（夜）: ステップ 3 を実装した（クラウドセッション。ブランチ `ccr-fab8e92c-c9jtn1`）。** 要点:
- イベントを 3 つ足した: `ThreadClaimed`（userId: null で手放す）、`ThreadLinked`（無向。`op: link | unlink`、経路 sent / anchor / manual）、`ThreadAttributeSet`（value: null で外す）。
  個人のメモは新しいイベントを作らず `SignalObserved`（channel `note`、direction outbound、from は本人の Party）+ `SignalThreaded`（by `self`）
- fold（1 段のまま）: 持ち主はボールに入る（持つ・引き継ぐ → `{kind:'user'}`、手放す → `us`、持ち主がいる間の「こちらの番」は持ち主へ）。リンクは 1 つのイベントで両端に同じ辺を載せる。属性はスレッドの `attributes`。
  メモはログの kind `note` でボールを動かさない。スレッドの投影に `ownerUserId`・`links`・`attributes` を足した（DB は jsonb なのでマイグレーションは要らない）
- クエリ層（新しい `src/domain/turn.ts`）: 誰の番か（`turn`: 持ち主 → 読者が 1 人のデータソース → 受信の宛先に読者 → どれでもなければ仕分け待ち）、
  リンク先から導出したボール（`derivedBall`: 見えるリンク先のどれかが自分の番 → my_turn、全部相手待ち → waiting、ほか none）、
  閉じたスレッドに結ばれた先が動いた（`linkedActiveSinceDismissed`。開き直さない）、結び候補（`linkCandidates`: threadKey・jiraKeys・prRefs が一致する見えるスレッドで、まだ結んでいないもの）
- 一覧のフィルタに `my_turn`・`mine` を足し、`triage` は「持ち主も構造で決まる人もいない」に直した。詳細は `linked`（見えない先は id と経路だけ）と `timeline`（自分のログ + 見えるリンク先のシグナル、`since`）を返す
- HTTP: `POST /api/notes`・`/api/threads/:id/claim`・`/links`・`/unlink`・`/attributes`、`GET /api/threads?filter=my_turn|mine`、`GET /api/threads/:id?since=`。スキルの API の表は直していない（ステップ 5）
- シナリオ: absence（木村が欠勤を持ち、打診のスレッドと結ぶ。メモなし）、complaint（佐藤が持ち、メモのスレッドを作って 2 本と結び、優先度を付けて閉じる。別件の返信で `linkedActiveSinceDismissed`）、
  development（NVT-42 と NVT-50 に触れた Slack の補足 o03 を足し、候補から NVT-42 の課題だけを結ぶ。課題と PR も結ぶ。計画の DEV-12 / DEV-30 の例をフィクスチャの課題キーで書いた）、repair-estimate（「自分の番」の確認だけ）。
  `record_sent` がまだないので、送ったスレッドは `link_threads` で手で結んだ（ステップ 4 で `record_sent` の sent 経路に置き換える）
- 記録の取り直しは要らなかった（足した受信はなく、o03 は構造で決まる観測された送信）。注意: プロンプトに候補のスレッドの連番 id が入るので、AI 判断の前に `add_note` を足すと記録のキーがずれる（complaint はメモを o01 の後に置いた。`fixtures/README.md` に書いた）
- テスト: `pnpm test` で 163 件が全部緑（H6 の再生を含む）。`pnpm scenario verify all`（`--db pglite`・`--ai replay` も）は 4 本とも一致

**2026-10-20（夜）: ステップ 2 を実装し、main に入れた（707e300。murmur-dev にデプロイ済み、dev の DB はマイグレーションと absence の seed を当てた）。** 要点:
- コア（`src/domain/`）を置き換えた。マスタは DataSource（service / notes）・List（データソース 1 つに 1 つ）・ListMember（読者）・AttributeDef（データソースに付く）。ChannelPolicy はなくした。
  `seedProblems` が「データソース 1 つにリスト 1 つ」「個人のメモの読者は本人だけ」「個人の資格情報は読者 1 人のデータソースだけ」を検査し、シナリオの読み込みで必ず通す
- イベントは `SignalObserved`（direction）・`SignalThreaded`（by: anchor / awaiting / no_match / ai / human / self、needsResponse）・`ThreadDismissed`（片付けと閉じるの兼用）・`ThreadReopened` の 4 つ。
  `ThreadClaimed`・`ThreadLinked`・`ThreadAttributeSet` はステップ 3、`OutboundRecorded`・`ReplyOverdue` はステップ 4、`ThreadMirrored` はステップ 7
- Ingest v2: 区切りは「アンカー（同じデータソースの中だけ）→ 返事待ちが 1 本だけ → 同じ相手の直近のスレッドから AI → 新しいスレッド」。受信はアンカーで決まっても AI が「返事や対応を求めているか」を判断する（mode: choose / new / fixed）。
  観測された送信は「求めているか」を判断せず、構造で決まれば AI を呼ばない。「求めているか」は AI の答えをそのまま使う（2026-10-21 に閾値をやめた。直近の本数は `RECENT_THREAD_LIMIT`、既定 5）
- ボール（`comm.ts`）: 求める受信 → こちら、送信 → 相手、求めない受信 → 相手待ちなら「なし」、片付け → 開き直すまで「なし」。仕分け待ち = ボールがこちらで片付けていない
- アンカーに `threadKey`（ソースが元から持つ区切り。Jira の課題キー・PR）を足した。一致すればそのスレッド、一致しなければ新しいスレッドに決まる（AI は区切らない）。`jiraKeys`・`prRefs` は区切りに使わず、ステップ 3 の結び候補に使う
- 片付けたスレッドにアンカーでシグナルが来ても、トピック索引は開き直さない。スレッドに `activeSinceDismissed` を立てて事実だけ返す（0014 の 4 を外のソースのスレッドにも当てた。complaint で確かめている）
- v1 の派生・承認・`Connector.send`・`ReplyEstimator`・`AiSummarizer`・期限の見回り・属性は、タスクと派生に結びついていたのでコアと一緒に外した（計画ではステップ 4 で外す予定だった。計画のステップ 4 の行を直した）。
  コネクタは取り込みだけ（`pull(source, cursor)`）。HTTP API はステップ 2 の分だけ（`/api/me`・`GET /api/threads`（filter: open / triage / all、data_source、tenant）・`GET /api/threads/:id`・`POST /api/threads/:id/dismiss`・`/reopen`・`POST /api/signals/:id/move`・`GET /api/lists/:id`）
- 4 シナリオを受信の流れで作り直した。送信は record_sent がまだないので、メーラー・Slack・LINE の管理画面から直接送った観測された送信として書いた。absence の v1 の s02 の取り違えは「返事待ちが 1 本だけ」の規則で打診のスレッドに入る
- 投影のテーブルは `threads`・`signals`・`dummy_queue`（データソースごと）。マイグレーションは `0001_v2_drop_v1_projections`（v1 の投影を落とす）と `0002_v2_threads`
- テスト: `pnpm test` で 139 件が全部緑（H6 の Claude 再生を含む）。`pnpm scenario verify all`（`--db pglite`・`--ai replay` も）は 4 本とも一致。H6 は再生で 35/35（構造の区切り 29/29、AI の区切り 5/5、求めているか 24/24）

設計の正本はこのリポジトリ（`docs/PLAN.md` と `docs/adr/`、0011）。Google Doc は経緯の資料に格下げした。

**2026-10-20（午後）: 0013 を反映した計画 v2 を直樹が Claude Docs 上でレビューし、議論の結果を `docs/adr/0014` に書いた（採用）。** 要点: エンティティはスレッドの 1 種類。
用件とマイリストは「個人のメモ」というデータソース（読者は本人だけ）のスレッドにすぎず、別のエンティティとしては持たない。リストはデータソースごとに 1 つ（`List.kind` 廃止）。
Matter 系のイベントは全部廃止（メモは `SignalObserved`、属性は `ThreadAttributeSet`、閉じる・開くは `ThreadDismissed` / `ThreadReopened`）。`SignalReceived` と `SignalObservedSent` は `SignalObserved` + direction に統合。
スレッド同士を結ぶのは人とスタンド（`ThreadLinked`、無向、unlink あり）で、トピック索引はアンカーの一致を結び候補として出すだけ。自動の用件作成・自動リンク・自動の開き直しはなし。fold は 1 段。
計画 v2（方向・データモデル・イベント・投影・ルール・結び・API・シナリオ・ステップ・H1〜H9）、`CLAUDE.md`、0012・0013 の状態行を同日に直した。**直樹は全文を読んでレビュー済み。ステップ 1 は完了。**
0014 の未決 1〜5（`ThreadDismissed` の二役、メモのスレッドの件名、結び候補の範囲、経路 anchor の名前、`record_sent` の元スレッド省略）は直樹に挙げたが、実装を止めるものではない。
**未決 1 は同日に決めた: `ThreadDismissed` は「仕分け待ちから片付ける」と「個人のメモのスレッドを閉じる」を同じイベントで扱う。** どちらも「このスレッドにこれ以上ボールは動かない」の宣言で、
可視性はデータソースの読者で決まるので、イベントを分ける理由は意味の違いだけ。イベントを増やすのは慎重に（直樹）。ステップ 2 ではこの前提でイベントを作り、ステップ 3 で困ったら分ける。

**2026-10-20: 直樹が計画 v2 をレビューして止め、議論の結果を `docs/adr/0013` に書いた（採用）。** 要点: チームの共有は既存のツール（Jira・グループメール・Slack）に任せ、
トピック索引はテナントで共有する連絡の索引（ソースのミラー。テナントで 1 つの共有の実体、見えるのはソースの読者）と、各自のマイリスト（項目・メモ・属性）になる。
チームリスト・購読・自然文の分類器・派生・本体の承認・外部のリストを外す。Jira は粒度を元から持つデータソース。持ち主は `ThreadClaimed`（ボールを特定のユーザーへ）、
外の受け皿へのリンクは `record_sent` のアンカー、どちらも共有の層の事実でマイリストから導出しない。マイリストの fold は自分の層のイベント + 共有の層の投影を読み、逆はない。
言葉は「外部リスト」「マイリスト」に決めた（0009 の「外部のリスト」とは別物。0013 の 8）。計画 v2（データモデル・イベント・つなぎ・送信の記録・API・シナリオ・ステップ・H1〜H10）、
`CLAUDE.md` の冒頭と約束事、0012 の定義文を同日に直した。計画 v2 の 0013 反映は、同日午後のレビューで 0014 に置き換わった（上）。

計画 v2 を書いたあと、直樹と立ち位置の議論をして `docs/adr/0012` を書き、採用した。要点: トピック索引は「人とエージェントが共有する判断の台帳」で、
連絡から対応の要る用件を抽出して追跡する。外には何も書かない（送信はスタンドが実行し、本体は事実を `OutboundRecorded` として綴じる）。
用件に宛てたメモ（`MatterNoted`）を綴じる 3 種類目として足す。前例は boid（card = 判断の台帳、signal inbox）で、トピック索引はそれを一人のマシンからテナントの皆が届く場所へ持ち出したもの。
計画 v2 は 0012 のとおり直した（ステップ 4 は「送信の記録と派生」、起票ルールと `Connector.send` と `ReplyEstimator` は消え、H10 を足した）。**ステップ 1 は 2026-10-17 に直樹のレビューを通った。次はステップ 2。**

H7 で absence を実環境で回したところ、リストの構成に根本の問題が見つかった（s02 の取り違え。`docs/adr/0009` の背景）。
直樹と議論して、リストを 2 層（会話の層 = データソース、用件の層 = 人とチーム）に組み替えることにし（0009）、
製品の方向（トピック索引は黒子。用件ごとに正を 1 つ、0010）も決めた。計画を v2 に書き直し、v1 の計画と実装はタグ `proto-v1` に残した。

| リポジトリ | main | 内容 |
| --- | --- | --- |
| novshi-tech/murmur | ステップ 2 まで（デプロイ済み） | v1 の実装 + 実環境の接続 + 計画 v2（0014 反映済み）。v2 のステップ 2 は main。ステップ 3（H1・H2・H8 が緑）はブランチ `ccr-fab8e92c-c9jtn1` |
| novshi-tech/api-gateway-mcp | f6fa0ed（デプロイ済み） | 認証方式 `identity`（ユーザー ID を Ed25519 で署名して `Authorization: Bearer`）、`binding`（Service Binding 中継）、`/.well-known/jwks.json` |
| novshi-tech/nvt-api-gateway-skills | c3e4c41 | スタンド用スキル `murmur`（プラグイン `nvt-api-gateway` 0.3.0）。v2 の API（スレッド・メモ・リンク・持ち主・record_sent）の表。本体はステップ 5 まで main に入っている。Cowork のプラグインの入れ替えは直樹 |

- murmur のテスト: `pnpm test` で 180 件が全部緑（v2 のステップ 5 の本体側まで。v1 は 171 件だった）
- 3 リポとも、プロトタイプの間は main に直接 push する運用（直樹の指示）
- 構成は FC-IS（`src/domain` が純関数のコア、`test/architecture.test.ts` で検査）。v2 でも変えない

## 仮説ごとの状態（v2）

v1 の H1〜H6 は緑だった（`proto-v1`）。v2 は仮説を立て直した（`docs/PLAN.md`）。2026-10-21 に計画 v2 を完了した時点の結果:

| 仮説 | 状態 | どのステップで |
| --- | --- | --- |
| H1 リプレイの決定性（fold は 1 段、リンク込み） | ステップ 3 の段（リンク・持ち主・属性・メモ込み）は緑。メモリと Postgres、1 段の検査（リンクの相手は作成だけ残す）も | 2〜4 |
| H2 状態は属性と導出で足りる（0014 で書き直し） | 緑（2026-10-21）。メモのスレッドのボールはリンク先から導出、閉じた件は自動で開かない | 3 |
| H3 境界 | 緑。外のソースに加えて、個人のメモは本人だけ、リンクの辺は見えるが先の中身は見えない、候補は見えるものだけ | 2・3 |
| H4 送信の記録と持ち主の操作 | 緑（2026-10-21）。記録 → 送ったスレッド・sent のリンク・ボールが相手へ → 返事は送ったスレッドに戻る → 期限超過 → 遅れた返事で解消、と持ち主の操作 | 3・4 |
| H5 観測と送信の記録の重複排除（両順） | 緑（2026-10-21）。メール・LINE で両順。Jira の起票とコメント（記録 → 観測）もステップ 7 で緑 | 4・7 |
| H6 Ingest（区切り + 返事や対応を求めているか） | 緑（2026-10-21、ステップ 5 のあとの取り直しで 33/33、ステップ 7 で development に 1 件足して 34/34。claude-sonnet-5-5） | 2 |
| H7 スタンドで完走 | 緑（2026-10-21、直樹の判断）。absence を Cowork で 12 段まで回した。トピック索引の側は期待と全部一致し、人が「指示と承認」を超えたのは宛先を教えた 1 か所。complaint は回さない（直樹「検証は十分、感触は概ね良い」）。記録は `docs/stand/h7-absence.md` | 6 |
| H8 構造と持ち主だけで「自分の番」が決まり、結び候補が正しく出る（0014 で書き直し） | 緑（2026-10-21）。Jira の担当者で決まる分もステップ 7 で緑（`turn.by: assignee`） | 3・7 |
| H9 状態の写しを持つデータソース（Jira。起票でリンクが付く） | 緑（2026-10-21）。development で、写し（担当者で誰の番・完了でボールなし）、起票の記録で課題のスレッドと Slack のスレッドが経路 sent で結ばれる、コメントの両方向（直接は観測された送信、スタンド経由は記録して観測と統合）、写しはトピック索引で書けない | 7 |
| H10 トピック索引あり vs なし（新、0012） | 省いた（2026-10-21、直樹）。LINE を読める MCP がなく「トピック索引なし」の条件をそろえられない。H7 で、ありの強み（v1 の取り違えが起きない、新しい会話から続きに入れる）は見えた | 6 |

## 残作業（計画 v2 の実装ステップ）

1. **計画の書き直し**（済み。2026-10-20 に 0014 反映まで直樹のレビューを通った）: `docs/PLAN.md` v2、`CLAUDE.md`、ADR 0008〜0014
2. **データソースのスレッド**（済み。2026-10-21 に H6 まで緑）: DataSource、スレッド、Ingest v2（`SignalObserved` + direction）、片付け、シグナルの移し替え、記録の取り直し（H1・H3・H6）
3. **個人のメモとリンク**（済み。2026-10-21 に H1・H2・H8 が緑） 4. **送信の記録**（済み。2026-10-21 に H4・H5 が緑） 5. **API・スキル・管理 UI**（済み。ゲートウェイ経由の書き込みも H7 で確かめた） 6. **H7・H10**（済み、2026-10-21。H7 は緑、H10 は省いた） 7. **状態の写しを持つデータソース**（済み、2026-10-21。H9 が緑） 8. **振り返り**（済み、2026-10-21。`docs/retrospective-v2.md`。直樹のレビュー済み）
- 並行トラック: ステップ 2 のあと、0007 の実データでの試用（読み取り専用の Gmail を読者 1 人のデータソースとして）。前提は 0007 の 6（記録の置き場所）を決めること

実環境の控え（v1 で設定済み、v2 でも使う。**D1 に移したので、ブランチを main に入れたあとは Neon と `DATABASE_URL` を使わない**）:
- Neon プロジェクト `murmur`（quiet-dust-32237629、aws-ap-southeast-1、組織 株式会社ノブシテック）の `dev` ブランチ。v2 ではスキーマが変わるので、マイグレーションを作り直して当て直す
- murmur-dev（https://murmur-dev.nose-0d2.workers.dev）。secrets は `DATABASE_URL`・`ANTHROPIC_API_KEY`・`WEBHOOK_SECRET`・`TIMELINE_TOKEN`、vars は `GATEWAY_JWKS`・`IDENTITY_ISSUER`
- ゲートウェイの本番に `MURMUR`（→ murmur-dev）の Service Binding と `SERVICES.murmur`。Cowork に `api-gateway` と `nvt-api-gateway` を入れてある（Cowork は 0.3.0。最新は 0.4.0）
- main への push で CI が murmur-dev にデプロイする。`v*` のタグは prod にデプロイするので打たない（v1 のタグは `proto-v1`）
- 鍵・トークン・接続文字列は直樹のマシンの `~/.config/murmur/dev.env`（600、`set -a; . ~/.config/murmur/dev.env; set +a`）。Neon の API キーは `~/.config/neonctl/api_key`
- seed の投入は `pnpm seed <scenario> --user <seed の User ID>=<ゲートウェイの User ID>`、受信の送信は `pnpm send <scenario> <signal の id>...`。
  直樹のゲートウェイの User ID は `entra_6f043b7f-9709-4e71-bfa1-bd38a935316b_a86eed80-97f7-41a9-b7cc-2c6849408afb`
- dev の DB は 2026-10-20 に v2 のスキーマにして absence の seed を入れた。2026-10-21 に seed を入れ直して H7 の 1 回目を回した（イベントはそのまま）
- `dev.env` の `DATABASE_URL` は Neon の `dev` ブランチ（エンドポイント `ep-long-bar-a1xbd4pc`、プール用）。`main` ブランチにはテーブルがない

## 次のセッションでやること

0. 2026-10-29 の boid の分割と縮退の議論（novshi-tech/boid の `docs/plans/split-and-shrink.md`）から起こした ADR（0026 自分専用のトピック索引は作らない・0027 オーケストレータのスタンド・0028 開発のシグナル（構想））を直樹がレビューする。0026 を採用したら 0020 の 4 と 0022 の「個人のトピック索引」の節を直す。ゲートウェイの側は api-gateway-mcp の `docs/adr/0001`〜`0003`（案）

0. **外部コネクタ（0024、採用）は、ゲートウェイの改修から始める。** api-gateway-mcp#15 がそちらで main に入ったら、ゲートウェイに client credentials・専用の入口を実装する（api-gateway-mcp の作業）。並べて、設計の段取り S0（実物で確かめる: 委任の再認可の間隔、delta の `uniqueBody` と In-Reply-To、下書き → 送信の `internetMessageId`、名前付きエントリポイントが公開されないこと）

0. 2026-10-23 の ADR（0020・0021・0022、0016 の書き直し）を直樹がレビューする
0. **0021 の実装（ブランチ `claude/adoring-noether-yjejoy`）を main に入れる前に**、直樹が手でやること（main への push で CI が murmur-dev にデプロイするので、先に済ませないとデプロイが落ちる）:
   1. ~~D1 を作って `database_id` を書く~~ → dev は済み（2026-10-23、直樹が作成。`c74085ea-ccd1-4779-871a-b585afd7624d` を `wrangler.jsonc` に書いた）。prod（`murmur`）は仮の値のまま（タグを打たないので当面は要らない）
   2. `pnpm db:migrate dev`（`wrangler d1 migrations apply DB --remote --env dev`）
   3. `pnpm seed absence --env dev --user u_kimura=<直樹のゲートウェイの User ID>`（dev の Neon のイベントは移さない。seed から入れ直す）
   4. `wrangler secret delete DATABASE_URL --env dev`（任意）。そのあと main に入れる
   5. ~~nvt-api-gateway-skills の `murmur` スキルの API の表を直す~~（済み、57bd64c）。Cowork のプラグインも入れ直す
0. 0021 の残り: 決定の 4（ゲートウェイの `deploy` スキルでトピック索引も一緒にデプロイし、Service Binding・JWKS・シークレットの配線を自動にする）。api-gateway-mcp の側の作業。`projection_meta.idx` が何件で 2 MB に届くかの計測
1. ~~複数の組織にまたがる認証と接続の設計（`docs/adr/0017`）~~ → 2026-10-22 に結論（`docs/adr/0018`）: やらない。組織の切り替えはスタンドで行う。設計はしない
2. **次の段階（`docs/adr/0016`）**: 自社向けに実コネクタを作り、実データで Ingest が使えるかを確かめる。振り返りの持ち越しの順に
   1 相手を引く API → 2 件名を属性として畳む → 3 スキルの片付けの説明 → 4 写しが課題のスレッドより先に届いたとき → 5 実データの試用（本題）→ 6 LINE が自分の push を webhook で返すか（LINE をつなぐ前に）。
   着手するものは ADR に案を書いてから。最初のデータソースは UBS の Outlook に決まった（2026-10-22。LINE と Jira はそのあと早めに）。5 に入る前に、ゴールの数字・どのメールボックスとフォルダか・取り込みの経路（0015 の pull スクリプトの案か act-as か）・本文と記録の扱いを決める
3. 片付け（急がない）
   - Cowork のプラグインは 0.3.0 のまま。nvt-api-gateway-skills の main は 0.6.0（7286cbc）なので、使う前に入れ直す
   - dev の DB は absence の seed と H7 の 1 回目のイベントが入ったまま（木村 = 直樹のゲートウェイの User）。ステップ 7 のコードがデプロイ済みで、投影のスレッドに `closedAtSource` がない（読むと false 扱い）。使うときに seed を入れ直せば揃う
   - 2026-10-21 の後半は直樹の手元（`~/src/github.com/novshi-tech/murmur`）のセッションで作業した。main に直接 push している（ブランチ `ccr-fab8e92c-c9jtn1` にも同じものを push）

### これまでの記録（済み）

0. （済み、2026-10-21）**H7 を 1 回回した**（`docs/stand/h7-absence.md`）。absence を 12 段まで（Cowork、木村として）。トピック索引の側は期待と全部一致。人が口を出したのは、日付の読み替え・LINE の送ったことにする・伊藤さんの宛先を教えた・ビルメンNEXT を止めた・片付けの説明の訂正。complaint は回さない。H10 は省いた（直樹）。
   ステップ 7（H9）を実装して main に入れ、スキルを 0.4.0 にした（下の「ステップ 7 で決めた細部」）。ステップ 8 の振り返りは直樹のレビュー済み（提案どおり、持ち越し 7 はやらない）
1. （済み、2026-10-21）**H6 の記録と判定**: 直樹が手元で `--ai record`（claude-sonnet-5-5）を流してコミットした（47c43f1）。
   最初は閾値 0.8 で「求めていない」（confidence 0.70〜0.72）が 4 件「求めている」に倒れていた。直樹と話して次のとおり決めた:
   - 閾値で倒すのをやめ、Claude の答えをそのまま使う（`NO_RESPONSE_CONFIDENCE_THRESHOLD` は消した。confidence は監査用に残すだけ）。閾値を下げるのではなく、シンプルで予測しやすい挙動を優先する
   - 遅刻の連絡（absence s03）は知らせだけなので「求めていない」（ボールは動かない）。勤怠を要対応とするのは業務の知識で、将来の振り分けルールのカスタマイズの話。デフォルトでは落とす
   結果: **H6 は緑**。再生で全体 35/35、AI の区切り 5/5、構造の区切り 29/29、求めているか 24/24。`pnpm scenario verify all --ai replay` も 4 本とも一致。ステップ 2 の完了条件（H1・H3・H6）はすべて緑
   見落としの側（本当は返事が要るのに「求めていない」になる）は、0007 の実データでの試用で件数を見る
2. （済み、2026-10-20）main に入れて CI（run #29）で murmur-dev にデプロイした。直樹が dev の DB に `pnpm db:migrate`（0001・0002）と `pnpm seed absence --user u_kimura=<直樹のゲートウェイの User ID>` を流した。
   CI はマイグレーションも seed も走らせない（secrets は `CLOUDFLARE_API_TOKEN` だけ）。スキーマを変えたら、デプロイの前後で手で `pnpm db:migrate` を当てる（CD には入れない、直樹）。
   wrangler の vars の `IGNORE_CONFIDENCE_THRESHOLD` は消した（閾値をやめた）。スキルの API の表は今の本体と合わない（ステップ 5 まで、スタンドからは使えない）
3. （済み、2026-10-21 夜）ステップ 3（個人のメモとリンク）を実装した（上の「いまの状態」）。直樹が「ステップ 3 で決めた細部」を見て、よければ main に入れる（スキーマは変わっていないのでマイグレーションは要らない。dev の DB のイベントは空のまま）
4. （済み、2026-10-21 深夜）ステップ 4（送信の記録）を実装した（上の「いまの状態」）。2026-10-21 に main に反映した（直樹の了承）。そのあとステップ 5（API・スキル・管理 UI。スキルの API の表を作り直し、「送る → 記録する」を 1 つの手順に）
   （済み、2026-10-21）**ステップ 5 のあとの記録の取り直し**: 直樹が手元で `--ai rerecord`（claude-sonnet-5-5）を流してコミットした（75c1736）。全体 33/33、構造の区切り 27/27、AI の区切り 5/5、求めているか 24/24。`--ai replay` と `pnpm test`（180 件）も緑。
   rerecord は使わなくなった記録を消さないので、再生で読まれなかった 11 件をクラウドセッションで消した（記録は 25 件）。
   注意: 最初の 1 回は直樹の手元が閾値をやめる前のコードのままで、外れが並んだ。取り直す前に `git pull` して先頭のコミットを確かめる。
   今の記録（47c43f1）はステップ 3・4 のあとも再生で全部当たっている（プロンプトと入力が変わっていない）が、ステップ 5 までの変更をまとめて新しい記録で確かめる
5. （済み、2026-10-22）0012 の未決 2 を WebSearch で調べた（`docs/research/2026-10-22-line-messaging-api.md`）。返さない見込み。実物での確認は 0016 の段取り 6
6. （済み）`record_sent` の返事期待は `Instant` で UTC にそろえる（`src/api/schemas.ts`）

## H7 の absence を途中まで回して分かったこと（2026-10-17、Cowork）

- s01 → 打診の提案・承認 → 属性の設定までは、指示と承認だけで回った。打診の文面に山本さんの発熱は出ていなかった
- 「明日（17日）」は 17 日に届いたので、直樹の判断で日付間違いとして 10/18 に読み替えた（`shift_date` と打診の文面の両方）
- スタンドは `kind=欠勤` を設定しなかった。欠勤タスクの件名は受信時の「明日(17日)」のまま
- バグ（直した）: スタンドが返事期待の期限を `+09:00` 付きで渡すと文字列のまま保存され、見回りが UTC の現在時刻と文字列で比べて 9 時間ずれていた
- バグ（直した）: Ingest の訂正で打診の適用先に付け直しても `DerivationReplied` が出ず、打診が sent のまま期限超過になるところだった
- s02（伊藤さんの承諾）を AI が欠勤タスクに付けた（confidence 0.6）。原因と、そこからの議論は `docs/adr/0009` の背景
- dev の DB には、s02 が欠勤タスクに付いた状態が残っている。回し直すときは seed から入れ直す

## 直樹に判断してもらうこと

- ~~**0044（Teams のチャット）の提案**~~ → 採用・実装した（2026-11-17、直樹）。論点 1〜3 は案のまま（グループのメンションなしはアテンションにしない・リストは 1 つ・除外の設定は持たない（未決 3））

- ~~**0021 の未決**: D1 か Durable Object の SQLite か~~ → D1（2026-10-23、直樹）。実装した
- **0020 の定義の単語**: 0012 の定義文の「テナントで 1 つの共有の実体」を「デプロイで 1 つの共有の実体」に読み替える。0021 を実装したので、単語を直樹が練る
- **0016 の最初のデータソース（UBS の Outlook に決まった。2026-10-22）**: どのメールボックスとフォルダから始めるか。段階 5 の前に決める
- **LINE の受け口（0019）**: 受け口は送信もサポートし、人の返事も受け口から送る方向（直樹）。送った分は観測された送信としてトピック索引に流す。設計に入るとき、返信の画面をどこまで作るか、push と reply の使い分け、LINE の userId と人（従業員・応募者・顧客・入居者）の紐づけ方を決める。
  その前に、UBS のアカウントの応答設定でチャットと Webhook を両方オンにできるか、既に Webhook URL を使うツールがないかを画面で確かめる

- **ステップ 7 で決めた細部**（計画と食い違いはないと判断したが、見てほしい）:
  1. 写しは `ThreadMirrored {threadId, dataSourceId, threadKey, fields, sourceRef}`。`fields` は変わった属性だけ（同じ値なら出さない。冪等）。名前はデータソースの `AttributeDef` で、トピック索引が読むのは `done`（boolean）と `assignee`（party）だけ。ほかは見せるだけ（業務の知識を持たない）
  2. 完了（`done: true`）はボールを「なし」にする（片付けと同じ扱い。`closedAtSource`）。片付けではないので `dismissed` は立たない。`filter=open` と期限の見回りから外れる。`done` が外れたら綴じた分からボールが決まる
  3. 誰の番: 持ち主（ThreadClaimed）＞ 担当者の写し ＞ シグナルのボール。担当者が読者のユーザーならその人の番（`by: assignee`）、読者でなければその相手（party）。Jira の状態が正（0010 の黒子）なので、担当者のコメントで相手にボールが移っても、担当者を変えないかぎり担当者の番
  4. 写しはシグナルで作られたスレッドにだけ入る（課題の作成の通知か、起票の記録）。課題キーのスレッドがまだなければ写さない（`no_thread`。ダミーは作成の通知を先に流す）。課題キーは `threadKey` のほか、起票の記録の `sent_ref` でも引く（スタンドが `thread_key` を付け忘れても同じスレッドに入る）
  5. 外のサービスのスレッドの属性はソースの写しなので `set_attribute` は断る（`invalid`。0014 の「写すか、書くか」）。書けるのは個人のメモのスレッドだけ
  6. Jira のトピック索引のユーザーのアカウント（能勢・加藤）をデータソースの送信元（`selfAddressIds`）に入れた。直接書いたコメントは観測された送信になり、スタンド経由のコメントの記録と統合される（H5）。`record_sent` の送信元は、送った人のアドレスがデータソースの送信元にあればそれ（なければ代表のアドレス）
  7. 担当者のアカウントが知らないもの（Directory にない）なら、写しは空（null）にする（誰の番にもならない）
  8. コネクタの `pull` は `items`（シグナルか写し）を返す。Webhook（`/webhooks/dummy/:tenant`）とダミーのキューも両方を受ける（`kind: "mirror"` で区別）。シナリオに `mirror` の行を足した（ID を使わないので AI の記録のキーは変わらない。記録の取り直しは要らなかった）

- **ステップ 5 で決めた細部**（計画と食い違いはないと判断したが、見てほしい）:
  1. 管理 UI は `/admin` 以下に置き、`timeline.html` と同じ `TIMELINE_TOKEN`（クエリ）で守った。ゲートウェイの認証は通さない（運用者の確認用。全データソースが見える）
  2. list_threads の `since` は「スレッド自身か、見えるリンク先の updatedAt が since より後」。持ち主・リンク・属性の操作も updatedAt を動かすので差分に入る
  3. スキルの SKILL.md は murmur のリポに下書きを置いた（`docs/stand/skill-murmur.md`）。スキルのリポに入れたあとも、本体の API を変えたらこちらとスキルの両方を直すか、下書きを消すかを決めてほしい

- **ステップ 4 で決めた細部**（計画と食い違いはないと判断したが、見てほしい）:
  1. 計画の record_sent の「元のスレッド」を 2 つに分けた: `reply_to_thread_id`（返事をしているスレッド。送ったシグナルがそこに入る）と `source_thread_id`（送る元。経路 sent で結ぶ）。
     LINE 公式アカウントのように 1 つのデータソースで「欠勤のスレッドから打診を送る」とき、同じデータソースでも別のスレッドにしたいので、データソースが同じかどうかでは決められない
  2. 記録 → 観測の順の統合では、観測にイベントを出さない（シグナルは 1 本、状態も変わらない）。観測が届いた事実は残らない。残したければ軽いイベントを足す
  3. 返事期待は、どの受信でも消える（「了解」のような求めていない返事でも）。求めていない受信でボールが「なし」になるのと揃えた
  4. 手放すと仕分け待ちに戻るのはステップ 3 のまま。片付けたスレッドは期限超過にしない
  5. どこにも結ばれなかった観測された送信のスレッドを「送った本人の仕分け待ち」に出す（計画の投影の節）は入れていない。組織のメールボックスでは送った本人が分からない。読者 1 人のデータソースならすでに本人の「自分の番」の対象だが、ボールが相手なので出ない。前提の指標（結ばれなかった送信の件数）として数えるのがよいと思う
  6. 宛先は `to`（アドレス）か `to_party_ids`（そのチャネルの有効なアドレスに直す）。受信と同じ sent_ref を渡すと conflict
- **ステップ 3 で決めた細部**（計画と食い違いはないと判断したが、見てほしい）:
  1. 仕分け待ちから、構造で誰の番かが決まるスレッド（読者が 1 人のデータソース、受信の宛先に読者）を外した（計画の「誰の番か」の 1 のとおり）。
     そのため absence の補充依頼（LINE 公式アカウントは読者が木村 1 人）は、仕分け待ちではなく木村の「自分の番」に出る（ステップ 2 の expected を直した）
  2. 持つ・引き継ぐは、今のボールがどこにあってもボールをその人へ移す（相手待ちでも）。手放すと「こちら」（仕分け待ち）に戻る。持ち主がいる間に「求める受信」が来ればボールは持ち主へ
  3. `link_threads` の経路は、結び候補（アンカーの一致）から張れば anchor、そうでなければ manual をコアが付ける（API で経路は選ばない。0014 の未決 4 の「候補から張った印」の読み方）
  4. unlink は別のイベントにせず `ThreadLinked` の `op: unlink` にした（イベントを増やさない）。外すのは片端が見えていればできる（辺は見えるので）。張るのは両端が見える人だけ
  5. メモのシグナルは direction outbound（from が本人 = こちら）、channel `note`。件名は title、なければ本文の最初の行（0014 の未決 2）。メモのスレッドは持ち主を持たない（claim は invalid）
  6. 結び候補は「キー（threadKey・jiraKeys・prRefs）を 1 つでも共有する見えるスレッド」。課題キー同士だけでなく、同じ課題キーに触れた Slack と PR も候補になる（0014 の未決 3 は「見えるものだけ」のまま）
  7. 導出したボールは見えるリンク先だけ、片付けたリンク先は数えない。自分の番と相手待ちが混ざらず、仕分け待ちや他人の番が混ざれば none。`my_turn` の一覧にメモのスレッドは入れない（リンク先が入る）。`mine` は閉じたものも返す
  8. 持たせられるのはそのデータソースの読者（User を持つ Party）だけ

- ステップ 2 で決めた実装の細部（計画と食い違いはないと判断したが、見てほしい）:
  1. 片付けたスレッドにアンカーで新しいシグナルが来ても開き直さず、`activeSinceDismissed` で知らせるだけにした（外のソースのスレッドにも 0014 の 4 を当てた）。仕分け待ちには出ないので、スタンドが `activeSinceDismissed` を見て開き直す運用になる
  2. `SignalThreaded.by` に `no_match`（どの規則にも当たらず候補もない → 新しいスレッド）を足した。計画のイベントの表に書き足した
  3. アンカーに `threadKey`（Jira の課題キー・PR。ソースが元から持つ区切り）を足し、一致しなければ AI に聞かず新しいスレッドにした。メールの In-Reply-To や Slack の thread_ts は「一致すれば続き」だけで、ないときは AI が区切る
  4. v1 の派生・承認・送信・期限の見回り・属性を、計画より早くステップ 2 で外した（タスクと派生に結びついていて、スレッドの上に移す意味がないため）。期限の見回りはステップ 4、属性はステップ 3 で戻る
- `docs/adr/0014` の未決 2〜5（急がない。ステップ 3 までに決まっていればよい。1 の `ThreadDismissed` の二役は「同じイベントで始める」と決めた）
- `docs/adr/0013` の未決 3〜5（急がない。1 の単語と 2 の自動作成の範囲は 0014 で解消）
- `docs/adr/0012` の未決 2〜5（急がない。未決 1 は 0013 で解消）
- `docs/adr/0002`（提案）: テストを `@cloudflare/vitest-pool-workers` ではなく Node の vitest と pglite で回している。計画からの逸脱
- `docs/adr/0003` の未決: 本体が JWKS を設定値で持つか、ゲートウェイから取りに行くか（今は設定値）
- `docs/adr/0007`「量の見通し」の 6: 実メールの本文が残る記録（`recordings`）をどこに置くか。並行トラック（実データでの試用）の前提
- 2026-10-17 に決めたこと（参考）: 0008（業務の知識を持たない）・0009（2 層のリスト）・0010（黒子）・0011（正本はリポジトリ）・0012（判断の台帳、外には書かない）は採用。2026-10-20 に 0013（チームの共有は既存のツール）・0014（エンティティはスレッドの 1 種類）を採用し、計画 v2 もレビュー済み

## v1 の H6 の記録で分かったこと（2026-10-16、claude-sonnet-5-5。v2 の Ingest の設計に反映した）

| シナリオ | 全体 | アンカー | AI のみ | confidence |
| --- | --- | --- | --- | --- |
| repair-estimate | 6/6 | 2/2 | 3/3 | 0.96 0.96 0.95 |
| development | 8/9 | 5/5 | 3/4 | 0.80 0.90 0.60 0.85 |
| absence | 4/5 | - | 4/5 | 0.90 0.72 0.85 0.80 0.93 |
| complaint | 4/4 | 2/2 | 2/2 | 0.93 0.93 |

- 外れた 2 件はどちらも正解が ignore のシグナル（development s07 の CI 成功通知、absence s04 のスタンプだけの返信）。Claude はどちらも ignore を選ばず、既存タスクに attach した（confidence 0.60 と 0.80）。理由は「経過として履歴に残す価値がある」「直前の連絡の続き」
- 16 件の AI 判断で ignore が 0 件なので、confidence の分布から `IGNORE_CONFIDENCE_THRESHOLD` を決める材料がない。初期値は 0.8 のまま据え置く
- 対策の候補（判断待ち）: プロンプトの「迷ったら ignore より new」が attach にも効いて、拾いすぎに倒れている。ignore の例（CI の成功通知、スタンプだけ）をプロンプトに足すか、「付けても誰の行動も変わらないなら ignore」と書くか。プロンプトを変えたら `--ai rerecord` で取り直す
- `pnpm scenario verify all --ai record`（と `--ai replay`）は、上の 2 件が expected.json と食い違うので終了コード 1 になる。テストの合否は 4 シナリオ合算の一致率で見ている

## v1 の既知の制約（v2 で作り直す部分も含む）

- 外部派生の送信に失敗すると、派生は approved のまま止まり、再送する手段がない
- コネクタの取得位置（cursor）を保存していない。`pollConnectors` は毎回 `pull(principal, null)` を呼ぶ（性能の話なので、実業務を観察させる段階で考える。0007）
- Ingest の候補タスクは更新の新しい open タスク 20 件だけ。タスクが増えると正しい attach 先が落ちて new に倒れる（0007）
- 派生を起こすのはスタンドだけで、Ingest は提案しない（`docs/adr/0005`）
- 投影は書き込みのたびにテナント分を丸ごと入れ替える（`docs/adr/0004`）。件数が増えると遅い
- `timeline.html` は `TIMELINE_TOKEN` を知っている人には全リストが見える（確認用）
- シナリオの文字列で `$` から始まるものは束縛として置き換えられる（本文に `$100` などを書くと失敗する）

## このセッションの環境で分かったこと

- 2026-10-17: クラウドセッションが書いた ADR（0007・0008）が `origin/ccr-*` のブランチに残ったまま main に入っていなかった。セッションの始めに `git fetch` して、main 以外のリモートのブランチに未マージの作業がないかを見る
- 2026-10-17: `v*` のタグは CI が prod にデプロイする。記録用のタグは `proto-v1` のように別の名前にする
- 2026-10-17: 判断専用のモデル Jev（TypeSafe AI、2026-09 公開）は WebSearch で調べた。振り分けのモデルの候補（0010、計画 v2 の「記録・再生」）
- 2026-10-17: boid（novshi-tech/boid）は公開リポジトリで、クラウドセッションから `git clone --depth 1 https://github.com/novshi-tech/boid` で読める（push は不可）。
  トピック索引の下敷きになった計画は `docs/plans/` の `cross-project-issue-triage.md`・`ingestion-identity.md`・`card-next-step-and-timeline.md`・`card-model-cleanup.md`

- 直樹のローカル（Linux、GUI なし）で動いた。Claude のメモリはある
- 自動モードの判定で止められたこと: 環境変数の `ANTHROPIC_API_KEY` を `wrangler secret put` でクラウドへ送る（直樹が `!` で実行した）、`issue_token` で得たトークンをファイルに書く（トークンは curl の引数に直接書けば通った）。CI の再実行は直樹の確認を待った
- `npx neonctl` は API キーを渡しても止まって返ってこない。Neon は `https://console.neon.tech/api/v2` を curl で呼ぶ（プロジェクト一覧には `org_id=org-broad-river-99881946` が要る）
- Neon の組織には ubs-apps の本番プロジェクト `ubs-app`（damp-bread-05008141）もある。murmur では触らない
- 2026-10-21: `dev.env` の `DATABASE_URL` が Neon の murmur プロジェクトの `main` ブランチ（テーブルなし）の接続文字列になっていて、`pnpm seed` が `relation "events" does not exist` で落ちた。`dev` ブランチの接続文字列（プール用でよい）に直して通った。Neon はブランチごとにエンドポイント（`ep-...`）が違う。migrate・seed の前にホスト名を確かめる
- `~/.config/murmur/dev.env` の値はクォートしておく（接続文字列の `&` でシェルが割れ、エラー表示にパスワードが出た。2026-10-17 にロール neondb_owner のパスワードをリセット済み）
- `! gh secret set ...` は端末の入力欄が出ない。秘密の入力は直樹に別のターミナルでやってもらう
- ゲートウェイの本番 `wrangler.jsonc`（git 管理外）を書き換える前の控え: 前セッションの scratchpad にあるだけで、次のセッションからは見えない。差分は `services` の 1 行と `SERVICES.murmur` だけ

- クラウドセッションの git の経路ではリモートのブランチを削除できない（push --delete が切断される）。削除は GitHub の画面で
- 空のリポに最初に push したブランチが既定ブランチになる。新しいリポでは最初に main を push する
- このセッションには Claude のメモリがないので、申し送りはこのファイルに置く
