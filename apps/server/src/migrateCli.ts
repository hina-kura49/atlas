// pnpm db:migrate から呼ぶ。サーバーにまとめたときに起動のたび走らないよう、migrate.ts とは分けている
import { sql } from './db.js';
import { migrate } from './migrate.js';

await migrate();
await sql.end();
