# 星灯りの旅団 — Starlight Chronicle

日本語で遊べる、オリジナルのターン制ブラウザRPGです。4人の旅団で各地を旅し、魔物を倒して装備を整え、3体のボスに挑みます。

鍛冶の街ヴァルの鍛冶屋では、集めた素材とゴールドでレア以上が確定した装備を作製でき、コモン・アンコモンの装備を定価で購入することもできます。街の酒場では、その街にいる冒険者を一覧して個別の能力や現在地を確認できます。冒険者はセーブごとに独立しており、探索や道中の行動に応じて隣の地点へ移動することがあります。

## PCで遊ぶ

[Node.js](https://nodejs.org/) 24以上を入れ、このリポジトリをダウンロード（またはclone）します。`npm ci` は不要です。インターネットにつながっていなくても遊べます。

| OS | 起動方法 |
| --- | --- |
| Windows | `start-windows.bat` をダブルクリック |
| macOS | `start-mac.command` をダブルクリック |
| Linuxなど | `npm start` |

ブラウザで <http://127.0.0.1:4180/> が開きます。遊んでいる間は、起動時に出る黒い画面（ターミナル）を閉じないでください。データ管理画面は <http://127.0.0.1:4180/admin/> です。

- 進行は、遊んでいるブラウザに自動保存されます。別のブラウザで開くと、進行は別になります。
- 設定の「セーブ管理」から、PC内のデータベースへのバックアップと、ファイルへの書き出し・読み込みができます。ブラウザの履歴やサイトデータを消すと自動保存も消えるため、ときどきバックアップしてください。
- バックアップと編集した定義は、アプリのフォルダーとは別の場所に保存します。Windowsは `%LOCALAPPDATA%\StarlightChronicle`、macOSは `~/Library/Application Support/StarlightChronicle`、Linuxは `~/.local/share/starlight-chronicle` です。

### ChatGPTのSites版から進行を移す

1. 普段遊んでいる端末で[Sites版](https://starlight-chronicle-rpg.tomo27tomo84.chatgpt.site)を開き、設定の「クラウドセーブ」で「現在の進行をクラウドへ保存」を押します。
2. PCのブラウザで、Sites版にログインしたまま <https://starlight-chronicle-rpg.tomo27tomo84.chatgpt.site/api/save> を開き、表示された文字をファイルに保存します（Ctrl+S、Macは⌘+S）。拡張子は `.json` にします。
3. データ管理画面で定義を公開したことがある場合だけ、Sites版の管理画面で公開中の版を「JSONを書き出す」で保存し、PC版の管理画面で「JSONを取り込む」から「この版を公開」まで行います。進行より先に移してください。
4. PC版の「セーブ管理」の「ファイルから読み込む」で、手順2のファイルを選びます。

## 開発

```sh
npm ci
npm run dev
```

開発サーバーは <http://127.0.0.1:4173/> で、遊ぶときとは進行もデータベースも別です。生成済みのフロント用データはGitに含まれています。`content/game.json` や `shared/` を変更したときは `npm run content:sync` を実行します。リポジトリは[GitHub](https://github.com/tanaka27/gptwork-rpg-game)（`main`）です。

## 文書

仕様、構成、開発手順などは[文書索引](docs/README.md)から参照してください。
