# 開発引き継ぎ

この文書は現在の構成、正本、変更箇所、保存互換性、既知の制約を示します。文書全体の入口は[文書索引](README.md)、数値やゲームルールは[ゲーム仕様](GAME_SPEC.md)、APIとDBは[バックエンド仕様](BACKEND.md)、実行・テストは[開発手順](DEVELOPMENT.md)、ビルド・公開は[反映手順](RELEASE.md)を参照してください。

## 現行構成

- フロントは `dist/` のHTML/CSS/JavaScriptです（敵画像は `dist/assets/monsters/`、地図などのSVGは `dist/game.js` 内で生成）。`dist/data.generated.js`、`dist/data/game.json`、`dist/shared/` は生成物で、初期定義は `content/game.json`、共通処理は `shared/` にあります。
- `dist/bootstrap.js` が公開・同梱・キャッシュ・戦闘中の定義を選び、`storage.js`、`combat.js`、`game.js`、`party.js`、`cloud-save.js` を起動します。
- `server/worker.mjs` は本番Workerの入口で、静的素材は `server/static-assets.mjs`（ETag・キャッシュ方針）で配信します。`server/api.mjs` はPC版とWorkerで共有するAPIです。PC版の本体は `server/app.mjs`（Node.js 24とSQLite）で、遊ぶときの入口が `server/start.mjs`、開発・テストの入口が `server/dev.mjs` です。Sites版はWorker ESMとD1を使います。詳細は[BACKEND.md](BACKEND.md)を正本とします。
- 初期定義は同梱JSON、公開中の定義はD1の公開版が正本です。編集・プレビューは管理画面/APIを通します。同期や公開版の詳細は[バックエンド仕様](BACKEND.md)を参照してください。

## 変更箇所の地図

| 変更内容 | 主な正本 |
| --- | --- |
| 世界、人物、敵、装備レアリティ・追加効果、道具、習得条件などの初期定義 | `content/game.json`、[GAME_SPEC.md](GAME_SPEC.md) |
| 画面、状態遷移、操作 | `dist/game.js`、`dist/party.js`、`dist/bootstrap.js` |
| 戦闘計算 | `shared/rules.js`、`dist/combat.js` |
| データ管理画面（定義の編集UI、装備の抽選ルールの専用フォーム） | `dist/admin/admin.js`、`dist/admin/style.css` |
| レイアウトと画面装飾 | `dist/workspace.css`、`dist/style.css`、[DESIGN.md](DESIGN.md) |
| 定義・セーブの検証とゲーム計算 | `shared/content.js`、`shared/save.js`、`shared/rules.js`、`shared/quests.js`、`shared/crafting.js`（鍛冶屋のレシピと購入品）、`shared/adventurers.js` |
| API、DB、Worker | `server/`、`db/`、`drizzle/`、[BACKEND.md](BACKEND.md) |
| 定義同期と公開用ビルド | `scripts/`、[RELEASE.md](RELEASE.md#ビルドとパッケージ) |
| ロジック/API/ブラウザ検証 | `tests/` |

## 保存と互換性

- 保存キー `starlight-rpg-v1`・形式 `v:2`、旧 `v:1` からの移行、装備・`battleContent` の互換条件は[BACKEND.md](BACKEND.md#セーブと互換性)が正本です。保存構造を変えるときは、移行と既存データの保持を検証してください。
- ブラウザの保存はオリジン単位です。PC版で遊ぶときのポート4180を変えると進行が見えなくなるため、固定します。バックアップ（APIの `/api/save`）への保存・復元とファイルの読み込みは利用者の明示操作だけで行い、自動同期はありません。

## 既知の制約

- PC版への移行期間中です。利用者の進行がPC版へ移ったことを確認したあと、Sites専用のコード（`server/worker.mjs`、`server/static-assets.mjs`、`scripts/build.cjs`、`scripts/package-site.cjs`、`.openai/` など）と手順を削除する予定です。利用者の確認前に削除しないでください。
- WindowsとmacOSの実機での起動は未確認です。
- Sites版の本番APIと定義管理はSitesで認証された所有者だけが利用できます。Site identity、D1バインディング、閲覧範囲を保ち、認証情報を文書やソースに記載しないでください。
- モバイル幅のPlaywright検証はPC上のChromiumです。iOS/Android実機の確認とは別です。
- 実行コマンドは[DEVELOPMENT.md](DEVELOPMENT.md)、ビルド・公開は[RELEASE.md](RELEASE.md)、過去の検証結果や公開記録は[CHANGELOG.md](../CHANGELOG.md)を参照してください。
