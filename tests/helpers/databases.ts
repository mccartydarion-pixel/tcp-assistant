import { createRequire } from 'node:module';
import { Kysely, PostgresDialect, type SqliteDatabase } from 'kysely';
import { sqliteConnection, type Connection } from '../../src/database/connection.js';

// Through Node's require: the test runner's bundler does not know these modules (one is native, one is new).
const require = createRequire(import.meta.url);

interface NodeStatement {
  columns(): unknown[];
  all(...parameters: unknown[]): unknown[];
  run(...parameters: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  iterate(...parameters: unknown[]): IterableIterator<unknown>;
}

/** An in-memory SQLite database: better-sqlite3 where its native module is built, else Node's own (node:sqlite). */
export function memorySqlite(): SqliteDatabase {
  try {
    const Database = require('better-sqlite3') as new (path: string) => SqliteDatabase;
    return new Database(':memory:');
  } catch {
    const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (path: string) => { close(): void; prepare(sql: string): NodeStatement } };
    const db = new DatabaseSync(':memory:');
    // node:sqlite takes the values one by one and has no `reader` flag; Kysely passes an array and reads the flag.
    return {
      close: () => db.close(),
      prepare(text: string) {
        const statement = db.prepare(text);
        return {
          reader: statement.columns().length > 0,
          all: (parameters: ReadonlyArray<unknown>) => statement.all(...parameters),
          run: (parameters: ReadonlyArray<unknown>) => statement.run(...parameters),
          iterate: (parameters: ReadonlyArray<unknown>) => statement.iterate(...parameters),
        };
      },
    };
  }
}

/** A fresh in-memory SQLite connection, for one test. */
export function memoryConnection(): Connection {
  return sqliteConnection(memorySqlite());
}

interface PGliteInstance {
  query(text: string, parameters?: unknown[]): Promise<{ rows: Record<string, unknown>[]; affectedRows?: number }>;
  exec(text: string): Promise<unknown>;
  close(): Promise<void>;
}

/**
 * A real Postgres, in memory (PGlite), where the package is installed; null where it is not. It is not one of the
 * bot's dependencies (it is large), so these tests run where it has been installed by hand and are skipped
 * elsewhere.
 */
export async function postgresConnection(): Promise<{ connection: Connection; exec(text: string): Promise<unknown>; close(): Promise<void> } | null> {
  let PGlite: new () => PGliteInstance;
  try {
    const name = '@electric-sql/pglite';
    ({ PGlite } = (await import(/* @vite-ignore */ name)) as { PGlite: new () => PGliteInstance });
  } catch {
    return null;
  }
  const database = new PGlite();
  // Just enough of node-postgres's Pool for Kysely: one client, the command word and the row count.
  const pool = {
    async connect() {
      return {
        async query(text: string, parameters: unknown[] = []) {
          const result = await database.query(text, parameters);
          const command = text.trim().split(/\s+/)[0]!.toUpperCase();
          return { command, rowCount: result.affectedRows ?? result.rows.length, rows: result.rows };
        },
        release() {},
      };
    },
    async end() {},
  };
  return {
    connection: { kind: 'postgres', db: new Kysely({ dialect: new PostgresDialect({ pool: pool as never }) }) },
    exec: (text) => database.exec(text),
    close: () => database.close(),
  };
}

/** Runs DDL or setup statements on a SQLite connection (several at once). */
export function sqliteExec(database: SqliteDatabase, text: string): void {
  for (const statement of text.split(';').map((part) => part.trim()).filter(Boolean)) database.prepare(statement).run([]);
}
