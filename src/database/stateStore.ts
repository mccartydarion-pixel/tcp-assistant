import type { Connection } from './connection.js';
import { connection as sharedConnection } from './database.js';
import { Repository, type TableSpec } from './repository.js';
import { logger } from '../utils/logger.js';

// Small pieces of bot state that must outlive a redeploy: the support hours, when a daily or weekly job last
// ran, the answers the team taught the assistant, the casino, Squad Finder. One row per key, the value as JSON,
// on the bot's one connection (Postgres when DATABASE_URL points at one, otherwise the local SQLite file, which a
// redeploy clears).

interface Backend {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

interface StateRecord {
  key: string;
  value: string;
  updatedAt: number;
}

// The table as earlier versions of the bot made it, on both databases.
export const STATE: TableSpec<StateRecord> = {
  table: 'bot_state',
  columns: {
    key: { column: 'key', type: 'text' },
    value: { column: 'value', type: 'text' },
    updatedAt: { column: 'updated_at', type: 'bigint' },
  },
  primaryKey: ['key'],
};

export class StateRecords implements Backend {
  readonly rows: Repository<StateRecord>;

  constructor(connection: Connection = sharedConnection()) {
    this.rows = new Repository(connection, STATE);
  }

  init(): Promise<void> {
    return this.rows.ensure();
  }

  async get(key: string): Promise<string | null> {
    return (await this.rows.first({ key }))?.value ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    await this.rows.upsert({ key, value, updatedAt: Date.now() });
  }
}

class MemoryBackend implements Backend {
  readonly values = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
}

let backend: Backend | null = null;
let opening: Promise<Backend | null> | null = null;

/** Opens the state table once; later calls wait for the first. Null when it could not be opened. */
export function initState(): Promise<Backend | null> {
  if (backend) return Promise.resolve(backend);
  opening ??= (async () => {
    try {
      const opened = new StateRecords();
      await opened.init();
      backend = opened;
      return opened;
    } catch (error) {
      logger.error({ err: error }, '[TCP State ERROR] Could not open the bot_state table');
      opening = null;
      return null;
    }
  })();
  return opening;
}

/** The stored value, or the fallback when there is none (or the store cannot be read). */
export async function getState<T>(key: string, fallback: T): Promise<T> {
  const opened = await initState();
  if (!opened) return fallback;
  try {
    const raw = await opened.get(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch (error) {
    logger.warn({ err: error }, `[TCP State] Could not read ${key}`);
    return fallback;
  }
}

/**
 * The stored value, or null when there is none. Unlike getState it throws when the store cannot be read, so a
 * caller that changes the value and writes it back never overwrites what it could not read.
 */
export async function getStateStrict<T>(key: string): Promise<T | null> {
  const opened = await initState();
  if (!opened) throw new Error('The bot_state table is not open');
  const raw = await opened.get(key);
  return raw === null ? null : (JSON.parse(raw) as T);
}

export async function setState(key: string, value: unknown): Promise<void> {
  const opened = await initState();
  if (!opened) throw new Error('The bot_state table is not open');
  await opened.set(key, JSON.stringify(value));
}

/** For tests: keep state in memory. */
export function useMemoryStateForTests(): void {
  backend = new MemoryBackend();
  opening = Promise.resolve(backend);
}
