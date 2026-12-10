import { sql } from 'kysely';
import { env } from '../config/env.js';
import { isPostgresUrl, postgresConnection, sqliteConnection, type Connection } from './connection.js';

let shared: Connection | null = null;

/** The bot's one connection for every record store, made on first use. */
export function connection(): Connection {
  shared ??= isPostgresUrl(env.DATABASE_URL)
    ? postgresConnection(env.DATABASE_URL)
    : // Opened on first use, so a Postgres deployment never opens the SQLite file.
      sqliteConnection(async () => (await import('./client.js')).db);
  return shared;
}

/** Opens the connection and runs one query: throws when the database cannot be reached. */
export async function checkConnection(): Promise<Connection['kind']> {
  const opened = connection();
  await sql`select 1`.execute(opened.db);
  return opened.kind;
}
