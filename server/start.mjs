// 遊ぶときの入口。サーバーを起動し、既定のブラウザでゲームを開く。
// 古いNode.jsでも案内を出せるように、サーバー本体は版の確認後に読み込む。
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

// ブラウザの保存はポートごとに分かれるため、変えると進行が見えなくなる。
const port = Number(process.env.PORT || 4180);
const url = `http://127.0.0.1:${port}`;

// アプリのフォルダーを入れ替えても消えないよう、利用者ごとのデータ置き場に保存する。
function dataDirectory() {
  const home = os.homedir();
  if (process.platform === 'win32')
    return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'StarlightChronicle');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'StarlightChronicle');
  return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'starlight-chronicle');
}

function openBrowser() {
  if (process.env.RPG_NO_BROWSER) return;
  const [command, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true });
  child.on('error', () => console.log('ブラウザを自動で開けませんでした。上のURLを開いてください。'));
  child.unref();
}

async function alreadyRunning(appHeader) {
  try {
    const response = await fetch(url + '/api/health', { signal: AbortSignal.timeout(3000) });
    return response.headers.has(appHeader);
  } catch {
    return false;
  }
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 24)
    throw new Error(`Node.js 24以上が必要です（現在は ${process.version}）。https://nodejs.org/ から入れ直してください。`);
  const { startServer, closeOnSignal, appHeader } = await import('./app.mjs');
  const dbPath = process.env.RPG_DB_PATH || path.join(dataDirectory(), 'rpg.sqlite');
  try {
    closeOnSignal(await startServer({ port, dbPath }));
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    if (!(await alreadyRunning(appHeader)))
      throw new Error(`ポート ${port} を別のアプリが使っています。そのアプリを終了してから、もう一度起動してください。`);
    console.log('すでに起動しています: ' + url);
    openBrowser();
    return;
  }
  console.log('星灯りの旅団を起動しました: ' + url);
  console.log('保存先: ' + dbPath);
  console.log('遊んでいる間は、この画面を開いたままにしてください。終了するときは Ctrl+C を押すか、この画面を閉じます。');
  openBrowser();
}

main().catch(error => {
  console.error('起動できませんでした: ' + error.message);
  process.exitCode = 1;
});
