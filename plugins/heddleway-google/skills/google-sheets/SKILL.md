---
name: google-sheets
description: Google スプレッドシート(Google Sheets)のセルの読み取りと書き込み、行の追加・挿入・削除、新規作成、シート(タブ)の追加、書式・プルダウンの編集を Heddleway 経由で行う。「このスプレッドシートを読んで集計して」「表の最後に 1 行足して」「ステータスの列を完了にして」「新しいスプレッドシートを作って」など、ゲートウェイに登録された Google アカウントのスプレッドシートの中身を扱う依頼で使う。ファイルの検索・移動・共有・Excel への書き出しは google-drive スキル。
---

# Google Sheets API

`heddleway` スキルでサービス `sheets` の認証情報を選ぶ。数回で済む読み書きは MCP の `api_get` / `api_request`、大量の行はスクリプト(`issue_token` の `token` と `base_url` を `GW_TOKEN` / `GW_BASE_URL` に設定)で呼ぶ。上流の Google トークンはゲートウェイが管理する。

接続はサービスごとに 1 つ。複数の組織のゲートウェイがつながっていれば、`heddleway` スキルの「コネクタの選び方」で組織のコネクタを選ぶ。Drive の認証情報とは別に選ぶ。同じ OAuth クライアント ID でも、接続したアカウントが同じとは限らない。

スプレッドシート ID は URL `https://docs.google.com/spreadsheets/d/<ID>/edit` の `<ID>`。名前でしか分からないときは、`google-drive` スキルで `mimeType='application/vnd.google-apps.spreadsheet'` を検索して ID を調べる。

## 読む

```sh
GW="${CLAUDE_SKILL_DIR}/scripts/gw_request.py"
python3 "$GW" GET sheets /v4/spreadsheets/{id} -q 'fields=properties(title,timeZone),sheets.properties(sheetId,title,index,gridProperties)'
python3 "$GW" GET sheets '/v4/spreadsheets/{id}/values/案件一覧!A1:H'
python3 "$GW" GET sheets /v4/spreadsheets/{id}/values:batchGet -q 'ranges=案件一覧!A1:H' -q 'ranges=設定!A:B'
```

- 先に 1 行目の `fields` 付きの取得で、シート名と `sheetId` を確かめる。`fields` なしは書式まで返って大きくなる。
- 範囲は A1 形式。シート名に空白や記号があれば `'売上 2026'!A1:C` のように引用符で囲む。`A2:H` は最後の行まで。
- 値は画面の表示どおりの文字列(`FORMATTED_VALUE`)で返る。計算に使うなら `valueRenderOption=UNFORMATTED_VALUE`(日付はシリアル値。文字列で欲しければ `dateTimeRenderOption=FORMATTED_STRING` を足す)、数式を見るなら `valueRenderOption=FORMULA`。
- 行末と範囲の終わりの空のセルは省かれる。行の長さがそろわない前提で、見出しの列の位置から読む。

## 書く

```sh
python3 "$GW" PUT sheets '/v4/spreadsheets/{id}/values/案件一覧!D5' -q valueInputOption=RAW --json '{"values": [["完了"]]}'
python3 "$GW" POST sheets /v4/spreadsheets/{id}/values:batchUpdate --json @values.json
python3 "$GW" POST sheets '/v4/spreadsheets/{id}/values/案件一覧!A1:H:append' -q valueInputOption=RAW -q insertDataOption=INSERT_ROWS --json '{"values": [["新しい案件", null, "未着手"]]}'
```

- 離れたセルをまとめて書くときは `values:batchUpdate`。ボディは `{"valueInputOption": "RAW", "data": [{"range": "案件一覧!D5", "values": [["完了"]]}, {"range": "案件一覧!K5", "values": [["..."]]}]}`。
- `valueInputOption`: `RAW` は書いたとおりの値、`USER_ENTERED` は画面で打ったときと同じ解釈(`2026-12-28 8:16` は日時、`=SUM(A1:A3)` は数式)。文章は `RAW`、日付と数式は `USER_ENTERED` にする。1 回の呼び出しに 1 つなので、混ざるときは分ける。
- `null` のセルは飛ばされて元の値が残る。空にするには `""` を書く。
- 行番号は、ほかの人の並べ替えや挿入で変わる。書く直前に見出しと目印の列を読み直して行を決め、書いたあとに読み返す。画面のフィルタは API の結果に影響しない。
- `append` は、範囲の中の表を見つけてその次の行に書く。応答の `updates.updatedRange` で書いた場所を確かめる。

## 行・シート・書式

POST `/v4/spreadsheets/{id}:batchUpdate` に `{"requests": [...]}` を送る。1 つでも失敗すると全体が適用されない。範囲は `sheetId` と 0 始まりの番号で、終わりは含まない(5 行目は `startIndex: 4, endIndex: 5`)。

- 行の挿入・削除: `insertDimension`(`inheritFromBefore: true` で上の行の書式を引き継ぐ)、`deleteDimension`。複数行の削除は下の行から並べる。
- 行をほかのシートへ移す: 値を書き込んで読み返したあとに、元の行を `deleteDimension`。
- シートの追加・名前の変更: `addSheet`、`updateSheetProperties`(`fields` に変える項目を書く)。
- 書式・日付の表示形式: `repeatCell` の `userEnteredFormat`。プルダウン: `setDataValidation` の `ONE_OF_LIST`。
- 新規作成: POST `/v4/spreadsheets` に `{"properties": {"title": "...", "locale": "ja_JP", "timeZone": "Asia/Tokyo"}}`。作成先はマイドライブの直下。Excel ファイルから作るときは `google-drive` スキルで変換してアップロードする。

[batchUpdate のリクエスト一覧](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request)、[値の読み書き](https://developers.google.com/workspace/sheets/api/guides/values)。

## 実行範囲とエラー

書き込みと削除は、ユーザーが指定したスプレッドシートと範囲で行う。対象が曖昧なら確認する。明示的な実行指示がある操作に重ねて承認を求めない。`append` や作成がタイムアウトしたら、書き込まれていないか読み直してから再試行する。

スコープは `spreadsheets`。ファイルの移動・共有・削除・書き出しは `google-drive` スキルを使う。403 はファイルのアクセス権、保護された範囲、Google のエラー本文を確認する(`has not been used in project` は、Google Cloud のプロジェクトで Google Sheets API が有効になっていない)。400 の `Unable to parse range` は、シート名の間違いか引用符の不足。ゲートウェイの再接続エラーは案内された URL を使う。429 はレート制限で、ユーザーごとに読み書きそれぞれ毎分 60 回。まとめて `batchGet` / `batchUpdate` にする(1 回で 1 回と数える)。
