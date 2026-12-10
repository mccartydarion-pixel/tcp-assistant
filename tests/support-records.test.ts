import { afterAll, describe, expect, it } from 'vitest';
import type { Connection } from '../src/database/connection.js';
import { sqliteConnection } from '../src/database/connection.js';
import { memorySqlite, postgresConnection, sqliteExec } from './helpers/databases.js';

// Tickets, reviews, queued announcements and the bot_state values on the shared records layer (2026-12-10), on
// SQLite and on a real Postgres (PGlite) where it is installed.
process.env.DISCORD_TOKEN ??= 'test-token';
process.env.DISCORD_CLIENT_ID ??= 'test-client';
process.env.DISCORD_GUILD_ID ??= 'test-guild';
const { TicketRecords } = await import('../src/tickets/ticketStore.js');
const { ReviewRecords } = await import('../src/reviews/reviewStore.js');
const { AnnouncementRecords } = await import('../src/announcements/announcementStore.js');
const { StateRecords } = await import('../src/database/stateStore.js');

interface Backend {
  connection: Connection;
  exec(text: string): Promise<unknown>;
}

const postgres = await postgresConnection();
afterAll(async () => postgres?.close());

const BACKENDS: { name: 'SQLite' | 'Postgres'; skip: boolean; fresh(): Promise<Backend> }[] = [
  {
    name: 'SQLite',
    skip: false,
    async fresh() {
      const database = memorySqlite();
      return { connection: sqliteConnection(database), exec: async (text) => sqliteExec(database, text) };
    },
  },
  {
    name: 'Postgres',
    skip: postgres === null,
    async fresh() {
      await postgres!.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
      return { connection: postgres!.connection, exec: postgres!.exec };
    },
  },
];

/** The tables exactly as the bot made them before they moved to the shared layer (tickets before rating). */
function earlierTables(name: 'SQLite' | 'Postgres'): string {
  const ticketKey = name === 'Postgres' ? 'number SERIAL PRIMARY KEY' : 'number INTEGER PRIMARY KEY AUTOINCREMENT';
  const time = name === 'Postgres' ? 'BIGINT' : 'INTEGER';
  const reviews =
    name === 'Postgres'
      ? 'CREATE TABLE reviews (discord_user_id TEXT PRIMARY KEY, stars INTEGER NOT NULL, headline TEXT NOT NULL, body TEXT NOT NULL, message_id TEXT, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL)'
      : 'CREATE TABLE reviews (discordUserId TEXT PRIMARY KEY, stars INTEGER NOT NULL, headline TEXT NOT NULL, text TEXT NOT NULL, messageId TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL)';
  const announcements =
    name === 'Postgres'
      ? 'CREATE TABLE queued_announcements (id TEXT PRIMARY KEY, status TEXT NOT NULL, message_id TEXT, updated_at BIGINT NOT NULL)'
      : 'CREATE TABLE queuedAnnouncements (id TEXT PRIMARY KEY, status TEXT NOT NULL, messageId TEXT, updatedAt INTEGER NOT NULL)';
  const announcementTable = name === 'Postgres' ? 'queued_announcements' : 'queuedAnnouncements';
  return `
    CREATE TABLE support_tickets (${ticketKey}, discord_user_id TEXT NOT NULL, channel_id TEXT, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', claimed_by TEXT, created_at ${time} NOT NULL, closed_at ${time}, closed_by TEXT);
    INSERT INTO support_tickets (discord_user_id, kind, status, created_at, closed_at, closed_by) VALUES ('u1', 'license', 'closed', 1700000000000, 1700000500000, 'staff');
    INSERT INTO support_tickets (discord_user_id, channel_id, kind, created_at) VALUES ('u2', 'ch2', 'support', 1700000001000);
    ${reviews};
    INSERT INTO reviews VALUES ('u1', 5, 'Great', 'Works well', 'm1', 1700000000000, 1700000000000);
    ${announcements};
    INSERT INTO ${announcementTable} VALUES ('2026-10-gen8', 'posted', 'm9', 1700000000000);
    INSERT INTO ${announcementTable} VALUES ('2026-11-stuck', 'sending', NULL, 1700000000000);
    CREATE TABLE bot_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at ${time} NOT NULL);
    INSERT INTO bot_state VALUES ('support.hours', '"9-5"', 1700000000000);
  `;
}

