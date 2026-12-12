import postgres from 'postgres';
import { env } from './env.js';

export const sql = postgres(env.databaseUrl, {
  max: 10,
  transform: postgres.camel,
  onnotice: () => {},
});

export type Sql = typeof sql;
// トランザクションの中でも外でも同じ関数を使えるようにする
export type Queryable = postgres.Sql | postgres.TransactionSql;
