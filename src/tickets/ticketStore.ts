import type { Connection } from '../database/connection.js';
import { connection as sharedConnection } from '../database/database.js';
import { Repository, type TableSpec } from '../database/repository.js';

/**
 * Where support tickets are kept, so ticket numbers keep counting and open tickets are known across
 * redeploys. On the bot's one connection: Postgres when DATABASE_URL points at one, otherwise the local SQLite
 * file. The table is support_tickets (a "tickets" table an early version made in the SQLite file was never used).
 */
export interface TicketStore {
  readonly kind: 'postgres' | 'sqlite';
  init(): Promise<void>;
  /** Records a new open ticket and returns its number. */
  create(discordUserId: string, kind: string, now: number): Promise<number>;
  setChannel(number: number, channelId: string): Promise<void>;
  /** This member's open ticket, if they have one. */
  openFor(discordUserId: string): Promise<TicketRecord | null>;
  byChannel(channelId: string): Promise<TicketRecord | null>;
  claim(number: number, by: string): Promise<void>;
  close(number: number, by: string, now: number): Promise<void>;
  /** The member's 1-5 rating after the ticket closed. */
  rate(number: number, rating: number): Promise<void>;
  /** When someone on the team first wrote in the ticket; kept only the first time. */
  markFirstResponse(number: number, at: number): Promise<void>;
  /** Tickets opened or closed since the given time, for the weekly support summary. */
  listSince(since: number): Promise<TicketRecord[]>;
  /** Every open ticket, for the auto-close sweep. */
  listOpen(): Promise<TicketRecord[]>;
}

export interface TicketRecord {
  number: number;
  discordUserId: string;
  channelId: string | null;
  kind: string;
  status: 'open' | 'closed';
  claimedBy: string | null;
  createdAt: number;
  closedAt: number | null;
  closedBy: string | null;
  /** 1-5 from the member after closing; null until they rate it. */
  rating?: number | null;
  /** When someone on the team first wrote in it; null until then. */
  firstResponseAt?: number | null;
}

interface StoredTicket {
  number: number;
  discordUserId: string;
  channelId: string | null;
  kind: string;
  status: string;
  claimedBy: string | null;
  createdAt: number;
  closedAt: number | null;
  closedBy: string | null;
  rating: number | null;
  firstResponseAt: number | null;
}

// The table as earlier versions of the bot made it (the same names on both databases); the database numbers the
// tickets, so the numbers keep counting from the last one.
export const TICKETS: TableSpec<StoredTicket> = {
  table: 'support_tickets',
  columns: {
    number: { column: 'number', type: 'integer', autoIncrement: true },
    discordUserId: { column: 'discord_user_id', type: 'text' },
    channelId: { column: 'channel_id', type: 'text', nullable: true },
    kind: { column: 'kind', type: 'text' },
    status: { column: 'status', type: 'text', default: 'open' },
    claimedBy: { column: 'claimed_by', type: 'text', nullable: true },
    createdAt: { column: 'created_at', type: 'bigint' },
    closedAt: { column: 'closed_at', type: 'bigint', nullable: true },
    closedBy: { column: 'closed_by', type: 'text', nullable: true },
    // Added later.
    rating: { column: 'rating', type: 'integer', nullable: true },
    firstResponseAt: { column: 'first_response_at', type: 'bigint', nullable: true },
  },
  primaryKey: ['number'],
  indexes: [
    { name: 'support_tickets_user', fields: ['discordUserId', 'status'] },
    { name: 'support_tickets_channel', fields: ['channelId'] },
  ],
};

function toTicket(row: StoredTicket | null): TicketRecord | null {
  return row ? { ...row, status: row.status === 'closed' ? 'closed' : 'open' } : null;
}

export class TicketRecords implements TicketStore {
  readonly rows: Repository<StoredTicket>;

  constructor(private readonly connection: Connection = sharedConnection()) {
    this.rows = new Repository(connection, TICKETS);
  }

  get kind(): 'postgres' | 'sqlite' {
    return this.connection.kind;
  }

  init(): Promise<void> {
    return this.rows.ensure();
  }

  create(discordUserId: string, kind: string, now: number): Promise<number> {
    return this.rows.insertReturning({ discordUserId, kind, status: 'open', createdAt: now }, 'number');
  }

  async setChannel(number: number, channelId: string): Promise<void> {
    await this.rows.update({ number }, { channelId });
  }

  async openFor(discordUserId: string): Promise<TicketRecord | null> {
    return toTicket(await this.rows.first({ discordUserId, status: 'open' }, { orderBy: 'number', descending: true }));
  }

  async byChannel(channelId: string): Promise<TicketRecord | null> {
    return toTicket(await this.rows.first({ channelId }, { orderBy: 'number', descending: true }));
  }

  async claim(number: number, by: string): Promise<void> {
    await this.rows.update({ number }, { claimedBy: by });
  }

  async close(number: number, by: string, now: number): Promise<void> {
    await this.rows.update({ number }, { status: 'closed', closedAt: now, closedBy: by });
  }

  async rate(number: number, rating: number): Promise<void> {
    await this.rows.update({ number }, { rating });
  }

  async markFirstResponse(number: number, at: number): Promise<void> {
    // Only the first time: the row must not have one yet.
    await this.rows.update({ number, firstResponseAt: null }, { firstResponseAt: at });
  }

  async listSince(since: number): Promise<TicketRecord[]> {
    // Not plain CRUD: opened OR closed since then.
    const { table } = this.rows;
    const created = this.rows.column('createdAt');
    const closed = this.rows.column('closedAt');
    const rows = (await this.connection.db
      .selectFrom(table)
      .selectAll()
      .where((eb) => eb.or([eb(created, '>=', since), eb(closed, '>=', since)]))
      .orderBy(this.rows.column('number'))
      .execute()) as Record<string, unknown>[];
    return rows.map((row) => toTicket(this.rows.fromRow(row))!);
  }

  async listOpen(): Promise<TicketRecord[]> {
    return (await this.rows.list({ status: 'open' }, { orderBy: 'number' })).map((row) => toTicket(row)!);
  }
}

export function createTicketStore(): TicketStore {
  return new TicketRecords();
}
