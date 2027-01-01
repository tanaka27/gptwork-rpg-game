# 開発・検証手順

担当・承認・反映のルールはエージェント別ルール（[AGENTS.md](../AGENTS.md) / [CLAUDE.md](../CLAUDE.md)）、commit・push・Sitesデプロイの手順は[反映手順](RELEASE.md)を参照してください。ここには開発とテストのコマンドだけを記載します。

## 開発サーバー

Node.js 24以上とnpmを使います。依存関係を初めてセットアップするときは `npm ci` を実行します。

```sh
npm ci
npm run dev
```

遊ぶときの `npm start`（`server/start.mjs`、ポート4180、利用者のデータ置き場のDB）とは分かれています。`npm start` も `PORT`・`RPG_DB_PATH` を受け付け、`RPG_NO_BROWSER=1` でブラウザを開かずに起動します。

`npm run dev` は `server/dev.mjs` を起動し、`127.0.0.1:4173` でフロントとNode/SQLite APIを配信します。通常のSQLiteファイルは `.local/rpg.sqlite` です。必要な場合は `PORT` と `RPG_DB_PATH` でローカル値を指定できます。ゲーム定義や共通ロジックを変更したときは `npm run content:sync` で `dist/data.generated.js`、`dist/data/game.json`、`dist/shared/` を更新します。これらのファイルは生成物です。

WorkerのビルドにはImageMagick 7とWebP delegateが必要です。`convert` と `identify` がPATH上にあることを確認してください。`npm ci` ではインストールされないOS依存ツールです。`npm run build` と `npm run package:site` は不足時に失敗します。開発サーバーはPNG原本をimage/png、WebP素材をimage/webpで配信します。WorkerビルドではPNG原本を変更せず、配信用バイトだけをWebPへ変換し、元と同じURLでimage/webpとして配信します。変換は原則lossless（画素は原本と同じ）です。表示に対して大きすぎる画像だけは、`scripts/image-delivery.cjs` の規則で配信用に縮小・非可逆圧縮します（背景2枚は品質80、初期4人の顔は320pxに縮小して品質85）。規則の対象のPNGがない場合、ビルドは失敗します。同梱フォント `dist/fonts/`（@fontsource-variableの文字範囲別WOFF2）はWorkerの容量上限に収まらないため、Workerビルドだけ `fonts/fonts.css` をGoogle Fontsの読み込みに置き換えます。冒険者のWebP画像は512×768、1枚50 KiB以下、100枚合計3.5 MiB以下が必要です。ビルド後のWorker gzipは10 MiB未満でなければ失敗します。

Workerは埋め込み素材を `server/static-assets.mjs` で配信します。ビルド時に配信内容のハッシュをETagとして付け、`If-None-Match` が一致すれば304を返します。画像はURLに版の番号がないため `public, max-age=3600, stale-while-revalidate=86400`（1時間は再検証なし、その後1日は古い版を表示しながら裏で再検証）、HTML・JS・CSSは `no-cache`（毎回再検証し、変わっていなければ304）です。開発サーバーはETagを付けず、常に `no-cache` で全文を返します。画像を差し替えたあとは、閲覧中のブラウザで最大1時間ほど古い画像が出ることがあります。

ビルド後は `npm run qa:worker-assets` でWorker画像URL、WebP MIME、キャッシュ方針とETagでの304、画素同一性（規則の対象は、大きさ・原本とのPSNR 30dB以上・PNGの4分の1以下の容量）を確認できます。この検査にはImageMagickの `compare` も必要です。

手書きのクライアントJS・CSS（`dist/*.js`、`dist/*.css`）と `shared/*.js` はPrettier（設定は `.prettierrc.json`、生成物は `.prettierignore` で除外）で整形します。変更後は `npm run format` を実行し、`shared/` を変えた場合はその後に `npm run content:sync` します。`npm test` は最初に `npm run format:check` で整形済みかを確認します。HTMLテンプレートやSVGを含む文字列は整形されないため、一部は長い行のまま残ります。

## テストとブラウザ検証

```sh
npm test
npm run test:e2e
npm run qa:e2e-fixtures
```

`npm test` は整形の確認と、定義・ゲームロジック・パーティ操作・SQLite APIのテストを実行します（対象は `package.json` の `test`。APIテストは失敗時だけ詳細を出すdot形式）。ゲームロジックのテストは `tests/game/` に機能別に分かれており、`node tests/game/travel.test.cjs` のように1件だけ実行できます。操作や画面の回帰は `@playwright/test` の `npm run test:e2e` を使います。E2Eは機能別のspecに分かれ、retryは0（CIでも再試行しない）です。この2つは目的が異なり、片方の成功で他方を確認済みと扱いません。テスト用のChromiumは `npx playwright install chromium` で準備します。利用可能なChromiumを使うときは `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` に実行ファイルを指定します。

### どのテストを選ぶか

| 変更 | まず実行する範囲 | 追加で確認すること |
| --- | --- | --- |
| 定義・計算・セーブ検証 | `npm test` と変更した層の既存テスト | 保存形式・移行・旧定義が関係すれば対応するAPI/E2Eケース |
| API・SQLite・管理画面・クラウド保存 | APIテストと `tests/e2e/backend.spec.cjs` | 管理UIに変更があればadminのdesktop/mobile両project |
| ゲーム画面・操作 | 変更した `tests/e2e/*.spec.cjs` | gameのdesktop/mobile両projectで操作後の状態・画面・consoleを確認 |
| レイアウト・意味構造・非ボタンの当たり判定 | 関係する画面E2Eと、必要なら `qa:mcp`（[手順](PLAYWRIGHT_MCP.md)） | MCPで探索した場合も回帰E2Eは省略しない |
| 起動、共通fixture、保存、共有UI/CSS、Playwright設定 | `npm test` を含む関連logic/APIと `npm run test:e2e` 全体 | console fixture、desktop/mobile両方、管理系DB分離を含めて回帰 |
| 文書だけ | Markdownのリンク・相対参照・記述整合 | ゲーム動作の再検証は不要 |

