import { Kysely, PostgresDialect, SqliteDialect, type SqliteDatabase } from 'kysely';
import pg from 'pg';

/**
 * The one connection the record stores share (licenses, Premium files, payments, tickets, reviews, queued
 * announcements and the bot_state values). Postgres when DATABASE_URL
 * points at one, so the records outlive a redeploy; otherwise the local SQLite file, which is fine for
 * development. Queries are written once with Kysely and run on either. The bot's own connection is in
 * database.ts; this file reads no settings, so tests can make connections before the bot's settings load.
 */
export type DatabaseKind = 'postgres' | 'sqlite';

export interface Connection {
  readonly kind: DatabaseKind;
  // The stores name their tables at run time (see Repository), so the database is untyped here.
  readonly db: Kysely<any>;
}

export function isPostgresUrl(url: string): boolean {
  return /^postgres(ql)?:\/\//i.test(url);
}

export function postgresConnection(connectionString: string): Connection {
  return { kind: 'postgres', db: new Kysely({ dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 6 }) }) }) };
}

/** A SQLite connection, opened on first use: a Postgres deployment never opens the SQLite file. */
export function sqliteConnection(database: SqliteDatabase | (() => Promise<SqliteDatabase>)): Connection {
  return { kind: 'sqlite', db: new Kysely({ dialect: new SqliteDialect({ database }) }) };
}