for (const backend of BACKENDS) {
  describe.skipIf(backend.skip)(`support records on ${backend.name}`, () => {
    it('keeps everything an earlier version stored, and ticket numbers keep counting', async () => {
      const { connection, exec } = await backend.fresh();
      await exec(earlierTables(backend.name));
      const tickets = new TicketRecords(connection);
      const reviews = new ReviewRecords(connection);
      const announcements = new AnnouncementRecords(connection);
      const state = new StateRecords(connection);
      for (const store of [tickets, reviews, announcements, state]) {
        await store.init();
        await store.init(); // a second start changes nothing
      }

      expect(await tickets.byChannel('ch2')).toMatchObject({ number: 2, discordUserId: 'u2', status: 'open', rating: null, firstResponseAt: null });
      expect(await tickets.create('u3', 'support', 1_700_000_002_000)).toBe(3);
      await tickets.rate(1, 4); // a column the earlier table did not have
      expect((await tickets.listSince(0)).map((ticket) => [ticket.number, ticket.rating])).toEqual([[1, 4], [2, null], [3, null]]);

      expect(await reviews.get('u1')).toEqual({ discordUserId: 'u1', stars: 5, headline: 'Great', text: 'Works well', messageId: 'm1', createdAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 });

      // A posted announcement is never claimed again; a stuck one stays stuck until released.
      expect(await announcements.claim('2026-10-gen8', 1)).toBe(false);
      expect(await announcements.list()).toEqual(
        expect.arrayContaining([
          { id: '2026-10-gen8', status: 'posted', messageId: 'm9', updatedAt: 1_700_000_000_000 },
          { id: '2026-11-stuck', status: 'sending', messageId: null, updatedAt: 1_700_000_000_000 },
        ]),
      );
      expect(await announcements.release('2026-10-gen8')).toBe(false);
      expect(await announcements.release('2026-11-stuck')).toBe(true);

      expect(await state.get('support.hours')).toBe('"9-5"');
    });

    it('tickets: numbers, the open one, claim, close, rating, first response, the weekly list', async () => {
      const { connection } = await backend.fresh();
      const tickets = new TicketRecords(connection);
      await tickets.init();
      expect(tickets.kind).toBe(backend.name === 'Postgres' ? 'postgres' : 'sqlite');
      expect(await tickets.create('u1', 'license', 1000)).toBe(1);
      expect(await tickets.create('u1', 'support', 2000)).toBe(2);
      expect(await tickets.create('u2', 'support', 3000)).toBe(3);
      await tickets.setChannel(2, 'ch2');
      expect(await tickets.openFor('u1')).toMatchObject({ number: 2, channelId: 'ch2', kind: 'support', status: 'open' });
      expect(await tickets.openFor('nobody')).toBeNull();
      await tickets.claim(2, 'staff');
      await tickets.markFirstResponse(2, 2500);
      await tickets.markFirstResponse(2, 2600); // only the first counts
      await tickets.close(2, 'staff', 4000);
      await tickets.rate(2, 5);
      expect(await tickets.byChannel('ch2')).toEqual({
        number: 2,
        discordUserId: 'u1',
        channelId: 'ch2',
        kind: 'support',
        status: 'closed',
        claimedBy: 'staff',
        createdAt: 2000,
        closedAt: 4000,
        closedBy: 'staff',
        rating: 5,
        firstResponseAt: 2500,
      });
      expect((await tickets.openFor('u1'))?.number).toBe(1);
      expect((await tickets.listOpen()).map((ticket) => ticket.number)).toEqual([1, 3]);
      // Opened since 3000, or closed since then: 2 (closed at 4000) and 3 (opened at 3000), in number order.
      expect((await tickets.listSince(3000)).map((ticket) => ticket.number)).toEqual([2, 3]);
    });

    it('reviews: a new review replaces the old one but keeps when they first reviewed', async () => {
      const { connection } = await backend.fresh();
      const reviews = new ReviewRecords(connection);
      await reviews.init();
      await reviews.save({ discordUserId: 'u1', stars: 4, headline: 'Good', text: 'Nice', messageId: null, createdAt: 100, updatedAt: 100 });
      await reviews.save({ discordUserId: 'u1', stars: 2, headline: 'Meh', text: 'Changed my mind', messageId: 'm2', createdAt: 900, updatedAt: 900 });
      await reviews.save({ discordUserId: 'u2', stars: 5, headline: 'Top', text: 'Yes', messageId: 'm3', createdAt: 500, updatedAt: 500 });
      expect(await reviews.get('u1')).toEqual({ discordUserId: 'u1', stars: 2, headline: 'Meh', text: 'Changed my mind', messageId: 'm2', createdAt: 100, updatedAt: 900 });
      expect((await reviews.listStars()).sort()).toEqual([2, 5]);
      await reviews.remove('u2');
      expect(await reviews.get('u2')).toBeNull();
      expect(await reviews.listStars()).toEqual([2]);
    });

    it('announcements: one claim per id, posted keeps it, release only frees a sending one', async () => {
      const { connection } = await backend.fresh();
      const announcements = new AnnouncementRecords(connection);
      await announcements.init();
      expect(await announcements.claim('a', 10)).toBe(true);
      expect(await announcements.claim('a', 11)).toBe(false);
      await announcements.markPosted('a', 'msg', 12);
      expect(await announcements.list()).toEqual([{ id: 'a', status: 'posted', messageId: 'msg', updatedAt: 12 }]);
      expect(await announcements.release('a')).toBe(false);
      expect(await announcements.claim('b', 20)).toBe(true);
      expect(await announcements.release('b')).toBe(true);
      expect(await announcements.release('b')).toBe(false);
      expect(await announcements.claim('b', 21)).toBe(true);
    });

    it('bot_state: one value per key, replaced in place', async () => {
      const { connection } = await backend.fresh();
      const state = new StateRecords(connection);
      await state.init();
      expect(await state.get('k')).toBeNull();
      await state.set('k', '{"a":1}');
      await state.set('k', '{"a":2}');
      await state.set('j', '[]');
      expect(await state.get('k')).toBe('{"a":2}');
      expect(await state.rows.count()).toBe(2);
    });
  });
}

describe('the local SQLite file of an earlier version', () => {
  it('moves its reviews and announcements over once, under the new names, and drops the old tables', async () => {
    const database = memorySqlite();
    const connection = sqliteConnection(database);
    sqliteExec(database, earlierTables('SQLite'));
    const reviews = new ReviewRecords(connection);
    const announcements = new AnnouncementRecords(connection);
    await reviews.init();
    await announcements.init();
    const tables = (database.prepare("select name from sqlite_master where type = 'table' order by name") as unknown as { all(p: unknown[]): { name: string }[] })
      .all([])
      .map((row) => row.name);
    expect(tables).toContain('queued_announcements');
    expect(tables).not.toContain('queuedAnnouncements');
    expect(tables).not.toContain('reviews_legacy');
    expect(await reviews.get('u1')).toMatchObject({ stars: 5, text: 'Works well', messageId: 'm1' });
    expect(await announcements.claim('2026-10-gen8', 1)).toBe(false); // posted before: never posted again
    // A second start finds nothing more to move and keeps what is there.
    await reviews.init();
    await announcements.init();
    expect((await announcements.list()).length).toBe(2);
    expect(await reviews.listStars()).toEqual([5]);
  });
});