変更specだけを両viewportで先に実行し、統合前に全E2Eを実行します。対象specを選ぶ例は次のとおりです。

```sh
npm run test:e2e -- --project=game-desktop tests/e2e/battle-status.spec.cjs
npm run test:e2e -- --project=game-mobile tests/e2e/battle-status.spec.cjs
npm run test:e2e -- --project=admin-desktop tests/e2e/backend.spec.cjs
npm run test:e2e -- --project=admin-mobile tests/e2e/backend.spec.cjs
```

画面に見える名前や役割は `getByRole` / `getByLabel` 等のsemantic locatorを優先し、動的な状態はPlaywrightのweb-first assertionで待ちます。製品関数を直呼びする `page.evaluate` は、操作の代用にせず、再現用の初期状態準備や読み取りに使います。固定sleepは状態をassertできないCSS演出などに限り、理由をテスト内に残します。テスト生成・修復時も、失敗した操作をskipしたり、期待を弱めたり、無条件retryで通過扱いにしません。

### E2Eの構成

`npm run test:e2e` は一回の実行ごとに新しいSQLiteを `work/playwright/<run>/` に作り、開発DB・別runから状態を分離します。gameと管理APIの書込みを分けるため、設定は4つのprojectを使います。`game-desktop` / `game-mobile` はゲームspecだけを、`admin-desktop` / `admin-mobile` は管理・クラウドAPIを変更する `backend.spec.cjs` だけを実行します。各projectは別のlocalhost portとSQLiteを使い、backend specは各viewport内でserialのままです。4 projectはdesktop 1440×900とmobile相当390×844の2 viewportを保ちます。mobileはPC上のChromiumによる幅の確認で、iOS/Android実機確認とは別です。

共通fixture（`tests/e2e/fixtures.cjs`）は、送り回数を数えるspecのため戦闘メッセージを手動送りにします（`messageMode` option、既定 `manual`）。戦闘メッセージを送ったかどうかは、文の変化ではなく、メッセージ欄 `#fieldMessage` の通し番号 `data-message-seq` で判定します（同じ文が続くことがあるため）。`tests/e2e/party-helpers.cjs` の `messageSeq` と `expectMessageAdvanced` を使ってください。通常戦の敵の数も、E2Eとロジックテストの既定で4体に固定します（E2Eは `encounterSize` option、ロジックテストは `boot` の引数）。ランダムな体数を確認するspecは `test.use({encounterSize:null})` で外します。自動送りを確認するspecは `test.use({messageMode:null})` で外します（例：`message-auto.spec.cjs`）。ロジックテストの `tests/game/boot.cjs` も同じく手動送りが既定です。

装備のドロップ（`rollEquipmentDrop`・`GameRules.rollGear`・`addGear` に乱数関数を渡す場合）は、乱数が0以上1未満の数値でないと `RangeError`（「抽選の乱数は0以上1未満の数値が必要です」）を投げ、所持品を変えません。テストで用意する乱数の列は、13%判定・候補・レアリティ・追加効果ごとの能力と倍率（レジェンダリーなら4組）の分だけ必要です。足りないと、どこで尽きたかがエラーで分かります。

### Playwright MCPによる探索

探索やaccessibility snapshotの確認に `npm run qa:mcp` を使う場合だけ、[Playwright MCPの手順](PLAYWRIGHT_MCP.md)を読みます。

## コンテンツ検査とDB

`npm run content:check` は初期定義を検証します。`npm run content:sync` は定義と共通処理をフロント用に同期します。スキーマ変更は `npm run db:generate` で新しいmigrationを作成し、適用済みSQLを変更しないでください。

## 作業完了

変更内容に対応する検証を記録し、未実施の確認を明示してください。Markdownを変更した場合は相対リンク、見出し、重複した説明、古い断定、表と本文の食い違いを確認します。検証結果は[CHANGELOG.md](../CHANGELOG.md)か案件の設計書に記録し、現行仕様・手順の正本へ日付ごとの結果を追記しないでください。

## E2Eが失敗したとき

`trace: retain-on-failure`、全テストで撮影するscreenshot（`screenshot:'on'`）、HTML reportを診断に使い、project・viewport・専用DB・seedや初期saveを確認して失敗を再現します。`tests/e2e/fixtures.cjs` は各contextのconsole error/pageerrorを検査し、現在のproject origin以外への通信を止めます。アプリは外部と通信しないため、外部へのrequestは失敗として扱います。許可するconsole失敗は、個別に宣言したオフラインAPI requestだけです。未知の `net::ERR_FAILED` を文字列だけで無視しません。`npm run qa:e2e-fixtures` は正常な起動と、外部request・未知console/pageerrorを失敗にする負例を子Playwright runnerで確認し、証跡を `work/playwright-fixture-probe/` に保存します。

一部specには以前からの個別console/pageerror listenerも残っています。これらはケース内の補助診断です。合否を決めるのは共通fixtureで、個別listenerの広い `net::ERR_FAILED` 条件が未知エラーを許可することはありません。
