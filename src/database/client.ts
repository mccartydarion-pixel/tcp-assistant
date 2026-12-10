// The local SQLite file, for running the bot without Postgres (development). Opened only when it is used:
// database.ts imports this module on first use, and only when DATABASE_URL is not a Postgres address. Its tables
// are made by the record stores (see repository.ts).
import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const databasePath = 'data/tcp.db';
mkdirSync(dirname(databasePath), { recursive: true });
export const db = new Database(databasePath);
