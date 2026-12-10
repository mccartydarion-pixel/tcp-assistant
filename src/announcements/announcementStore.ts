import type { Connection } from '../database/connection.js';
import { connection as sharedConnection } from '../database/database.js';
import { Repository, type TableSpec } from '../database/repository.js';

/**
 * Which queued announcements the bot has posted. A row is written as 'sending' before the message goes
 * out and turned into 'posted' once Discord confirms it, so a crash in between leaves a 'sending' row that
 * is reported to the owner and never retried by itself: no announcement is posted twice, and none is lost
 * without a log line. On the bot's one connection: Postgres when DATABASE_URL points at one, so the record
 * outlives a redeploy; otherwise the local SQLite file.
 */
export type AnnouncementStatus = 'sending' | 'posted';

export interface AnnouncementRow {
  id: string;
  status: AnnouncementStatus;
  messageId: string | null;
  updatedAt: number;
}

export interface AnnouncementStore {
  readonly kind: 'postgres' | 'sqlite' | 'memory';
  init(): Promise<void>;
  list(): Promise<AnnouncementRow[]>;
  /** Writes a 'sending' row. False when the id already has a row (posted, or claimed by another run). */
  claim(id: string, at: number): Promise<boolean>;
  markPosted(id: string, messageId: string, at: number): Promise<void>;
  /** Removes a 'sending' row (Discord refused the message, or the owner asked to retry). False if there was none. */
  release(id: string): Promise<boolean>;
}

interface StoredAnnouncement {
  id: string;
  status: string;
  messageId: string | null;
  updatedAt: number;
}

// The table as earlier versions of the bot made it in Postgres.
export const ANNOUNCEMENTS: TableSpec<StoredAnnouncement> = {
  table: 'queued_announcements',
  columns: {
    id: { column: 'id', type: 'text' },
    status: { column: 'status', type: 'text' },
    messageId: { column: 'message_id', type: 'text', nullable: true },
    updatedAt: { column: 'updated_at', type: 'bigint' },
  },
  primaryKey: ['id'],
};

export class AnnouncementRecords implements AnnouncementStore {
  readonly rows: Repository<StoredAnnouncement>;

  constructor(private readonly connection: Connection = sharedConnection()) {
    this.rows = new Repository(connection, ANNOUNCEMENTS);
  }

  get kind(): 'postgres' | 'sqlite' {
    return this.connection.kind;
  }

  async init(): Promise<void> {
    // The local SQLite file kept these as queuedAnnouncements: its rows move over once, so a local run never posts
    // an announcement again.
    await this.rows.adoptSqliteLegacy('queuedAnnouncements', { id: 'id', status: 'status', messageId: 'messageId', updatedAt: 'updatedAt' });
    await this.rows.ensure();
  }

  async list(): Promise<AnnouncementRow[]> {
    return (await this.rows.list()).map((row) => ({ ...row, status: row.status === 'posted' ? 'posted' : 'sending' }));
  }

  claim(id: string, at: number): Promise<boolean> {
    return this.rows.insertIfAbsent({ id, status: 'sending', messageId: null, updatedAt: at });
  }

  async markPosted(id: string, messageId: string, at: number): Promise<void> {
    await this.rows.update({ id }, { status: 'posted', messageId, updatedAt: at });
  }

  async release(id: string): Promise<boolean> {
    return (await this.rows.delete({ id, status: 'sending' })) === 1;
  }
}

/** Keeps rows in memory only (tests). */
export class MemoryAnnouncementStore implements AnnouncementStore {
  readonly kind = 'memory' as const;
  readonly rows = new Map<string, AnnouncementRow>();

  async init(): Promise<void> {}

  async list(): Promise<AnnouncementRow[]> {
    return [...this.rows.values()].map((row) => ({ ...row }));
  }

  async claim(id: string, at: number): Promise<boolean> {
    if (this.rows.has(id)) return false;
    this.rows.set(id, { id, status: 'sending', messageId: null, updatedAt: at });
    return true;
  }

  async markPosted(id: string, messageId: string, at: number): Promise<void> {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, status: 'posted', messageId, updatedAt: at });
  }

  async release(id: string): Promise<boolean> {
    if (this.rows.get(id)?.status !== 'sending') return false;
    return this.rows.delete(id);
  }
}

export function createAnnouncementStore(): AnnouncementStore {
  return new AnnouncementRecords();
}
