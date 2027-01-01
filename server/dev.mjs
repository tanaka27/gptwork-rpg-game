// 開発・テスト用。遊ぶときのサーバー（start.mjs）とはポートもDBも分ける。
import { startServer, closeOnSignal } from './app.mjs';

const app = await startServer({
  port: Number(process.env.PORT || 4173),
  dbPath: process.env.RPG_DB_PATH || '.local/rpg.sqlite',
});
closeOnSignal(app);
console.log('RPG + SQLite ' + app.url);
